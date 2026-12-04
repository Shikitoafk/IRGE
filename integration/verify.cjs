'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../viewer/source/node_modules/playwright-core');
const manifests=require('./graphics-manifests.json');
const output=path.resolve(__dirname,'../dist');
const evidence=path.join(output,'evidence');
const origin=process.argv[2]??'http://127.0.0.1:18789';
const record=process.argv.includes('--record');
const timeout={timeout:45000};
const bedrooms={96:2,118:3,160:4};
const colliders={96:13,118:22,160:25};
const metrics=[];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const log=message=>console.log(message);

const post=(page,route)=>page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='POST',timeout);
const view=frame=>frame.evaluate(()=>window.__irgeView());

async function viewer(page,hash,pbr=true) {
  try {await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);}
  catch(error) {
    console.error('Viewer timed out',await page.locator('#resultViewer').getAttribute('data-asset-state'),await page.locator('#assetStatus').textContent());
    throw error;
  }
  const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
  assert(frame,'Hosted viewer is mounted');
  const state=await view(frame);
  assert.equal(state.source,hash);
  assert.equal(state.lightmapped,pbr);
  return frame;
}

async function selectExact(page,selection,first,hash) {
  const index=selection.rows.findIndex(row=>row.id==='house-'+hash);
  assert(index>=0,'Exact reference was offered');
  let response=first;
  if(index!==0) [response]=await Promise.all([post(page,'/api/houses/resolve'),page.locator('#variants [data-v="'+index+'"]').click()]);
  const picked=await response.json();
  assert.deepEqual(response.request().postDataJSON(),{offerKey:selection.key,planId:'house-'+hash});
  assert.equal(picked.geometryHash,hash);
  assert.equal(picked.houseSpec.hash,hash);
  assert.deepEqual(picked.houseSpec.p,selection.rows[index].plan);
  assert.equal(picked.status,'asset');
  return picked;
}

async function offer(page,area,hash) {
  await page.goto(origin);
  await page.locator('#writtenBrief').click();
  await page.locator('#houseDescription').fill('Нас четверо, '+area+' м², '+bedrooms[area]+' спальни, 2 санузла, без котельной.');
  await page.locator('#describeForm button[type=submit]').click();
  const [matched,first]=await Promise.all([post(page,'/api/plans/match'),post(page,'/api/houses/resolve'),
    page.locator('#projectIntake button[type=submit]').click()]);
  assert.equal(matched.status(),200);
  return selectExact(page,await matched.json(),first,hash);
}

async function openExplorer(page) {
  const selector=await page.locator('#resultViewer').evaluate(el=>el.matches(':modal'))?'#to3d':'#workspaceExplore';
  await page.locator(selector).click();
}

async function hold(page,frame,key,fn,arg) {
  await page.keyboard.down(key);
  try {await frame.waitForFunction(fn,arg,timeout);}
  catch(error){console.error('Movement snapshot',key,await view(frame));throw error;}
  finally {await page.keyboard.up(key);}
}

async function mobileHold(page,button,done) {
  const session=await page.context().newCDPSession(page);
  const b=await button.boundingBox();
  assert(b,'Touch movement button visible');
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});
  try {await done();} finally {await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await session.detach();}
}

async function room(frame,name) {
  const map=frame.locator('#map');
  if(!await map.isVisible()) await frame.locator('#rooms-picker summary').click();
  await map.getByRole('button',{name,exact:true}).click();
  assert.equal(await frame.locator('#place').textContent(),name);
}

async function capture(page,name) {
  await page.waitForTimeout(450);
  await page.screenshot({path:path.join(evidence,name+'.jpg'),type:'jpeg',quality:93});
}

async function openMode(page,frame,id,mode,roof) {
  const started=performance.now();
  await page.locator(id).click();
  await frame.waitForFunction(([mode,roof])=>window.__irgeView().mode===mode&&window.__irgeView().roofVisible===roof,[mode,roof],timeout);
  return Math.round(performance.now()-started);
}

async function recovery(frame) {
  const before=await view(frame);
  const started=performance.now();
  await frame.locator('#screen').evaluate(canvas=>{
    const ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if(!ext)throw Error('WEBGL_lose_context unavailable');
    canvas.addEventListener('webglcontextlost',()=>{
      window.__testLost=!window.__irgeView().ready;
      setTimeout(()=>ext.restoreContext(),300);
    },{once:true});
    ext.loseContext();
  });
  await frame.waitForFunction(()=>window.__testLost&&window.__irgeView().ready,null,timeout);
  const after=await view(frame);
  assert.equal(after.source,before.source);
  assert.equal(after.probeRooms,before.probeRooms);
  assert.equal(after.probes,before.room>=0?1:0);
  assert.equal(after.room,before.room);
  assert(after.frames>before.frames);
  return Math.round(performance.now()-started);
}

