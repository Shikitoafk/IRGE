'use strict';

const assert = require('node:assert/strict');
const { mkdir, readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const demo = require('./cinema-demo.js');

const command=process.argv[2];
const origin = (command?.startsWith('--')?process.argv[3]:command)||'http://127.0.0.1:8087';
const offline = pathToFileURL(join(__dirname, 'IRGE - Субботний показ.html')).href;
const screenshots = join(__dirname, 'qa-tools', 'screenshots');
const request = 'Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.';
const viewerPath = /\/viewer\/irge-118\.html(?:\?|$)/;
const isViewer = frame=>/\/viewer\/irge(?:-118)?\.html(?:\?|$)/.test(frame.url());

async function submit(page, limits, text=request) {
 const initial = page.locator('#describeOpen');
 if(!await page.locator('#welcome').isVisible())await page.locator('#guidedBrief').click();
 await initial.click();
 await page.locator('#houseDescription').fill(text);
 await page.locator('#describeForm button[type=submit]').click();
 if(limits){
  await page.locator('#intakeLimits summary').click();
  await page.locator('#intakeWidth').fill(String(limits[0]));
  await page.locator('#intakeDepth').fill(String(limits[1]));
 }
 await page.locator('#projectIntake button[type=submit]').click();
 await page.locator('#welcome').waitFor({state:'hidden'});
}

async function run(browser, width, name, test) {
 const mobile=width<=390;
 const page=await browser.newPage({
  viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true
 });
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try{
  await test(page,mobile);
  assert.deepEqual(errors,[]);
  console.log(`PASS ${width}px ${name}`);
 }finally{await page.close();}
}

async function hasDetail(page, visible) {
 await page.waitForFunction(value=>document.querySelector('.viewport').dataset.liveVisible===String(value),visible);
}
async function openExplorer(page) {
 const inExplorer=await page.locator('#resultViewer:modal').count();
 const dock=await page.locator('#workspaceDock').isVisible();
 await page.locator(dock&&!inExplorer?'#workspaceExplore':'#to3d').click();
}

async function verifyDetail(page, mobile, width, screenshotPrefix=String(width)) {
 await openExplorer(page);
 await hasDetail(page,true);
 const frame=page.frames().find(isViewer);
 assert.ok(frame);
 const snapshot=()=>frame.evaluate(()=>window.__irgeView());
 await frame.waitForFunction(()=>window.__irgeView().mode==='aerial'&&window.__irgeView().roofVisible);
 assert.equal((await snapshot()).source,demo.hash);
 await page.locator('.result-viewer').screenshot({path:join(screenshots,`${screenshotPrefix}-exterior.png`)});
 await page.locator('#toDollhouse').click();
 await frame.waitForFunction(()=>!window.__irgeView().roofVisible);
 await page.locator('.result-viewer').screenshot({path:join(screenshots,`${screenshotPrefix}-dollhouse.png`)});
 await page.locator('#toWalk').click();
 await frame.waitForFunction(()=>window.__irgeView().mode==='walk'&&window.__irgeView().roofVisible);
 const before=await snapshot();
 if(mobile){
  const point=await frame.locator('[data-walk=w]').boundingBox();
  const session=await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x+point.width/2,y:point.y+point.height/2}]});
  await frame.waitForFunction(()=>window.__irgeView().room===0);
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }else{
  const screen=frame.locator('#screen');
  await screen.focus();
  await page.keyboard.down('KeyW');
  await frame.waitForFunction(()=>window.__irgeView().room===0);
  await page.keyboard.up('KeyW');
  const point=await screen.boundingBox();
  await page.mouse.move(point.x+point.width*.5,point.y+point.height*.5);
  await page.mouse.down();
  await page.mouse.move(point.x+point.width*.58,point.y+point.height*.5,{steps:4});
  await page.mouse.up();
  assert.notEqual((await snapshot()).yaw,before.yaw);
 }
 await page.locator('.result-viewer').screenshot({path:join(screenshots,`${screenshotPrefix}-walkthrough.png`)});
 await page.locator('#to2d').click();
 await hasDetail(page,false);
 assert.match(await page.locator('#plan').innerText(),/Распределительный холл/);
 await page.locator('.result-viewer').screenshot({path:join(screenshots,`${screenshotPrefix}-floor-plan.png`)});
 await page.locator('#toWalk').click();
 await hasDetail(page,true);
 assert.equal(page.frames().find(isViewer),frame);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 await page.locator('#closeScene').click();
}

