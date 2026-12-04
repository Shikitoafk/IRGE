'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {isDeepStrictEqual}=require('node:util');
const {verifySpec}=require('../viewer/source/contract.cjs');
const {chromium}=require(process.env.IRGE_PLAYWRIGHT||'../viewer/source/node_modules/playwright-core');

const size={width:1200,height:750};
const files={model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};
const timeout={timeout:60000};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const bundleVersion=(hash,hashes)=>digest(JSON.stringify(['irge.pbr-bundle/1',hash,...hashes]));

async function checkedBundle(dir,approved){
 const meta=JSON.parse(await fs.readFile(path.join(dir,'house-assets.json'),'utf8'));
 assert.equal(meta.schema,'irge.house-assets/1');
 assert(meta.profile==='pbr'||isDeepStrictEqual(approved.get(meta.geometryHash),meta),'Capture requires the verified PBR bundle');
 const hash=meta.geometryHash,raw=await fs.readFile(path.join(dir,'house-spec.json'));
 assert.equal(digest(raw),meta.specSha256);
 const houseSpec=await verifySpec(JSON.parse(raw),hash);
 const asset={schema:'irge.house-assets/1'},routes=new Map();
 for(const [role,name] of Object.entries(files)){
  const bytes=await fs.readFile(path.join(dir,name)),sha256=digest(bytes);
  assert.equal(sha256,meta.files[name]);
  const url=`/api/house-assets/${hash}/${name}`;
  asset[role]={url,sha256,byteLength:bytes.length};
  routes.set(url,{bytes,type:role==='illumination'?'image/png':'model/gltf-binary'});
 }
 const version=bundleVersion(hash,Object.keys(files).map(role=>asset[role].sha256));
 return {hash,version,routes,selection:{status:'asset',assetProfile:'pbr',assetVersion:version,geometryHash:hash,
  geometryVersion:meta.geometryVersion,houseSpec,asset}};
}

function harness(bundle){
 const selection=JSON.stringify(bundle.selection).replaceAll('<','\\u003c');
 return Buffer.from(`<!doctype html><meta charset="utf-8"><title>IRGE preview capture</title>
 <style>html,body,#capture,iframe{width:100%;height:100%;margin:0;border:0;display:block;overflow:hidden}</style>
 <main id="capture"></main><script src="/viewer/irge-host.js"></script><script>
 window.previewScene=window.IRGEViewerHost.mount(document.getElementById('capture'),${selection},{expectedHash:'${bundle.hash}'});
 </script>`);
}

