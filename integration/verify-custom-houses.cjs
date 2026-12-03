'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const {verifySpec,inspectGLB}=require('../viewer/source/contract.cjs');
const {pack}=require('../viewer/source/package-viewer.cjs');
const {createNavigation}=require('../viewer/source/navigation.cjs');

const roles={model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};
const timeout={timeout:35000};
const output=path.resolve(__dirname,'../dist');
const assetsURL='/api/house-assets/';
const hostHTML=`<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
<script>
const hash=location.pathname.slice(1);
const frame=document.createElement('iframe');
frame.allow='fullscreen';
window.addEventListener('message',event=>{
 if(event.source!==frame.contentWindow||event.origin!==location.origin||event.data?.hash!==hash)return;
 if(event.data.type==='irge-view-request'){
  fetch('/selection/'+hash).then(res=>res.json()).then(selection=>{
   frame.contentWindow.postMessage({type:'irge-view-load',selection},location.origin);
  });
 }
});
frame.src='/viewer/irge.html?hash='+hash;
document.addEventListener('DOMContentLoaded',()=>document.body.append(frame));
</script>`;

async function readBundle(directory,backend) {
  const read=name=>fs.readFile(path.join(directory,name));
  const houseSpec=await backend.house.validate(JSON.parse(await read('house-spec.json')));
  const geometryHash=houseSpec.hash;
  await verifySpec(houseSpec,geometryHash);
  const manifest=JSON.parse(await read('house-assets.json'));
  const {factoryBuiltAt,...declared}=manifest;
  assert.deepEqual(backend.assets.createManifest(directory,houseSpec),declared);
  const buffers={};
  const asset={schema:manifest.schema};
  for(const [role,name] of Object.entries(roles)) {
    const bytes=await read(name);
    assert(bytes.length<=64*1024*1024,'Viewer file limit');
    if(name.endsWith('.glb')) inspectGLB(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    buffers[name]=bytes;
    asset[role]={url:assetsURL+geometryHash+'/'+name,byteLength:bytes.length,sha256:manifest.files[name]};
  }
  return {buffers,selection:{status:'asset',geometryHash,geometryVersion:manifest.geometryVersion,houseSpec,asset}};
}

async function verifyViewer(frame,spec) {
  await frame.waitForFunction(hash=>window.__irgeView?.()?.ready&&window.__irgeView().source===hash,spec.hash,timeout);
  const view=()=>frame.evaluate(()=>window.__irgeView());
  const initial=await view();
  assert.equal(initial.room,-1);
  await frame.locator('#screen').focus();
  await frame.page().keyboard.down('KeyW');
  try {await frame.waitForFunction(room=>window.__irgeView().room===room,spec.p.openings.find(o=>o.kind==='entrance').rooms[0],timeout);}
  finally {await frame.page().keyboard.up('KeyW');}
  const rooms=frame.locator('#rooms-picker');
  let visited=0;
  for(const [index,room] of spec.p.rooms.entries()) {
    if(!await rooms.evaluate(element=>element.open)) await rooms.locator('summary').click();
    const button=rooms.getByRole('button',{name:room.n,exact:true});
    assert(await button.isEnabled(),room.n+' has a safe pose');
    await button.click();
    await frame.waitForFunction(index=>window.__irgeView().room===index,index,timeout);
    visited++;
  }
  if(frame.parentFrame()) {
    for(const [mode,roof] of [['exterior',true],['dollhouse',false],['fly',true],['plan',false]]) {
      await frame.page().evaluate(mode=>document.querySelector('iframe').contentWindow.postMessage({type:'irge-view-mode',mode},location.origin),mode);
      await frame.waitForFunction(([mode,roof])=>{
        const view=window.__irgeView();
        return view.mode===mode&&view.roofVisible===roof;
      },[['exterior','dollhouse'].includes(mode)?'aerial':mode,roof],timeout);
    }
  } else {
    await frame.locator('[data-mode-button=aerial]').click();
    assert.equal((await view()).mode,'aerial');
    await frame.locator('#roof').click();
    assert.equal((await view()).roofVisible,false);
    await frame.locator('[data-mode-button=fly]').click();
    assert.equal((await view()).mode,'fly');
    await frame.locator('[data-mode-button=plan]').click();
    assert.equal((await view()).mode,'plan');
  }
  return {visited,firstFrameMs:initial.firstFrameMs};
}

async function main() {
  const [backendDir,...directories]=process.argv.slice(2);
  assert(backendDir&&directories.length,'Usage: node integration/verify-custom-houses.cjs <frozen backend> <full bundle directory> ...');
  const backend={house:require(path.resolve(backendDir,'house-spec.cjs')),assets:require(path.resolve(backendDir,'house-assets.cjs'))};
  const {generate}=require(path.resolve(backendDir,'engine.js'));
  for(const [area,bed] of [[120,3],[82,2]]) {
    const spec=backend.house.validate(backend.house.fromPlan(generate({area,bed,bath:1,utility:false},0,0)));
    await verifySpec(spec,spec.hash);
    assert.equal(backend.house.factoryProfile(spec),null);
    const nav=createNavigation(spec,[],{roomFraming:true,legacyFurniture:false});
    const start=nav.pose(-1).slice(0,2);
    for(const room of spec.p.rooms.keys()) {
      const route=nav.path(start,room);
      assert(route&&route.every((point,i)=>!i||nav.lineClear(route[i-1],point)),'Unbuilt layout has a clear path');
    }
    console.log(JSON.stringify({area:spec.p.area,hash:spec.hash,unbuiltRoutes:spec.p.rooms.length,factoryProfile:null}));
  }
  const bundles=new Map();
  for(const directory of directories) {
    const bundle=await readBundle(directory,backend);
    bundles.set(bundle.selection.geometryHash,{...bundle,directory});
  }
  const hosted=await fs.readFile(path.resolve(__dirname,'../viewer/irge.html'));
  const server=http.createServer((req,res)=>{
    const request=new URL(req.url,'http://127.0.0.1');
    const parts=request.pathname.split('/').filter(Boolean);
    if(request.pathname==='/viewer/irge.html') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(hosted);
    if(parts.length===1&&bundles.has(parts[0])) return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(hostHTML);
    if(parts[0]==='selection'&&bundles.has(parts[1])) {
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(bundles.get(parts[1]).selection));
    }
    const bytes=parts[0]==='api'&&parts[1]==='house-assets'&&bundles.get(parts[2])?.buffers[parts[3]];
    if(bytes) return res.writeHead(200,{'Content-Length':bytes.length}).end(bytes);
    res.writeHead(404).end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  let browser;
  try {
    browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
      args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
    for(const [hash,{directory,selection:{houseSpec}}] of bundles) {
      const area=houseSpec.p.area;
      const file=path.join(output,'custom','IRGE-'+area+'.html');
      await pack('factory',directory,file);
      for(const offline of [false,true]) {
        const page=await browser.newPage({offline,viewport:{width:1280,height:720}});
        const errors=[],requests=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('request',req=>{if(/^https?:/.test(req.url())) requests.push(req.url());});
        try {
          await page.goto(offline?pathToFileURL(file).href:'http://127.0.0.1:'+server.address().port+'/'+hash);
          if(!offline) await page.locator('iframe').waitFor(timeout);
          const frame=offline?page.mainFrame():page.frames().find(frame=>frame.url().includes('/viewer/irge.html'));
          assert(frame,'Hosted viewer iframe exists');
          const results=await verifyViewer(frame,houseSpec);
          await fs.mkdir(path.join(output,'evidence'),{recursive:true});
          await page.screenshot({path:path.join(output,'evidence','custom-'+area+(offline?'-offline':'-hosted')+'.jpg')});
          assert.deepEqual(errors,[]);
          if(offline) assert.deepEqual(requests,[]);
          else for(const name of Object.values(roles)) assert(requests.some(url=>url.endsWith('/'+hash+'/'+name)));
          console.log(JSON.stringify({area,hash,offline,...results,requests:requests.length}));
        } finally {await page.close();}
      }
    }
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
