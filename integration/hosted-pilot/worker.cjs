'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { hardware,pinned,contract,limits,previews } = require('./runtime.cjs');

async function captureHealth(root) {
  const {chromium} = require(process.env.IRGE_PLAYWRIGHT || path.join(root,'viewer/source/node_modules/playwright-core'));
  const browser = await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage();
    assert(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))),'Chromium WebGL2 is unavailable');
  } finally { await browser.close(); }
}

function transport(rawOrigin,token) {
  const origin = new URL(rawOrigin);
  assert(origin.href===origin.origin+'/' && (origin.protocol==='https:' ||
    origin.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(origin.hostname)));
  assert(/^[A-Za-z0-9_-]{43}$/.test(token ?? ''),'Expected worker credential');
  return async function send(route,{lease,body,file}={}) {
    const headers = {Authorization:'Bearer '+token};
    if (lease) headers['X-IRGE-Lease'] = lease;
    if (body) headers['Content-Type'] = 'application/json';
    if (file) {
      headers['Content-Type'] = 'application/octet-stream';
      headers['Content-Length'] = String(fs.statSync(file).size);
    }
    const response = await fetch(origin.origin+'/api/worker/'+route,{method:file?'PUT':'POST',
      body:file?fs.createReadStream(file):body?JSON.stringify(body):undefined,headers,duplex:file?'half':undefined,
      redirect:'error',signal:AbortSignal.timeout(file?105000:10000)});
    const result = await response.json();
    if (!response.ok) throw Object.assign(Error(result.error ?? 'worker_request_failed'),{status:response.status});
    return result;
  };
}

async function build({root,base,blender,spec,report,signal}) {
  const factory = path.join(base,'f');
  const posters = path.join(base,'p');
  const {openQueue} = require(path.join(root,'release/backend/factory-queue.cjs'));
  const queue = openQueue(factory);
  const env = {...process.env,IRGE_FACTORY_DIR:factory,IRGE_FACTORY_ROOT:path.join(root,'exporter'),
    IRGE_BLENDER:blender,IRGE_RENDER_ASSETS:path.join(root,'textures/cc0-sources'),
    IRGE_FACTORY_SAMPLES:'256',IRGE_FACTORY_THREADS:'4',IRGE_CPU_CAPTURE:'1'};
  // The child receives the selected geometry through its private local Factory queue.
  delete env.IRGE_PILOT_WORKER_TOKEN;
  delete env.IRGE_LAUNCH_ID;
  delete env.IRGE_CPU;
  let status;
  const child = spawn(process.execPath,[path.join(root,'generation-worker.cjs')],{cwd:root,env,windowsHide:true,
    stdio:['ignore','inherit','inherit','ipc']});
  const exit = once(child,'exit');
  let failed;
  child.on('error',error => { failed=error; });
  function stop() { if (child.connected) child.disconnect(); }
  signal.addEventListener('abort',stop,{once:true});
  try {
    for (;;) {
      signal.throwIfAborted();
      if (failed || child.exitCode!==null) throw failed ?? Error('Factory stopped');
      const {job} = queue.selection(spec);
      if (job?.state==='failed') throw Error('Factory render failed');
      if (job?.state==='built') {
        status = JSON.parse(job.output);
        break;
      }
      if (job?.stage && job.stage!=='queued') await report(job.stage);
      await delay(1000,undefined,{signal});
    }
  } finally {
    signal.removeEventListener('abort',stop);
    stop();
    queue.close();
    if (!failed) await exit;
  }
  const bundle = path.join(factory,'bundles',status.artifactId,'house-'+spec.hash);
  const render = JSON.parse(fs.readFileSync(path.join(bundle,'build-report.json')));
  await report('capturing');
  const captureStart = performance.now();
  const capture = spawn(process.execPath,[path.join(root,'integration/capture-house-previews.cjs'),
    path.join(root,'release/site'),posters,bundle],{cwd:root,env,windowsHide:true,stdio:['ignore','inherit','inherit'],signal});
  const [code] = await once(capture,'close').catch(error => {throw Object.assign(error,{stage:'capture_failed'});});
  if (code!==0) throw Object.assign(Error('Preview capture failed'),{stage:'capture_failed'});
  const reportFile = JSON.parse(fs.readFileSync(path.join(posters,'capture-timings.json')));
  const preview = path.join(posters,spec.hash,reportFile.houses.find(h => h.geometryHash===spec.hash).assetVersion);
  for (const name of ['house-preview.json',...Object.values(previews)]) fs.copyFileSync(path.join(preview,name),path.join(bundle,name));
  contract(root)(bundle,spec);
  return {bundle,render,captureMs:Math.round(performance.now()-captureStart)};
}

function metric(event,data) {
  console.log(JSON.stringify({schema:'irge.pilot-worker-event/1',event,at:new Date().toISOString(),...data}));
}