async function recording(page) {
  const session=await page.context().newCDPSession(page);
  const frames=[];
  session.on('Page.screencastFrame',e=>{
    frames.push(e);
    session.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
  });
  await session.send('Page.startScreencast',{format:'jpeg',quality:83,maxWidth:1280,maxHeight:800});
  return async()=>{
    await session.send('Page.stopScreencast');
    await session.detach();
    const dir=await fs.mkdtemp(path.join(output,'recording-'));
    const names=frames.map((_,i)=>String(i).padStart(5,'0')+'.jpg');
    for(const [i,frame] of frames.entries()) await fs.writeFile(path.join(dir,names[i]),Buffer.from(frame.data,'base64'));
    const list=names.flatMap((name,i)=>[`file '${name}'`,
      `duration ${Math.max(.008,(frames[i+1]?.metadata.timestamp??frames[i].metadata.timestamp+.25)-frames[i].metadata.timestamp).toFixed(4)}`]);
    await fs.writeFile(path.join(dir,'frames.txt'),[...list,`file '${names.at(-1)}'`,''].join('\n'));
    execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-safe','0','-i','frames.txt','-vf','scale=1280:-2',
      '-c:v','libx264','-pix_fmt','yuv420p','-fps_mode','vfr','-movflags','+faststart',path.join(output,'IRGE-Walkthrough.mp4')],{cwd:dir});
    log(`Walkthrough recording · ${frames.length} compositor frames`);
  };
}

function readConcept(zip) {
  for(let offset=0;zip.readUInt32LE(offset)===0x04034b50;) {
    const nameLength=zip.readUInt16LE(offset+26);
    const size=zip.readUInt32LE(offset+18);
    const name=zip.toString('utf8',offset+30,offset+30+nameLength);
    const data=offset+30+nameLength+zip.readUInt16LE(offset+28);
    if(name==='04-concept.json') {
      assert.equal(zip.readUInt16LE(offset+8),0,'Concept JSON is a stored ZIP entry');
      return JSON.parse(zip.toString('utf8',data,data+size));
    }
    offset=data+size;
  }
  throw Error('Engineer ZIP is missing its concept JSON');
}

async function customerTools(page,hash) {
  await page.locator('#closeScene').click();
  await page.locator('#compareOpen').click();
  await page.locator('#compareDialog[open]').waitFor();
  await capture(page,'118-compare');
  await page.keyboard.press('Escape');
  await page.locator('#siteOpen').click();
  const photo=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=400;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#829579';ctx.fillRect(0,0,640,400);
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('#siteFile').setInputFiles({name:'synthetic-plot.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
  await page.locator('#siteResult').waitFor();
  await page.locator('#sitePhoto').evaluate(img=>img.decode());
  const [plot]=await Promise.all([page.waitForEvent('download'),page.locator('#siteSave').click()]);
  const png=await fs.readFile(await plot.path());
  assert.equal(png.readUInt32BE(0),0x89504e47);
  await capture(page,'118-land');
  await page.locator('#siteClose').click();
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),hash);
  await page.locator('#workspaceBudget').click();
  await page.locator('#budgetInputs summary').click();
  for(const [field,value] of Object.entries({ceiling:23000000,materialsLow:60000,materialsHigh:65000,laborLow:30000,laborHigh:35000})) {
    await page.locator(`[name=${field}]`).fill(String(value));
  }
  await page.locator('[name=scope]').selectOption('warm-shell');
  await page.locator('[name=material]').selectOption('gasblock');
  await page.locator('[name=city]').fill('Астана');
  await page.locator('#budgetForm button[type=submit]').click();
  await page.locator('#budgetReport').waitFor();
  assert.match(await page.locator('#budgetGrandTotal').innerText(),/₸/);
  await capture(page,'118-budget');
  await page.locator('#workspaceProject').click();
  await page.locator('#engineerPreview').click();
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#engineerPack').click()]);
  const zip=await fs.readFile(await download.path());
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  const concept=readConcept(zip);
  const plan=await page.evaluate(()=>options[selected]);
  const mm=value=>Number(value.toFixed(3));
  assert.deepEqual(concept.geometry,{
    width:mm(plan.width),depth:mm(plan.depth),height:mm(plan.height),conceptFootprintSqM:mm(plan.area),
  });
  assert.deepEqual(concept.rooms.map(r=>[r.name,r.x,r.y,r.width,r.depth]),
    plan.rooms.map(r=>[r.n,mm(r.x),mm(r.y),mm(r.w),mm(r.d)]));
  assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),hash);
  await capture(page,'118-engineer-handoff');
  await page.keyboard.press('Escape');
}