async function render(browser,bundle,viewerFiles){
 const routes=new Map([...bundle.routes,...viewerFiles,['/',{type:'text/html; charset=utf-8',bytes:harness(bundle)}]]);
 const server=http.createServer((req,res)=>{
  const file=routes.get(new URL(req.url,'http://127.0.0.1').pathname);
  if(!file||req.method!=='GET'){res.writeHead(404).end();return;}
  res.writeHead(200,{'content-type':file.type,'content-length':file.bytes.length,'cache-control':'no-store'}).end(file.bytes);
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 const page=await browser.newPage({viewport:size,deviceScaleFactor:1,reducedMotion:'reduce'});
 const errors=[],foreign=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  if(new URL(route.request().url()).origin===origin)return route.continue();
  foreign.push(route.request().url());return route.abort();
 });
 const metrics={};
 try{
  const start=performance.now();
  await page.goto(origin);
  const frame=page.frameLocator('#capture iframe');
  await frame.locator('#screen').waitFor(timeout);
  const view=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
  assert(view,'Expected the packaged detailed viewer');
  await view.waitForFunction(hash=>{
   const v=window.__irgeView?.();return v?.ready&&v.lightmapped&&v.source===hash&&v.mode==='aerial'&&v.roofVisible;
  },bundle.hash,timeout);
  metrics.firstFrameMs=Math.round(performance.now()-start);
  await view.addStyleTag({content:'.badge,.side,#walkpad,#flightHeight,#loading,#retry-scene{visibility:hidden!important}#screen{outline:0!important;box-shadow:none!important}'});
  const take=async role=>{
   const shot=performance.now();
   const pose=await view.evaluate(()=>window.__irgeView());
   assert.equal(pose.source,bundle.hash);assert.equal(pose.lightmapped,true);
   const box=await frame.locator('#screen').boundingBox();
   assert(box&&box.width===size.width&&box.height===size.height,'Expected the fixed capture viewport');
   const png=await page.screenshot({type:'png',clip:box,timeout:timeout.timeout});
   const encoded=await page.evaluate(({input,width,height})=>new Promise((resolve,reject)=>{
    const image=new Image();image.onerror=reject;image.onload=()=>{
     const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
     canvas.getContext('2d').drawImage(image,0,0,width,height);
     resolve(canvas.toDataURL('image/webp',.84));
    };image.src='data:image/png;base64,'+input;
   }),{input:png.toString('base64'),...size});
   assert(encoded.startsWith('data:image/webp;base64,'));
   const bytes=Buffer.from(encoded.split(',')[1],'base64');
   assert(bytes.length>1024&&bytes.length<=2*1024*1024);
   metrics[role]={ms:Math.round(performance.now()-shot),byteLength:bytes.length,camera:pose.camera,mode:pose.mode,roofVisible:pose.roofVisible};
   return bytes;
  };
  const exterior=await take('exterior');
  // A cutaway makes the placement of rooms and furniture comparable across homes.
  const previous=await view.evaluate(()=>window.__irgeView().frames);
  await page.evaluate(()=>window.previewScene.mode('dollhouse'));
  await view.waitForFunction(previous=>{
   const v=window.__irgeView();return v.ready&&v.frames>previous&&v.mode==='aerial'&&!v.roofVisible;
  },previous,timeout);
  const before=await view.evaluate(()=>window.__irgeView());
  const box=await frame.locator('#screen').boundingBox();
  // Tilt the existing orbit camera to reveal furnishing behind the interior walls.
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x,y+box.height*.085,{steps:5});
  await page.mouse.up();
  await view.waitForFunction(before=>{
   const v=window.__irgeView();return !v.roofVisible&&v.frames>before.frames&&v.camera[1]>before.camera[1]+.5;
  },before,timeout);
  const interior=await take('interior');
  assert.notEqual(digest(exterior),digest(interior));
  assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);
  metrics.renderMs=Math.round(performance.now()-start);
  return {images:{exterior,interior},metrics};
 }finally{
  await page.close();server.closeAllConnections();server.close();
 }
}

async function publish(bundle,result,out){
 const destination=path.join(out,bundle.hash,bundle.version);
 await fs.mkdir(path.dirname(destination),{recursive:true});
 const tmp=await fs.mkdtemp(path.join(path.dirname(destination),'.capture-'));
 try{
  const preview={schema:'irge.house-preview/1',status:'ready',geometryHash:bundle.hash,assetVersion:bundle.version,images:{}};
  for(const [role,bytes] of Object.entries(result.images)){
   const file=`poster-${role}.webp`;
   await fs.writeFile(path.join(tmp,file),bytes);
   preview.images[role]={file,sha256:digest(bytes),byteLength:bytes.length,...size,mimeType:'image/webp'};
  }
  await fs.writeFile(path.join(tmp,'house-preview.json'),JSON.stringify(preview,null,2)+'\n');
  await fs.rename(tmp,destination);
  return {destination,preview};
 }catch(error){await fs.rm(tmp,{recursive:true,force:true});throw error;}
}

