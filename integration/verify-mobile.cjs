'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const {once}=require('node:events');
const {pipeline}=require('node:stream/promises');
const {setTimeout:delay}=require('node:timers/promises');
const path=require('node:path');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const {manifest:{geometryHash:hash,files},bytes}=require('./graphics-manifests.json').find(item=>item.area===118);
const upstream=new URL(process.argv[2]??'http://127.0.0.1:18811');
const output=path.resolve(__dirname,'../dist');
const timeout={timeout:200000};
const pbrBytes=Object.values(bytes).reduce((total,size)=>total+size,0);
const viewer=page=>page.frames().find(frame=>frame.url().includes('/viewer/irge.html'));
const snapshot=frame=>frame.evaluate(()=>window.__irgeView());
const capture=(page,name)=>page.screenshot({path:path.join(output,'evidence',name+'.jpg')});
const waitReady=page=>page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
const visibleFrame=page=>page.locator('#liveHouse[data-visible=true]').count();

async function prepare(page,origin) {
  await page.addInitScript(()=>{
    if(window!==top)return;
    window.sceneEvents=[];
    window.addEventListener('message',event=>{
      const child=document.getElementById('liveHouse')?.contentWindow;
      if(event.source===child&&event.origin===location.origin&&event.data?.type?.startsWith('irge-view-')) {
        const {type,phase,state,hash,loaded,total}=event.data;
        window.sceneEvents.push({type,phase,state,hash,loaded,total,at:performance.now()});
      }
    });
  });
  await page.goto(origin);
  await page.locator('#writtenBrief').click();
  await page.locator('#houseDescription').fill('Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.');
  await page.locator('#describeForm button[type=submit]').click();
  const [match]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith('/api/plans/match'),timeout),
    page.locator('#projectIntake button[type=submit]').click(),
  ]);
  const offer=await match.json();
  const index=offer.rows.findIndex(row=>row.id==='house-'+hash);
  assert(index>=0);
  await page.locator('#variants [data-v="'+index+'"]').click();
}