async function replayVersions(page,originalHash) {
  const revisedHash=manifests.find(item=>item.area===160).manifest.geometryHash;
  await page.locator('#closeScene').click();
  const drawer=await page.locator('#assistantOpen').isVisible();
  if(drawer)await page.locator('#assistantOpen').click();
  await page.locator('#chatInput').fill('160 м², 4 спальни');
  const [matched,resolved]=await Promise.all([post(page,'/api/plans/match'),post(page,'/api/houses/resolve'),
    page.locator('#chatForm button[type=submit]').click()]);
  if(drawer)await page.locator('#assistantDrawer form[method=dialog] button').click();
  await selectExact(page,await matched.json(),resolved,revisedHash);
  await openExplorer(page);
  await viewer(page,revisedHash);
  const [current]=await Promise.all([post(page,'/api/houses/resolve'),page.reload()]);
  assert.equal((await current.json()).geometryHash,revisedHash);
  await page.locator('#savedProjectsOpen').click();
  const history=page.locator('#projectHistoryDialog');
  assert.equal(await history.getByRole('button',{name:/118 м² · спален 3/}).count(),1);
  assert.equal(await history.getByRole('button',{name:/160 м² · спален 4/}).count(),1);
  await capture(page,'118-160-project-versions');
  for(const [area,hash] of [[118,originalHash],[160,revisedHash]]) {
    if(!await history.isVisible()) await page.locator('#savedProjectsOpen').click();
    const [resolved]=await Promise.all([post(page,'/api/houses/resolve'),
      history.getByRole('button',{name:new RegExp(area+' м² · спален')}).click()]);
    assert.equal((await resolved.json()).geometryHash,hash);
    await openExplorer(page);
    await viewer(page,hash);
    assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),hash);
    await page.locator('#closeScene').click();
  }
}

