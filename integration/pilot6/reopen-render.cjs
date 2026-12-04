'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {verify}=require('../verify-customer-assets.cjs');
const {run}=require('./verify-product.cjs');
const P=require('../../research/pilot6/protocol.cjs');

const files=['baked.glb','roof.glb','illumination.png'];
const action={timeout:55000};
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));

async function stage(release,dir,render,spec) {
  const {openQueue}=require(path.join(release,'release/backend/factory-queue.cjs'));
  const {rendererVersion}=require(path.join(release,'release/backend/generation.cjs'));
  const {createManifest}=require(path.join(release,'release/backend/house-assets.cjs'));
  const id=randomUUID(), worker='verified-external-render';
  const destination=path.join(dir,'bundles',id,'house-'+spec.hash);
  await fs.mkdir(destination,{recursive:true});
  for(const name of ['house-spec.json','build-report.json',...files]) {
    await fs.copyFile(path.join(render,name),path.join(destination,name));
  }
  const manifest=createManifest(destination,spec);
  P.write(path.join(destination,'house-assets.json'),{...manifest,renderer:rendererVersion,profile:'pbr'});
  const queue=openQueue(dir);
  try{
    queue.heartbeat(worker);
    const selected=queue.selection(spec).job;
    const claimed=queue.claim(worker);
    assert.equal(selected.id,claimed.id);
    const sizes=Object.fromEntries(await Promise.all(files.map(async name=>
      [name,(await fs.stat(path.join(destination,name))).size])));
    assert(queue.finish(claimed.id,worker,{artifactId:id,renderer:rendererVersion,sizes},null));
    queue.offline(worker);
    return {jobId:claimed.public_id,assets:manifest.files};
  }finally{queue.close();}
}

async function screenshots(release,origin,match,request,spec,expected,out) {
  const {chromium}=require(process.env.IRGE_PLAYWRIGHT||path.join(release,'viewer/source/node_modules/playwright-core'));
  const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1400,height:900},reducedMotion:'reduce'});
    const sceneRequests=[], errors=[];
    const api=pathname=>page.waitForResponse(res=>new URL(res.url()).pathname===pathname,action);
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>{if(new URL(req.url()).pathname.startsWith('/api/house-assets/'))sceneRequests.push(req.url());});
    await page.route(origin+'/api/plans/match',route=>{
      const body=route.request().postDataJSON();
      assert.deepEqual(body.brief,request.brief);
      return route.continue({postData:JSON.stringify({...body,requestId:request.requestId})});
    });
    await page.goto(origin);
    await page.locator('#describeOpen').click();
    await page.locator('#houseDescription').fill('Нас трое, 72 м², 2 спальни, 1 санузел, нужна котельная.');
    await page.locator('#describeForm button[type=submit]').click();
    await page.locator('#intakeRate').fill('300000');
    await page.locator('#intakeLimits summary').click();
    await page.locator('#intakeWidth').fill('20');
    await page.locator('#intakeDepth').fill('20');
    const [response]=await Promise.all([api('/api/plans/match'),page.locator('#projectIntake button[type=submit]').click()]);
    const offer=await response.json();
    assert.equal(offer.reused,true);
    assert.equal(offer.key,match.key);
    assert.equal(offer.rows[0].generation.geometryHash,spec.hash);
    const browse=page.locator('#offerBrowse');
    if(!await page.locator('#offerGallery').isVisible()&&await browse.isVisible())await browse.click();
    const house=page.locator('[data-offer-index="0"]');
    await house.locator('.offer-photo:not([hidden])').waitFor(action);
    assert.deepEqual(sceneRequests,[]);
    await page.screenshot({path:path.join(out,'cached-gallery.png')});
    const [result]=await Promise.all([api('/api/houses/resolve'),house.locator('.offer-explore').click()]);
    const selected=await result.json();
    assert.equal(selected.assetVersion,expected.assetVersion);
    assert.equal(selected.geometryHash,spec.hash);
    assert.deepEqual(selected.generation,match.rows[0].generation);
    await page.locator('#liveHouse[data-visible=true]').waitFor(action);
    const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
    assert(frame);
    await frame.waitForFunction(hash=>window.__irgeView?.()?.source===hash&&window.__irgeView().lightmapped,spec.hash,action);
    await page.locator('#toWalk').click();
    await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,action);
    const living=spec.p.rooms.findIndex(room=>room.t==='living');
    const picker=frame.locator('#rooms-picker');
    if(!await picker.evaluate(node=>node.open))await picker.locator('summary').click();
    await frame.locator('#map').getByRole('button',{name:spec.p.rooms[living].n,exact:true}).click();
    await frame.waitForFunction(index=>window.__irgeView().room===index,living,action);
    assert.equal(new Set(sceneRequests).size,3);
    assert(sceneRequests.every(url=>new URL(url).pathname.includes(spec.hash)));
    assert.deepEqual(errors,[]);
    await page.screenshot({path:path.join(out,'questionnaire-walkthrough.png')});
    return {browser:browser.version(),galleryWithNo3dTransfer:true,walkedToLivingRoom:true,sceneAssetRequests:3};
  }finally{await browser.close();}
}

