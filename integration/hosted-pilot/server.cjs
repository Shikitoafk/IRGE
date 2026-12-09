'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { isDeepStrictEqual } = require('node:util');
const { openStore,reject,maxAttempts } = require('./store.cjs');
const { pinned,makePlanner,contract,hardware,scene,previews,types,limits,sha,versionedViewer } = require('./runtime.cjs');
const { customerWeb } = require('./customer-web.cjs');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const failureCodes = ['render_failed','capture_failed','upload_unverified','interrupted'];
const baseHeaders = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const csp = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self'; style-src 'self'";
const viewerCsp = "default-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self' 'unsafe-inline' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'";
const customerCsp = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; worker-src 'self' blob:; frame-src 'self'; font-src 'self'; media-src 'self' blob:";
const packedViewer = /^\/viewer\/irge\.html\?hash=([a-f0-9]{64})&assetVersion=([a-f0-9]{64})$/;
const web = new Map([['/',['index.html','text/html; charset=utf-8']],['/client.js',['client.js','text/javascript; charset=utf-8']],
  ['/pilot.css',['pilot.css','text/css; charset=utf-8']]]);

function json(res,status,value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}

async function requestJSON(req) {
  if (req.headers['content-type']?.split(';')[0]!=='application/json') reject(415,'use_json');
  let size = 0;
  const bytes = [];
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size>8192) { req.resume(); reject(413,'request_too_large'); }
    bytes.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(bytes));
    if (parsed && typeof parsed==='object' && !Array.isArray(parsed)) return parsed;
  } catch { /* The route returns the same validation result. */ }
  reject(422,'invalid_json');
}

function privateFile(res,req,filename,entry,type) {
  const size = entry.byteLength;
  const etag = '"sha256-' + entry.sha256 + '"';
  const headers = {'Content-Type':type,ETag:etag,'Accept-Ranges':'bytes'};
  if (req.headers['if-none-match']?.split(',').some(tag => [etag,'*'].includes(tag.trim()))) {
    res.writeHead(304,headers).end();
    return;
  }
  let start = 0, end = size-1, status = 200;
  if (req.headers.range && (!req.headers['if-range'] || req.headers['if-range']===etag)) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (match && (match[1] || match[2])) {
      if (match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end,Number(match[2]));
      } else start = Math.max(0,size-Number(match[2]));
      status = 206;
    }
    if (status!==206 || start>end) { res.writeHead(416,{'Content-Range':`bytes */${size}`}).end(); return; }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end-start+1;
  res.writeHead(status,headers);
  if (req.method==='HEAD') { res.end(); return; }
  const file = fs.createReadStream(filename,{start,end});
  file.on('error',() => res.destroy());
  res.on('close',() => file.destroy());
  file.pipe(res);
}

