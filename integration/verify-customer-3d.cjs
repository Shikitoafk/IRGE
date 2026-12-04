'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium,webkit}=require(process.env.IRGE_PLAYWRIGHT||'../viewer/source/node_modules/playwright-core');
const {canonical}=require('../panorama-plan.js');
const {manifest:{geometryHash:demoHash}}=require('./graphics-manifests.json').find(item=>item.area===118);

const [origin='http://127.0.0.1:19062',output='dist/customer-3d-evidence']=process.argv.slice(2);
const real=process.argv.includes('--real');
const offlineWorker=process.argv.includes('--offline-worker');
const checkOfferStatus=process.argv.includes('--offer-status');
const mobileWebKit=process.argv.includes('--webkit');
const timeout={timeout:60000};
const generationTimeout=Number(process.env.IRGE_TEST_GENERATION_TIMEOUT_MS||180000);
const jobId='dd875a41-f41c-4cf1-9ada-2e803efd1c12';
const state=(page,value)=>page.locator(`#resultViewer[data-asset-state="${value}"]`);
const assetRequest=request=>new URL(request.url()).pathname.startsWith('/api/house-assets/');
const routeResponse=(page,pathname)=>page.waitForResponse(r=>new URL(r.url()).pathname===pathname,timeout);
const capture=(page,name)=>page.screenshot({path:path.join(output,name+'.png')});

async function match(page,brief){
  await page.goto(origin);
  await page.locator('#writtenBrief').click();
  await page.locator('#houseDescription').fill(brief);
  await page.locator('#describeForm button[type=submit]').click();
  const [matched,resolved]=await Promise.all([routeResponse(page,'/api/plans/match'),routeResponse(page,'/api/houses/resolve'),
    page.locator('#projectIntake button[type=submit]').click()]);
  assert.equal(matched.status(),200);
  const offer=await matched.json();
  assert(offer.rows.length>0);
  assert.deepEqual(resolved.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[0].id});
  return {offer,first:await resolved.json()};
}

async function assertWaiting(page,message,phase){
  await page.waitForFunction(([text,stage])=>{
    const loader=document.querySelector('#sceneLoading');
    return !loader.hidden&&loader.dataset.phase===stage&&document.querySelector('#sceneLoadingMessage').textContent===text;
  },[message,phase],timeout);
  assert.equal(await page.locator('#sceneProgress').getAttribute('value'),null);
  assert.equal(await page.locator('#liveHouse').count(),0);
  assert.equal(await page.locator('#view').isVisible(),false);
}

async function viewer(page,hash){
  await page.locator('#liveHouse[data-visible=true]').waitFor({timeout:generationTimeout});
  const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
  assert(frame);
  const scene=await frame.evaluate(()=>window.__irgeView());
  assert(scene.ready);
  assert.equal(scene.source,hash);
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),hash);
  return frame;
}

async function simulated(page,label){
  let stage='queued',trackHash=demoHash,ready=false,retries=0,polls=0;
  const job=(status)=>({id:jobId,geometryHash:trackHash,status,stage:status==='running'?stage:status,attempt:1,
    workerOnline:true,canRetry:status==='failed',pollAfterMs:1000});
  await page.route('**/api/houses/resolve',async route=>{
    const response=await route.fetch();
    const exact=await response.json();
    if(exact.geometryHash!==demoHash||route.request().headers()['x-irge-assets']==='reference')return route.fulfill({response});
    if(ready)return route.fulfill({response,json:{...exact,assetProfile:'pbr'}});
    const {asset,...selection}=exact;
    await route.fulfill({response,json:{...selection,status:'generation_queued',job:job('queued')}});
  });
  await page.route('**/api/house-jobs/**',async route=>{
    if(route.request().method()==='POST'){
      assert(route.request().url().endsWith('/'+jobId+'/retry'));
      retries++;stage='queued';
    }else polls++;
    const status=['queued','failed','ready'].includes(stage)?stage:'running';
    if(status==='ready')ready=true;
    await route.fulfill({json:{job:job(status)}});
  });
  const requests=[];
  page.on('request',request=>{if(assetRequest(request))requests.push(request);});
  const {offer,first}=await match(page,'Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.');
  const index=offer.rows.findIndex(row=>row.id==='house-'+demoHash);
  assert(index>=0);
  if(index!==0){
    const [resolved]=await Promise.all([routeResponse(page,'/api/houses/resolve'),page.locator(`#variants [data-v="${index}"]`).click()]);
    assert.equal((await resolved.json()).job.id,jobId);
  }else assert.equal(first.job.id,jobId);
  await page.locator('#workspaceExplore').click();
  await assertWaiting(page,'Ваш дом в очереди на подготовку','queued');
  await capture(page,label+'-queued');
  stage='furnishing';
  await assertWaiting(page,'Расставляем мебель','running');
  await capture(page,label+'-furnishing');
  await page.locator('#to2d').click();
  await page.locator('#plan').waitFor(timeout);
  const paused=polls;
  await page.waitForTimeout(1250);
  assert.equal(polls,paused,'2D pauses browser polling');
  await page.locator('#to3d').click();
  await assertWaiting(page,'Расставляем мебель','running');
  // A status for a different plan must never advance the active job or open its model.
  trackHash='a'.repeat(64);stage='ready';
  await state(page,'generation-error').waitFor(timeout);
  assert.equal(await page.locator('#liveHouse').count(),0);
  assert.equal(requests.length,0);
  ready=false;trackHash=demoHash;stage='failed';
  await page.locator('#assetRetry').click();
  await state(page,'generation-failed').waitFor(timeout);
  assert.equal(await page.locator('#view').isVisible(),false);
  await capture(page,label+'-failed');
  await page.getByRole('button',{name:'Повторить генерацию'}).click();
  await assertWaiting(page,'Ваш дом в очереди на подготовку','queued');
  assert.equal(retries,1);
  stage='ready';
  const frame=await viewer(page,demoHash);
  assert.equal(await page.locator('#assetQuality').isVisible(),false,'Generated bundle has one profile');
  assert(requests.length>=3);
  assert(requests.every(req=>new URL(req.url()).pathname.includes(demoHash)&&req.headers()['x-irge-assets']!=='reference'));
  await page.locator('#toWalk').click();
  await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,timeout);
  await capture(page,label+'-verified-walk');
  await page.locator('#closeScene').click();
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),demoHash);
  console.log(`${label}: queue, furnishing, 2D pause, mismatched status, failure, retry, verified exact viewer and return to plan`);
}

