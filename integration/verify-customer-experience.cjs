'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium,webkit}=require(process.env.IRGE_PLAYWRIGHT||'../viewer/source/node_modules/playwright-core');
const {canonical}=require('../panorama-plan.js');
const [origin,out,replayFile]=process.argv.slice(2);
const width=Number(process.env.IRGE_EXPERIENCE_WIDTH||1440);
const mobile=width<600;
const safari=process.env.IRGE_EXPERIENCE_BROWSER==='webkit';
const evidencePath=path.join(out||'.','experience.json');
const timeout={timeout:60000};
const uiTimeout=Number(process.env.IRGE_GENERATION_TEST_TIMEOUT||25*60*1000);
const brief={area:60,bed:2,bath:1,utility:false};

async function main(){
 assert(origin&&out,'Pass a loopback URL and an evidence directory');
 assert.equal(new URL(origin).hostname,'127.0.0.1');
 await fs.mkdir(out,{recursive:true});
 const replay=replayFile&&JSON.parse(await fs.readFile(replayFile,'utf8'));
 const browser=safari?await webkit.launch():await chromium.launch({channel:'chrome',args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
 const viewport={width,height:mobile?844:900};
 const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,
  ...(process.env.IRGE_EXPERIENCE_RECORD==='1'&&{recordVideo:{dir:out,size:viewport}})});
 const errors=[],resolves=[],downloads=[],jobs=new Map(),checks=[];
 const evidence={origin,width,engine:safari?'webkit':'chromium',brief,checks};
 const write=()=>fs.writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
 const capture=name=>page.screenshot({animations:'disabled',path:path.join(out,name+'.png')});
 const saved=()=>page.evaluate(()=>({project:localStorage.getItem('shanyraq-brief-v1'),versions:localStorage.getItem('irge-project-versions-v1')}));
 const waitResponse=url=>page.waitForResponse(res=>new URL(res.url()).pathname===url,timeout);
 const clickedAt=performance.now();
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{
  const route=new URL(request.url()).pathname;
  if(route==='/api/houses/resolve')resolves.push(request.postDataJSON());
  if(route.startsWith('/api/house-assets/'))downloads.push(route);
 });
 page.on('response',response=>{
  if(!new URL(response.url()).pathname.startsWith('/api/house-jobs/')||!response.ok())return;
  response.json().then(({job})=>{
   if(!job)return;
   const phases=jobs.get(job.id)||[];
   if(phases.at(-1)!==job.stage){phases.push(job.stage);jobs.set(job.id,phases);}
  }).catch(()=>{});
 });
 if(replay){
  await page.route(origin+'/api/plans/match',route=>{
   const data=route.request().postDataJSON();
   return route.continue({postData:JSON.stringify({...data,requestId:replay.requestId})});
  });
 }
 try{
  await page.goto(origin);
  const wizard=page.locator('#welcome:modal');
  await wizard.waitFor(timeout);
  assert.match(await wizard.locator('h1').textContent(),/этажей/);
  assert(await wizard.getByRole('button',{name:/Два этажа/}).isDisabled());
  assert(await wizard.getByRole('link',{name:'Попробовать демо'}).isVisible());
  assert(await page.evaluate(()=>getComputedStyle(document.querySelector('#welcome'),'::backdrop').backdropFilter!=='none'));
  await capture('01-first-visit');
  for(const name of ['Один этаж','Четверо','60 м²','Две','Один','Не нужна']){
   await wizard.getByRole('button',{name,exact:true}).click();
   await wizard.locator('#introNext').click();
  }
  await page.locator('#intakeBudget').fill('25000000');
  await page.locator('#intakeRate').fill('300000');
  await page.locator('#intakeLimits summary').click();
  await page.locator('#intakeWidth').fill('20');
  await page.locator('#intakeDepth').fill('20');
  await page.locator('#intakeOrientation').selectOption('Юг');
  assert.equal(await page.locator('#intakeWishes').inputValue(),'');
  await capture('02-budget-and-plot');
  const [matched]=await Promise.all([waitResponse('/api/plans/match'),page.getByRole('button',{name:'Подобрать планировки'}).click()]);
  const offer=await matched.json();
  assert.equal(offer.rows.length,5);
  assert.deepEqual(matched.request().postDataJSON().brief,brief);
  assert.deepEqual(matched.request().postDataJSON().options,{width:20,depth:20,allowRotation:false});
  assert.equal(offer.houseJobs.length,5);
  assert.equal(new Set(offer.houseJobs.map(item=>item.geometryHash)).size,5);
  for(const [i,row] of offer.rows.entries()){
   const item=offer.houseJobs[i];
   assert.equal(item.planId,row.id);
   assert.equal(createHash('sha256').update(canonical(row.plan)).digest('hex'),item.geometryHash);
  }
  if(!replay){assert(offer.houseJobs.every(item=>item.job&&['generation_queued','generation_running'].includes(item.status)));}
  assert.deepEqual(await saved(),{project:null,versions:null});
  assert(await page.locator('#workspace').isHidden());
  assert.deepEqual(resolves,[]);
  assert.deepEqual(downloads,[]);
  evidence.requestId=offer.requestId;evidence.offerKey=offer.key;evidence.houses=offer.houseJobs;
  await write();
  await capture('03-preparation');
  if(!await page.locator('#offerGallery').isVisible())await page.getByRole('button',{name:'Смотреть планы'}).click();
  assert.equal(await page.locator('.offer-card').count(),5);
  await page.locator('#offerViewModes [data-preview=plan]').click();
  await page.locator('.offer-plan svg').first().waitFor(timeout);
  assert.equal(await page.locator('.offer-plan svg:visible').count(),5);
  await capture('04-plans');
  await page.locator('#offerCompare').click();
  await page.locator('#compareDialog:modal').waitFor(timeout);
  assert.match(await page.locator('#pairStats').textContent(),/По вашей ставке/);
  assert.match(await page.locator('#pairStats').textContent(),/18.000.000/);
  await capture('05-comparison');
  await page.locator('#pairUseRight').click();
  assert(await page.locator('#workspace').isHidden());
  assert.deepEqual(await saved(),{project:null,versions:null});
  await page.getByRole('button',{name:'Фасады',exact:true}).click();
  await page.locator('.offer-card').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>[...document.querySelectorAll('.offer-card-media')].some(node=>node.clientWidth>150));
  await capture('06-facades');
  await page.locator('#offerProgressBar[value="5"]').waitFor({timeout:uiTimeout});
  evidence.prepareElapsedMs=Math.round(performance.now()-clickedAt);
  evidence.observedStages=Object.fromEntries(jobs);await write();
  await page.locator('#offerMessage').scrollIntoViewIfNeeded();
  await capture('07-ready');
  const walkthroughs=replay?[1,4]:[0,1,2,3,4];
  for(const i of walkthroughs){
   const before=downloads.length;
   const [resolution]=await Promise.all([waitResponse('/api/houses/resolve'),page.locator(`[data-offer-index="${i}"] .offer-explore`).click()]);
   const model=await resolution.json(),expected=offer.houseJobs[i].geometryHash;
   assert.deepEqual(resolution.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[i].id});
   assert.equal(model.geometryHash,expected);
   await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
   const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
   assert.equal(await frame.evaluate(()=>window.__irgeView().source),expected);
   assert(downloads.length>before&&downloads.slice(before).every(url=>url.includes(expected)));
   await page.locator('#toWalk').click();
   await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,timeout);
   await capture(`08-house-${i+1}`);
   await page.getByRole('button',{name:'К вариантам',exact:true}).click();
   assert(await page.locator('#workspace').isHidden());
   assert.deepEqual(await saved(),{project:null,versions:null});
   checks.push({index:i,hash:expected,downloads:downloads.length-before});
  }
  await page.locator('[data-offer-index="4"] .offer-approve').click();
  await page.locator('#workspace').waitFor(timeout);
  assert(await page.locator('#customerOffer').isHidden());
  assert(await page.locator('#compareSection').isHidden());
  const confirmation=await saved(),project=JSON.parse(confirmation.project);
  assert.equal(project.planId,offer.rows[4].id);
  assert.equal(project.variant,4);
  assert.equal(project.rate,300000);
  assert.equal(JSON.parse(confirmation.versions).length,1);
  const chosen=offer.houseJobs[4].geometryHash;
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),chosen);
  await page.locator('#workspaceBudget').click();
  assert.match(await page.locator('#budgetIntakeEstimate').textContent(),/18.000.000/);
  await page.locator('#workspacePlan').click();
  await capture('09-confirmed-workspace');
  const [resumed]=await Promise.all([waitResponse('/api/plans/match'),page.reload()]);
  assert.equal((await resumed.json()).key,offer.key);
  await page.locator('#workspace').waitFor(timeout);
  assert(await page.locator('#compareSection').isHidden());
  assert.equal(JSON.parse((await saved()).project).planId,project.planId);
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),chosen);
  assert.deepEqual(errors,[]);
  evidence.confirmed=project.planId;evidence.confirmedHash=chosen;evidence.reopened=true;await write();
  console.log(`PASS ${width}px: clean first visit, five exact models, ${checks.length} walkthroughs, explicit selection of variant 5 and saved reopening`);
 }finally{
  const record=page.video();await page.close();
  if(record)await record.saveAs(path.join(out,'customer-experience.webm'));
  await browser.close();
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