async function testHouse(browser,{area,manifest},mobile=false) {
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},
    hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?3:1,acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const hash=manifest.geometryHash;
  try {
    const stop=area===118&&!mobile&&record?await recording(page):null;
    const selected=await offer(page,area,hash);
    if(area===118&&!mobile)await capture(page,'118-matched-result');
    const descriptors=[selected.asset.model,selected.asset.roof,selected.asset.illumination];
    for(const file of descriptors)assert.equal(file.sha256,manifest.files[path.basename(file.url)]);
    await openExplorer(page);
    const frame=await viewer(page,hash);
    const label=`${area}-${mobile?'mobile':'desktop'}`;
    const initial=await view(frame);
    assert.equal(initial.colliderCount,colliders[area]);
    assert.equal(initial.probeRooms,selected.houseSpec.p.rooms.length);
    assert.equal(initial.probes,0,'Exterior opens before any room reflection capture');
    assert.equal(initial.mobile,mobile);
    await capture(page,label+'-exterior');
    if(area===118&&!mobile&&await page.locator('#fullScene').isVisible()) {
      await page.locator('#fullScene').click();
      await page.waitForFunction(()=>document.fullscreenElement?.id==='explorerSurface',null,timeout);
      await page.locator('#fullScene').click();
      await page.waitForFunction(()=>!document.fullscreenElement,null,timeout);
    }
    const cutawayMs=await openMode(page,frame,'#toDollhouse','aerial',false);
    await capture(page,label+'-cutaway');
    const walkMs=await openMode(page,frame,'#toWalk','walk',true);
    const canvas=frame.locator('#screen');
    if(mobile) {
      await mobileHold(page,frame.locator('[data-walk=w]'),()=>frame.waitForFunction(()=>window.__irgeView().room===0,null,timeout));
    } else {
      await canvas.focus();
      const door=selected.houseSpec.p.openings.find(o=>o.kind==='entrance');
      await hold(page,frame,'KeyA',x=>window.__irgeView().position[0]<x,door.from-.58);
      await hold(page,frame,'KeyW',()=>window.__irgeView().position[1]>-1.55);
      await hold(page,frame,'KeyW',n=>window.__irgeView().frames>=n,(await view(frame)).frames+20);
      assert((await view(frame)).position[1]<-.92,'Exported planter blocks walking');
      await frame.locator('#reset').click();
      await hold(page,frame,'KeyD',x=>window.__irgeView().position[0]>x,door.to+1.35);
      await page.keyboard.down('Shift');
      try {await hold(page,frame,'KeyW',()=>window.__irgeView().position[1]>-.56);}
      finally {await page.keyboard.up('Shift');}
      await hold(page,frame,'KeyW',n=>window.__irgeView().frames>=n,(await view(frame)).frames+15);
      assert((await view(frame)).position[1]<-.12,'Facade blocks walking');
      await frame.locator('#reset').click();
      await hold(page,frame,'KeyW',()=>window.__irgeView().room===0);
    }
    const before=await view(frame);
    const start=performance.now();
    if(mobile) await mobileHold(page,frame.locator('[data-walk=w]'),()=>page.waitForTimeout(1100));
    else {
      await page.keyboard.down('KeyQ');
      await page.waitForTimeout(1100);
      await page.keyboard.up('KeyQ');
    }
    const fps=Math.round(1000*((await view(frame)).frames-before.frames)/(performance.now()-start));
    if(area===118&&!mobile) {
      await frame.locator('#reset').click();
      await frame.locator('#go').click();
      await frame.waitForFunction(()=>window.__irgeView().room===2&&document.getElementById('go').textContent==='Пройти в гостиную',null,timeout);
    }
    for(const [i,r] of selected.houseSpec.p.rooms.entries()) {
      await room(frame,r.n);
      await frame.waitForFunction(index=>window.__irgeView().room===index&&window.__irgeView().probes>0,i,timeout);
      const key={'Гостиная':'living','Кухня':'kitchen','Спальня 1':'bedroom','Семейный санузел':'bathroom'}[r.n];
      if(key&&(area===118||key==='living'))await capture(page,label+'-'+key);
    }
    await openMode(page,frame,'#toFlight','fly',true);
    const altitude=(await view(frame)).camera[1];
    if(mobile) await mobileHold(page,frame.locator('[data-walk=up]'),()=>frame.waitForFunction(y=>window.__irgeView().camera[1]>y+.35,altitude,timeout));
    else {
      await canvas.focus();
      await hold(page,frame,'Space',y=>window.__irgeView().camera[1]>y+.45,altitude);
      await hold(page,frame,'KeyC',y=>window.__irgeView().camera[1]<y+.20,altitude);
      await canvas.hover();
      await page.mouse.wheel(0,-200);
      await frame.waitForFunction(()=>window.__irgeView().flightSpeed>1,null,timeout);
    }
    assert.equal((await view(frame)).probes,selected.houseSpec.p.rooms.length);
    await capture(page,label+'-flight');
    await page.locator('#to2d').click();
    await page.locator('#plan').waitFor();
    assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),hash);
    let recoveryMs;
    if(area===118&&!mobile) {
      await customerTools(page,hash);
      if(stop)await stop();
      await openExplorer(page);
      await viewer(page,hash);
      await openMode(page,frame,'#toWalk','walk',true);
      await room(frame,'Гостиная');
      recoveryMs=await recovery(frame);
      await page.locator('#assetQuality').click();
      await viewer(page,hash,false);
      await capture(page,'118-reference-fallback');
      await page.route(/\/api\/house-assets\/[a-f0-9]{64}\/baked\.glb$/,async route=>{
        if(route.request().headers()['x-irge-assets']==='reference'){await route.continue();return;}
        const response=await route.fetch();
        const bytes=await response.body();bytes[bytes.length-1]^=1;
        await route.fulfill({response,body:bytes});
      });
      await page.locator('#assetQuality').click();
      await page.locator('#resultViewer[data-scene-blocked=true]').waitFor(timeout);
      assert.equal(await page.locator('#liveHouse').count(),0);
      await page.locator('#assetQuality').click();
      await viewer(page,hash,false);
      await page.unroute(/\/api\/house-assets\/[a-f0-9]{64}\/baked\.glb$/);
      await replayVersions(page,hash);
      log('118 m²: full customer workspace, restored exact project versions, and reference fallback');
    }
    assert.deepEqual(errors,[]);
    metrics.push({area,mobile,fps,cutawayMs,walkMs,recoveryMs,firstFrameMs:initial.firstFrameMs,colliders:initial.colliderCount,
      textures:initial.memory.textures,estimatedTextureMiB:initial.estimatedTextureMiB,estimatedProbeMiB:initial.estimatedProbeMiB});
    log(`${label}: checks passed · ${JSON.stringify(metrics.at(-1))}`);
  } finally {await page.close();}
}

