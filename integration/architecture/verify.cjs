'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { pathToFileURL } = require('node:url');
const { chromium } = require('../../viewer/source/node_modules/playwright-core');
const Contract = require('../../viewer/source/contract.cjs');
const Plan = require('../../panorama-plan.js');
const { createNavigation } = require('../../viewer/source/navigation.cjs');
const { createEditor, COMMAND, digest } = require('./edit.cjs');
const { openStore } = require('./store.cjs');
const { createServer } = require('./server.cjs');
const { preparePreview } = require('./preview.cjs');

const [backend, output, ...fixtures] = process.argv.slice(2);
assert.equal(fixtures.length, 3, 'Provide the accepted 96, 118 and 160 m² HouseSpecs.');
const House = require(path.resolve(backend,'house-spec.cjs'));
const testBudget = {city:'Астана',scope:'warm-shell',material:'gasblock',
  materialsLow:70000,materialsHigh:90000,laborLow:25000,laborHigh:35000};
const editor = createEditor(House);
const exact = buffer => buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
const wait = {timeout:30000};
const verifyShape = async (snapshot, previous) => {
  const { revision:next,preview } = snapshot;
  const hash=await Plan.hash(next.plan2d.plan);
  assert.equal(hash,next.geometryHash);
  assert.equal(hash,next.houseSpec.hash);
  assert.equal(hash,preview.geometryHash);
  assert.equal(hash,next.budget.geometryHash);
  assert.equal(next.id,snapshot.head);
  assert.equal(next.id,next.plan2d.revisionId);
  assert.equal(next.id,preview.revisionId);
  assert.equal(next.id,next.budget.revisionId);
  assert.equal(next.appearanceKey,next.budget.appearanceKey);
  assert.equal(next.appearanceKey,preview.appearanceKey);
  assert(Math.abs(next.budget.q.footprint-next.houseSpec.brief.area)<1e-7);
  assert.equal(next.budget.status,'quoted');
  assert(next.budget.q.netFacadeM2 > 0 && next.budget.q.roofCoverM2 > 0);
  if(previous) assert.equal(next.parent,previous.head);
  House.validate(next.houseSpec);
  await Contract.verifySpec(next.houseSpec,hash);
  const glb=preparePreview(next);
  assert.equal(glb.descriptor.assetVersion,preview.assetVersion);
  await Contract.verifyConcept(glb.descriptor,next.houseSpec,exact(glb.model),exact(glb.roof));
  const modified=Buffer.from(glb.model);
  modified[modified.length-1]^=1;
  await assert.rejects(Contract.verifyConcept(glb.descriptor,next.houseSpec,exact(modified),exact(glb.roof)),/preview asset: model/);
  const nav=createNavigation(next.houseSpec,[],{roomFraming:true,legacyFurniture:false});
  const route=nav.path(nav.pose(-1).slice(0,2),next.houseSpec.p.rooms.findIndex(room=>room.t==='living'));
  assert(route.length>1 && route.slice(1).every((point,i)=>nav.lineClear(route[i],point)));
  const wall=next.houseSpec.walls.find(b=>/^(outer-wall|outer-side|back-wall)$/.test(b.name)&&Math.max(b.w,b.d)>1);
  assert(nav.blocked(wall.x+wall.w/2,wall.y+wall.d/2));
  const shell=createNavigation({...next.houseSpec,fixtures:[]},[],{legacyFurniture:false});
  const passed=next.houseSpec.fixtures.filter(b=>b.name==='kitchen-cabinet').some(cabinet=>{
    const goal=[cabinet.x+cabinet.w/2,cabinet.y+cabinet.d/2];
    return [1,-1].some(side=>{
      const approach=[goal[0],goal[1]+side*(cabinet.d/2+.4)];
      if(nav.roomAt(approach)!==nav.roomAt(goal)||nav.blocked(...approach)||!shell.lineClear(approach,goal)) return false;
      assert(!nav.lineClear(approach,goal));
      const stopped=nav.move(approach,goal[0]-approach[0],goal[1]-approach[1]);
      assert(!nav.blocked(...stopped)&&Math.hypot(stopped[0]-goal[0],stopped[1]-goal[1])>.13);
      return true;
    });
  });
  assert(passed,'At least one approach must reach the exact regenerated kitchen collider.');
  return next.navigation.routes;
};

