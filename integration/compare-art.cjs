'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const manifests=require('./graphics-manifests.json');

const timeout={timeout:60000};
const rooms={
  living:'Гостиная',
  kitchen:'Кухня',
  bedroom:'Спальня 1',
  bathroom:'Семейный санузел',
};
const modes={exterior:'exterior',dollhouse:'dollhouse'};
const readView=page=>page.evaluate(()=>window.__irgeView());
const pose=({camera,yaw,pitch,mode,roofVisible,room,exposure})=>({camera,yaw,pitch,mode,roofVisible,room,exposure});
const mib=bytes=>Math.round(bytes/104857.6)/10;

async function profile(browser,folder,output,area,manifest,layout,label) {
  const touch=layout==='touch';
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',
    viewport:touch?{width:390,height:844}:{width:1440,height:900},
    hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1});
  const network=[],errors=[];
  page.on('request',request=>{if(/^https?:/.test(request.url()))network.push(request.url());});
  page.on('pageerror',error=>errors.push(error.message));
  const cdp=await page.context().newCDPSession(page);
  async function memory(state) {
    const {usedSize}=await cdp.send('Runtime.getHeapUsage');
    return {estimatedTextureMiB:state.estimatedTextureMiB,estimatedProbeMiB:state.estimatedProbeMiB,
      textures:state.memory.textures,jsHeapMiB:mib(usedSize),drawCalls:state.drawCalls,triangles:state.triangles};
  }
  try {
    const file=path.resolve(folder,'IRGE-'+area+'-PBR.html');
    const start=performance.now();
    await page.goto(pathToFileURL(file).href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__irgeView?.()?.ready,null,timeout);
    const readyMs=Math.round(performance.now()-start);
    const initial=await readView(page);
    assert.equal(initial.source,manifest.geometryHash);
    assert.equal(initial.lightmapped,true);
    assert.equal(initial.mobile,touch);
    assert.equal(initial.mode,'walk');
    assert.equal(initial.probes,0);
    const startup=await memory(initial);
    const views={};
    const names=touch?['exterior','living']:['exterior',...Object.keys(rooms),'dollhouse'];
    for(const name of names) {
      const prior=await readView(page);
      if(rooms[name]) {
        const button=page.locator('#map').getByRole('button',{name:rooms[name],exact:true});
        assert.equal(await button.count(),1,area+' '+name+' landmark');
        await button.click();
        await page.waitForFunction(frames=>window.__irgeView().frames>frames&&window.__irgeView().mode==='walk',prior.frames,timeout);
      } else if(modes[name]) {
        await page.getByRole('button',{name:'Облёт',exact:true}).click();
        if(name==='dollhouse') await page.getByRole('button',{name:'Снять крышу'}).click();
        await page.waitForFunction(({frames,roof})=>{
          const state=window.__irgeView();
          return state.frames>frames&&state.mode==='aerial'&&state.roofVisible===roof;
        },{frames:prior.frames,roof:name==='exterior'},timeout);
      }
      const state=await readView(page);
      views[name]={pose:pose(state),memory:await memory(state)};
      await page.locator('#screen').screenshot({path:path.join(output,[area,layout,name,label].join('-')+'.png')});
    }
    assert.deepEqual(network,[]);
    assert.deepEqual(errors,[]);
    return {hash:initial.source,firstFrameMs:initial.firstFrameMs,readyMs,offlineHtmlBytes:(await fs.stat(file)).size,startup,views};
  } finally {await page.close();}
}

function comparePose(before,after,label) {
  assert.deepEqual(before,after,label+' camera, orientation, exposure and roof must match');
}

async function main() {
  const [before,after,destination]=process.argv.slice(2);
  assert(before&&after&&destination,'Usage: node integration/compare-art.cjs <old offline directory> <new offline directory> <evidence directory>');
  const output=path.resolve(destination);
  await fs.mkdir(output,{recursive:true});
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  try {
    const cdp=await browser.newBrowserCDPSession();
    const {gpu}=await cdp.send('SystemInfo.getInfo');
    const results=[];
    for(const {area,manifest} of manifests) for(const layout of ['desktop','touch']) {
      const pair={area,layout};
      const order=area===118?[['after',after],['before',before]]:[['before',before],['after',after]];
      for(const [label,folder] of order) {
        pair[label]=await profile(browser,folder,output,area,manifest,layout,label);
        console.log(JSON.stringify({area,layout,label,firstFrameMs:pair[label].firstFrameMs,readyMs:pair[label].readyMs,
          startup:pair[label].startup,living:pair[label].views.living.memory}));
      }
      for(const [name,view] of Object.entries(pair.before.views)) comparePose(view.pose,pair.after.views[name].pose,area+' '+layout+' '+name);
      results.push(pair);
    }
    await fs.writeFile(path.join(output,'comparison.json'),JSON.stringify({browser:browser.version(),gpu:gpu.auxAttributes?.glRenderer,results},null,2)+'\n');
    const sections=results.map(({area,layout,before})=>'<h2>'+area+' m² · '+layout+'</h2>'+
      Object.keys(before.views).map(name=>'<h3>'+name+'</h3><div>'+['before','after'].map(label=>
        '<figure><img loading="lazy" src="'+[area,layout,name,label].join('-')+'.png" alt="'+name+' '+label+'"><figcaption>'+
        (label==='before'?'Mobile RC 0ead322':'Graphics Lab 0ee3320')+'</figcaption></figure>').join('')+'</div>').join('')).join('');
    await fs.writeFile(path.join(output,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
      '<title>IRGE graphics comparison</title><style>body{margin:2rem;background:#161713;color:#f3efe3;font:1rem system-ui}'+
      'div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}figure{margin:0}img{width:100%}'+
      'figcaption{margin:.5rem 0 1rem}</style><h1>IRGE graphics comparison</h1>'+sections);
    console.log('All captured camera poses match exactly');
  } finally {await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
