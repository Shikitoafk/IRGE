'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn, spawnSync} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: delay} = require('node:timers/promises');
const {gunzipSync} = require('node:zlib');
const P = require('../../research/pilot6/protocol.cjs');

const p6Hash = '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4';
const p5Hash = '4de1eb471efeaf38b8406d9381edac2cf0ff65e5bb1b9d8ed8d9bc7a091e19df';
const makeRequest = () => ({brief:{area:72, bed:2, bath:1, utility:true},
  options:{width:20,depth:20},requestId:'pilot6-configuration-verification-72'});
const off = {HOST:'127.0.0.1',PORT:'0',IRGE_FACTORY_DIR:'',IRGE_PREVIEW_DIR:'',
  IRGE_AUTO_GENERATE_OFFERS:'1',RAILWAY_ENVIRONMENT_ID:''};

async function run(release, state, model, test, extra={}) {
  const child = spawn(process.execPath, ['server.cjs'], {cwd:release,windowsHide:true,
    env:{...process.env,...off,IRGE_DATA_DIR:state,IRGE_LEARNED:model?'1':'0',IRGE_LEARNED_MODEL:model??'pilot6',...extra}});
  const exit = once(child, 'exit');
  let message = '';
  for (const feed of [child.stdout,child.stderr]) feed.on('data', chunk => {message += chunk;});
  try {
    for(let i=0;i<150&&child.exitCode===null&&!message.match(/127\.0\.0\.1:\d+/);i++)await delay(100);
    const address = message.match(/127\.0\.0\.1:\d+/)?.[0];
    assert(address,message);
    const origin='http://'+address;
    return await test(origin,async (endpoint,data)=>{
      const res=await fetch(origin+endpoint,{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
      assert.equal(res.status,200);
      return res.json();
    });
  } finally {
    child.kill();
    await exit;
  }
}

async function browserOffer(origin,release,out) {
  const {chromium}=require(process.env.IRGE_PLAYWRIGHT||
    path.join(release,'viewer/source/node_modules/playwright-core'));
  const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const page=await browser.newPage({viewport:{width:1350,height:900},reducedMotion:'reduce'});
    const errors=[],modelTraffic=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>{if(new URL(req.url()).pathname.startsWith('/api/house-assets/'))modelTraffic.push(req.url());});
    await page.goto(origin);
    await page.locator('#describeOpen').click();
    await page.locator('#houseDescription').fill('Нас трое, 72 м², 2 спальни, 1 санузел, нужна котельная.');
    await page.locator('#describeForm button[type=submit]').click();
    await page.locator('#intakeRate').fill('300000');
    await page.locator('#intakeLimits summary').click();
    await page.locator('#intakeWidth').fill('20');
    await page.locator('#intakeDepth').fill('20');
    await page.screenshot({path:path.join(out,'questionnaire.png'),animations:'disabled'});
    const [response]=await Promise.all([
      page.waitForResponse(value=>new URL(value.url()).pathname==='/api/plans/match',{timeout:12000}),
      page.locator('#projectIntake button[type=submit]').click(),
    ]);
    assert.equal(response.status(),200);
    const request=response.request().postDataJSON(),offer=await response.json();
    assert.equal(request.brief.area,72);
    assert.equal(request.brief.bed,2);
    assert.equal(request.brief.bath,1);
    assert.equal(request.brief.utility,true);
    assert.equal(offer.initialCount,0);
    assert.equal(offer.rows.length,5);
    assert(offer.rows.every(row=>row.generation?.checkpointSha256===p6Hash&&row.generation.rehearsal===false),
      'Actual questionnaire origins: '+JSON.stringify(offer.rows.map(row=>row.generation)));
    const browse=page.locator('#offerBrowse');
    await page.locator('#offerProgressBar').waitFor({timeout:10000});
    if(!await page.locator('#offerGallery').isVisible()&&await browse.isVisible())await browse.click();
    await page.locator('.offer-origin').filter({hasText:'План от обученной модели'}).last().waitFor({timeout:10000});
    assert.equal(await page.locator('.offer-origin').filter({hasText:'План от обученной модели'}).count(),5);
    assert.equal(await page.locator('.offer-plan').count(),5);
    await page.screenshot({path:path.join(out,'five-learned-plans.png'),animations:'disabled',fullPage:true});
    assert.deepEqual(errors,[]);
    assert.deepEqual(modelTraffic,[]);
    return {request,offer,modelRequestsBeforeSelection:0};
  } finally {
    await browser.close();
  }
}

