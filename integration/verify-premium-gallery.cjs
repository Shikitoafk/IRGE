'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium,webkit}=require(process.env.IRGE_PLAYWRIGHT||'../viewer/source/node_modules/playwright-core');
const {canonical}=require('../panorama-plan');
const [origin,out,replayPath]=process.argv.slice(2);
const width=Number(process.env.IRGE_GALLERY_WIDTH||1440),mobile=width<600;
const safari=process.env.IRGE_GALLERY_BROWSER==='webkit';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const short={timeout:60000},long={timeout:15*60*1000};
const invalidPreview=process.env.IRGE_GALLERY_BAD_PREVIEW;
const expectBad=invalidPreview==='1'||invalidPreview==='version';

async function main(){
 assert(origin&&out&&new URL(origin).hostname==='127.0.0.1','Use a loopback server URL and an evidence directory');
 await fs.mkdir(out,{recursive:true});
 const replay=replayPath&&JSON.parse(await fs.readFile(replayPath,'utf8'));
 const browser=safari?await webkit.launch():await chromium.launch({channel:'chrome',args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
 const viewport={width,height:mobile?844:900};
 const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',
  ...(process.env.IRGE_GALLERY_RECORD==='1'&&{recordVideo:{dir:out,size:viewport}})});
 const resolves=[],assets=[],images=[],transitions=[],errors=[];
 const data={width,engine:safari?'webkit':'chromium',transitions,previews:[]};
 const write=()=>fs.writeFile(path.join(out,'gallery.json'),JSON.stringify(data,null,2)+'\n');
 const capture=name=>page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
 const route=pathname=>page.waitForResponse(response=>new URL(response.url()).pathname===pathname,short);
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{
  const url=new URL(request.url()).pathname;
  if(url==='/api/houses/resolve')resolves.push(request.postDataJSON());
  if(url.startsWith('/api/house-assets/'))assets.push(url);
  if(url.startsWith('/api/house-previews/'))images.push(url);
 });
 page.on('response',response=>{
  if(!new URL(response.url()).pathname.startsWith('/api/house-jobs/'))return;
  response.json().then(({job})=>{if(job)transitions.push({id:job.id,hash:job.geometryHash,stage:job.stage,preview:job.preview?.status});}).catch(()=>{});
 });
 if(replay)await page.route(origin+'/api/plans/match',async request=>{
  const body=request.request().postDataJSON();
  const postData=JSON.stringify({...body,requestId:replay.requestId});
  if(invalidPreview!=='version')return request.continue({postData});
  const response=await request.fetch({postData}),result=await response.json();
  result.houseJobs[0].assetVersion='a'.repeat(64);
  return request.fulfill({response,json:result});
 });
 const targetHash=replay?.houses?.[0]?.geometryHash??replay?.expected?.[0];
 if(invalidPreview==='1'){
  assert(targetHash,'The corruption check requires a recorded offer');
  await page.route('**/api/house-previews/**',async request=>{
  if(!targetHash||!request.request().url().includes(targetHash))return request.continue();
  const response=await request.fetch(),bytes=await response.body();
  bytes[bytes.length-1]^=1;
  return request.fulfill({response,body:bytes});
  });
 }
 try{
  await page.goto(origin);
  await page.locator('#describeOpen').click();
  await page.locator('#houseDescription').fill('Нас четверо, 60 м², 2 спальни, 1 санузел, без котельной.');
  await page.locator('#describeForm button[type=submit]').click();
  await page.locator('#intakeRate').fill('300000');
  await page.locator('#intakeLimits summary').click();
  await page.locator('#intakeWidth').fill('20');await page.locator('#intakeDepth').fill('20');
  const [matched]=await Promise.all([route('/api/plans/match'),page.locator('#projectIntake button[type=submit]').click()]);
  const offer=await matched.json();
  assert.equal(offer.rows.length,5);
  assert.equal(offer.houseJobs.length,5);
  if(replay)assert.equal(offer.reused,true);
  const expected=offer.rows.map((row,i)=>{
   const item=offer.houseJobs[i];
   assert.equal(item.planId,row.id);
   assert.equal(item.geometryHash,hash(canonical(row.plan)));
   return item.geometryHash;
  });
  data.requestId=offer.requestId;data.offerKey=offer.key;data.expected=expected;await write();
  await page.locator('#offerProgressBar').waitFor(short);
  await capture('01-preparation');
  if(!await page.locator('#offerGallery').isVisible())await page.locator('#offerBrowse').click();
  await page.locator('#offerProgressBar[value="5"]').waitFor(long);
  await page.waitForFunction(count=>document.querySelectorAll('.offer-photo:not([hidden])').length===count,expectBad?4:5,long);
  if(expectBad){
   await page.locator('[data-offer-index="0"] .offer-media-caption').filter({hasText:'кадр недоступен'}).waitFor(short);
   assert(await page.locator('[data-offer-index="0"] .offer-plan').isVisible());
   assert.deepEqual(assets,[]);
   if(invalidPreview==='version')assert(images.every(url=>!url.includes(targetHash)));
   await capture('02-invalid-preview-fallback');
   assert.deepEqual(errors,[]);data.invalidPreviewRejected=invalidPreview==='1'?'byte digest':'asset version';await write();
   console.log(`PASS ${width}px: invalid ${data.invalidPreviewRejected} rejected; the exact plan stays visible and no scene is downloaded`);
   return;
  }
  await capture('02-exteriors');
  for(const [role,file] of [['exterior','02-exteriors'],['interior','03-interiors']]){
   await page.locator(`#offerViewModes [data-preview=${role}]`).click();
   await page.waitForFunction(({prefix,role})=>[...document.querySelectorAll('.offer-photo')].every(photo=>!photo.hidden&&photo.alt.startsWith(prefix[role])),
    {prefix:{exterior:'Фасад',interior:'Интерьер'},role},long);
   await capture(file);
  }
  await page.locator('#offerCompare').click();
  await page.locator('#compareDialog:modal').waitFor(short);
  for(const [mode,label] of [['exterior','04-compare-exterior'],['interior','05-compare-interior']]){
   await page.locator(`#pairViewModes [data-preview=${mode}]`).click();
   assert.equal(await page.locator('#pairPlans img:visible').count(),2);
   await capture(label);
  }
  await page.locator('#pairViewModes [data-preview=plan]').click();
  assert.equal(await page.locator('#pairPlans svg').count(),2);
  assert.match(await page.locator('#pairStats').textContent(),/18.000.000/);
  await capture('06-compare-plans');
  await page.getByRole('button',{name:'Закрыть сравнение'}).click();
  assert.deepEqual(resolves,[]);assert.deepEqual(assets,[]);
  assert.equal(new Set(images).size,10);
  for(const house of expected){
   const urls=[...new Set(images)].filter(url=>url.includes(house));
   assert.equal(urls.length,2);assert.equal(urls[0].split('/')[4],urls[1].split('/')[4]);
   data.previews.push({hash:house,version:urls[0].split('/')[4]});
  }
  if(!replay)assert(transitions.some(item=>item.preview==='pending'),'Capture should be visible as pending in the real job feed');
  const [resolution]=await Promise.all([route('/api/houses/resolve'),page.locator('[data-offer-index="4"] .offer-explore').click()]);
  const selected=await resolution.json();
  assert.deepEqual(resolution.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[4].id});
  assert.equal(selected.geometryHash,expected[4]);assert.equal(selected.assetVersion,data.previews[4].version);
  await page.locator('#liveHouse[data-visible=true]').waitFor(short);
  const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
  assert.equal(await frame.evaluate(()=>window.__irgeView().source),expected[4]);
  assert.equal(new Set(assets).size,3);assert(assets.every(url=>url.includes(expected[4])));
  await capture('07-requested-3d');
  await page.locator('#closeScene').click();
  assert(await page.locator('#workspace').isHidden());
  assert.equal(await page.evaluate(()=>localStorage.getItem('shanyraq-brief-v1')),null);
  await page.locator('[data-offer-index="4"] .offer-approve').click();
  await page.locator('#workspace').waitFor(short);
  data.confirmed=await page.evaluate(()=>JSON.parse(localStorage.getItem('shanyraq-brief-v1')).planId);
  assert.equal(data.confirmed,offer.rows[4].id);assert.deepEqual(errors,[]);
  await capture('08-confirmed');
  await write();
  console.log(`PASS ${width}px: five exact facades and interiors, compare modes, 10 preview downloads, on-demand 3D and confirmation`);
 }finally{
  const video=page.video();await page.close();if(video)await video.saveAs(path.join(out,'gallery.webm'));
  await browser.close();
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