async function watch(factory,output,capture){
 const {DatabaseSync}=require('node:sqlite');
 const queue=new Map(),failed=new Set();
 let stopping=false,fetching=false;
 const stop=()=>{stopping=true;};
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
 async function writeMarker(file,data){
  const tmp=file+`.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(file),{recursive:true});
  try{
   await fs.writeFile(tmp,JSON.stringify(data));
   await fs.rename(tmp,file);
  }finally{await fs.rm(tmp,{force:true});}
 }
 const heartbeat=path.join(output,'capture-worker.json');
 async function discover(){
  if(fetching||stopping)return;
  fetching=true;
  try{
   let jobs;
   try{
    const db=new DatabaseSync(path.join(factory,'factory.sqlite'),{readOnly:true});
    try{jobs=db.prepare("SELECT id, output FROM jobs WHERE state='built' AND output IS NOT NULL ORDER BY updated_at").all();}
    finally{db.close();}
   }catch{return;}
   await writeMarker(heartbeat,{expiresAt:Date.now()+25000});
   for(const job of jobs){
    try{
     const {artifactId}=JSON.parse(job.output);
     const hash=/^house-([a-f0-9]{64})$/.exec(job.id)?.[1];
     if(!hash||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(artifactId??''))continue;
     const dir=path.join(factory,'bundles',artifactId,job.id);
     const manifest=JSON.parse(await fs.readFile(path.join(dir,'house-assets.json'),'utf8'));
     const hashes=Object.values(files).map(file=>manifest.files?.[file]);
     if(manifest.profile!=='pbr'||manifest.geometryHash!==hash||!hashes.every(value=>/^[a-f0-9]{64}$/.test(value??'')))continue;
     const version=bundleVersion(hash,hashes),key=hash+'/'+version;
     if(failed.has(key)||await fs.stat(path.join(output,hash,version,'house-preview.json')).then(()=>true,()=>false))continue;
     const item=queue.get(key)??{dir,hash,version};
     item.marker=path.join(output,hash,version+'.pending.json');
     await writeMarker(item.marker,{geometryHash:hash,assetVersion:version,expiresAt:Date.now()+25000});
     if(!queue.has(key))await fs.rm(path.join(output,hash,version+'.failed.json'),{force:true});
     queue.set(key,item);
    }catch(error){console.error('Preview discovery:',error.message);}
   }
  }catch(error){console.error('Preview watcher:',error.message);}
  finally{fetching=false;}
 }
 await discover();
 const lease=setInterval(discover,1000);
 try{
  while(!stopping){
   const [next]=queue;
   if(!next){await delay(400);continue;}
   const [key,item]=next;
   try{await capture(item.dir,item.version);}
   catch(error){
    failed.add(key);
    console.error('Preview capture:',item.hash,error.message);
    await writeMarker(path.join(output,item.hash,item.version+'.failed.json'),{geometryHash:item.hash,assetVersion:item.version});
   }
   finally{queue.delete(key);if(item.marker)await fs.rm(item.marker,{force:true});}
  }
 }finally{
  clearInterval(lease);
  while(fetching)await delay(100);
  await Promise.all([...queue.values()].map(item=>item.marker?fs.rm(item.marker,{force:true}):null));
  await fs.rm(heartbeat,{force:true});
 }
}

async function main(){
 const args=process.argv.slice(2),watching=args[0]==='--watch';
 const [site,output,...directories]=watching?args.slice(1):args;
 assert(site&&output&&directories.length&&(!watching||directories.length===1),
  'Usage: node integration/capture-house-previews.cjs [--watch] <packaged release/site> <output> <verified PBR bundle directories, or Factory root with --watch>');
 await fs.mkdir(output,{recursive:true});
 const approved=JSON.parse(await fs.readFile(path.join(site,'..','graphics-manifests.json'),'utf8').catch(error=>{
  if(error.code==='ENOENT')return '[]';throw error;
 }));
 const prepared=new Map(approved.map(({manifest})=>[manifest.geometryHash,manifest]));
 const viewerFiles=await Promise.all([['irge.html','text/html; charset=utf-8'],['irge-host.js','text/javascript; charset=utf-8']]
  .map(async([file,type])=>['/viewer/'+file,{type,bytes:await fs.readFile(path.join(site,'viewer',file))}]));
 const boot=performance.now();
 const browserArgs=process.env.IRGE_CPU_CAPTURE==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:
  process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[];
 const browser=await chromium.launch({channel:'chrome',args:browserArgs});
 try{
  const report={browser:browser.version(),browserStartMs:Math.round(performance.now()-boot),viewerSha256:digest(viewerFiles[0][1].bytes),houses:[]};
  async function capture(dir,requiredVersion){
   const start=performance.now(),bundle=await checkedBundle(dir,prepared);
   if(requiredVersion)assert.equal(bundle.version,requiredVersion,'Bundle changed after capture was queued');
   const checkedMs=Math.round(performance.now()-start);
   const result=await render(browser,bundle,viewerFiles);
   const {destination,preview}=await publish(bundle,result,output);
   const item={geometryHash:bundle.hash,assetVersion:bundle.version,source:path.resolve(dir),destination,checkedMs,
    sources:Object.fromEntries(Object.keys(files).map(role=>[role,bundle.selection.asset[role].sha256])),
    images:preview.images,...result.metrics,totalMs:Math.round(performance.now()-start)};
   report.houses.push(item);console.log(JSON.stringify(item));
   await fs.writeFile(path.join(output,'capture-timings.json'),JSON.stringify(report,null,2)+'\n');
  }
  if(watching)await watch(directories[0],output,capture);
  else for(const dir of directories)await capture(dir);
 }finally{await browser.close();}
}

if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