async function gesture(page,frame) {
  await page.locator('#toWalk').tap();
  await frame.waitForFunction(()=>window.__irgeView().mode==='walk');
  const targets=await frame.evaluate(()=>Object.fromEntries(['screen','walkpad','rooms-picker'].map(id=>{
    const node=document.getElementById(id),css=getComputedStyle(node);
    const suppressed=['selectstart','contextmenu','dragstart'].every(type=>!node.dispatchEvent(new Event(type,{bubbles:true,cancelable:true})));
    return [id,{selection:css.userSelect,suppressed}];
  })));
  for(const value of Object.values(targets)) assert.deepEqual(value,{selection:'none',suppressed:true});
  const cdp=await page.context().newCDPSession(page);
  const forward=await frame.locator('[data-walk=w]').boundingBox();
  const viewport=await frame.locator('#screen').boundingBox();
  assert(forward&&viewport);
  const pad={id:1,x:forward.x+forward.width/2,y:forward.y+forward.height/2};
  const look={id:2,x:viewport.x+viewport.width*.56,y:viewport.y+viewport.height*.36};
  const touch=(type,touchPoints=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  try {
    const initial=await snapshot(frame);
    await touch('touchStart',[pad]);
    await frame.locator('[data-walk=w][data-held=true]').waitFor();
    await frame.waitForFunction(position=>Math.hypot(...window.__irgeView().position.map((x,i)=>x-position[i]))>.25,initial.position);
    await touch('touchStart',[pad,look]);
    await touch('touchMove',[pad,{...look,x:look.x+55,y:look.y+24}]);
    await frame.waitForFunction(yaw=>Math.abs(window.__irgeView().yaw-yaw)>.05,initial.yaw);
    await touch('touchCancel');
    await frame.locator('[data-walk=w][data-held=true]').waitFor({state:'hidden'});
    const stopped=await snapshot(frame);
    await page.waitForTimeout(350);
    const after=await snapshot(frame);
    assert(Math.hypot(...after.position.map((x,i)=>x-stopped.position[i]))<.04,'No continued movement after cancellation');
    assert.equal(await frame.evaluate(()=>getSelection().toString()),'');
    await frame.locator('[data-walk=w]').tap();
    await frame.waitForFunction(position=>Math.hypot(...window.__irgeView().position.map((x,i)=>x-position[i]))>.02,after.position);
    await frame.locator('#rooms-picker summary').tap();
    await frame.getByRole('button',{name:'Гостиная',exact:true}).tap();
    await frame.waitForFunction(()=>window.__irgeView().room===2);
    assert.equal((await snapshot(frame)).source,hash);
  } finally {await cdp.detach();}
}

// A loopback bridge caps the aggregate body rate, independent of the browser's
// multiplexing. Each asset receives a fixed share in proportion to its byte count.
async function shapedOrigin(mbps) {
  const server=http.createServer((request,response)=>{
    const closed=new AbortController();
    const relay=http.request(new URL(request.url,upstream),{method:request.method,headers:request.headers},async result=>{
      try {
        const asset=result.statusCode===200&&request.url.startsWith('/api/house-assets/');
        if(!asset) {response.writeHead(result.statusCode,result.headers);await pipeline(result,response);return;}
        const size=Number(result.headers['content-length']);
        assert(size>0&&request.headers['x-irge-assets']!=='reference');
        const rate=mbps*1e6/8*size/pbrBytes;
        await delay(150);
        if(response.destroyed) return;
        response.writeHead(result.statusCode,{...result.headers,'cache-control':'no-store'});
        response.flushHeaders();
        const start=performance.now();
        let bytes=0;
        for await(const chunk of result) {
          bytes+=chunk.length;
          await delay(Math.max(0,1000*bytes/rate-(performance.now()-start)));
          if(response.destroyed) return;
          if(!response.write(chunk)) await once(response,'drain',{signal:closed.signal});
        }
        response.end();
      } catch(error) {response.destroy(error);}
    });
    relay.on('error',error=>response.destroy(error));
    response.once('close',()=>{closed.abort();relay.destroy();});
    request.pipe(relay);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return server;
}

async function connection(browser,mbps) {
  const server=await shapedOrigin(mbps);
  const origin='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const requests=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname.startsWith('/api/house-assets/'))requests.push({path:url.pathname,profile:req.headers()['x-irge-assets']??'pbr'});
  });
  try {
    await prepare(page,origin);
    const started=performance.now();
    await page.locator('#workspaceExplore').tap();
    await page.waitForFunction(()=>window.sceneEvents.some(event=>event.phase==='model'&&event.loaded>0&&event.loaded<event.total),null,timeout);
    assert.equal(await visibleFrame(page),0);
    assert.equal(await page.locator('#view').evaluate(el=>getComputedStyle(el).visibility),'hidden','Technical canvas stays concealed during transfer');
    await page.locator('#sceneLoading[data-phase=model]').waitFor();
    assert(await page.locator('#sceneProgress').getAttribute('value')!==null);
    if(mbps===4) await capture(page,'premium-mobile-loading');
    await waitReady(page);
    const firstUsableMs=Math.round(performance.now()-started);
    const frame=viewer(page);
    assert.equal((await snapshot(frame)).source,hash);
    assert.equal((await snapshot(frame)).lightmapped,true);
    const events=await page.evaluate(()=>window.sceneEvents);
    const progress=events.filter(event=>event.type==='irge-view-progress');
    const phases=[...new Set(progress.map(event=>event.phase))];
    assert.deepEqual(phases,['model','materials','lighting','final']);
    assert(progress.every(event=>event.hash===hash));
    const transfer=progress.filter(event=>event.phase==='model');
    assert.equal(transfer[0].loaded,0);
    assert(transfer.every((event,i)=>!i||event.loaded>transfer[i-1].loaded));
    assert.equal(transfer.at(-1).loaded,transfer.at(-1).total);
    assert.deepEqual(requests.map(item=>path.basename(item.path)).sort(),Object.keys(files).sort());
    assert(requests.every(req=>req.profile==='pbr'));
    if(mbps===4) {
      await gesture(page,frame);
      await capture(page,'premium-mobile-room');
    }
    assert.deepEqual(errors,[]);
    return {mbps,assetLatencyMs:150,firstUsableMs,verifiedBytes:transfer.at(-1).total,phases};
  } finally {await page.close();server.close();}
}

async function main() {
  await fs.mkdir(path.join(output,'evidence'),{recursive:true});
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  try {
    const rates=process.argv.slice(3).map(Number);
    const results=[];
    for(const rate of rates.length?rates:[4,2]) {
      const result=await connection(browser,rate);
      results.push(result);
      console.log(JSON.stringify(result));
      await fs.writeFile(path.join(output,'mobile-loading.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
    }
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
