'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const {pack}=require('./package-viewer.cjs');
const {createNavigation}=require('./navigation.cjs');

const [frontArg,backArg,offlineArg]=process.argv.slice(2);
const frontend=path.resolve(frontArg||'../IRGE');
const backend=path.resolve(backArg||'../IRGE-backend');
const build=path.join(__dirname,'build');
const evidence=path.join(__dirname,'evidence');
const {createServer}=require(path.join(backend,'server.cjs'));
const cases=[
  [96,2,'a4f0bbd48f16d1ac294b64f91fb02a5b813280c952f78dc1415e1ca3c49e028b'],
  [118,3,'1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406'],
  [160,4,'f37d6196a4b629cdfe67f1b57b6822eb08743b3f0767465144fb0e75745f95a5'],
];
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.webp':'image/webp',
  '.woff':'font/woff','.mp4':'video/mp4','.png':'image/png','.txt':'text/plain'};
const timeout={timeout:20000};

function harness(selection,hash) {
  return `<!doctype html><meta charset="utf-8"><title>IRGE viewer browser check</title>
    <style>body{margin:0} iframe{display:block;width:100vw;height:100vh;border:0}</style>
    <div id="stage"></div><script src="/viewer/irge-host.js"></script>
    <script>
    const selection=${JSON.stringify(selection).replaceAll('<','\\u003c')};
    const live=IRGEViewerHost.mount(document.getElementById('stage'),selection,{
      expectedHash:${JSON.stringify(hash)},initialMode:'walk',onStatus:state=>document.body.dataset.status=state
    });
    window.setView=live.mode;
    </script>`;
}

async function post(origin,route,body) {
  const response=await fetch(origin+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal(response.status,200,`${route} returned ${response.status}`);
  return response.json();
}

async function verifyHouse(browser,origin,area,selection) {
  const page=await browser.newPage({viewport:{width:1280,height:760}});
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(req.url().includes('/api/house-assets/'))requests.push(new URL(req.url()).pathname);});
  try {
    await page.goto(`${origin}/__qa/${area}`);
    await page.waitForFunction(()=>document.body.dataset.status==='ready',null,timeout);
    const frame=page.frames().find(f=>f.url().includes('/viewer/irge.html'));
    const state=()=>frame.evaluate(()=>window.__irgeView());
    const spec=selection.houseSpec,nav=createNavigation(spec);
    const initial=await state();
    assert.equal(initial.source,selection.geometryHash);
    assert.deepEqual(requests.sort(),Object.values(selection.asset).flatMap(value=>value.url?[value.url]:[]).sort());
    const mode=async (name,renderMode,roofVisible)=>{
      await page.evaluate(name=>window.setView(name),name);
      await frame.waitForFunction(([mode,roof])=>window.__irgeView().mode===mode&&
        (roof===null||window.__irgeView().roofVisible===roof),[renderMode,roofVisible]);
      await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    };
    const canvas=frame.locator('#screen');
    const snap=async name=>canvas.screenshot({path:path.join(evidence,`${area}-${name}.jpg`),type:'jpeg',quality:91});
    await mode('exterior','aerial',true);
    await snap('overview');
    const before=(await state()).camera;
    await canvas.dragTo(canvas,{sourcePosition:{x:580,y:380},targetPosition:{x:680,y:415}});
    await frame.waitForFunction(before=>Math.hypot(...window.__irgeView().camera.map((n,i)=>n-before[i]))>.3,before);
    await mode('dollhouse','aerial',false);
    await snap('roof-off');
    await mode('plan','plan',false);
    await snap('plan');
    await mode('walk','walk',true);

    await canvas.focus();
    async function hold(key, predicate, arg, duration=18000) {
      await page.keyboard.down(key);
      try {await frame.waitForFunction(predicate,arg,{timeout:duration});}
      catch(error){console.error(`${area} m² holding ${key}`,await state());throw error;}
      finally {await page.keyboard.up(key);}
    }
    const door=spec.p.openings.find(o=>o.kind==='entrance');
    await hold('a',x=>window.__irgeView().position[0]<x,door.from-.36);
    await page.keyboard.down('Shift');
    try {await hold('w',()=>window.__irgeView().position[1]>-.52);}
    finally {await page.keyboard.up('Shift');}
    const until=(await state()).frames+14;
    await hold('w',n=>window.__irgeView().frames>=n,until);
    const wall=await state();
    assert(wall.position[1]<-.12&&wall.room===-1,'WASD camera is stopped by façade');

    await frame.locator('#reset').click();
    await page.keyboard.down('Shift');
    try {await hold('w',()=>window.__irgeView().room===0);}
    finally {await page.keyboard.up('Shift');}
    assert((await state()).position[1]>=0,'WASD camera passed through the real entrance');
    const names=spec.p.rooms.map(room=>room.n);
    for(const [i,name] of names.entries()) {
      await frame.locator('#rooms-picker summary').click();
      await frame.locator('#map').getByRole('button',{name,exact:true}).click();
      assert.equal((await state()).room,i);
      assert(!nav.blocked(...(await state()).position));
      if(['living','kitchen','bed','bath'].includes(spec.p.rooms[i].t)) {
        const nameForPhoto=({'Гостиная':'living','Кухня':'kitchen','Спальня 1':'bedroom',
          'Семейный санузел':'bathroom'})[name];
        if(nameForPhoto) await snap(nameForPhoto);
      }
    }
    assert.deepEqual(errors,[]);
    console.log(`${area} m² API: ${initial.firstFrameMs} ms to first frame; ${names.length} rooms; WASD, façade collision, entrance, orbit, cutaway, plan`);
  } finally {await page.close();}
}

