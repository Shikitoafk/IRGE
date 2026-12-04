'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const {manifest}=require('./graphics-manifests.json').find(row=>row.area===118);
const cases=[
 {name:'new-mexico',settings:{x:31,y:56,scale:59,angle:-21,horizon:40,sun:138,elevation:46,warmth:8,softness:25,exposure:.12}},
 {name:'stubble-field',settings:{x:39,y:57,scale:53,angle:-24,horizon:43,sun:64,elevation:33,warmth:-3,softness:48,exposure:.10}},
 {name:'empty-lot',settings:{x:48,y:70,scale:80,angle:25,horizon:50,sun:47,elevation:47,warmth:12,softness:78,exposure:.11}},
];
const [origin,photos,evidence]=process.argv.slice(2);
const timeout={timeout:60000};
const ready=page=>page.locator('#siteDialog[data-montage-state="ready"]');
const hashes=requests=>[...new Set(requests.filter(u=>u.includes('/api/house-assets/')).map(u=>u.split('/').at(-2)))];
const report=[];
async function choose(page,replay) {
 if(replay){
  const {planId,geometryHash}=replay.newOffer[0];
  const requestId=replay.offerKey.split('|').at(-1);
  await page.addInitScript(saved=>{
   if(!localStorage.getItem('shanyraq-brief-v1'))localStorage.setItem('shanyraq-brief-v1',JSON.stringify(saved));
  },{...replay.brief,family:4,workspaceId:requestId,requestId,planId,variant:0});
  const [match]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/plans/match'),timeout),page.goto(origin)]);
  const offer=await match.json();
  assert.equal(offer.key,replay.offerKey);
  assert.equal(offer.reused,true);
  await page.locator('#workspace').waitFor(timeout);
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),geometryHash);
  await page.locator('#siteOpen').click();
  return geometryHash;
 }
 await page.goto(origin);
 await page.locator('#welcome:modal').waitFor(timeout);
 await page.locator('#introClose').click();
 await page.locator('#writtenBrief').click();
 await page.locator('#houseDescription').fill('Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.');
 await page.locator('#describeForm button[type=submit]').click();
 const [match]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/plans/match'),timeout),
  page.locator('#projectIntake button[type=submit]').click()]);
 const offer=await match.json();
 const index=offer.rows.findIndex(row=>row.id==='house-'+manifest.geometryHash);
 assert(index>=0,'118 m² exact PBR is available in the customer offer');
 if(!await page.locator('#offerGallery').isVisible()) {
  const plans=page.getByRole('button',{name:'Смотреть планы'});
  if(await plans.isVisible())await plans.click();
 }
 await page.locator('[data-offer-index="'+index+'"] .offer-approve').click();
 await page.locator('#workspace').waitFor(timeout);
 await page.locator('#siteOpen').click();
 assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),manifest.geometryHash);
 return manifest.geometryHash;
}
async function set(page,settings) {
 await page.evaluate(settings=>{
  for(const [key,value] of Object.entries(settings)){
   const input=document.getElementById('site'+key[0].toUpperCase()+key.slice(1));
   input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
  }
 },settings);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
}
async function brush(page,points,size) {
 await page.locator('#siteDialog details').filter({hasText:'Передний план'}).evaluate(el=>{el.open=true;});
 await page.locator('#siteMaskMode').check();
 await set(page,{brush:size});
 const el=page.locator('#siteHouse');
 await el.scrollIntoViewIfNeeded();
 const box=await el.boundingBox();
 for(const [i,[x,y]] of points.entries()){
  await page.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:i?10:1});
  if(i===0)await page.mouse.down();
 }
 await page.mouse.up();
 await set(page,{});
}
const pixels=page=>page.locator('#siteHouse').evaluate(canvas=>{
 const {width,height}=canvas,data=canvas.getContext('2d').getImageData(0,0,width,height).data;
 let clear=0,shadow=0,solid=0,xmin=width,xmax=0,ymin=height,ymax=0;
 for(let i=3;i<data.length;i+=4){
  const a=data[i];if(!a){clear++;continue;}if(a<220){shadow++;continue;}
  solid++;const j=(i-3)/4,x=j%width,y=Math.floor(j/width);
  xmin=Math.min(x,xmin);xmax=Math.max(x,xmax);ymin=Math.min(y,ymin);ymax=Math.max(y,ymax);
 }
 return {width,height,clear,shadow,solid,rect:[xmin/width,ymin/height,xmax/width,ymax/height]};
});
async function shot(page,name){await page.locator('#siteScene').screenshot({path:path.join(evidence,name+'.png')});}
async function main(){
 assert(origin&&photos&&evidence);
 await fs.mkdir(evidence,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 try{
  const width=Number(process.env.IRGE_MONTAGE_WIDTH||1440),mobile=width<600;
  const page=await browser.newPage({viewport:{width,height:1000},isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
  page.setDefaultTimeout(30000);
  const errors=[],warnings=[],requests=[],failedResponses=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error'||e.type()==='warning')warnings.push(e.text());});
  page.on('request',q=>requests.push(q.url()));
  page.on('response',q=>{if(q.status()>=400)failedResponses.push([q.status(),q.url()]);});
  const replay=process.env.IRGE_MONTAGE_REPLAY&&JSON.parse(await fs.readFile(process.env.IRGE_MONTAGE_REPLAY,'utf8'));
  let geometryHash;
  try{geometryHash=await choose(page,replay);}catch(error){
   await page.screenshot({path:path.join(evidence,'setup-error.png')});
   throw error;
  }
  const full=!mobile&&!replay;
  const items=full?cases:cases.slice(0,1);
  for(const row of items){
   const t=performance.now();
   const previous=await page.locator('#sitePhoto').getAttribute('src');
   await page.locator('#siteFile').setInputFiles(path.join(photos,row.name+'.jpg'));
   await page.waitForFunction(previous=>{
    const photo=document.getElementById('sitePhoto');
    return photo.getAttribute('src')!==previous&&photo.complete&&photo.naturalWidth;
   },previous,timeout);
   try{
    await page.waitForFunction(()=>['ready','unavailable','error'].includes(document.getElementById('siteDialog').dataset.montageState),null,timeout);
    assert.equal(await page.locator('#siteDialog').getAttribute('data-montage-state'),'ready');
   }catch(error){
    console.error(await page.locator('#siteStatus').textContent(),errors,warnings,requests.slice(-12));
    await page.screenshot({path:path.join(evidence,'model-error.png')});
    throw error;
   }
   assert.equal(await ready(page).getAttribute('data-geometry-hash'),geometryHash);
   const readyMs=Math.round(performance.now()-t);
   await set(page,row.settings);
   await page.locator('#siteOriginal').check();
   await shot(page,row.name+'-before');
   await page.locator('#siteOriginal').uncheck();
   await set(page,{});
   const frame=await pixels(page);
   assert(frame.clear>frame.width*frame.height*.56,'The majority of the original photo remains fully visible');
   assert(frame.solid>frame.width*frame.height*.012,'The exact PBR house is visible');
   assert(frame.shadow>frame.width*frame.height*.001,'Contact and cast shadows remain translucent');
   if(full&&row.name==='new-mexico'){
    await brush(page,[[.364,.437],[.37,.477],[.375,.52],[.383,.573]],4);
    const occluded=await pixels(page);
    assert(occluded.clear>frame.clear,'Foreground paint retains part of the photographed fence');
    await page.locator('#siteMaskMode').uncheck();
   }
   const [download]=await Promise.all([page.waitForEvent('download',timeout),page.locator('#siteSave').click()]);
   assert(download.suggestedFilename().includes(geometryHash.slice(0,12)));
   await download.saveAs(path.join(evidence,row.name+'-export.png'));
   await set(page,{});
   await shot(page,row.name+'-after');
   report.push({name:row.name,readyMs,elapsedMs:Math.round(performance.now()-t),frame});
  }
  if(full){
   const prior=await pixels(page);
   const [x0,y0,x1,y1]=prior.rect;
   await brush(page,[[(x0+x1)/2,(y0+y1)/2],[(x0+x1)/2,y1]],14);
   const masked=await pixels(page);
   assert(masked.clear>prior.clear,'Brush restores original foreground pixels');
   await page.locator('#siteMaskUndo').click();
   await set(page,{});
   assert.equal((await pixels(page)).clear,prior.clear,'Undo restores the unmasked composite');
   await page.locator('#siteHorizonPick').click();
   const surface=page.locator('#siteHouse');
   await surface.scrollIntoViewIfNeeded();
   const box=await surface.boundingBox();
   await page.mouse.click(box.x+box.width*.15,box.y+box.height*.40);
   await page.mouse.click(box.x+box.width*.75,box.y+box.height*.45);
   assert.equal(await page.locator('#siteHorizon').inputValue(),'43');
   assert(Number(await page.locator('#siteRoll').inputValue())>0);
   await set(page,{scale:42});
   assert((await pixels(page)).solid<prior.solid,'Camera and scale controls change the projected footprint');
  }
  await page.locator('#siteClose').click();
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),geometryHash);
  assert.deepEqual(hashes(requests),[geometryHash]);
  assert.equal(requests.filter(url=>url.includes('/api/house-assets/')).length,3,'Replacing a photo keeps the same verified asset instance');
  assert(requests.every(url=>url.startsWith(origin)||url.startsWith('blob:')));
  assert.deepEqual(errors,[]);
  assert(!failedResponses.some(([,url])=>url.includes('/api/house-assets/')||url.includes('site-montage')));
  if(full){
   const photo=await page.locator('#sitePhoto').getAttribute('src');
   const asset='**/api/house-assets/'+geometryHash+'/roof.glb';
   await page.route(asset,async route=>{
    const response=await route.fetch();
    const bytes=await response.body();
    bytes[bytes.length-1]^=1;
    await route.fulfill({response,body:bytes});
   });
   await page.locator('#siteOpen').click();
   await page.locator('#siteDialog[data-montage-state="error"]').waitFor(timeout);
   assert(await page.locator('#siteHouse').isHidden());
   assert(await page.locator('#siteSave').isDisabled());
   assert.equal(await page.locator('#sitePhoto').getAttribute('src'),photo);
   await page.unroute(asset);
   await page.locator('#siteRetry').click();
   await ready(page).waitFor(timeout);
   assert.equal(await ready(page).getAttribute('data-geometry-hash'),geometryHash);
  }
  const outcomes={width,hash:geometryHash,generated:Boolean(replay),report,foregroundTest:full,horizonTest:full,digestRejection:full,warnings,failedResponses};
  await fs.writeFile(path.join(evidence,'results.json'),JSON.stringify(outcomes,null,2));
  console.log(JSON.stringify(outcomes));
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
