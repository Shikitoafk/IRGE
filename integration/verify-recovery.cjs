'use strict';

const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const {manifest:{geometryHash:hash}}=require('./graphics-manifests.json').find(item=>item.area===118);

const site=process.argv[2]??'http://127.0.0.1:18796';
const timeout={timeout:45000};
const snapshot=frame=>frame.evaluate(()=>window.__irgeView());

async function hosted(page,reference) {
  await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
  const frame=page.frames().find(frame=>frame.url().includes('/viewer/irge.html'));
  assert(frame,'Detailed viewer exists');
  assert.equal((await snapshot(frame)).source,hash);
  assert.equal((await snapshot(frame)).lightmapped,!reference);
  return frame;
}

async function lose(frame,delay) {
  await frame.locator('#screen').evaluate((canvas,delay)=>{
    const ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if(!ext) throw Error('This device does not expose WEBGL_lose_context');
    if(delay!==null) canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),delay),{once:true});
    ext.loseContext();
  },delay);
}

async function verifyFallback(page) {
  await page.goto(new URL('/',site).href);
  assert(await page.evaluate(()=>isSecureContext&&Boolean(crypto.subtle)),'Browser requires a secure context');
  await page.locator('#writtenBrief').click();
  await page.locator('#houseDescription').fill('Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.');
  await page.locator('#describeForm button[type=submit]').click();
  const match=page.waitForResponse(res=>res.url().endsWith('/api/plans/match'),timeout);
  await page.locator('#projectIntake button[type=submit]').click();
  const offer=await (await match).json();
  const index=offer.rows.findIndex(row=>row.id==='house-'+hash);
  assert(index>=0);
  await page.locator('#variants [data-v="'+index+'"]').click();
  await page.locator('#workspaceExplore').click();
  const pbr=await hosted(page,false);
  await page.locator('#toDollhouse').click();
  await pbr.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible,null,timeout);
  const before=await snapshot(pbr);
  assert.equal(before.materialTextureLimit,768);
  const start=performance.now();
  await lose(pbr,300);
  await pbr.waitForFunction(frames=>window.__irgeView().ready&&window.__irgeView().frames>frames,before.frames,timeout);
  const after=await snapshot(pbr);
  assert.equal(after.roofVisible,false);
  assert.equal(after.probeRooms,before.probeRooms);
  assert.equal(after.probes,0,'An exterior recovery does not eagerly rebuild room reflections');
  assert.equal(after.source,hash);
  console.log('Recovered cutaway after context loss in '+Math.round(performance.now()-start)+' ms');

  await lose(pbr,null);
  await page.locator('#liveHouse[src*="assets=reference"][data-visible=true]').waitFor(timeout);
  const legacy=await hosted(page,true);
  await lose(legacy,null);
  await page.locator('#assetRetry').waitFor(timeout);
  assert(await page.locator('#view').isVisible(),'Selected technical model remains usable');
  assert.equal(await page.locator('#liveHouse').count(),0);
  await page.locator('#to2d').click();
  assert.match(await page.locator('#plan').innerText(),/Гостиная/);
  await page.locator('#to3d').click();
  await page.locator('#assetRetry').click();
  await hosted(page,false);
  console.log('Permanent loss switched to the same reference house, then to its technical plan; retry restored PBR');
}

async function offlineRetry(page) {
  const html=path.resolve(__dirname,'../dist/offline/IRGE-118-PBR.html');
  const network=[];
  page.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url());});
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction(()=>window.__irgeView?.()?.ready,null,timeout);
  await lose(page.mainFrame(),null);
  await page.locator('#retry-scene').waitFor(timeout);
  await Promise.all([page.waitForEvent('load',timeout),page.locator('#retry-scene').click()]);
  await page.waitForFunction(hash=>window.__irgeView?.()?.ready&&window.__irgeView().source===hash,hash,timeout);
  assert.deepEqual(network,[]);
  console.log('Offline context loss exposed a retry button and reloaded the same house without network');
}

async function main() {
  const args=process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[];
  if(process.env.IRGE_TEST_TLS_PIN) args.push('--ignore-certificate-errors-spki-list='+process.env.IRGE_TEST_TLS_PIN);
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,args});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
    try { await verifyFallback(page); } finally { await page.close(); }
    const offline=await browser.newPage();
    try { await offlineRetry(offline); } finally { await offline.close(); }
  } finally { await browser.close(); }
}

main().catch(error=>{ console.error(error); process.exitCode=1; });