function createPilot({root,data,publicOrigin,manifestDigest,viewerRoot,now,customerSite}) {
  root = pinned(root,manifestDigest);
  const companion = versionedViewer(viewerRoot);
  data = path.resolve(data);
  const relativeData = path.relative(root,data);
  if (!relativeData || (!path.isAbsolute(relativeData) && relativeData!=='..' &&
    !relativeData.startsWith('..'+path.sep))) throw Error('Use a separate pilot data directory outside the competition baseline');
  const origin = new URL(publicOrigin);
  if (origin.href!==origin.origin+'/' || origin.username || origin.password) throw Error('Use an exact pilot origin');
  const secure = origin.protocol==='https:';
  if (!secure && !(origin.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(origin.hostname))) throw Error('HTTPS is required outside loopback');
  const cookieName = secure ? '__Host-irge-pilot' : 'irge-pilot-local';
  const cookie = (value,age) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure?'; Secure':''}`;
  const planner = makePlanner(root);
  const verify = contract(root);
  const store = openStore(data,now);
  const incoming = path.join(data,'incoming'), objects = path.join(data,'objects');
  for (const dir of [incoming,objects]) fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const verified = new Map();
  const uploads = new Set();
  const invitationWindow = new Map();
  const customerToken = req => req.headers.cookie?.split(';').map(x => x.trim())
    .find(x => x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  const sameOrigin = req => { if (req.headers.origin!==origin.origin) reject(403,'origin_not_allowed'); };
  const bearer = req => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '')?.[1];
  const parseSpec = job => JSON.parse(job.spec);
  const assetDir = job => path.join(objects,job.id,job.finished_lease);
  function readyBundle(job) {
    return job.state==='built' ? JSON.parse(job.bundle) : null;
  }
  function selection(offerId,job) {
    const {id,source,generation} = JSON.parse(job.plan);
    const spec = parseSpec(job);
    const bundle = readyBundle(job);
    const result = {planId:id,jobId:job.id,geometryHash:job.geometry,geometryVersion:planner.geometryVersion,houseSpec:spec,source,generation,
      status:bundle?'asset':`generation_${job.state}`,stage:job.stage,attempt:job.attempts,error:job.error,
      canRetry:job.state==='failed'&&job.attempts<maxAttempts&&store.available()};
    if (!bundle) return result;
    try {
      for (const [name,entry] of Object.entries(bundle.files)) checkFile(job,name,entry);
    } catch (error) {
      if (error.message!=='asset_unverified') throw error;
      return {...result,status:'asset_unverified',stage:'failed',error:'asset_unverified'};
    }
    const descriptor = name => ({...bundle.files[name],url:`/api/pilot/offers/${offerId}/jobs/${job.id}/assets/${bundle.version}/${name}`});
    result.assetVersion = bundle.version;
    result.assetProfile = 'pbr';
    result.asset = {schema:'irge.house-assets/1',...Object.fromEntries(Object.entries(scene).map(([role,name]) => [role,descriptor(name)]))};
    result.preview = {schema:'irge.house-preview/1',status:'ready',geometryHash:job.geometry,assetVersion:bundle.version,
      images:Object.fromEntries(Object.entries(previews).map(([role,name]) => [role,{...bundle.images[role],...descriptor(name)}]))};
    return result;
  }
  function publicOffer(customer,id) {
    const {record,jobs,selection:saved} = store.offer(customer,id);
    const rows = jobs.map(job => selection(id,job));
    const ready = rows.filter(row => row.status==='asset').length;
    const failed = rows.filter(row => row.stage==='failed').length;
    const workerAvailable = store.available();
    return {offerId:id,offerKey:id,requestId:record.request_id,...JSON.parse(record.request),createdAt:record.created,rows,ready,selection:saved,
      total:rows.length,failed,workerAvailable,state:ready===rows.length?'ready':!workerAvailable?'paused':failed?'needs_attention':'pending'};
  }
  function checkFile(job,name,entry) {
    const file = path.join(assetDir(job),name);
    const stat = fs.lstatSync(file,{throwIfNoEntry:false});
    if (!stat?.isFile() || stat.size!==entry.byteLength) reject(503,'asset_unverified');
    const stamp = `${stat.ino}/${stat.size}/${stat.mtimeMs}/${stat.ctimeMs}`;
    if (verified.get(file)!==stamp) {
      if (sha(fs.readFileSync(file))!==entry.sha256) reject(503,'asset_unverified');
      if (verified.size>=256) verified.delete(verified.keys().next().value);
      verified.set(file,stamp);
    }
    return file;
  }
  async function upload(req,worker,id,lease,name) {
    store.active(worker,id,lease);
    const maximum = limits.get(name), length = Number(req.headers['content-length']);
    if (req.headers['content-type']!=='application/octet-stream') reject(415,'use_binary');
    if (!Number.isSafeInteger(length) || length<1 || length>maximum) reject(413,'upload_size_invalid');
    const directory = path.join(incoming,lease);
    const destination = path.join(directory,name);
    if (uploads.has(destination)) reject(409,'upload_in_progress');
    uploads.add(destination);
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    const temp = path.join(directory,randomUUID()+'.part');
    let size = 0;
    const limit = new Transform({transform(chunk,encoding,callback) {
      size += chunk.length;
      callback(size>length ? Error('Upload exceeds declared length') : null,chunk);
    }});
    try {
      await pipeline(req,limit,fs.createWriteStream(temp,{flags:'wx',mode:0o600}));
      if (size!==length) reject(422,'upload_length_mismatch');
      store.active(worker,id,lease);
      fs.renameSync(temp,destination);
    } finally {
      uploads.delete(destination);
      fs.rmSync(temp,{force:true});
    }
  }
  function pruneUploads() {
    const cutoff = store.currentTime()-60*60*1000;
    for (const entry of fs.readdirSync(incoming,{withFileTypes:true})) {
      if (!entry.isDirectory() || !uuid.test(entry.name)) continue;
      const folder = path.join(incoming,entry.name);
      if (fs.statSync(folder,{throwIfNoEntry:false})?.mtimeMs>=cutoff ||
          [...uploads].some(file => path.dirname(file)===folder) || store.hasActiveLease(entry.name)) continue;
      fs.rmSync(folder,{force:true,recursive:true});
    }
  }
  function publish(worker,id,lease) {
    const replay = store.completed(worker,id,lease);
    if (replay) return replay;
    const staged = path.join(incoming,lease), parent = path.join(objects,id), final = path.join(parent,lease);
    if ([...uploads].some(file => path.dirname(file)===staged)) reject(409,'upload_in_progress');
    return store.finish(worker,id,lease,spec => {
      const alreadyMoved = fs.existsSync(final);
      let bundle;
      try { bundle = verify(alreadyMoved ? final : staged,spec); }
      catch { reject(422,'asset_verification_failed'); }
      if (!alreadyMoved) {
        fs.mkdirSync(parent,{recursive:true,mode:0o700});
        fs.renameSync(staged,final);
      }
      return bundle;
    });
  }

  const server = http.createServer(async (req,res) => {
    for (const [name,value] of Object.entries(baseHeaders)) res.setHeader(name,value);
    try {
      const route = req.url;
      const method = req.method;
      if (!route?.startsWith('/') || route.startsWith('//') || req.headers.host!==origin.host) reject(400,'invalid_origin');
      const parts = route.split('/');
      const viewerRequest = ['GET','HEAD'].includes(method) && packedViewer.exec(route);
      if ((method==='GET' && route==='/viewer/irge-host.js') || viewerRequest) {
        const customer = store.session(customerToken(req));
        if (!customer) reject(401,'customer_auth_required');
        if (viewerRequest) {
          const [,geometry,version] = viewerRequest;
          const job = store.db.prepare("SELECT bundle FROM jobs WHERE customer=? AND geometry=? AND state='built'").get(customer,geometry);
          if (!job || JSON.parse(job.bundle).version!==version) reject(404,'asset_not_found');
          res.setHeader('X-Frame-Options','SAMEORIGIN');
          res.setHeader('Content-Security-Policy',viewerCsp);
        }
        const name = viewerRequest?'irge.html':'irge-host.js';
        res.writeHead(200,{'Content-Type':viewerRequest?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(method==='HEAD'?undefined:companion[name]);
        return;
      }
      const customerAsset = method==='GET' && customerSite?.get(route.split('?',1)[0]);
      if (customerAsset) {
        res.setHeader('Content-Security-Policy',customerCsp);
        res.writeHead(200,{'Content-Type':customerAsset.type}).end(customerAsset.body);
        return;
      }
      if (method==='GET' && web.has(route)) {
        const [file,type] = web.get(route);
        res.setHeader('Content-Security-Policy',csp);
        res.writeHead(200,{'Content-Type':type}).end(fs.readFileSync(path.join(__dirname,file)));
        return;
      }
      if (method==='GET' && route==='/healthz') { json(res,200,{status:'ok'}); return; }
      if (parts[1]==='api' && parts[2]==='worker') {
        const worker = store.worker(bearer(req));
        if (!worker) reject(401,'worker_auth_required');
        if (route==='/api/worker/heartbeat' && method==='POST') {
          if (!isDeepStrictEqual(await requestJSON(req),hardware)) reject(422,'worker_not_compatible');
          store.heartbeat(worker);
          json(res,200,{online:true});return;
        }
        if (route==='/api/worker/lease' && method==='POST') {
          json(res,200,{assignment:store.claim(worker)});return;
        }
        const [, , , group,id,action,name] = parts, lease = req.headers['x-irge-lease'];
        if (group==='jobs' && uuid.test(id ?? '') && uuid.test(lease ?? '')) {
          if (action==='files' && method==='PUT' && parts.length===7 && limits.has(name)) {
            await upload(req,worker,id,lease,name);json(res,201,{stored:true});return;
          }
          if (parts.length===6 && method==='POST') {
            if (action==='advance') { json(res,200,store.advance(worker,id,lease,(await requestJSON(req)).stage));return; }
            if (action==='complete') { json(res,200,{assetVersion:publish(worker,id,lease).version});return; }
            if (action==='fail') {
              const {code} = await requestJSON(req);
              if (!failureCodes.includes(code)) reject(422,'invalid_failure');
              store.fail(worker,id,lease,code);json(res,200,{state:'failed'});return;
            }
          }
        }
        reject(404,'route_not_found');
      }
      if (route==='/api/pilot/invitation' && method==='POST') {
        sameOrigin(req);
        const minute = Math.floor(Date.now()/60000);
        const count = (invitationWindow.get(minute) ?? 0)+1;
        invitationWindow.clear();invitationWindow.set(minute,count);
        if (count>30) reject(429,'invitation_rate_limit');
        const token = store.redeem((await requestJSON(req)).code);
        res.setHeader('Set-Cookie',cookie(token,7*86400));
        json(res,201,{authenticated:true});return;
      }
      if (parts[1]!=='api' || parts[2]!=='pilot') reject(404,'route_not_found');
      const token = customerToken(req), customer = store.session(token);
      if (!customer) reject(401,'customer_auth_required');
      if (!['GET','HEAD'].includes(method)) sameOrigin(req);
      if (route==='/api/pilot/logout' && method==='POST') {
        store.endSession(token);res.setHeader('Set-Cookie',cookie('',0));json(res,200,{authenticated:false});return;
      }
      if (route==='/api/pilot/status' && method==='GET') { json(res,200,{workerAvailable:store.available()});return; }
      if (route==='/api/pilot/offers' && method==='GET') {
        const rows = store.db.prepare('SELECT id,request,created FROM offers WHERE customer=? ORDER BY created DESC').all(customer);
        json(res,200,rows.map(({id,request,created}) => ({id,createdAt:created,...JSON.parse(request)})));return;
      }
      if (route==='/api/pilot/offers' && method==='POST') {
        const raw = await requestJSON(req);
        let request;
        try { request = planner.normalize(raw); } catch { reject(422,'invalid_plan_request'); }
        const {id,reused} = store.createOffer(customer,request,planner.plan);
        json(res,reused?200:201,{...publicOffer(customer,id),reused});return;
      }
      const [, , , group,offerId,group2,id,action,version,name] = parts;
      if (group==='offers' && uuid.test(offerId ?? '')) {
        if (parts.length===5 && method==='GET') { json(res,200,publicOffer(customer,offerId));return; }
        if (parts.length===6 && group2==='export' && method==='GET') {
          const {selection:saved} = store.offer(customer,offerId);
          if (!saved) reject(409,'selection_unavailable');
          const exact = selection(offerId,store.offerJob(customer,offerId,saved.jobId));
          if (exact.status!=='asset' || exact.assetVersion!==saved.assetVersion) reject(409,'selection_unavailable');
          const {jobId,planId,geometryHash,assetVersion,houseSpec,asset,preview} = exact;
          json(res,200,{schema:'irge.pilot-export/1',offerId,jobId,planId,geometryHash,assetVersion,houseSpec,asset,preview});return;
        }
        if (parts.length===6 && group2==='selection' && method==='POST') {
          const {jobId,assetVersion} = await requestJSON(req);
          if (typeof jobId!=='string' || !uuid.test(jobId) ||
            typeof assetVersion!=='string' || !/^[a-f0-9]{64}$/.test(assetVersion)) reject(422,'invalid_selection');
          const exact = selection(offerId,store.offerJob(customer,offerId,jobId));
          if (exact.status!=='asset' || exact.assetVersion!==assetVersion) reject(409,'selection_unavailable');
          json(res,200,store.saveSelection(customer,offerId,jobId,assetVersion));return;
        }
        if (group2==='jobs' && uuid.test(id ?? '')) {
          if (parts.length===8 && action==='retry' && method==='POST') {
            store.retry(customer,offerId,id);json(res,200,publicOffer(customer,offerId));return;
          }
          if (parts.length===7 && method==='GET') { json(res,200,selection(offerId,store.offerJob(customer,offerId,id)));return; }
          if (parts.length===10 && ['GET','HEAD'].includes(method) && action==='assets' && Object.hasOwn(types,name)) {
            const job = store.offerJob(customer,offerId,id), bundle = readyBundle(job);
            if (!bundle || version!==bundle.version || !Object.hasOwn(bundle.files,name)) reject(404,'asset_not_found');
            const entry = bundle.files[name];
            privateFile(res,req,checkFile(job,name,entry),entry,types[name]);return;
          }
        }
      }
      reject(404,'route_not_found');
    } catch (error) {
      if (error.status===undefined) console.error('Pilot request failed',error.code ?? error.name);
      if (!res.headersSent && !res.destroyed) json(res,error.status ?? 503,{error:error.status?error.message:'service_unavailable'});
      else if (!res.writableEnded) res.destroy();
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 40;
  const collector=setInterval(() => {
    try { pruneUploads(); } catch (error) { console.error('Pilot upload cleanup failed',error.code ?? error.name); }
  },300000).unref();
  server.on('close',() => { clearInterval(collector);store.close(); });
  return server;
}

if (require.main===module) {
  const {IRGE_PILOT_BASELINE:root,IRGE_PILOT_DATA:data,IRGE_PILOT_ORIGIN:publicOrigin,IRGE_PILOT_BASELINE_MANIFEST:manifestDigest,
    IRGE_PILOT_VIEWER:viewerRoot}=process.env;
  if (!root || !data || !publicOrigin || !manifestDigest || !viewerRoot) throw Error('Set the pilot runtime variables. See README.');
  const customerSite = customerWeb(path.resolve(__dirname,'../..'),root);
  const server = createPilot({root,data,publicOrigin,manifestDigest,viewerRoot,customerSite});
  const host = process.env.IRGE_PILOT_BIND || '127.0.0.1';
  if (host!=='127.0.0.1' && !(publicOrigin.startsWith('https://') && process.env.IRGE_PILOT_TRUST_TLS_PROXY==='1')) throw Error('Explicit HTTPS proxy configuration required');
  const port = Number(process.env.PORT || new URL(publicOrigin).port || 18796);
  server.listen(port,host,() => console.log('IRGE invite-only pilot listening on '+host+':'+port));
}
module.exports = { createPilot };