async function realGeneration(page,label){
  const brief=process.env.IRGE_TEST_BRIEF||'Нас четверо, 163 м², 4 спальни, 2 санузла, без котельной.';
  const generated=[];
  page.on('response',response=>{
    const endpoint=new URL(response.url()).pathname;
    if(endpoint.startsWith('/api/house-jobs/')||endpoint==='/api/houses/resolve'){
      response.json().then(body=>generated.push({endpoint,status:body.status,profile:body.assetProfile,job:body.job,hash:body.geometryHash})).catch(()=>{});
    }
  });
  const {offer,first}=await match(page,brief);
  let initial=first;
  for(let i=1;i<offer.rows.length&&!initial.job;i++){
    const [response]=await Promise.all([routeResponse(page,'/api/houses/resolve'),page.locator(`#variants [data-v="${i}"]`).click()]);
    initial=await response.json();
  }
  assert(initial.job,`Expected a new job, saw ${initial.status}. Use a fresh store and distinct brief for each run.`);
  await page.locator('#workspaceExplore').click();
  await capture(page,label+'-generation');
  const frame=await viewer(page,initial.geometryHash);
  assert.equal(await page.locator('#assetQuality').isVisible(),false);
  assert(generated.some(event=>event.endpoint.endsWith(initial.job.id)&&event.job?.status==='ready'));
  assert(generated.some(event=>event.status==='asset'&&event.profile==='pbr'&&event.hash===initial.geometryHash));
  await page.locator('#toWalk').click();
  await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,timeout);
  await capture(page,label+'-verified-walk');
  await fs.writeFile(path.join(output,label+'-jobs.json'),JSON.stringify(generated,null,2)+'\n');
  console.log(`${label}: real worker produced ${initial.geometryHash}, exact PBR was opened in walkthrough`);
}

async function workerUnavailable(page,label){
  const assets=[];
  page.on('request',request=>{if(assetRequest(request))assets.push(request);});
  const {first}=await match(page,'Нас четверо, 163 м², 4 спальни, 2 санузла, без котельной.');
  assert.equal(first.status,'generation_unavailable');
  assert.equal(first.reason,'worker_offline');
  assert.equal(first.job,undefined);
  await page.locator('#workspaceExplore').click();
  await state(page,'unavailable').waitFor(timeout);
  assert.equal(await page.locator('#view').isVisible(),false);
  await capture(page,label+'-worker-offline');
  await page.locator('#technicalView').click();
  assert(await page.locator('#view').isVisible());
  assert.match(await page.locator('#exploreType').textContent(),/Техническая модель/);
  await page.locator('#to2d').click();
  await page.locator('#plan').waitFor(timeout);
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),first.geometryHash);
  assert.deepEqual(assets,[]);
  console.log(`${label}: real backend reports inactive worker, explicit technical view and exact 2D remain available`);
}

