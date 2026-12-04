'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const {readSelection}=require('../viewer/source/contract.cjs');

const cases={
  straight:{area:60,bed:2,bath:1,match:row=>row.source==='new'&&row.plan.layout!=='cross-hall'},
  cross:{area:86,bed:2,bath:2,match:row=>row.source==='new'&&row.plan.layout==='cross-hall'},
  hybrid:{area:120,bed:3,bath:2,match:row=>row.plan.source==='hybrid-ml-projected'},
};
const expectedStages=['modeling','furnishing','baking','exporting','verifying','ready'];
const timeout={timeout:45000};
const generationTimeout={timeout:15*60_000};
const isAssetRequest=req=>new URL(req.url()).pathname.startsWith('/api/house-assets/');
const post=(page,endpoint)=>page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST',timeout);
const view=frame=>frame.evaluate(()=>window.__irgeView());

async function openExplorer(page) {
  const dialog=await page.locator('#resultViewer').evaluate(el=>el.matches(':modal'));
  await page.locator(dialog?'#to3d':'#workspaceExplore').click();
}

async function hold(page,frame,key,predicate,arg) {
  await page.keyboard.down(key);
  try {await frame.waitForFunction(predicate,arg,timeout);}
  finally {await page.keyboard.up(key);}
}

async function viewer(page,hash,wait=timeout) {
  await page.locator('#liveHouse[data-visible=true]').waitFor(wait);
  const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
  assert(frame,'The customer uses the hosted interactive viewer');
  const info=await view(frame);
  assert.equal(info.source,hash);
  assert.equal(info.lightmapped,true,'Customer scene must be baked PBR');
  assert(info.colliderCount>0,'Customer scene must include furnished collisions');
  return frame;
}

