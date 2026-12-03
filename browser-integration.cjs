'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {pathToFileURL}=require('node:url');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {chromium}=require('playwright-core');
const {pack}=require('./package-viewer.cjs');
const {createNavigation}=require('./navigation.cjs');

const args=process.argv.slice(2);
const [frontArg,backArg,offlineArg]=args.filter(arg=>arg!=='--blender');
const verifyFresh=args.includes('--blender');
const frontend=path.resolve(frontArg||'../IRGE');
const backend=path.resolve(backArg||'../IRGE-backend');
const build=path.join(__dirname,'build');
const evidence=path.join(build,'handoff-evidence');
const factory=path.resolve(process.env.IRGE_FACTORY_ROOT||__dirname);
const fixtures=process.env.IRGE_API_EXAMPLES&&path.resolve(process.env.IRGE_API_EXAMPLES);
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

const responseFor=(page,pathname)=>page.waitForResponse(res=>
  new URL(res.url()).pathname===pathname&&res.request().method()==='POST',timeout);

async function submitOffer(page,origin,area,bed,limits) {
  await page.goto(origin);
  // The 22b9c9d frontend opens on a landing page; its intake sits behind «Ответить на вопросы».
  if(!await page.locator('#describeOpen').isVisible()&&await page.locator('#guidedBrief').isVisible()) await page.locator('#guidedBrief').click();
  await page.locator('#describeOpen').click();
  await page.locator('#houseDescription').fill(`Нас четверо, ${area} м², ${bed} спальни, 2 санузла, без котельной.`);
  if(limits) {
    await page.locator('#intakeLimits summary').click();
    await page.locator('#intakeWidth').fill(String(limits[0]));
    await page.locator('#intakeDepth').fill(String(limits[1]));
  }
  const [match,first]=await Promise.all([
    responseFor(page,'/api/plans/match'),responseFor(page,'/api/houses/resolve'),
    page.locator('#describeForm button[type=submit]').click(),
  ]);
  assert.equal(match.status(),200);
  const offer=await match.json();
  await page.locator('#welcome').waitFor({state:'hidden'});
  assert.deepEqual(first.request().postDataJSON(),{offerKey:offer.key,planId:offer.rows[0].id});
  return {offer,first};
}

async function selectOffer(page,matched,find) {
  const {offer,first}=matched;
  const index=offer.rows.findIndex(find);
  assert(index>=0,'Expected selectable plan');
  const row=offer.rows[index];
  let response=first;
  if(index!==0) {
    [response]=await Promise.all([
      responseFor(page,'/api/houses/resolve'),page.locator(`#variants [data-v="${index}"]`).click(),
    ]);
  }
  assert.equal(response.status(),200);
  assert.deepEqual(response.request().postDataJSON(),{offerKey:offer.key,planId:row.id});
  const selection=await response.json();
  assert.equal(selection.planId,row.id);
  assert.deepEqual(selection.houseSpec.p,row.plan);
  return selection;
}

async function activeViewer(page,hash) {
  await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
  const frame=page.frames().find(f=>new URL(f.url()).pathname==='/viewer/irge.html');
  assert(frame,'The selected result used the hosted viewer');
  assert.equal(await frame.evaluate(()=>window.__irgeView().source),hash);
  return frame;
}