async function offline(browser,{area,manifest}) {
  const page=await browser.newPage({viewport:{width:1280,height:780},offline:true});
  const requests=[];
  page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url());});
  try {
    for(const profile of ['PBR','Reference']) {
      await page.goto(pathToFileURL(path.join(output,'offline',`IRGE-${area}-${profile}.html`)).href);
      await page.waitForFunction(()=>window.__irgeView?.().ready,null,timeout);
      assert.equal((await view(page)).source,manifest.geometryHash);
      assert.equal((await view(page)).lightmapped,profile==='PBR');
      await room(page,'Гостиная');
      await page.locator('[data-mode-button=aerial]').click();
      await page.locator('#roof').click();
      assert(!(await view(page)).roofVisible);
    }
    assert.deepEqual(requests,[]);
    log(`${area} m² offline PBR and reference: verified geometry, room selection, roof removal, zero HTTP requests`);
  } finally {await page.close();}
}

async function legacyProject(browser) {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.addInitScript(()=>{
      if(window===top&&!localStorage.getItem('shanyraq-brief-v1')) {
        localStorage.setItem('shanyraq-brief-v1',JSON.stringify({
          catalogueId:'legacy-archived-id',source:'catalogue',family:4,area:118,bed:3,bath:2,utility:false,variant:0,
          planId:'house-'+'0'.repeat(64),
        }));
      }
    });
    const [match]=await Promise.all([post(page,'/api/plans/match'),page.goto(origin)]);
    assert.equal(match.status(),200);
    await page.locator('#drawing').waitFor(timeout);
    await page.locator('#emptyPlan').waitFor(timeout);
    assert.match(await page.locator('#planMessage').textContent(),/Сохранённая планировка недоступна/);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('shanyraq-brief-v1')).planId),'house-'+'0'.repeat(64));
    const offer=await match.json();
    const {geometryHash}=manifests.find(item=>item.area===118).manifest;
    const index=offer.rows.findIndex(row=>row.id==='house-'+geometryHash);
    assert(index>=0);
    await page.locator('#variants [data-v="'+index+'"]').click();
    await page.locator('#emptyPlan').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>IRGEPanoramaPlan.hash(options[selected])),geometryHash);
    assert.deepEqual(errors,[]);
    log('Legacy catalogue bookmark reopened through matching, with explicit reselection of a stale ID');
  } finally {await page.close();}
}

async function demoAndPitch(browser) {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  try {
    const hash=manifests.find(x=>x.area===118).manifest.geometryHash;
    await page.goto(origin+'/?demo=118&view=3d');
    await openExplorer(page);
    await viewer(page,hash);
    const accesses=[];
    page.on('request',req=>{if(/\/viewer\/|\/api\//.test(req.url()))accesses.push(req.url());});
    await page.goto(origin+'/?demo=118&pitch=1');
    await page.locator('#tourSceneSource[data-source=geometry-render]').waitFor(timeout);
    await page.getByRole('button',{name:'Зайти внутрь',exact:true}).click();
    await page.getByRole('button',{name:'В гостиную',exact:true}).click();
    await page.getByRole('button',{name:'Открыть 2D-план',exact:true}).click();
    assert.match(await page.locator('#plan').innerText(),/Гостиная/);
    assert.deepEqual(accesses,[]);
    log('Staged demo opens matching PBR; pitch completes three steps with zero viewer/API requests');
  } finally {await page.close();}
}

async function main() {
  await fs.mkdir(evidence,{recursive:true});
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  try {
    const cdp=await browser.newBrowserCDPSession();
    const {gpu}=await cdp.send('SystemInfo.getInfo');
    log(`Chromium ${browser.version()} · ${gpu.auxAttributes?.glRenderer??gpu.devices[0]?.deviceString}`);
    for(const item of manifests) {
      for(const [filename,sum] of Object.entries(item.manifest.files)) {
        const asset=await fetch(`${origin}/api/house-assets/${item.manifest.geometryHash}/${filename}`);
        assert.equal(asset.status,200);
        assert.equal(sha(Buffer.from(await asset.arrayBuffer())),sum);
      }
      await testHouse(browser,item);
    }
    for(const item of manifests) await testHouse(browser,item,true);
    for(const item of manifests) await offline(browser,item);
    await legacyProject(browser);
    await demoAndPitch(browser);
    await fs.writeFile(path.join(output,'performance.json'),JSON.stringify({gpu:gpu.auxAttributes?.glRenderer,metrics},null,2));
  } finally {await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
