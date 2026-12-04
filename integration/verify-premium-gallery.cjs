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
const photo=process.env.IRGE_GALLERY_SITE_PHOTO;
const learned=process.env.IRGE_GALLERY_LEARNED==='1';

async function main(){
 assert(origin&&out&&new URL(origin).hostname==='127.0.0.1','Use a loopback server URL and an evidence directory');
 await fs.mkdir(out,{recursive:true});
 const replay=replayPath&&JSON.parse(await fs.readFile(replayPath,'utf8'));
 const args=process.env.IRGE_CPU_CAPTURE==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:
  process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[];
 const browser=safari?await webkit.launch():await chromium.launch({channel:'chrome',args});
 const viewport={width,height:mobile?844:900};
 const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',
  ...(process.env.IRGE_GALLERY_RECORD==='1'&&{recordVideo:{dir:out,size:viewport}})});
 const resolves=[],assets=[],images=[],transitions=[],errors=[],network=[];
 const data={width,engine:safari?'webkit':'chromium',transitions,previews:[]};
 const write=async()=>{
  const current=path.join(out,'gallery.json'),next=current+'.tmp';
  await fs.writeFile(next,JSON.stringify(data,null,2)+'\n',{flush:true});
  await fs.rename(next,current);
 };
 const capture=name=>page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
 const clock=performance.now();
 const step=name=>{(data.timeline??=[]).push({name,seconds:Math.round((performance.now()-clock)/100)/10});};
 const route=pathname=>page.waitForResponse(response=>new URL(response.url()).pathname===pathname,short);
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{
  const url=new URL(request.url()).pathname;
  if(/^https?:/.test(request.url()))network.push({url:request.url(),method:request.method()});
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
  step('questionnaire');await capture('00-questionnaire');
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
  if(learned){
   assert.equal(offer.initialCount,0);
   assert(offer.rows.every(row=>row.generation?.kind==='learned'&&row.generation.rehearsal===false));
   data.generation=offer.rows.map(row=>row.generation);
  }
  if(replay)assert.equal(offer.reused,true);
  const expected=offer.rows.map((row,i)=>{
   const item=offer.houseJobs[i];
   assert.equal(item.planId,row.id);
   assert.equal(item.geometryHash,hash(canonical(row.plan)));
   return item.geometryHash;
  });
  data.requestId=offer.requestId;data.offerKey=offer.key;data.expected=expected;await write();
  await page.locator('#offerProgressBar').waitFor(short);
  step('preparation');await capture('01-preparation');
  if(!await page.locator('#offerGallery').isVisible())await page.locator('#offerBrowse').click();
  if(learned)assert.equal(await page.locator('.offer-origin').filter({hasText:'План от обученной модели'}).count(),5);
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
  step('previews-ready');await capture('02-exteriors');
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
  if(learned){
   assert.equal(new Set(expected).size,5);
   data.verifiedAssets=[];
   for(const [i,row] of offer.rows.entries()){
    const response=await fetch(origin+'/api/houses/resolve',{method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({offerKey:offer.key,planId:row.id})});
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.status,'asset');
    assert.equal(result.houseSpec.hash,expected[i]);
    assert.equal(result.assetVersion,data.previews[i].version);
    assert.deepEqual(result.generation,row.generation);
    for(const {url,byteLength,sha256} of [result.asset.model,result.asset.roof,result.asset.illumination]){
     const assetUrl=new URL(url,origin);
     assert.equal(assetUrl.origin,origin);
     assert(assetUrl.pathname.includes(expected[i]));
     const asset=await fetch(assetUrl);
     assert.equal(asset.status,200);
     const bytes=Buffer.from(await asset.arrayBuffer());
     assert.equal(bytes.length,byteLength);
     assert.equal(hash(bytes),sha256);
     data.verifiedAssets.push({url,byteLength,sha256});
    }
   }
  }
  const [resolution]=await Promise.all([route('/api/houses/resolve'),page.locator('[data-offer-index="4"] .offer-explore').click()]);
  const selected=await resolution.json();
  assert.deepEqual(resolution.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[4].id});
  assert.equal(selected.geometryHash,expected[4]);assert.equal(selected.assetVersion,data.previews[4].version);
  await page.locator('#liveHouse[data-visible=true]').waitFor(short);
  const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
  assert.equal(await frame.evaluate(()=>window.__irgeView().source),expected[4]);
  assert.equal(new Set(assets).size,3);assert(assets.every(url=>url.includes(expected[4])));
  await page.locator('#toWalk').click();
  await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,short);
  const living=selected.houseSpec.p.rooms.findIndex(room=>room.t==='living');
  assert(living>=0);
  const rooms=frame.locator('#rooms-picker');if(!await rooms.evaluate(node=>node.open))await rooms.locator('summary').click();
  await frame.locator('#map').getByRole('button',{name:selected.houseSpec.p.rooms[living].n,exact:true}).click();
  await frame.waitForFunction(room=>window.__irgeView().room===room,living,short);
  step('walkthrough');await capture('07-requested-3d');
  await page.locator('#closeScene').click();
  assert(await page.locator('#workspace').isHidden());
  assert.equal(await page.evaluate(()=>localStorage.getItem('shanyraq-brief-v1')),null);
  await page.locator('[data-offer-index="4"] .offer-approve').click();
  await page.locator('#workspace').waitFor(short);
  data.confirmed=await page.evaluate(()=>JSON.parse(localStorage.getItem('shanyraq-brief-v1')).planId);
  assert.equal(data.confirmed,offer.rows[4].id);assert.deepEqual(errors,[]);
  step('confirmation');await capture('08-confirmed');
  if(photo){
   await page.locator('#siteOpen').click();
   const since=network.length;
   const [siteResolve]=await Promise.all([route('/api/houses/resolve'),page.locator('#siteFile').setInputFiles(photo)]);
   assert.deepEqual(siteResolve.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[4].id});
   const montage=await siteResolve.json();
   assert.equal(montage.geometryHash,selected.geometryHash);
   assert.equal(montage.assetVersion,selected.assetVersion);
   assert.deepEqual(montage.asset,selected.asset);
   const dialog=page.locator('#siteDialog[data-montage-state=ready]');await dialog.waitFor(short);
   assert.equal(await dialog.getAttribute('data-geometry-hash'),expected[4]);
   assert.equal(await dialog.getAttribute('data-asset-version'),selected.assetVersion);
   await page.locator('#siteOriginal').check();
   step('site-photo');await page.locator('#siteScene').screenshot({path:path.join(out,'09-original-site.png')});
   await page.locator('#siteOriginal').uncheck();
   await page.evaluate(()=>{
    const settings={X:43,Y:63,Scale:64,Angle:-18,Horizon:46,Sun:138,Elevation:44,Warmth:9,Softness:28};
    for(const [name,value] of Object.entries(settings)){
     const input=document.getElementById('site'+name);input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
    }
   });
   const canvas=page.locator('#siteHouse');
   await page.waitForFunction(()=>{
    const c=document.getElementById('siteHouse');return c.width>300&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((value,i)=>i%4===3&&value>0);
   },null,short);
   const pixels=await canvas.evaluate(c=>{
    const bytes=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let clear=0,shadow=0,solid=0;
    for(let i=3;i<bytes.length;i+=4){const a=bytes[i];if(!a)clear++;else if(a<220)shadow++;else solid++;}
    return {width:c.width,height:c.height,clear,solid,shadow};
   });
   assert(pixels.clear>pixels.width*pixels.height*.5&&pixels.solid>100&&pixels.shadow>100);
   step('placement');await page.locator('#siteScene').screenshot({path:path.join(out,'10-placed-house.png')});
   const [png]=await Promise.all([page.waitForEvent('download',short),page.locator('#siteSave').click()]);
   assert.equal(png.suggestedFilename(),`IRGE-site-${expected[4].slice(0,12)}.png`);
   const file=path.join(out,png.suggestedFilename());await png.saveAs(file);
   const bytes=await fs.readFile(file);
   assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert(Math.max(bytes.readUInt32BE(16),bytes.readUInt32BE(20))<=2400);
   const montageTraffic=network.slice(since);
   assert(montageTraffic.every(({url})=>new URL(url).origin===origin));
   assert.deepEqual(montageTraffic.filter(q=>q.method==='POST').map(q=>new URL(q.url).pathname),['/api/houses/resolve']);
   data.montage={geometryHash:montage.geometryHash,assetVersion:montage.assetVersion,assetDigests:montage.asset,pixels,
    png:{name:png.suggestedFilename(),bytes:bytes.length,sha256:hash(bytes),width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)},photoUploaded:false};
   step('png-export');await capture('11-png-export');
  }
  assert.deepEqual(errors,[]);
  await write();
  console.log(`PASS ${width}px: five exact facades and interiors, compare modes, 10 preview downloads, walkthrough and confirmation${photo?', exact local montage and PNG':''}`);
 }finally{
  const video=page.video();await page.close();if(video)await video.saveAs(path.join(out,'gallery.webm'));
  await browser.close();
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