async function verifySite(browser,origin,area,bed,hash) {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[],downloads=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',res=>{
    if(res.ok()&&res.url().includes('/api/house-assets/'))downloads.push(new URL(res.url()).pathname);
  });
  try {
    const matched=await submitOffer(page,origin,area,bed);
    const selection=await selectOffer(page,matched,row=>row.id==='house-'+hash);
    assert.equal(selection.status,'asset');
    assert.equal(selection.geometryHash,hash);
    if(fixtures) {
      const frozen=JSON.parse(await fs.readFile(path.join(fixtures,`resolve-asset-${area}.json`),'utf8'));
      assert.deepEqual(selection,frozen.response.body);
    }
    await page.locator('#to3d').click();
    const active=await activeViewer(page,hash);
    const state=()=>active.evaluate(()=>window.__irgeView());
    assert.deepEqual(downloads.sort(),['model','roof','illumination'].map(role=>selection.asset[role].url).sort());
    await page.locator('#toDollhouse').click();
    await active.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible);
    await page.locator('.result-viewer').screenshot({path:path.join(evidence,`${area}-website-cutaway.jpg`),type:'jpeg',quality:91});
    await page.locator('#toWalk').click();
    await active.waitForFunction(()=>window.__irgeView().mode==='walk'&&window.__irgeView().roofVisible);
    await active.locator('#rooms-picker summary').click();
    await active.locator('#map').getByRole('button',{name:'Гостиная',exact:true}).click();
    assert.equal(await active.locator('#place').textContent(),'Гостиная');
    await page.locator('#to2d').click();
    assert.match(await page.locator('#plan').innerText(),/Гостиная/);
    assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),hash);
    await page.locator('#to3d').click();
    assert.equal(await activeViewer(page,hash),active,'One renderer across result modes');
    const firstFrame=(await state()).firstFrameMs;
    if(area===118) {
      const unsupported=await selectOffer(page,matched,row=>row.plan.layout!=='cross-hall');
      assert.equal(unsupported.status,'generation_unsupported');
      await page.locator('#liveHouse').waitFor({state:'detached'});
      await page.waitForFunction(()=>document.getElementById('assetStatus').textContent.includes('Для этой планировки'));
      assert.equal(await page.locator('#view').isVisible(),true);
    }
    assert.deepEqual(errors,[]);
    console.log(`${area} m² real results UI: match, resolve, three downloads, cutaway, walk, room selection, same-plan 2D; ${firstFrame} ms to first frame`);
  } finally {await page.close();}
}

async function verifyFreshFactory(browser,origin,assets,work) {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const downloads=[];
  page.on('response',res=>{
    if(res.ok()&&res.url().includes('/api/house-assets/'))downloads.push(new URL(res.url()).pathname);
  });
  try {
    const matched=await submitOffer(page,origin,96,2,[10,11]);
    const selection=await selectOffer(page,matched,row=>row.plan.layout==='cross-hall');
    const hash=selection.geometryHash;
    assert.equal(selection.status,'generation_required');
    assert.notEqual(hash,cases[0][2]);
    assert.equal(selection.houseSpec.hash,hash);
    assert.equal(selection.generationRequest.geometryHash,hash);
    assert(selection.houseSpec.p.width<=10&&selection.houseSpec.p.depth<=11);
    if(fixtures) {
      const frozen=JSON.parse(await fs.readFile(path.join(fixtures,'resolve-generation-required.json'),'utf8')).response.body;
      assert.equal(selection.houseSpec.schema,frozen.houseSpec.schema);
      assert.equal(selection.geometryVersion,frozen.geometryVersion);
      assert.equal(selection.generationRequest.profile,frozen.generationRequest.profile);
    }
    await page.waitForFunction(()=>document.getElementById('assetStatus').textContent.includes('нужна подготовка'));
    await page.locator('#to3d').click();
    assert.equal(await page.locator('#view').isVisible(),true);
    assert.equal(await page.locator('#liveHouse').count(),0);
    assert.deepEqual(downloads,[]);

    const env={...process.env,IRGE_FACTORY_ROOT:factory,IRGE_FACTORY_DIR:assets,IRGE_HOUSE_ASSETS_DIR:assets,
      IRGE_FACTORY_ATLAS:'320',IRGE_FACTORY_SAMPLES:'2'};
    const run=async (program,...params)=>JSON.parse((await exec(process.execPath,[program,...params],
      {cwd:factory,env,timeout:15*60*1000})).stdout);
    const bridge=path.join(backend,'house-factory.cjs');
    const request=path.join(work,'selection.json');
    await fs.writeFile(request,JSON.stringify(selection));
    const job=await run(bridge,'enqueue-spec',request);
    assert.deepEqual(job,{id:'house-'+hash,state:'queued'});
    const [built]=await run(path.join(factory,'factory.cjs'),'work','1');
    assert.equal(built?.error,null,built?.id);
    assert.equal(built.id,job.id);
    const manifest=await run(bridge,'register',hash);
    assert.equal(manifest.geometryHash,hash);
    const [response]=await Promise.all([
      responseFor(page,'/api/houses/resolve'),page.locator('#assetRetry').click(),
    ]);
    const resolved=await response.json();
    assert.equal(resolved.status,'asset');
    assert.equal(resolved.geometryHash,hash);
    assert.deepEqual(resolved.houseSpec,selection.houseSpec);
    const active=await activeViewer(page,hash);
    const descriptors=['model','roof','illumination'].map(role=>resolved.asset[role]);
    for(const {url,sha256} of descriptors) assert.equal(manifest.files[path.basename(url)],sha256);
    assert.deepEqual(downloads.sort(),descriptors.map(file=>file.url).sort());
    await page.locator('#toDollhouse').click();
    await active.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible);
    await page.locator('.result-viewer').screenshot({path:path.join(evidence,'fresh-96-website-cutaway.jpg'),type:'jpeg',quality:91});
    await page.locator('#toWalk').click();
    await active.waitForFunction(()=>window.__irgeView().mode==='walk'&&window.__irgeView().roofVisible);
    const canvas=active.locator('#screen');
    await canvas.scrollIntoViewIfNeeded();
    await canvas.focus();
    await page.keyboard.down('KeyW');
    try {await active.waitForFunction(()=>window.__irgeView().room===0,null,timeout);}
    finally {await page.keyboard.up('KeyW');}
    console.log(`Fresh 96 m² (${hash}): Blender ${built.render.renderMs} ms; same-offer retry opened verified assets and WASD crossed the entrance`);
  } finally {await page.close();}
}