async function offerStatus(page,label){
  let expected=0,readyIndex,target,foreign,advance=false;
  const jobs=new Map(),requests=[];
  page.on('request',request=>{if(assetRequest(request))requests.push(request);});
  await page.route('**/api/plans/match',async route=>{
    const response=await route.fetch();
    const matched=await response.json();
    expected=matched.rows.length;
    assert(expected>=3&&expected<=5);
    readyIndex=matched.rows.findIndex(row=>row.id==='house-'+demoHash);
    assert(readyIndex>=0);
    const other=matched.rows.map((_,i)=>i).filter(i=>i!==readyIndex);
    [target,foreign]=other;
    const houseJobs=matched.rows.map((row,i)=>{
      const geometryHash=createHash('sha256').update(canonical(row.plan)).digest('hex');
      if(i===readyIndex)return {planId:row.id,geometryHash,status:'asset'};
      const job={id:jobId.slice(0,-1)+i,geometryHash,status:'queued',stage:'queued',attempt:0,workerOnline:true,canRetry:false,pollAfterMs:1000};
      jobs.set(job.id,{job,index:i});
      return {planId:row.id,geometryHash,status:'generation_queued',job};
    });
    await route.fulfill({response,json:{...matched,houseJobs}});
  });
  await page.route('**/api/house-jobs/**',async route=>{
    const {job,index}=jobs.get(new URL(route.request().url()).pathname.split('/').at(-1));
    if(advance&&index===target)return route.fulfill({json:{job:{...job,status:'ready',stage:'ready'}}});
    if(advance&&index===foreign)return route.fulfill({json:{job:{...job,geometryHash:'b'.repeat(64),status:'ready',stage:'ready'}}});
    await route.fulfill({json:{job}});
  });
  const {offer}=await match(page,'Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.');
  const badge=index=>page.locator(`#variants [data-v="${index}"]`);
  await badge(readyIndex).getByText('3D готово',{exact:true}).waitFor(timeout);
  await badge(target).getByText('В очереди на 3D',{exact:true}).waitFor(timeout);
  assert.equal(await page.locator('#offer3dCount').textContent(),`3D готово у 1 из ${expected} вариантов`);
  advance=true;
  await badge(target).getByText('3D готово',{exact:true}).waitFor(timeout);
  await badge(foreign).getByText('Уточняем статус 3D',{exact:true}).waitFor(timeout);
  assert.equal(await page.locator('#offer3dCount').textContent(),`3D готово у 2 из ${expected} вариантов`);
  assert.deepEqual(requests,[],'Browsing status does not download house asset files');
  await capture(page,label+'-offer-status');
  const [replay]=await Promise.all([routeResponse(page,'/api/plans/match'),page.reload()]);
  const reopened=await replay.json();
  assert.equal(reopened.key,offer.key);
  await badge(target).getByText('3D готово',{exact:true}).waitFor(timeout);
  await page.evaluate(requestId=>document.dispatchEvent(new CustomEvent('irge:project-context',{detail:{requestId}})),offer.requestId);
  assert(await page.locator('#offer3dCount').isVisible());
  assert.equal(await page.locator('#offer3dCount').textContent(),`3D готово у 2 из ${expected} вариантов`);
  console.log(`${label}: ${expected} alternatives, ready count and saved offer replay; foreign job rejected without fetching assets`);
}

async function demo(page,label){
  const jobRequests=[];
  page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/house-jobs/'))jobRequests.push(request);});
  await page.goto(origin);
  const action=page.getByRole('link',{name:'Попробовать демо'});
  assert(await action.isVisible());
  await capture(page,label+'-home');
  await action.click();
  assert.equal(new URL(page.url()).searchParams.get('demo'),'118');
  await viewer(page,demoHash);
  assert.deepEqual(jobRequests,[]);
  await capture(page,label+'-demo');
  console.log(`${label}: homepage demo opens the verified separate 118 m² house`);
}

async function main(){
  await fs.mkdir(output,{recursive:true});
  const browser=mobileWebKit?await webkit.launch({executablePath:process.env.IRGE_WEBKIT}):await chromium.launch({channel:'chrome',
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  try{
    const widths=real?[Number(process.env.IRGE_TEST_WIDTH||390)]:mobileWebKit?[390]:[1440,390];
    for(const width of widths){
      const mobile=width===390,label=(mobileWebKit?'webkit':'chromium')+'-'+width+(real?'-real':'');
      const page=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      try{
        if(real)await realGeneration(page,label);
        else if(offlineWorker)await workerUnavailable(page,label);
        else if(checkOfferStatus)await offerStatus(page,label);
        else await simulated(page,label);
      }finally{await page.close();}
      const demoPage=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
      try{demoPage.on('pageerror',error=>errors.push(error.message));await demo(demoPage,label);}finally{await demoPage.close();}
      assert.deepEqual(errors,[]);
    }
  }finally{await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
