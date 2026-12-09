'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('../../viewer/source/node_modules/playwright-core');
const { digest } = require('./edit.cjs');

const [hosted, bundle, output] = process.argv.slice(2);
const wait = {timeout:60000};
const houseSpec = JSON.parse(fs.readFileSync(path.join(bundle,'house-spec.json')));
const manifest = JSON.parse(fs.readFileSync(path.join(bundle,'house-assets.json')));
const hash = houseSpec.hash;
assert.equal(manifest.geometryHash,hash);
const loader=fs.readFileSync(hosted), adapter=fs.readFileSync(path.resolve(__dirname,'../../viewer/irge-host.js'));
const asset = {schema:'irge.house-assets/1'};
const files=new Map();
for(const [role,file] of Object.entries({model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'})){
  const url='/api/house-assets/'+hash+'/'+file;
  const bytes=fs.readFileSync(path.join(bundle,file)), sha=digest(bytes);
  assert.equal(sha,manifest.files[file]);
  files.set(url,bytes);
  asset[role]={url,sha256:sha,byteLength:bytes.length};
}
const assetVersion=digest(['irge.pbr-bundle/1',hash,...['model','roof','illumination'].map(role=>asset[role].sha256)]);
const selection={status:'asset',geometryVersion:manifest.geometryVersion,geometryHash:hash,asset,houseSpec,assetVersion};
const template=`<!doctype html><meta charset=utf-8><div id="viewer" style="width:100%;height:650px"></div>
<style>iframe{width:100%;height:100%;border:0}</style><script src="/adapter.js"></script>`;
const server=http.createServer((req,res)=>{
  const {pathname}=new URL(req.url,'http://127.0.0.1');
  if(files.has(pathname)) return res.end(files.get(pathname));
  if(pathname==='/viewer/irge.html') return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(loader);
  if(pathname==='/adapter.js') return res.writeHead(200,{'content-type':'text/javascript'}).end(adapter);
  if(pathname==='/') return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(template);
  return res.writeHead(404).end();
});

async function run(){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const evidence={geometryHash:hash,assetVersion,browser:browser.version(),hostedSha256:digest(loader),cases:[]};
  try{
    for(const mode of ['versioned','legacy','stale','bad-ready']){
      const page=await browser.newPage({viewport:{width:1100,height:720},reducedMotion:'reduce'});
      try{
        let downloads=0;
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('request',request=>{if(request.url().includes('/api/house-assets/')) downloads++;});
        const input=structuredClone(selection);
        if(mode==='legacy') delete input.assetVersion;
        if(mode==='stale') input.assetVersion='a'.repeat(64);
        await page.goto('http://127.0.0.1:'+server.address().port);
        if(mode==='bad-ready'){
          await page.route('**/viewer/irge.html?*',route=>route.fulfill({contentType:'text/html',
            body:'<script>parent.postMessage({type:"irge-view-status",state:"ready",hash:new URLSearchParams(location.search).get("hash")},"*")</script>'}));
        }
        await page.evaluate(p=>{
          window.IRGEViewerHost.mount(document.querySelector('#viewer'),p,{expectedHash:p.geometryHash,
            onStatus(state){document.body.dataset.state=state;}});
        },input);
        const expected=['stale','bad-ready'].includes(mode)?'failed':'ready';
        await page.waitForFunction(state=>document.body.dataset.state===state,expected,wait);
        assert.equal(downloads,expected==='ready'?3:0);
        assert.deepEqual(errors,[]);
        if(expected==='ready'){
          const frame=page.frames().find(f=>f.url().includes('/viewer/irge.html'));
          const state=await frame.evaluate(()=>window.__irgeView());
          assert(state.ready&&state.lightmapped&&state.source===hash);
          if(mode==='versioned') await page.screenshot({path:path.join(output,'Q72-PBR-handshake.png')});
        }
        evidence.cases.push({mode,expected,downloads});
      }finally{await page.close();}
    }
    fs.writeFileSync(path.join(output,'pbr-handshake.json'),JSON.stringify(evidence,null,2));
    console.log(JSON.stringify(evidence));
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