async function verifyPitch(page,url,width) {
 const network=[];
 page.on('request',req=>{
  if(url.startsWith('file:')&&req.url().startsWith('http')||/\/viewer\/|\.bin$|\/api\/plans\/match/.test(req.url()))network.push(req.url());
 });
 if(url.startsWith('file:'))await page.context().setOffline(true);
 await page.goto(url);
 const dialog=page.locator('#tourDialog'),point=page.locator('#tourCurrentPoint');
 await page.locator('#tourSceneSource[data-source=geometry-render]').waitFor();
 assert.equal(await dialog.getAttribute('data-pitch'),'true');
 assert.match(await point.innerText(),/Перед домом/);
 await dialog.getByRole('button',{name:'Зайти внутрь',exact:true}).click();
 assert.match(await point.innerText(),/Прихожая/);
 await dialog.getByRole('button',{name:'В гостиную',exact:true}).click();
 assert.match(await point.innerText(),/Гостиная/);
 await page.locator('#tourSceneSource[data-source=geometry-render]').waitFor();
 assert.equal(await page.locator('#tourWalk').isVisible(),false);
 assert.equal(await dialog.evaluate(el=>el.clientWidth===el.scrollWidth),true);
 const type=url.startsWith('file:')?'offline':command==='--public'?'public':'served';
 if(width===390)await dialog.screenshot({path:join(screenshots,`390-${type}-pitch.png`)});
 await dialog.getByRole('button',{name:'Открыть 2D-план'}).click();
 assert.match(await page.locator('#summary').innerText(),/118 м²/);
 assert.match(await page.locator('#plan').innerText(),/Гостиная/);
 await page.locator('#engineerPreview').click();
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#engineerPack').click()]);
 const zip=await readFile(await download.path());
 assert.equal(zip.readUInt32LE(0),0x04034b50);
 assert.match(zip.toString('utf8'),/04-concept\.json/);
 assert.deepEqual(network,[]);
}

async function verifyExistingJourney(page) {
 await page.goto(origin);
 await page.locator('#guidedBrief').click();
 for(const answer of ['Четверо','120 м²','Три','Два','Не нужна']){
  await page.locator('#introChoices').getByRole('button',{name:answer,exact:true}).click();
  await page.locator('#introNext').click();
 }
 await page.locator('#projectIntake button[type=submit]').click();
 await page.locator('#drawing').waitFor();
 assert.equal(await page.locator('#variants [data-v]:visible').count(),5);
 await page.locator('#siteOpen').click();
 const photo=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=640;
  canvas.height=400;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#c5d3b4';
  ctx.fillRect(0,0,640,400);
  return canvas.toDataURL().split(',')[1];
 });
 await page.locator('#siteFile').setInputFiles({name:'synthetic-plot.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
 await page.locator('#siteResult').waitFor();
 await page.locator('#siteVariant').selectOption('4');
 await page.locator('#siteUse').click();
 assert.equal(await page.locator('#variants [data-v="4"]').getAttribute('aria-pressed'),'true');
 await page.locator('#workspaceBudget').click();
 await page.locator('[name=ceiling]').fill('23000000');
 await page.locator('[name=city]').fill('Астана');
 await page.locator('[name=scope]').selectOption('warm-shell');
 await page.locator('[name=material]').selectOption('gasblock');
 for(const [field, value] of Object.entries({materialsLow:60000,materialsHigh:65000,laborLow:30000,laborHigh:35000})){
  await page.locator(`[name=${field}]`).fill(String(value));
 }
 await page.locator('#budgetForm button[type=submit]').click();
 await page.locator('#budgetReport').waitFor();
 assert.match(await page.locator('#budgetGrandTotal').innerText(),/₸/);
 await page.locator('#workspaceProject').click();
 await page.locator('#engineerPreview').click();
 assert.equal(await page.locator('#engineerVariant').textContent(),'Вариант 5');
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#engineerPack').click()]);
 assert.equal(download.suggestedFilename(),'IRGE-plan-5-engineer.zip');
}

const selectionEndpoint='**/api/houses/resolve';
const apiResponse=(page,path)=>page.waitForResponse(res=>new URL(res.url()).pathname===path&&res.request().method()==='POST');
const assetStatus=(page,fragment)=>page.waitForFunction(fragment=>document.getElementById('assetStatus').textContent.includes(fragment),fragment);

async function startOffer(page,description=request){
 await page.goto(origin);
 const [matched,response]=await Promise.all([
  apiResponse(page,'/api/plans/match'),apiResponse(page,'/api/houses/resolve'),submit(page,null,description)
 ]);
 const offer=await matched.json();
 assert.deepEqual(response.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[0].id});
 return {offer,response};
}