async function verifySite(browser,origin,offer) {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[],frames=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(req.url().includes('/viewer/'))frames.push(req.url());});
  try {
    await page.goto(origin+'/?demo=118&view=3d');
    const exact=offer.rows.findIndex(row=>row.id==='house-'+cases[1][2]);
    await page.evaluate(({offer,exact})=>{applyMatch(offer,exact);}, {offer,exact});
    await page.locator('#to3d').click();
    await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
    const active=page.frames().find(f=>f.url().includes('irge-118.html'));
    assert(await active.evaluate(()=>window.__irgeView().source)===cases[1][2]);
    await page.locator('#toDollhouse').click();
    await active.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible);
    await page.locator('.result-viewer').screenshot({path:path.join(evidence,'118-website-cutaway.jpg'),type:'jpeg',quality:91});
    await page.locator('#toWalk').click();
    await active.waitForFunction(()=>window.__irgeView().mode==='walk'&&window.__irgeView().roofVisible);
    await page.locator('#to2d').click();
    assert.match(await page.locator('#plan').innerText(),/Гостиная/);
    await page.evaluate(()=>{options=[generateCross({area:118,bed:3,bath:2,utility:false},9)];choose(0);});
    await page.locator('#liveHouse').waitFor({state:'detached'});

    frames.length=0;
    await page.goto(origin+'/?demo=118&pitch=1');
    await page.locator('#tourSceneSource[data-source=geometry-render]').waitFor(timeout);
    await page.getByRole('button',{name:'Зайти внутрь',exact:true}).click();
    await page.getByRole('button',{name:'В гостиную',exact:true}).click();
    await page.getByRole('button',{name:'Открыть 2D-план',exact:true}).click();
    assert.match(await page.locator('#plan').innerText(),/Гостиная/);
    assert.deepEqual(frames,[]);
    assert.deepEqual(errors,[]);
    console.log('Frontend checkout: exact 118 m² receives replacement viewer; modes and 2D work; different plan clears view; no viewer in pitch');
  } finally {await page.close();}
}