async function run({root,base,blender,origin,token,manifestDigest}) {
  root = pinned(root,manifestDigest);
  const binary = path.resolve(blender);
  assert(/^Blender 4\.3\.2\b/m.test(execFileSync(binary,['--version'],{encoding:'utf8',timeout:10000,windowsHide:true})));
  if (process.env.IRGE_PILOT_REQUIRE_OPTIX==='1') {
    const probe = "import bpy; p=bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type='OPTIX'; p.refresh_devices(); assert any(d.type=='OPTIX' for d in p.devices), 'No OptiX device'; print('IRGE_OPTIX_READY')";
    const output = execFileSync(binary,['-b','--factory-startup','--python-exit-code','1','--python-expr',probe],
      {encoding:'utf8',timeout:45000,windowsHide:true});
    assert(output.includes('IRGE_OPTIX_READY'),'Blender did not confirm an OptiX device');
  }
  await captureHealth(root);
  base = path.resolve(base);
  fs.mkdirSync(base,{recursive:true,mode:0o700});
  if (process.platform==='win32') assert(path.join(base,'r-AAAAAA','f','work','r-AAAAAA','lightmap-denoised.exr').length<240,
    'Use a shorter local worker scratch directory');
  const send = transport(origin,token);
  const shutdown = new AbortController();
  for (const event of ['SIGINT','SIGTERM','disconnect']) process.once(event,() => shutdown.abort());
  while (!shutdown.signal.aborted) {
    try {
      await send('heartbeat',{body:hardware});
      const {assignment} = await send('lease');
      if (!assignment) { await delay(2000);continue; }
      const {jobId,lease,houseSpec:spec} = assignment;
      assert(/^[0-9a-f-]{36}$/.test(jobId));
      const started = performance.now();
      metric('claimed',{jobId});
      const prefix = 'jobs/'+jobId+'/';
      const active = new AbortController();
      const signal = AbortSignal.any([shutdown.signal,active.signal,AbortSignal.timeout(30*60000)]);
      let lastStage;
      async function report(stage) {
        if (stage===lastStage) return;
        await send(prefix+'advance',{lease,body:{stage}});
        lastStage=stage;
        metric('stage',{jobId,stage,elapsedMs:Math.round(performance.now()-started)});
      }
      let renewing = false;
      const heartbeat = setInterval(async () => {
        if (renewing) return;
        renewing=true;
        try {
          await send('heartbeat',{body:hardware});
          await send(prefix+'advance',{lease,body:{}});
        } catch (error) {
          if (error.status===401 || error.status===409) active.abort();
        } finally { renewing=false; }
      },8000);
      let scratch;
      try {
        scratch=fs.mkdtempSync(path.join(base,'r-'));
        const {bundle,render,captureMs} = await build({root,base:scratch,blender:binary,spec,report,signal});
        if (process.env.IRGE_PILOT_REQUIRE_OPTIX==='1') assert.equal(render.device,'OPTIX','Worker did not render with OptiX');
        await report('uploading');
        const uploadStart = performance.now();
        let uploadBytes = 0;
        for (const name of limits.keys()) {
          signal.throwIfAborted();
          const file=path.join(bundle,name);
          await send(prefix+'files/'+name,{lease,file});
          uploadBytes+=fs.statSync(file).size;
        }
        const uploadMs=Math.round(performance.now()-uploadStart), publishStart=performance.now();
        const {assetVersion}=await send(prefix+'complete',{lease});
        metric('published',{jobId,assetVersion,device:render.device,samples:render.samples,atlas:render.atlas,
          textureProfile:render.textureProfile,renderMs:render.totalMs,bakeMs:render.bakeMs,captureMs,uploadMs,uploadBytes,
          publishMs:Math.round(performance.now()-publishStart),totalMs:Math.round(performance.now()-started)});
      } catch (error) {
        const code = signal.aborted ? 'interrupted' : lastStage==='uploading' ? 'upload_unverified' : error.stage ?? 'render_failed';
        if (!shutdown.signal.aborted) await send(prefix+'fail',{lease,body:{code}}).catch(()=>{});
        metric('ended',{jobId,code,elapsedMs:Math.round(performance.now()-started)});
      } finally {
        clearInterval(heartbeat);
        if (scratch && path.dirname(path.resolve(scratch))===base) {
          try { fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3,retryDelay:100}); }
          catch (error) { console.error('Pilot worker scratch cleanup failed',error.code ?? error.name); }
        }
      }
    } catch (error) {
      if (error.status===401 || error.status===422) throw error;
      console.error('Pilot worker waiting for the control plane',error.status ?? error.name);
      await delay(2500);
    }
  }
}

if (require.main===module) {
  const { IRGE_PILOT_BASELINE:root,IRGE_PILOT_WORK:base,IRGE_BLENDER:blender,IRGE_PILOT_ORIGIN:origin,
    IRGE_PILOT_WORKER_TOKEN:token,IRGE_PILOT_BASELINE_MANIFEST:manifestDigest } = process.env;
  if (!root || !base || !blender || !origin || !token || !manifestDigest) throw Error('Set the worker runtime variables. See README.');
  run({root,base,blender,origin,token,manifestDigest}).catch(error => {
    console.error('IRGE worker startup failed:',error.message);process.exitCode=1;
  });
}
module.exports = { transport };
