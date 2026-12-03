'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const {manifest:{geometryHash:reference}}=require('./graphics-manifests.json').find(row=>row.area===118);
const pilot='f27ff489ac55a05b3938f338a6958a1b8a0bbc1219ede24e31ac51b9ce67ee6c';
const [origin,offlineArg]=process.argv.slice(2);
const timeout={timeout:60000};
const snapshot=frame=>frame.evaluate(()=>window.__irgeView());

async function offline(browser,folder) {
  const page=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
  const requests=[],errors=[];
  page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url());});
  page.on('pageerror',error=>errors.push(error.message));
  try {
    const menu=pathToFileURL(path.join(folder,'index.html')).href;
    await page.goto(menu);
    const links=await page.locator('main a').evaluateAll(nodes=>nodes.map(node=>node.href));
    assert([8,9].includes(links.length));
    for(const item of links) await fs.stat(new URL(item));
    await page.screenshot({path:path.resolve(__dirname,'../dist/evidence/competition-offline-menu.jpg')});
    await page.getByRole('link',{name:/проверенный показ/}).click();
    await page.locator('#tourSceneSource[data-source=geometry-render]').waitFor(timeout);
    await page.getByRole('button',{name:'Зайти внутрь',exact:true}).click();
    await page.getByRole('button',{name:'В гостиную',exact:true}).click();
    await page.getByRole('button',{name:'Открыть 2D-план',exact:true}).click();
    assert.match(await page.locator('#plan').innerText(),/Гостиная/);
    await page.goto(menu);
    await page.locator('a[href$="118-PBR.html"]').click();
    await page.waitForFunction(hash=>window.__irgeView?.()?.ready&&window.__irgeView().source===hash,reference,timeout);
    await page.locator('#go').click(timeout);
    await page.waitForFunction(()=>window.__irgeView().room===2&&document.getElementById('go').textContent==='Пройти в гостиную',null,timeout);
    await page.goto(menu);
    await page.locator('a[href$="118-Reference.html"]').click();
    await page.waitForFunction(hash=>window.__irgeView?.()?.ready&&window.__irgeView().source===hash,reference,timeout);
    assert.equal((await snapshot(page)).lightmapped,false);
    await page.goto(menu);
    await page.getByRole('link',{name:/155,66/}).click();
    await page.waitForFunction(hash=>window.__irgeView?.()?.ready&&window.__irgeView().source===hash,pilot,timeout);
    await page.locator('[data-mode-button=aerial]').click();
    await page.locator('#roof').click();
    await page.screenshot({path:path.resolve(__dirname,'../dist/evidence/155.66-pilot-cutaway.jpg')});
    await page.locator('#map').getByRole('button',{name:'Гостиная',exact:true}).click();
    await page.waitForTimeout(350);
    await page.screenshot({path:path.resolve(__dirname,'../dist/evidence/155.66-pilot-living.jpg')});
    if(links.length===9) {
      await page.goto(menu);
      await page.getByRole('link',{name:/163,63/}).click();
      const pilot4='169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8';
      await page.waitForFunction(hash=>window.__irgeView?.()?.ready&&window.__irgeView().source===hash,pilot4,timeout);
      await page.locator('#go').click(timeout);
      await page.waitForFunction(()=>window.__irgeView().room===2&&document.getElementById('go').textContent==='Пройти в гостиную',null,timeout);
      await page.locator('[data-mode-button=aerial]').click();
      await page.locator('#roof').click();
      await page.screenshot({path:path.resolve(__dirname,'../dist/evidence/163.63-pilot-cutaway.jpg')});
    }
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
    console.log('Extracted menu: verified pitch, live PBR walk, same-hash reference, and published ML research with zero network requests');
  } finally {await page.close();}
}

async function narrow(browser,width) {
  const page=await browser.newPage({viewport:{width,height:820},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const thirdParty=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(/^https?:$/.test(url.protocol)&&url.origin!==new URL(origin).origin) {
        thirdParty.push(url.hostname);return route.abort();
      }
      return route.continue();
    });
    await page.goto(origin);
    await page.locator('#writtenBrief').click();
    await page.locator('#houseDescription').fill('Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.');
    await page.locator('#describeForm button[type=submit]').click();
    const [reply]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/plans/match')),page.locator('#projectIntake button[type=submit]').click()]);
    const offer=await reply.json();
    const index=offer.rows.findIndex(row=>row.id==='house-'+reference);
    assert(index>=0);
    await page.locator('#variants [data-v="'+index+'"]').click();
    const identity=()=>page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected]));
    assert.equal(await identity(),reference);
    await page.locator('#workspaceExplore').click();
    await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
    const frame=page.frames().find(frame=>new URL(frame.url()).pathname==='/viewer/irge.html');
    const initial=await snapshot(frame);
    assert.equal(initial.source,reference);
    assert.equal(initial.probes,0);
    await page.locator('#toWalk').click();
    await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,timeout);
    const before=await snapshot(frame);
    await frame.locator('[data-walk=w]').tap();
    await frame.waitForFunction(pos=>Math.hypot(...window.__irgeView().position.map((value,i)=>value-pos[i]))>.02,before.position,timeout);
    await page.locator('#toFlight').click();
    await frame.waitForFunction(()=>window.__irgeView().mode==='fly',null,timeout);
    await page.setViewportSize({width:820,height:width});
    await frame.waitForFunction(()=>innerWidth>innerHeight,null,timeout);
    assert.equal((await snapshot(frame)).source,reference);
    await page.setViewportSize({width,height:820});
    await page.locator('#assetQuality').click();
    await page.locator('#liveHouse[src*="assets=reference"][data-visible=true]').waitFor(timeout);
    const fallback=page.frames().find(frame=>frame.url().includes('assets=reference'));
    assert.equal((await snapshot(fallback)).source,reference);
    assert.equal((await snapshot(fallback)).lightmapped,false);
    await page.locator('#closeScene').click();
    assert.equal(await identity(),reference);
    await page.locator('#workspacePlan').click();
    await page.locator('#planZoomIn').click();
    assert.equal(await page.locator('#planScale').textContent(),'125%');
    const scrolled=await page.locator('#plan').evaluate(plan=>{plan.scrollLeft=100;plan.scrollTop=100;return plan.scrollLeft+plan.scrollTop;});
    assert(scrolled>0);
    await page.locator('#compareOpen').click();
    await page.locator('#compareDialog[open]').waitFor(timeout);
    await page.keyboard.press('Escape');
    const alternative=offer.rows.findIndex(row=>row.id!=='house-'+reference);
    await page.locator('#variants [data-v="'+alternative+'"]').click();
    assert.equal(await page.locator('#planScale').textContent(),'100%');
    assert.notEqual(await identity(),reference);
    await page.locator('#assistantOpen').click();
    await page.locator('#assistantDrawer[open] #chatInput').waitFor(timeout);
    await page.keyboard.press('Escape');
    assert.deepEqual(thirdParty,[]);
    assert.deepEqual(errors,[]);
    console.log(width+' px: exact fallback, walk tap, flight rotation, plan zoom/reset, comparison and Architect; zero external requests');
  } finally {await page.close();}
}

async function main() {
  assert(origin&&offlineArg,'Usage: node integration/verify-competition.cjs <local packaged origin> <extracted offline folder>');
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  try {
    await offline(browser,path.resolve(offlineArg));
    if(!process.argv.includes('--offline-only')) for(const width of [320,390]) await narrow(browser,width);
  } finally {await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