async function verifyOfflineFactory(browser,area,hash) {
  const file=path.join(build,'viewer',`irge-${area}.html`);
  const source=path.join(__dirname,'examples','house-'+hash.slice(0,12));
  await pack('factory',source,file);
  const page=await browser.newPage({offline:true});
  const requests=[];
  page.on('request',req=>{if(/^https?:/.test(req.url())) requests.push(req.url());});
  try {
    await page.goto(pathToFileURL(file).href);
    await page.waitForFunction(()=>window.__irgeView?.().ready,null,timeout);
    assert.equal(await page.evaluate(()=>window.__irgeView().source),hash);
    await page.locator('#map').getByRole('button',{name:'Гостиная',exact:true}).click();
    assert.equal(await page.locator('#place').textContent(),'Гостиная');
    assert.deepEqual(requests,[]);
    console.log(`${area} m² offline factory pack: exact geometry and living room, no HTTP requests`);
  } finally {await page.close();}
}

async function main() {
  await fs.mkdir(evidence,{recursive:true});
  const hosted=path.join(build,'viewer','irge.html');
  const reference=path.join(build,'viewer','irge-118.html');
  const hostAdapter=path.join(__dirname,'viewer-host.js');
  await pack('hosted','-',hosted);
  if(offlineArg) await pack('html',offlineArg,reference);
  else await fs.access(reference);
  const db=await fs.mkdtemp(path.join(build,'api-qa-'));
  const api=createServer(path.join(db,'offers.sqlite'),{houseAssetsDir:path.join(__dirname,'examples')});
  const payloads=new Map();
  const server=http.createServer(async(req,res)=>{
    const {pathname}=new URL(req.url,'http://127.0.0.1');
    if(pathname.startsWith('/api/')) {api.emit('request',req,res);return;}
    if(payloads.has(pathname)) {
      const {selection,hash}=payloads.get(pathname);
      res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(harness(selection,hash));return;
    }
    const served=pathname==='/viewer/irge.html'?hosted:pathname==='/viewer/irge-118.html'?reference:
      pathname==='/viewer/irge-host.js'?hostAdapter:
      path.resolve(frontend,'.'+decodeURIComponent(pathname==='/'?'/index.html':pathname));
    if(![hosted,reference,hostAdapter].includes(served)&&!served.startsWith(frontend+path.sep)) {res.writeHead(404).end();return;}
    try {
      const body=await fs.readFile(served);
      res.writeHead(200,{'content-type':types[path.extname(served)]||'application/octet-stream','content-length':body.length});
      res.end(req.method==='HEAD'?undefined:body);
    } catch {res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.IRGE_CHROME||undefined,
      args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']});
    let referenceOffer;
    for(const [area,bed,hash] of cases) {
      const offer=await post(origin,'/api/plans/match',{brief:{area,bed,bath:2,utility:false},
        options:{width:15,depth:15},requestId:`viewer-browser-${area}`});
      const row=offer.rows.find(row=>row.id==='house-'+hash);
      assert(row,`The exact ${area} m² plan was offered`);
      const selection=await post(origin,'/api/houses/resolve',{offerKey:offer.key,planId:row.id});
      assert.equal(selection.status,'asset');
      assert.equal(selection.geometryHash,hash);
      assert.deepEqual(row.plan,selection.houseSpec.p);
      payloads.set(`/__qa/${area}`,{hash,selection});
      await verifyHouse(browser,origin,area,selection);
      if(area===118) {
        referenceOffer=offer;
        const bad=structuredClone(selection);
        bad.asset.roof.sha256='a'.repeat(64);
        payloads.set('/__qa/bad',{hash,selection:bad});
      }
    }
    const bad=await browser.newPage();
    await bad.goto(origin+'/__qa/bad');
    await bad.waitForFunction(()=>document.body.dataset.status==='failed');
    assert.equal(await bad.locator('iframe').count(),0);
    await bad.close();
    console.log('Corrupt asset digest: viewer fails closed before rendering');
    await verifySite(browser,origin,referenceOffer);
    for(const [area,,hash] of cases.filter(([area])=>area!==118)) await verifyOfflineFactory(browser,area,hash);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
    api.emit('close');
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