async function customer(browser,origin,output,name,resume) {
  const test=cases[name];
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const page=await context.newPage();
  const assetRequests=[], errors=[], progress=[], requests=[];
  let hash,chronology;
  page.on('request',req=>{
    if(isAssetRequest(req)) assetRequests.push(req);
    if(/^https?:/.test(req.url())) requests.push(req.url());
  });
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',res=>{
    const route=new URL(res.url()).pathname;
    if(route.startsWith('/api/house-jobs/')) progress.push(res.json().then(body=>body.job).catch(()=>null));
  });
  const snapshot=(stage)=>page.screenshot({path:path.join(output,name+'-'+stage+'.png')});
  const resolve=(selection)=>fetch(origin+'/api/houses/resolve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(selection)})
    .then(async r=>{assert.equal(r.status,200);return r.json();});

  try {
    let match,first;
    if(resume) {
      await page.addInitScript(({origin,brief})=>{
        if(location.origin===origin&&window===top&&!localStorage.getItem('shanyraq-brief-v1'))
          localStorage.setItem('shanyraq-brief-v1',JSON.stringify(brief));
      },{origin,brief:{family:4,area:test.area,bed:test.bed,bath:test.bath,utility:false,workspaceId:resume.requestId,
        requestId:resume.requestId,planId:resume.planId}});
      [match,first]=await Promise.all([post(page,'/api/plans/match'),post(page,'/api/houses/resolve'),page.goto(origin)]);
    } else {
      await page.goto(origin);
      await page.getByRole('link',{name:'Попробовать демо',exact:true}).first().waitFor(timeout);
      await page.locator('#writtenBrief').click();
      const text='Нас четверо, '+test.area+' м², '+test.bed+' спальни, '+test.bath+
        (test.bath===1?' санузел':' санузла')+', без котельной.';
      await page.locator('#houseDescription').fill(text);
      await page.locator('#describeForm button[type=submit]').click();
      [match,first]=await Promise.all([post(page,'/api/plans/match'),post(page,'/api/houses/resolve'),
        page.locator('#projectIntake button[type=submit]').click()]);
    }
    assert.equal(match.status(),200);
    const offer=await match.json();
    const index=offer.rows.findIndex(row=>row.plan.area===test.area&&test.match(row)&&(!resume||row.id===resume.planId));
    assert(index>=0,'Required layout is offered for '+name);
    const row=offer.rows[index];
    const selection={offerKey:offer.key,planId:row.id};
    let picked=first;
    if(index>0&&!resume) [picked]=await Promise.all([post(page,'/api/houses/resolve'),page.locator('#variants [data-v="'+index+'"]').click()]);
    assert.deepEqual(picked.request().postDataJSON(),selection);
    const pending=await picked.json();
    hash=pending.geometryHash;
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.equal(pending.houseSpec.hash,hash);
    assert.deepEqual(pending.houseSpec.p,row.plan);
    if(resume) {
      assert.equal(offer.reused,true);
      assert.equal(hash,resume.geometryHash);
    }
    const startedFromCache=pending.status==='asset';
    if(!resume||!startedFromCache) {
      assert.match(pending.status,/^generation_(queued|running)$/,'Use an unbaked HouseSpec and an empty worker cache');
      assert.equal(pending.job.geometryHash,hash);
      assert.equal(pending.job.workerOnline,true);
    }
    const jobId=resume?.jobId??pending.job.id;
    const expectedJobUrl=origin+'/api/house-jobs/'+jobId;
    const started=performance.now();

    if(!startedFromCache) {
      const duplicate=await resolve(selection);
      assert.equal(duplicate.job.id,jobId,'Concurrent selection must reuse one geometry job');
    }
    await openExplorer(page);
    if(!startedFromCache) {
      await page.locator('#sceneLoading').waitFor(timeout);
      assert.equal(await page.locator('#liveHouse[data-visible=true]').count(),0);
      assert.equal(await page.locator('#view').evaluate(canvas=>getComputedStyle(canvas).visibility),'hidden');
      assert.equal(assetRequests.length,0,'Generation cannot download a technical substitute');
      await snapshot('building');
    }

    const frame=await viewer(page,hash,generationTimeout);
    const firstUsableMs=Math.round(performance.now()-started);
    const served=await resolve(selection);
    assert.equal(served.status,'asset');
    assert.equal(served.assetProfile,'pbr');
    assert.deepEqual(served.houseSpec,pending.houseSpec);
    const media=await readSelection(served,hash,AbortSignal.timeout(90000),(route,options)=>fetch(origin+route,options));
    assert.deepEqual(media.house,served.houseSpec);
    const completed=await fetch(expectedJobUrl).then(r=>r.json());
    assert.equal(completed.job.id,jobId);
    assert.equal(completed.job.status,'ready');
    assert.equal(completed.job.geometryHash,hash);
    const jobs=(await Promise.all(progress)).filter(job=>job?.id===jobId);
    jobs.push(completed.job);
    chronology=[...new Set([pending.job,...jobs].filter(Boolean).map(job=>job.stage))];
    const ranks=chronology.filter(stage=>expectedStages.includes(stage)).map(stage=>expectedStages.indexOf(stage));
    assert.deepEqual(ranks,[...ranks].sort((a,b)=>a-b),'Observed generation stages must keep worker order');
    assert((startedFromCache||chronology.includes('baking'))&&chronology.includes('ready'),'The browser must observe completion');
    assert.equal(assetRequests.length,3);
    assert(assetRequests.every(req=>req.headers()['x-irge-assets']!=='reference'&&req.url().includes(hash)));
    await snapshot('exterior');

    await page.locator('#toWalk').click();
    await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,timeout);
    const start=(await view(frame)).position;
    await frame.locator('#screen').focus();
    await hold(page,frame,'KeyW',p=>Math.hypot(window.__irgeView().position[0]-p[0],window.__irgeView().position[1]-p[1])>.35,start);

    for(const [index,room] of pending.houseSpec.p.rooms.entries()) {
      if(!await frame.locator('#map').isVisible()) await frame.locator('#rooms-picker summary').click();
      await frame.locator('#map').getByRole('button',{name:room.n,exact:true}).click();
      await frame.waitForFunction(i=>window.__irgeView().room===i,index,timeout);
      if(['living','bed','kitchen','bath'].includes(room.t))await snapshot(room.t+'-'+index);
    }
    await page.locator('#toFlight').click();
    await frame.waitForFunction(()=>window.__irgeView().mode==='fly',null,timeout);
    const altitude=(await view(frame)).camera[1];
    await hold(page,frame,'Space',y=>window.__irgeView().camera[1]>y+.25,altitude);
    await page.locator('#toDollhouse').click();
    await frame.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible,null,timeout);
    await snapshot('cutaway');

    await page.locator('#closeScene').click();
    const [replay]=await Promise.all([post(page,'/api/houses/resolve'),page.reload()]);
    const reopened=await replay.json();
    assert.equal(reopened.status,'asset');
    assert.deepEqual(reopened.asset,served.asset,'Reopening reuses the identical checksummed bundle');
    assert.deepEqual(reopened.houseSpec,served.houseSpec);
    await openExplorer(page);
    await viewer(page,hash);
    assert.equal((await fetch(expectedJobUrl).then(r=>r.json())).job.attempt,completed.job.attempt);
    assert(assetRequests.every(req=>req.headers()['x-irge-assets']!=='reference'&&req.url().includes(hash)));
    assert.deepEqual(errors,[]);
    assert(requests.every(url=>new URL(url).origin===origin));
    return {name,area:test.area,hash,jobId,chronology,firstUsableMs,attempt:completed.job.attempt,
      profile:served.assetProfile,verifiedDownloads:3,rooms:pending.houseSpec.p.rooms.length,reopened:true,
      startedFromCache};
  } catch(error) {
    await snapshot('failure').catch(()=>{});
    console.error(JSON.stringify({name,hash,chronology,errors}));
    throw error;
  } finally {await context.close();}
}

async function main() {
  const [base,destination,...selected]=process.argv.slice(2);
  assert(base&&destination,'Usage: node integration/verify-customer-generation.cjs <loopback origin> <evidence directory> [straight cross hybrid]');
  const origin=new URL(base).origin;
  const output=path.resolve(destination);
  await fs.mkdir(output,{recursive:true});
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  try {
    const casesToRun=selected.length?selected:Object.keys(cases);
    const resume=process.env.IRGE_ACCEPTANCE_RESUME?JSON.parse(process.env.IRGE_ACCEPTANCE_RESUME):null;
    if(resume) assert.equal(casesToRun.length,1,'Replay one saved project at a time');
    const results=[];
    for(const name of casesToRun) {
      assert(cases[name],name+' is a known customer layout test');
      const result=await customer(browser,origin,output,name,resume);
      results.push(result);
      console.log(JSON.stringify(result));
      await fs.writeFile(path.join(output,'customer-acceptance.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
    }
  } finally {await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