async function run() {
  fs.mkdirSync(output,{recursive:true});
  const filename=path.join(output,'proof.sqlite');
  assert(!fs.existsSync(filename),'Acceptance requires a fresh output directory.');
  const store=openStore(filename,editor);
  const server=createServer(store).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const api='/api/architecture/projects';
  async function call(url,body,status=200){
    const response=await fetch(base+url,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const data=await response.json();
    assert.equal(response.status,status,data.message);
    return data;
  }
  const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const evidence={browser:browser.version(),houses:[],profile:'concept',fixtureDigests:{}};
  try {
    for(const file of fixtures){
      const input=fs.readFileSync(file), spec=JSON.parse(input), area=spec.brief.area;
      assert([96,118,160].includes(area));
      evidence.fixtureDigests[area]=digest(input);
      const original=await call(api,{name:'Дом '+area,houseSpec:spec,rates:testBudget},201);
      await verifyShape(original);
      const url=api+'/'+original.id;
      let active=original, auditedRoutes=0, shifted=0;
      const acts=[];
      async function edit(type,params){
        const next=await call(url+'/edit',{baseRevision:active.head,command:{schema:COMMAND,type,params}});
        auditedRoutes+=await verifyShape(next,active);
        acts.push({type,revision:next.head,geometryHash:next.revision.geometryHash,assetVersion:next.preview.assetVersion});
        active=next;
        return next;
      }
      const beforeDoor=spec.p.openings[0];
      const moved=await edit('moveDoor',{openingIndex:0,centerM:(beforeDoor.from+beforeDoor.to)/2+.08});
      assert.notEqual(moved.revision.geometryHash,original.revision.geometryHash);
      const afterDoor=moved.revision.houseSpec.p.openings[0];
      shifted=(afterDoor.from+afterDoor.to-beforeDoor.from-beforeDoor.to)/2;
      assert(Math.abs(shifted-.08)<.001);
      const resized=await edit('resizePartition',{roomIndex:3,neighborIndex:4,sizeM:spec.p.rooms[3].w+.1});
      assert.notEqual(resized.revision.geometryHash,moved.revision.geometryHash);
      assert(Math.abs(resized.revision.houseSpec.p.rooms[3].w-spec.p.rooms[3].w-.1)<.001);
      if(area!==96){
        const rearranged=await edit('swapAdjacentRooms',{roomIndex:7,neighborIndex:8});
        assert.equal(rearranged.revision.houseSpec.p.rooms[7].n,spec.p.rooms[8].n);
        assert.notEqual(rearranged.revision.geometryHash,resized.revision.geometryHash);
      }
      const beforeAppearance=active;
      await edit('changeExterior',{preset:area===160?'mineral-mono':'timber-gable'});
      assert.equal(active.revision.geometryHash,beforeAppearance.revision.geometryHash);
      assert.notEqual(active.preview.assetVersion,beforeAppearance.preview.assetVersion);
      assert.notEqual(active.revision.budget.q.roofCoverM2,beforeAppearance.revision.budget.q.roofCoverM2);
      const rejected=[];
      for(const [type,params,code] of [
        ['resizePartition',{roomIndex:3,neighborIndex:4,sizeM:.25},'room_too_small'],
        ['moveDoor',{openingIndex:0,centerM:0},'door_clearance'],
        ['swapAdjacentRooms',{roomIndex:3,neighborIndex:4},'unsupported_swap'],
        ['changeExterior',{preset:'unreviewed'},'unsupported_exterior'],
        ['rawGeometry',{vertices:[]},'unsupported_operation'],
      ]){
        const error=await call(url+'/edit',{baseRevision:active.head,command:{schema:COMMAND,type,params}},422);
        assert.equal(error.code,code);
        assert(error.message.length>20);
        rejected.push(error.code);
      }
      assert.equal((await call(url)).head,active.head);
      assert.equal((await call(url+'/restore',{baseRevision:original.head,targetRevision:original.head},409)).code,'stale_revision');
      assert.equal((await fetch(base+active.preview.url.replace(active.preview.assetVersion,'0'.repeat(64)))).status,404);
      const context=await browser.newContext(area===118?
        {viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'}:
        {viewport:{width:1200,height:850},reducedMotion:'reduce',acceptDownloads:true});
      try{
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(base+'/?project='+active.id);
        await page.locator('#editor').waitFor(wait);
        assert.equal(await page.locator('#plan svg').getAttribute('data-geometry-hash'),active.revision.geometryHash);
        assert.equal(await page.locator('#budget').getAttribute('data-revision'),active.head);
        await page.screenshot({path:path.join(output,area+'-plan.png'),fullPage:true});
        await page.locator('#scene-mode').click();
        await page.getByText('3D-эскиз текущей версии открыт.').waitFor(wait);
        const frame=page.frames().find(f=>f.url().includes(active.preview.url));
        const snapshot=()=>{
          assert(frame);
          return frame.evaluate(()=>window.__irgeView());
        };
        const built=await snapshot();
        assert.equal(built.source,active.revision.geometryHash);
        assert.equal(built.revisionId,active.head);
        assert.equal(built.assetVersion,active.preview.assetVersion);
        assert(built.ready&&built.triangles>0);
        await page.locator('[data-mode=exterior]').click();
        await frame.waitForFunction(()=>window.__irgeView().mode==='aerial'&&window.__irgeView().roofVisible,null,wait);
        await page.screenshot({path:path.join(output,area+'-exterior.png')});
        await page.locator('[data-mode=dollhouse]').click();
        await frame.waitForFunction(()=>!window.__irgeView().roofVisible,null,wait);
        await page.locator('[data-mode=walk]').click();
        await frame.waitForFunction(()=>window.__irgeView().mode==='walk',null,wait);
        const at=(await snapshot()).position;
        if(area===118){
          await frame.locator('[data-walk="w"]').tap();
          await frame.waitForFunction(y=>window.__irgeView().position[1]>y+.05,at[1],wait);
        }else{
          await frame.locator('#screen').focus();
          await page.keyboard.down('w');
          try {await frame.waitForFunction(y=>window.__irgeView().position[1]>y+.09,at[1],wait);}
          finally {await page.keyboard.up('w');}
        }
        await frame.locator('#rooms-picker summary').click();
        await frame.locator('#map button').nth(2).click();
        assert.equal((await snapshot()).room,2);
        await page.locator('[data-mode=fly]').click();
        await frame.waitForFunction(()=>window.__irgeView().mode==='fly',null,wait);
        await page.locator('#plan-mode').click();
        assert.equal(page.frames().length,1);
        await page.locator('#operation').selectOption('moveDoor');
        await page.locator('[name=centerM]').fill('0');
        await page.locator('#edit [type=submit]').click();
        await page.getByText('Положение двери не оставляет достаточно стены',{exact:false}).waitFor(wait);
        assert.equal(await page.locator('#budget').getAttribute('data-revision'),active.head);
        await page.locator('#history').selectOption(original.head);
        await page.locator('#restore').click();
        await page.getByText('Версия восстановлена.').waitFor(wait);
        assert.equal(await page.locator('#plan svg').getAttribute('data-geometry-hash'),spec.hash);
        const restored=await call(url);
        assert.deepEqual(restored.revision.houseSpec,spec);
        assert.equal(restored.history.length,acts.length+1);
        assert.equal(digest(fs.readFileSync(file)),evidence.fixtureDigests[area]);
        assert.deepEqual(errors,[]);
        if(area===118){
          await page.locator('#operation').selectOption('changeExterior');
          await page.locator('[name=preset]').selectOption('mineral-mono');
          await page.locator('#edit [type=submit]').click();
          await page.getByText('Новая версия сохранена.').waitFor(wait);
          const saved=await call(url);
          assert.equal(saved.revision.geometryHash,spec.hash);
          assert.equal(saved.revision.appearance.preset,'mineral-mono');
          assert.equal(await page.locator('#budget').getAttribute('data-revision'),saved.head);
          auditedRoutes+=await verifyShape(saved,restored);
          await page.locator('#history').selectOption(original.head);
          await page.locator('#restore').click();
          await page.getByText('Версия восстановлена.').waitFor(wait);
          assert.deepEqual((await call(url)).revision.houseSpec,spec);
        }
      }finally{await context.close();}
      evidence.houses.push({area,projectId:original.id,sourceHash:spec.hash,edits:acts,auditedRoutes,rejected,
        originalRestored:true,originalFileUnchanged:true,viewports:area===118?'390 px touch':'1200 px',entranceShiftM:shifted});
    }

    const sample=evidence.houses[0], active=await call(api+'/'+sample.projectId);
    const last=sample.edits.at(-1);
    const restored=await call(api+'/'+sample.projectId+'/restore',{baseRevision:active.head,targetRevision:last.revision});
    const offline=await fetch(base+restored.preview.url+'?download=1');
    assert(offline.ok && offline.headers.get('content-disposition').startsWith('attachment'));
    const file=path.resolve(output,'IRGE-Edited-Offline.html');
    fs.writeFileSync(file,await offline.text());
    const context=await browser.newContext({offline:true,reducedMotion:'reduce'});
    try{
      const page=await context.newPage(), http=[];
      page.on('request',req=>{if(/^https?:/.test(req.url())) http.push(req.url());});
      await page.goto(pathToFileURL(file).href);
      await page.waitForFunction(()=>window.__irgeView?.().ready,null,wait);
      assert.equal(await page.evaluate(()=>window.__irgeView().assetVersion),last.assetVersion);
      assert.deepEqual(http,[]);
      evidence.offline={sha256:digest(fs.readFileSync(file)),httpRequests:http.length,assetVersion:last.assetVersion};
    }finally{await context.close();}
    const reopened=openStore(filename,editor);
    try{assert.equal(reopened.read(sample.projectId).head,last.revision);}
    finally{reopened.close();}
    fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify(evidence,null,2));
    console.log(JSON.stringify(evidence,null,2));
  }finally{
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    store.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