async function main(releaseArg,original,render,previews,out) {
  assert(releaseArg&&original&&render&&previews&&out,
    'Usage: reopen-render.cjs <candidate> <questionnaire proof directory> <house 1 render> <preview directory> <new output directory>');
  const release=path.resolve(releaseArg);
  const recorded=await read(path.join(original,'product.json'));
  const {request,houses}=recorded.pilot6;
  const {spec,report,files:rendered}=await verify(render,path.join(original,'house-1/house-spec.json'));
  assert.equal(report.samples,256);
  assert.equal(spec.hash,houses[0].geometryHash);
  const state=path.join(out,'offers'),factory=path.join(out,'factory');
  await fs.mkdir(out,{recursive:false});
  await fs.cp(path.join(original,'state'),state,{recursive:true});
  const staged=await stage(release,factory,render,spec);
  await run(release,state,'pilot6',async(origin,post)=>{
    const offer=await post('/api/plans/match',request);
    assert.equal(offer.reused,true);
    assert.deepEqual(offer.rows.map(row=>row.generation.geometryHash),houses.map(row=>row.geometryHash));
    const selection={offerKey:offer.key,planId:offer.rows[0].id};
    const result=await post('/api/houses/resolve',selection);
    assert.equal(result.status,'asset');
    assert.deepEqual(result.houseSpec,spec);
    assert.deepEqual(result.generation,houses[0].generation);
    assert.equal(result.job.id,staged.jobId);
    assert.equal(result.preview.status,'ready');
    assert.equal(result.assetVersion,result.preview.assetVersion);
    const digests={};
    for(const [role,descriptor] of Object.entries({model:result.asset.model,roof:result.asset.roof,
      illumination:result.asset.illumination,...result.preview.images})){
      const url=new URL(descriptor.url,origin);
      assert.equal(url.origin,origin);
      assert(url.pathname.includes(spec.hash));
      const response=await fetch(url);
      assert.equal(response.status,200);
      const bytes=Buffer.from(await response.arrayBuffer()),etag=response.headers.get('etag');
      assert.equal(bytes.length,descriptor.byteLength);
      assert.equal(P.digest(bytes),descriptor.sha256);
      assert(etag);
      const conditional=await fetch(url,{headers:{'If-None-Match':etag}});
      assert.equal(conditional.status,304);
      digests[role]={sha256:descriptor.sha256,bytes:bytes.length,conditionalStatus:304};
    }
    const browser=await screenshots(release,origin,offer,request,spec,result,out);
    P.write(path.join(out,'reopen.json'),{geometryHash:spec.hash,assetVersion:result.assetVersion,
      generation:result.generation,report,rendered,digests,browser,usedSavedOffer:true,
      importedVerifiedExternalRender:true});
  },{IRGE_FACTORY_DIR:path.resolve(factory),IRGE_PREVIEW_DIR:path.resolve(previews)});
}

if(require.main===module)main(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