async function verify(input,data,outPath) {
  const release=path.resolve(input),out=path.resolve(outPath),state=path.join(out,'state');
  await fs.mkdir(out,{recursive:false});
  const R=P.runtime(release);
  const {likeGeometry}=require(path.join(R.root,'learned/dedupe.cjs'));
  const worker=require(path.join(R.root,'learned/pilot6.cjs'));
  const known=P.geometryIndex(R.Data);
  for(const p of JSON.parse(gunzipSync(await fs.readFile(path.join(data,'geometry.json.gz'))))) known.add(p);
  for(const {plan} of Object.values(R.Data.build().rows).flat())known.add(plan);
  for(const example of require('../../research/pilot5/results/examples.json')) {
    if(example.pilot5)known.add(example.pilot5.p);
  }
  const forbidden=path.join(out,'forbidden');
  for(const config of [{HOST:'0.0.0.0'},{RAILWAY_ENVIRONMENT_ID:'test'},{IRGE_LEARNED_MODEL:'unexpected'}]) {
    const denied=spawnSync(process.execPath,['server.cjs'],{cwd:release,encoding:'utf8',windowsHide:true,timeout:6000,
      env:{...process.env,...off,IRGE_LEARNED:'1',IRGE_LEARNED_MODEL:'pilot6',IRGE_DATA_DIR:forbidden,...config}});
    assert.equal(denied.status,1,denied.stderr);
    assert.match(denied.stderr,/requires a local loopback|IRGE_LEARNED_MODEL must be/);
    await assert.rejects(fs.access(forbidden),{code:'ENOENT'});
  }
  let saved;
  const pilot6=await run(release,state,'pilot6',async(origin,post)=>{
    saved=await browserOffer(origin,release,out);
    const {request,offer}=saved;
    const houses=[];
    const intent=R.Match.normalize(request.brief,request.options);
    const specs=offer.rows.map(row=>R.House.validate(R.House.fromPlan(row.plan)));
    assert.equal(new Set(specs.map(spec=>spec.hash)).size,5);
    assert.equal(offer.houseJobs.length,5);
    const seed=offer.rows[0].generation.seed;
    const normal={brief:{...intent.brief,width:intent.maxWidth,depth:intent.maxDepth,allowRotation:intent.allowRotation},seed};
    const replay=worker.infer(normal);
    for(const [i,row] of offer.rows.entries()){
      const spec=specs[i];
      assert(R.Match.exactRequirements(spec.p,intent,0));
      assert(R.Decoder.checked({spec}).clear);
      assert(!known.has(spec.p),'Repeats a reference plan');
      assert(!specs.slice(0,i).some(previous=>likeGeometry(previous.p,spec.p)));
      assert.equal(offer.houseJobs[i].geometryHash,spec.hash);
      assert.equal(offer.houseJobs[i].planId,row.id);
      const result=await post('/api/houses/resolve',{offerKey:offer.key,planId:row.id});
      assert.equal(result.geometryHash,spec.hash);
      assert.deepEqual(result.houseSpec,spec);
      assert.deepEqual(result.generation,row.generation);
      assert(replay.candidates.some(c=>c.houseSpec.hash===spec.hash&&c.generation.trial===row.generation.trial));
      if(result.status!=='asset')assert.equal(result.status,'generation_unavailable');
      const folder=path.join(out,'house-'+(i+1));
      await fs.mkdir(folder);
      await fs.writeFile(path.join(folder,'house-spec.json'),JSON.stringify(spec,null,2)+'\n');
      await fs.writeFile(path.join(folder,'generation.json'),JSON.stringify(row.generation,null,2)+'\n');
      houses.push({geometryHash:spec.hash,generation:row.generation,status:result.status});
    }
    const catalog=await post('/api/plans/match',{brief:{area:118,bed:3,bath:2,utility:false},requestId:'pilot6-catalogue'});
    assert.equal(catalog.initialCount,3);
    assert.deepEqual(catalog.rows.map(row=>row.source),['initial','initial','initial','new','new']);
    assert(catalog.rows.slice(0,3).every(row=>!row.generation));
    assert(catalog.rows.slice(3).every(row=>row.generation?.checkpointSha256===p6Hash));
    const impossible=await post('/api/plans/match',{...makeRequest(),requestId:'p6-impossible',options:{width:3,depth:3}});
    assert.equal(impossible.rows.length,0);
    return {request,normal,houses,catalogue:{initial:catalog.initialCount,generated:2},modelRequestsBeforeSelection:0};
  });
  const rollback=await run(release,state,'pilot5',async(_,post)=>{
    const offer=await post('/api/plans/match',saved.request);
    assert.equal(offer.reused,false);
    assert.equal(offer.rows.length,5);
    assert(offer.rows.some(row=>row.generation?.checkpointSha256===p5Hash));
    assert(offer.rows.every(row=>row.generation?.checkpointSha256!==p6Hash));
    return {learned:offer.rows.filter(row=>row.generation?.checkpointSha256===p5Hash).length,planHashes:offer.rows.map(row=>R.House.fromPlan(row.plan).hash)};
  });
  await run(release,state,null,async(_,post)=>{
    const offer=await post('/api/plans/match',saved.request);
    assert.equal(offer.reused,false);
    assert(offer.rows.every(row=>!row.generation));
  });
  await run(release,state,'pilot6',async(_,post)=>{
    const replay=await post('/api/plans/match',saved.request);
    assert.equal(replay.reused,true);
    assert.equal(replay.key,saved.offer.key);
    assert.deepEqual(replay.rows,saved.offer.rows);
  });
  const queueRoot=path.join(out,'test-queue');
  const {openQueue}=require(path.join(R.root,'factory-queue.cjs'));
  const queue=openQueue(queueRoot);
  try{
    queue.heartbeat('verification-only');
    await run(release,state,'pilot6',async(_,post)=>{
      const replay=await post('/api/plans/match',saved.request);
      assert.equal(replay.houseJobs.length,5);
      for(const [i,item] of replay.houseJobs.entries()){
        assert.equal(item.status,'generation_queued');
        assert.equal(item.geometryHash,pilot6.houses[i].geometryHash);
        assert.equal(item.job.geometryHash,item.geometryHash);
        const result=await post('/api/houses/resolve',{offerKey:replay.key,planId:item.planId});
        assert.equal(result.job.id,item.job.id);
        assert.equal(result.houseSpec.hash,item.geometryHash);
        assert.equal(result.generation.checkpointSha256,p6Hash);
      }
    },{IRGE_FACTORY_DIR:queueRoot});
    const claims=Array.from({length:5},()=>queue.claim('verification-only'));
    assert.deepEqual(claims.map(record=>JSON.parse(record.spec).hash).sort(),
      pilot6.houses.map(row=>row.geometryHash).sort());
  }finally{
    queue.close();
  }
  const {resolve}=require(path.join(R.root,'unique-offer.js'));
  const {createAdapter}=require(path.join(R.root,'learned/adapter.cjs'));
  const failed=createAdapter({filename:path.join(out,'absent-model.cjs'),expectedCheckpointSha256:p6Hash});
  const fallbackOptions=()=>({...makeRequest().options,requestId:'pilot6-worker-failure',learned:failed,
    offers:{get:()=>null,history:()=>[],put:()=>{}}});
  const a=resolve(makeRequest().brief,fallbackOptions());
  const b=resolve(makeRequest().brief,fallbackOptions());
  assert.equal(a.rows.length,5);
  assert.deepEqual(a.rows,b.rows);
  assert(a.rows.every(row=>row.generation?.kind==='procedural'));
  const stalledFile=path.join(out,'stalled-model.cjs');
  await fs.writeFile(stalledFile,'setTimeout(() => {}, 12000);\n');
  const stalled=createAdapter({filename:stalledFile,expectedCheckpointSha256:p6Hash,timeoutMs:700});
  const stalledOffer=resolve(makeRequest().brief,{...fallbackOptions(),learned:stalled});
  assert.deepEqual(stalledOffer.rows,a.rows);
  const scratchRelease=path.join(out,'invalid-checkpoint-package');
  await fs.cp(release,scratchRelease,{recursive:true});
  const tampered=path.join(scratchRelease,'release/backend/research/pilot6/gru-quality.json');
  await fs.appendFile(tampered,' ');
  const corruptRequest={...makeRequest(),requestId:'pilot6-corrupt-checkpoint'};
  const corruption=spawnSync(process.execPath,[path.join(scratchRelease,'release/backend/learned/pilot6.cjs')],{
    input:JSON.stringify(pilot6.normal),encoding:'utf8',windowsHide:true,timeout:6000,
  });
  assert.equal(corruption.status,1);
  assert.match(corruption.stderr,/Expected the accepted Pilot 6 GRU/);
  const invalid=await run(scratchRelease,path.join(out,'invalid-offers'),'pilot6',
    (_,post)=>post('/api/plans/match',corruptRequest));
  assert.equal(invalid.rows.length,5);
  assert(invalid.rows.every(row=>row.generation?.kind==='procedural'));
  assert.equal((await fs.readFile(path.join(R.root,'research/pilot6/gru-quality.json'))).length+1,
    (await fs.readFile(tampered)).length);
  P.write(path.join(out,'product.json'),{pilot6,rollback,proceduralDefault:true,hostedGuard:true,
    modelNamespaces:true,replayAfterRestart:true,exactFactoryJobs:5,deterministicFailureFallback:a.rows.length,
    invalidCheckpointFallback:invalid.rows.length,timedOutWorkerFallback:stalledOffer.rows.length});
  console.log('Verified five novel exact Pilot 6 houses, Pilot 5 rollback, restart replay and deterministic fallback');
}

if(require.main===module){
  const [release,data,out]=process.argv.slice(2);
  assert(release&&data&&out,'Usage: verify-product.cjs <package> <Pilot 6 generated dataset> <fresh evidence directory>');
  verify(release,data,out).catch(error=>{console.error(error);process.exitCode=1;});
}

module.exports={run};
