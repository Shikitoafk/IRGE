'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {spawn,spawnSync}=require('node:child_process');
const {once}=require('node:events');
const path=require('node:path');
const {setTimeout:sleep}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const demoDescription='Нас четверо, 163,63 м², 4 спальни, 2 санузла, без котельной. 13,64 × 12,74 м, поворот разрешён.';

async function verifyNarrowDemo(browser,url,hash,output){
 const page=await browser.newPage({viewport:{width:320,height:740},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const assets=[],errors=[];
 let cancelPhase=true;
 let release;
 const delay=new Promise(resolve=>{release=resolve;});
 page.on('pageerror',error=>errors.push(error.message));
 const pattern='**/api/house-assets/'+hash+'/*';
 await page.route(pattern,async route=>{
  if(cancelPhase){
   await delay;
   await route.abort().catch(()=>{});
   return;
  }
  assets.push({url:new URL(route.request().url()),profile:route.request().headers()['x-irge-assets']});
  await route.continue();
 });
 try{
  await page.goto(url);
  await page.locator('#writtenBrief').tap();
  await page.locator('#houseDescription').fill(demoDescription);
  await page.locator('#describeForm button[type=submit]').tap();
  const [match]=await Promise.all([
   page.waitForResponse(response=>response.url().endsWith('/api/plans/match')),
   page.locator('#projectIntake button[type=submit]').tap(),
  ]);
  const offer=await match.json();
  const index=offer.rows.findIndex(row=>row.generation?.geometryHash===hash);
  assert(index>=0);
  await page.locator(`#variants [data-v="${index}"]`).tap();
  const explore=page.locator('#workspaceExplore');
  await Promise.all([page.waitForRequest(pattern),explore.tap()]);
  await page.locator('#sceneLoading').waitFor();
  assert.equal(await page.locator('#view').evaluate(el=>getComputedStyle(el).visibility),'hidden');
  assert.equal(await page.locator('.loading-walls').evaluate(el=>getComputedStyle(el).animationName),'none');
  assert.equal(await page.locator('#assetQuality').isVisible(),false);
  await page.screenshot({path:path.join(output,'mobile-learned-loading.jpg'),type:'jpeg'});
  await page.locator('#closeScene').tap();
  await page.locator('#sceneLoading').waitFor({state:'hidden'});
  assert.equal(await page.locator('#liveHouse').count(),0);
  cancelPhase=false;
  release();
  await explore.tap();
  await page.locator('#liveHouse[data-visible=true]').waitFor({timeout:35000});
  const frame=page.frames().find(f=>new URL(f.url()).pathname==='/viewer/irge.html');
  assert(frame);
  assert.equal(await frame.evaluate(()=>window.__irgeView().source),hash);
  await page.locator('#toWalk').tap();
  await frame.waitForFunction(()=>window.__irgeView().mode==='walk');
  await frame.locator('#rooms-picker summary').tap();
  await frame.getByRole('button',{name:'Гостиная',exact:true}).tap();
  const living=offer.rows[index].plan.rooms.findIndex(room=>room.t==='living');
  await frame.waitForFunction(i=>window.__irgeView().room===i,living,{timeout:30000});
  assert.deepEqual(assets.map(asset=>path.basename(asset.url.pathname)).sort(),['baked.glb','illumination.png','roof.glb']);
  assert(assets.every(asset=>asset.url.origin===url&&asset.profile===undefined));
  assert.deepEqual(errors,[]);
  await page.screenshot({path:path.join(output,'mobile-learned-living.jpg'),type:'jpeg'});
  return {viewportWidth:320,reducedMotion:true,technicalCanvasHidden:true,cancelAndReopen:true,
   source:hash,assetRequests:assets.length,touchRoomSelection:true,errors:errors.length};
 } finally {release();await page.close();}
}

async function main(releaseArg,playwrightArg,chrome,evidenceArg){
 const release=path.resolve(releaseArg);
 const output=path.resolve(evidenceArg);
 await fs.mkdir(output,{recursive:true});
 const backend=path.join(release,'release/backend');
 const {infer,demoBrief,demoHash,demoSeed}=require(path.join(backend,'learned/inference.cjs'));
 const Match=require(path.join(backend,'match-cache.js'));
 const House=require(path.join(backend,'house-spec.cjs'));
 const {fixtureMetrics}=require(path.join(backend,'research/generative/evaluation.cjs'));
 const {likeGeometry}=require(path.join(backend,'learned/dedupe.cjs'));
 const {chromium}=require(path.resolve(playwrightArg));
 const evidence={};
 const refusedData=path.join(output,'refused-startup');
 const refusedEnv={...process.env,PORT:'0',IRGE_DATA_DIR:refusedData,IRGE_LEARNED:'1'};
 for(const env of [{HOST:'0.0.0.0'},{HOST:'127.0.0.1',RAILWAY_ENVIRONMENT_ID:'acceptance-test'}]){
  const run=spawnSync(process.execPath,['server.cjs'],{
   cwd:release,env:{...refusedEnv,...env},encoding:'utf8',windowsHide:true,timeout:5000,
  });
  assert.equal(run.status,1);
  assert.match(run.stderr,/competition preview requires a local loopback server/);
 }
 await assert.rejects(fs.access(refusedData),{code:'ENOENT'});
 evidence.startupGuard={nonLoopbackRejected:true,railwayRejected:true};
 const request=(b,requestId)=>({brief:{area:b.area,bed:b.bed,bath:b.bath,utility:b.utility},
  options:{width:b.width,depth:b.depth,allowRotation:b.allowRotation},requestId});
 const cases=[
  [147.37,10.4,14.97,false],[150,10.72,14.79,false],[152.63,14.63,11.04,true],[155.26,11.36,14.47,false],[157.89],
 ].map(([area,width,depth,allowRotation])=>({area,width,depth,allowRotation,bed:3,bath:3,utility:true}));

 async function withServer(enabled,dbPath,fn){
  await fs.mkdir(dbPath,{recursive:true});
  const child=spawn(process.execPath,[path.join(release,'server.cjs')],{
   cwd:release,env:{...process.env,HOST:'127.0.0.1',PORT:'0',IRGE_DATA_DIR:dbPath,
    IRGE_LEARNED:enabled?'1':'0',IRGE_LEARNED_REHEARSAL:enabled?'1':'0'},windowsHide:true,
  });
  let log='';
  const exit=once(child,'exit');
  child.stdout.on('data',chunk=>log+=chunk);
  child.stderr.on('data',chunk=>log+=chunk);
  try {
   for(let i=0;i<300&&!/127\.0\.0\.1:\d+/.test(log)&&child.exitCode===null;i++)await sleep(100);
   const endpoint=log.match(/127\.0\.0\.1:\d+/)?.[0];
   assert(endpoint,log);
   const url='http://'+endpoint;
   async function post(route,data,extra={}){
    const response=await fetch(url+route,{method:'POST',headers:{'content-type':'application/json',...extra},body:JSON.stringify(data)});
    assert.equal(response.status,200,await response.clone().text());
    return response.json();
   }
   return await fn(url,post);
  } finally{
   child.kill();
   await exit;
  }
 }
 const check=(offer,expected)=>{
  assert(offer.rows.length<=5);
  assert(offer.rows.filter(row=>row.source==='initial').length<=3);
  const intent=Match.normalize(expected,{width:expected.width,depth:expected.depth,allowRotation:expected.allowRotation});
  for(const row of offer.rows){
   assert(Match.exactRequirements(row.plan,intent,row.source==='initial'?intent.tolerance:0));
   const spec=House.validate(House.fromPlan(row.plan));
   if(row.generation){
    const f=fixtureMetrics(spec);
    assert(!f.fixtureCollisions&&!f.doorConflicts.length);
    assert.equal(row.generation.geometryHash,spec.hash);
   }
  }
 };
 const ordinary={area:118,bed:3,bath:2,utility:false};
 const disabled=await fs.mkdtemp(path.join(output,'default-'));
 await withServer(false,disabled,async(url,post)=>{
  const health=await (await fetch(url+'/healthz')).json();
  assert.deepEqual(health,{status:'ok',backend:'87304cc',references:3,pbr:3,generation:'offline'});
  const offer=await post('/api/plans/match',request(ordinary,'pilot-default-regression'));
  assert.equal(offer.rows.length,5);
  assert(offer.rows.every(row=>!row.generation));
  check(offer,ordinary);
  evidence.default={catalog:offer.initialCount,procedural:offer.newCount};
 });
 const db=await fs.mkdtemp(path.join(output,'rehearsal-'));
 let saved;
 await withServer(true,db,async(url,post)=>{
  const health=await (await fetch(url+'/healthz')).json();
  assert(health.learnedPlanning&&health.learnedRehearsal);
  assert.equal(health.pbr,3);
  assert.equal(health.references,3);
  const catalogueOffer=await post('/api/plans/match',request(ordinary,'pilot-opt-in-catalogue'));
  check(catalogueOffer,ordinary);
  assert(catalogueOffer.rows.some(row=>row.source==='initial'));
  const smaller={area:92,bed:2,bath:1,utility:false};
  const daemon=await post('/api/plans/match',request(smaller,'pilot-ordinary-optional'));
  check(daemon,smaller);
  assert(daemon.rows.some(row=>row.generation&&!row.generation.rehearsal));
  assert(daemon.rows.every((r,i)=>!daemon.rows.slice(0,i).some(x=>likeGeometry(x.plan,r.plan))));
  const fallback=[];
  for(const [i,b] of cases.entries()){
   const offer=await post('/api/plans/match',request(b,'pilot-fallback-'+i));
   check(offer,b);
   assert(offer.rows.length&&offer.rows.every(x=>!x.generation));
   fallback.push({area:b.area,plans:offer.rows.length,learned:0});
  }
  const impossible={...demoBrief,width:3,depth:3};
  const blank=await post('/api/plans/match',request(impossible,'pilot-impossible-lot'));
  assert.equal(blank.origin,'unavailable');
  assert.equal(blank.rows.length,0);
  evidence.optional={catalogueCheck:catalogueOffer.initialCount,catalog:daemon.initialCount,learned:daemon.rows.filter(r=>r.generation).length,plans:daemon.rows.length};
  evidence.fallback=fallback;

  const browser=await chromium.launch({executablePath:chrome,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
   const page=await browser.newPage({viewport:{width:1280,height:900}});
   const errors=[],outside=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))outside.push(r.url());});
   const on=(route)=>page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='POST',{timeout:35000});
   await page.goto(url);
   await page.locator('#writtenBrief').click();
   await page.locator('#houseDescription').fill(demoDescription);
   await page.locator('#describeForm button[type=submit]').click();
   const [matched,first]=await Promise.all([on('/api/plans/match'),on('/api/houses/resolve'),
    page.locator('#projectIntake button[type=submit]').click()]).catch(async error=>{
     await page.screenshot({path:path.join(output,'intake-debug.png')});
     throw new Error((await page.locator('#intakeError, #describeError, #chatProgress').allTextContents()).join(' | '),{cause:error});
    });
   assert.deepEqual(matched.request().postDataJSON().brief,{area:163.63,bed:4,bath:2,utility:false});
   saved=await matched.json();
   check(saved,demoBrief);
   const index=saved.rows.findIndex(row=>row.generation?.geometryHash===demoHash);
   assert(index>=0,'The exact learned house must appear in the real product offer');
   assert(saved.rows.every((r,i)=>!saved.rows.slice(0,i).some(x=>likeGeometry(x.plan,r.plan))));
   let answer=first;
   if(index!==0)[answer]=await Promise.all([on('/api/houses/resolve'),page.locator(`#variants [data-v="${index}"]`).click()]);
   const resolved=await answer.json();
   const spec=House.validate(resolved.houseSpec);
   assert.equal(resolved.status,'asset');
   assert.equal(spec.hash,demoHash);
   assert.equal(resolved.geometryHash,demoHash);
   assert.deepEqual(spec.p,saved.rows[index].plan);
   assert.deepEqual(resolved.generation,saved.rows[index].generation);
   const badge=await page.locator(`#variants [data-v="${index}"] .variant-source`).textContent();
   assert.equal(badge,'План от обученной модели');
   const expected=infer({brief:demoBrief,seed:demoSeed,exactDemo:true}).candidates[0];
   assert.deepEqual(spec,expected.houseSpec);
   const planUrls=[];
   for(const item of [resolved.asset.model,resolved.asset.roof,resolved.asset.illumination]){
    const response=await fetch(url+item.url);
    assert(response.ok);
    const data=Buffer.from(await response.arrayBuffer());
    assert.equal(data.length,item.byteLength);
    assert.equal(createHash('sha256').update(data).digest('hex'),item.sha256);
    planUrls.push(item.url);
   }
   const backup=await post('/api/houses/resolve',{offerKey:saved.key,planId:resolved.planId},{'X-IRGE-Assets':'reference'});
   assert.deepEqual(backup.asset,resolved.asset);
   const open=await page.locator('#resultViewer').evaluate(el=>el.matches(':modal'))?'#to3d':'#workspaceExplore';
   await page.locator(open).click();
   await page.locator('#liveHouse[data-visible=true]').waitFor({timeout:35000});
   const frame=page.frames().find(f=>new URL(f.url()).pathname==='/viewer/irge.html');
   assert(frame);
   const state=()=>frame.evaluate(()=>window.__irgeView());
   assert.equal((await state()).source,demoHash);
   await page.locator('#toWalk').click();
   await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,{timeout:12000});
   await frame.locator('#reset').click();
   const screen=frame.locator('#screen');
   await screen.focus();
   const start=(await state()).position;
   await page.keyboard.down('KeyW');
   try{await frame.waitForFunction(p=>Math.hypot(window.__irgeView().position[0]-p[0],window.__irgeView().position[1]-p[1])>.17,start,{timeout:9000});}
   finally{await page.keyboard.up('KeyW');}
   await frame.locator('#reset').click();
   await frame.locator('#go').click();
   const living=spec.p.rooms.findIndex(r=>r.t==='living');
   await frame.waitForFunction(i=>window.__irgeView().room===i,living,{timeout:30000});
   await screen.screenshot({path:path.join(output,'product-living.jpg'),type:'jpeg'});
   await page.locator('#to3d').click();
   await frame.waitForFunction(()=>window.__irgeView().mode==='aerial'&&window.__irgeView().roofVisible);
   await page.locator('#toDollhouse').click();
   await frame.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible);
   await screen.screenshot({path:path.join(output,'product-cutaway.jpg'),type:'jpeg'});
   await page.locator('#to2d').click();
   await frame.waitForFunction(()=>window.__irgeView().mode==='plan');
   assert.deepEqual(errors,[]);
   assert.deepEqual(outside,[]);
   evidence.demo={hash:demoHash,offerRows:saved.rows.length,catalog:saved.initialCount,learned:saved.rows.filter(r=>r.generation).length,
    badge,source:resolved.generation,assetDigests:planUrls.length,realProduct:true,wasd:true,guidedLiving:true,
    roofAndPlan:true,browser:browser.version(),errors:errors.length,externalRequests:outside.length};
   await page.close();
   evidence.mobile=await verifyNarrowDemo(browser,url,demoHash,output);
  } finally {await browser.close();}
 });
 await withServer(true,db,async(url,post)=>{
  const replay=await post('/api/plans/match',request(demoBrief,'different-client-request'));
  assert(replay.reused);
  assert.equal(replay.key,saved.key);
  assert.deepEqual(replay.rows,saved.rows);
  evidence.replayAfterRestart=true;
 });
 await fs.writeFile(path.join(output,'acceptance.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence,null,2));
}

main(...process.argv.slice(2)).catch(err=>{console.error(err);process.exitCode=1;});