async function verifyPitch(browser,origin) {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[],frames=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(req.url().includes('/viewer/'))frames.push(req.url());});
  try {
    await page.goto(origin+'/?demo=118&pitch=1');
    await page.locator('#tourSceneSource[data-source=geometry-render]').waitFor(timeout);
    await page.getByRole('button',{name:'Зайти внутрь',exact:true}).click();
    await page.getByRole('button',{name:'В гостиную',exact:true}).click();
    await page.getByRole('button',{name:'Открыть 2D-план',exact:true}).click();
    assert.match(await page.locator('#plan').innerText(),/Гостиная/);
    assert.deepEqual(frames,[]);
    assert.deepEqual(errors,[]);
    console.log('Staged pitch: three stops and 2D plan, zero viewer requests');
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
  // IRGE_ASSET_ROOT serves staged bundles (stage-assets.cjs) instead of the approved examples.
  const assets=verifyFresh?path.join(db,'assets'):path.resolve(process.env.IRGE_ASSET_ROOT||path.join(__dirname,'examples'));
  if(verifyFresh) await fs.cp(path.join(factory,'examples'),assets,{recursive:true});
  const api=createServer(path.join(db,'offers.sqlite'),{houseAssetsDir:assets});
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
      const content=pathname==='/'?Buffer.from(body.toString('utf8').replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled">')):body;
      res.writeHead(200,{'content-type':types[path.extname(served)]||'application/octet-stream','content-length':content.length});
      res.end(req.method==='HEAD'?undefined:content);
    } catch {res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.IRGE_CHROME||undefined,
      args:[...(process.env.IRGE_QA_GPU==='1'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']
        :['--enable-unsafe-swiftshader','--use-angle=swiftshader']),'--disable-background-networking']});
    if(verifyFresh) await verifyFreshFactory(browser,origin,assets,db);
    for(const [area,bed,hash] of cases) {
      await verifySite(browser,origin,area,bed,hash);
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
    await verifyPitch(browser,origin);
    for(const [area,,hash] of cases.filter(([area])=>area!==118)) await verifyOfflineFactory(browser,area,hash);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
    api.emit('close');
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