async function selectRow(page, index, expectedStatus) {
 assert.ok(index>=0,`Missing selectable plan for ${expectedStatus}`);
 const [resolved]=await Promise.all([
  apiResponse(page,'/api/houses/resolve'),page.locator(`#variants [data-v="${index}"]`).click()
 ]);
 const response=await resolved.json();
 assert.equal(response.status,expectedStatus);
 return response;
}

async function verifyIntegration(browser) {
 for(const width of [390,1440]){
  await run(browser,width,'real customer request to exact 118 m² backend offer, assets and free walkthrough',async(page,mobile)=>{
   const downloads=[];
   page.on('response',res=>{if(res.ok()&&res.url().includes('/api/house-assets/'))downloads.push(new URL(res.url()).pathname);});
   const {offer,response}=await startOffer(page);
   const selection=await response.json();
   assert.equal(selection.status,'asset');
   assert.equal(selection.geometryHash,demo.hash);
   assert.equal(selection.houseSpec.hash,demo.hash);
   await verifyDetail(page,mobile,width,`live-${width}`);
   const expected=['baked.glb','roof.glb','illumination.png'].map(name=>`/api/house-assets/${demo.hash}/${name}`).sort();
   assert.deepEqual(downloads.sort(),expected);
   const unsupported=offer.rows.findIndex((row,i)=>i>0&&row.plan.layout!=='cross-hall');
   await selectRow(page,unsupported,'generation_unsupported');
   await assetStatus(page,'Для этой планировки');
   await openExplorer(page);
   assert.equal(await page.locator('#view').isVisible(),true);
   assert.equal(await page.locator('#assetRetry').isVisible(),false);
   await page.locator('.result-viewer').screenshot({path:join(screenshots,`live-${width}-technical.png`)});
   assert.deepEqual(downloads.sort(),expected);
  });
 }
 await run(browser,390,'real eligible plan awaiting generation stays in technical 3D',async page=>{
  const {offer,response}=await startOffer(page,'Нас четверо, 136 м², 3 спальни, 2 санузла, без котельной.');
  const pending=offer.rows.findIndex(row=>row.plan.layout==='cross-hall');
  if(pending===0)assert.equal((await response.json()).status,'generation_required');
  else await selectRow(page,pending,'generation_required');
  await assetStatus(page,'Нужна подготовка');
  await openExplorer(page);
  assert.equal(await page.locator('#view').isVisible(),true);
  assert.equal(await page.locator('#assetRetry').isVisible(),true);
  assert.equal(await page.locator('#liveHouse').count(),0);
  await page.locator('.result-viewer').screenshot({path:join(screenshots,'live-390-pending.png')});
 });
 for(const [area,bed] of [[96,2],[160,4]]){
  await run(browser,1440,`real matching opens only the exact ${area} m² model`,async page=>{
   const {response}=await startOffer(page,`Нас четверо, ${area} м², ${bed} спальни, 2 санузла, без котельной.`);
   const selection=await response.json();
   assert.equal(selection.status,'asset');
   assert.equal(selection.houseSpec.p.area,area);
   await openExplorer(page);
   await hasDetail(page,true);
   const frame=page.frames().find(isViewer);
   assert.equal(await frame.evaluate(()=>window.__irgeView().source),selection.geometryHash);
   assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),selection.geometryHash);
  });
 }
 await run(browser,390,'real tight plot yields no selection and requests no detailed assets',async page=>{
  const lookups=[];
  page.on('request',req=>{if(/\/api\/houses\/resolve|\/api\/house-assets\//.test(req.url()))lookups.push(req.url());});
  await page.goto(origin);
  await submit(page,[3,3]);
  await page.locator('#emptyPlan').waitFor();
  assert.equal(await page.locator('#drawing').isVisible(),false);
  assert.deepEqual(lookups,[]);
 });
 await run(browser,390,'asset download disappears and retry opens the original selected house',async page=>{
  const roof=/\/api\/house-assets\/[a-f0-9]{64}\/roof\.glb$/;
  await page.route(roof,route=>route.fulfill({status:404,body:'Test missing asset'}));
  await startOffer(page);
  await openExplorer(page);
  await assetStatus(page,'не открылась');
  assert.equal(await page.locator('#view').isVisible(),true);
  assert.equal(await page.locator('#liveHouse').count(),0);
  await page.unroute(roof);
  await page.locator('#assetRetry').click();
  await hasDetail(page,true);
  assert.equal(await page.frames().find(isViewer).evaluate(()=>window.__irgeView().source),demo.hash);
 });
 await run(browser,1440,'lookup failure, mismatched geometry and invalid GLB digest stay technical',async page=>{
  await page.route(selectionEndpoint,route=>route.fulfill({status:503,json:{error:'Test unavailable'}}));
  await startOffer(page);
  await assetStatus(page,'Не удалось проверить');
  await openExplorer(page);
  assert.equal(await page.locator('#view').isVisible(),true);
  await page.unroute(selectionEndpoint);
  await page.route(selectionEndpoint,async route=>{
   const response=await route.fetch();
   const wrong=await response.json();
   wrong.geometryHash='f'.repeat(64);
   await route.fulfill({response,json:wrong});
  });
  await page.locator('#assetRetry').click();
  await assetStatus(page,'не открылась');
  assert.equal(await page.locator('#liveHouse').count(),0);
  await page.unroute(selectionEndpoint);
  const model=/\/api\/house-assets\/[a-f0-9]{64}\/baked\.glb$/;
  await page.route(model,async route=>{
   const response=await route.fetch();
   const changed=await response.body();
   changed[changed.length-1]^=1;
   await route.fulfill({response,body:changed});
  });
  await page.locator('#assetRetry').click();
  await assetStatus(page,'не открылась');
  assert.equal(await page.locator('#liveHouse').count(),0);
  await page.unroute(model);
  await page.locator('#assetRetry').click();
  await hasDetail(page,true);
 });
}

async function main() {
 await mkdir(screenshots,{recursive:true});
 const launchOptions={
  executablePath:process.env.CHROMIUM,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
 };
 let browser=await chromium.launch(launchOptions);
 console.log('Chromium',browser.version());
 try{
  if(command==='--public'){
   for(const width of [320,390,1440]){
    await run(browser,width,'public pitch: three points, exact plan and engineer ZIP',page=>verifyPitch(page,process.argv[3],width));
   }
   return;
  }
  if(command==='--integration'){
   await verifyIntegration(browser);
   return;
  }
  for(const width of [390,1440]){
   await run(browser,width,'existing questionnaire, lot preview, budget and engineer export',verifyExistingJourney);
   await run(browser,width,'frozen demo: exterior, dollhouse, real motion, 2D and preserved viewer',async(page,mobile)=>{
    await page.goto(`${origin}/?demo=118&view=3d`);
    await verifyDetail(page,mobile,width);
   });
   await run(browser,width,'ordinary text request: exact-match gate and technical fallback',async page=>{
    let attempts=0;
    page.on('request',req=>{if(req.url().includes('/viewer/'))attempts++;});
    await page.goto(origin);
    await submit(page);
    await page.locator('#drawing').waitFor();
    const variants=page.locator('#variants [data-v]:visible');
    assert.equal(await variants.count(),5);
    for(const [index,variant] of (await variants.all()).entries()){
     await variant.click();
     await openExplorer(page);
     await assetStatus(page,'Доступна техническая модель');
     assert.equal(await page.locator('#view').isVisible(),true);
     if(index<4)await page.locator('#closeScene').click();
    }
    await page.locator('#toDollhouse').click();
    assert.equal(await page.locator('#roof').getAttribute('aria-pressed'),'false');
    await page.locator('.result-viewer').screenshot({path:join(screenshots,`${width}-technical-fallback.png`)});
    await page.locator('#toWalk').click();
    await page.locator('#tourDialog[data-camera=walk]').waitFor();
    await page.locator('#tourClose').click();
    assert.equal(attempts,0);
   });
  }
  await run(browser,1440,'real results UI with a test-only exact match response',async page=>{
   await page.route(new RegExp(`^${origin}/$`),async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled">')});
   });
   await page.route('**/api/plans/match',route=>route.fulfill({json:{
    plans:[demo.plan(),{...demo.plan(),height:2.8}],rows:[{source:'initial'},{source:'new'}],initialCount:1,newCount:1
   }}));
   await page.goto(origin);
   await submit(page);
   await openExplorer(page);
   await hasDetail(page,true);
   await page.locator('#closeScene').click();
   await page.locator('#variants [data-v="1"]').click();
   await openExplorer(page);
   await hasDetail(page,false);
   assert.equal(await page.locator('#liveHouse').count(),0);
   assert.equal(await page.locator('#view').isVisible(),true);
  });
  await run(browser,390,'tight envelope: no selection or orphaned detailed asset',async page=>{
   let attempts=0;
   page.on('request',req=>{if(req.url().includes('/viewer/'))attempts++;});
   await page.goto(origin);
   await submit(page,[8,8]);
   await page.locator('#emptyPlan').waitFor();
   assert.equal(await page.locator('#drawing').isVisible(),false);
   assert.equal(attempts,0);
  });
  await run(browser,390,'unavailable detail returns a usable technical model',async page=>{
   await page.route(viewerPath,route=>route.fulfill({status:404,body:'Fixture missing'}));
   await page.goto(`${origin}/?demo=118&view=3d`);
   await page.waitForFunction(()=>document.getElementById('assetStatus').textContent.includes('не открылась'));
   assert.equal(await page.locator('#view').isVisible(),true);
   assert.equal(await page.locator('#liveHouse').count(),0);
   await page.locator('#toWalk').click();
   await page.locator('#tourDialog[data-camera=walk]').waitFor();
  });
  await run(browser,1440,'a returned viewer with a different source hash stays hidden',async page=>{
   await page.route(viewerPath,async route=>{
    if(route.request().method()==='HEAD'){await route.continue();return;}
    const response=await route.fetch();
    const body=(await response.text()).replace(demo.hash,'0'.repeat(64));
    await route.fulfill({response,body});
   });
   await page.goto(`${origin}/?demo=118&view=3d`);
   await page.waitForFunction(()=>document.getElementById('assetStatus').textContent.includes('не открылась'));
   assert.equal(await page.locator('#view').isVisible(),true);
   assert.equal(await page.locator('#liveHouse').count(),0);
  });
  // Rehearse the pitch in a fresh browser, apart from the injected graphics failures above.
  await browser.close();
  browser=await chromium.launch(launchOptions);
  for(const width of [320,390,1440]){
   await run(browser,width,'served pitch: three points, exact plan and engineer ZIP',page=>verifyPitch(page,`${origin}/?demo=118&pitch=1`,width));
   await run(browser,width,'offline pitch: three points, exact plan and engineer ZIP',page=>verifyPitch(page,offline,width));
  }
 }finally{await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
