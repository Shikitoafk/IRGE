'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const {chromium}=require('../../viewer/source/node_modules/playwright-core');
const {createEditor,COMMAND,digest}=require('./edit.cjs');
const {deterministicProvider,factoryRequest}=require('./architect.cjs');
const {openStore}=require('./store.cjs');
const {createServer}=require('./server.cjs');
const Plan=require('../../panorama-plan.js');
const Contract=require('../../viewer/source/contract.cjs');

const [backend,out]=process.argv.slice(2).map(value=>path.resolve(value));
assert(backend&&out,'Usage: node verify-architect.cjs <competition release/backend> <fresh artifact folder>');
const House=require(path.join(backend,'house-spec.cjs'));
const canonical=path.join(__dirname,'../../research/pilot6/product-results/questionnaire');
const parse=file=>JSON.parse(fs.readFileSync(file));
const sourceFile=path.join(canonical,'house-1/house-spec.json');
const sourceBytes=digest(fs.readFileSync(sourceFile));
const learned=parse(sourceFile);
const product=parse(path.join(canonical,'product.json'));
const exporter='5f136af5e67d8b87b908c8322749736942663dcd';
const classic=path.resolve(backend,'../assets/pbr');
const specs=Object.fromEntries(fs.readdirSync(classic).filter(name=>name.startsWith('house-')).map(name=>{
  const spec=parse(path.join(classic,name,'house-spec.json'));return [spec.brief.area,spec];
}));
const rates={city:'Астана',scope:'warm-shell',material:'gasblock',materialsLow:70000,materialsHigh:90000,laborLow:25000,laborHigh:35000};
const wait={timeout:45000};
function findGeneration(node,hash){
  if(!node||typeof node!=='object')return undefined;
  if(node.geometryHash===hash&&node.generation?.kind==='learned')return node.generation;
  for(const item of Object.values(node)){
    const found=findGeneration(item,hash);
    if(found) return found;
  }
}
const generation=findGeneration(product,learned.hash);
assert(generation,'The test requires the real original learned provenance.');
const cmd=(type,params)=>({schema:COMMAND,type,params});
const shift=(spec,index=0,delta=.05)=>{
  const opening=spec.p.openings[index];
  const center=(opening.from+opening.to)/2+delta;
  return `Передвинь дверь №${index+1} на отметку ${center.toFixed(3)} м`;
};
const route=id=>'/api/architecture/projects/'+id;

async function testRun(){
  fs.mkdirSync(out);
  const dbFile=path.join(out,'architecture-test.sqlite');
  const editor=createEditor(House);
  let store=openStore(dbFile,editor);
  let invalidProviderCalls=0;
  const provider={
    async interpret(text,context){
      assert.deepEqual(Object.keys(context).sort(),['openings','rooms']);
      assert.equal(Object.hasOwn(context.rooms[0],'x'),false);
      if(text==='mock malformed'){
        invalidProviderCalls++;
        return cmd('moveDoor',{openingIndex:0,centerM:'4.5'});
      }
      if(text==='mock raw geometry'){
        invalidProviderCalls++;
        return {schema:COMMAND,type:'rawGeometry',params:{vertices:[1,2,3]}};
      }
      return deterministicProvider.interpret(text,context);
    },
  };
  const server=createServer(store,{provider}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  async function call(path,body,status=200){
    const reply=await fetch(origin+path,body===undefined?undefined:{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const data=await reply.json();
    assert.equal(reply.status,status,data.message);
    return data;
  }
  const proof={commands:[],rejected:[],confirmed:[],provenance:null};
  try{
    const schema=await call('/architecture-command.schema.json');
    assert.equal(schema.properties.schema.const,COMMAND);
    const roots={};
    for(const [name,houseSpec] of Object.entries({learned,'96':specs[96],'118':specs[118],'160':specs[160]})){
      roots[name]=await call('/api/architecture/projects',{name,houseSpec,rates,...(name==='learned'&&{generation})},201);
    }
    assert.deepEqual(roots.learned.origin.generation,generation);
    assert.deepEqual(roots.learned.revision.houseSpec,learned);
    assert.equal((await call('/api/architecture/projects',{name:'Wrong origin',houseSpec:learned,rates,
      generation:{...generation,geometryHash:'9'.repeat(64)}},422)).code,'invalid_provenance');
    const root=roots[118], url=route(root.id);
    const propose=(active,text,status=200)=>call(route(active.id)+'/proposals',{baseRevision:active.head,text},status);
    const confirm=(active,proposal,status=200)=>call(route(active.id)+'/confirm',{baseRevision:active.head,proposalId:proposal.id},status);
    const factory=(active,pin=exporter)=>call(route(active.id)+'/factory-request',{baseRevision:active.head,exporterRevision:pin});
    assert.equal((await call(url+'/proposals',{text:shift(specs[118])},422)).code,'bad_parameters');
    assert.equal((await call(url+'/confirm',{proposalId:'0'.repeat(36)},422)).code,'bad_parameters');
    for(const [text,code] of [
      ['Передвинь дверь','ambiguous_request'],
      ['Поменяй местами «Спальня» и «Кухня»','ambiguous_request'],
      ['Передвинь дверь №1 на отметку 4 м, но не трогай дверь','contradictory_request'],
      ['Выбери плоскую крышу и двускатную крышу','contradictory_request'],
      ['Move door #1 to 4.6 m; then use timber facade and gable roof','multiple_operations'],
      ['Добавь второй этаж','unsupported_request'],
      ['Передвинь дверь №1 на отметку 0 м','door_clearance'],
      ['Измени размер комнаты «Гостевой санузел» рядом с «Кухня» до 0,25 м','room_too_small'],
      ['mock malformed','bad_parameters'],
      ['mock raw geometry','unsupported_operation'],
    ]){
      const rejected=await propose(root,text,422);
      assert.equal(rejected.code,code,text);
      assert(rejected.message.length>20);
      proof.rejected.push(code);
    }
    assert.equal(invalidProviderCalls,2);
    assert.deepEqual(await call(url),root);

    const changes=[
      [roots[96],shift(specs[96]),'moveDoor'],
      [roots[118],`Resize room "Гостевой санузел" next to "Кухня" to ${(specs[118].p.rooms[3].w+.1).toFixed(3)} m`,'resizePartition'],
      [roots[160],'Поменяй местами «Спальня 2» и «Спальня 3»','swapAdjacentRooms'],
      [roots.learned,shift(learned),'moveDoor'],
    ];
    const accepted=new Map();
    for(const [base,text,type] of changes){
      const proposal=await propose(base,text);
      assert.equal(proposal.command.type,type);
      assert.equal(proposal.baseRevision,base.head);
      assert.equal(proposal.plan2d.revisionId,proposal.proposedRevision);
      assert.equal(proposal.changes.budget.after.revisionId,proposal.proposedRevision);
      assert.equal(await Plan.hash(proposal.plan2d.plan),proposal.geometryHash);
      assert.notEqual(proposal.geometryHash,base.revision.geometryHash);
      assert.deepEqual(await call(route(base.id)),base,'A proposal must not update the saved revision or history.');
      if(base.id===root.id){
        const wrongProject=await confirm(accepted.get(roots[96].id),proposal,409);
        assert.equal(wrongProject.code,'stale_proposal');
        const superseding=await propose(base,text);
        assert.equal((await confirm(base,proposal,409)).code,'stale_proposal');
        Object.assign(proposal,superseding);
        assert.equal((await call(route(base.id)+'/confirm',{baseRevision:base.head,proposalId:proposal.id,
          command:cmd('changeExterior',{preset:'timber-gable'})},422)).code,'bad_parameters');
      }
      const [first,second]=base.id===root.id?await Promise.allSettled([confirm(base,proposal),confirm(base,proposal)]):
        [{status:'fulfilled',value:await confirm(base,proposal)}];
      const winner=[first,second].find(item=>item?.status==='fulfilled');
      if(second) assert.equal([first,second].filter(item=>item.status==='fulfilled').length,1);
      const next=winner.value;
      await Contract.verifySpec(next.revision.houseSpec,proposal.geometryHash);
      assert.equal(next.head,proposal.proposedRevision);
      assert.equal(next.preview.revisionId,next.head);
      assert.equal(next.preview.geometryHash,next.revision.budget.geometryHash);
      assert.equal(next.revision.budget.status,'quoted');
      assert(next.revision.navigation.routes>0);
      assert.equal(next.history.length,2);
      assert.deepEqual(next.origin,base.origin);
      const changed=await factory(next);
      assert.equal(changed.houseSpecSha256,digest(changed.houseSpec));
      assert.equal(changed.geometryHash,next.revision.geometryHash);
      assert.notEqual(changed.key,factoryRequest(base.revision,exporter).key);
      assert.notEqual((await factory(next,'b'.repeat(40))).key,changed.key);
      assert.equal((await factory(next)).key,changed.key);
      proof.confirmed.push({type,originHash:base.revision.geometryHash,geometryHash:changed.geometryHash,
        revision:next.head,factoryKey:changed.key,routes:next.revision.navigation.routes});
      accepted.set(base.id,next);
      assert.equal((await propose(base,text,409)).code,'stale_revision');
      assert.equal((await confirm(base,proposal,409)).code,'stale_revision');
    }

    const beforeStyle=accepted.get(roots[96].id);
    const beforeStyleFactory=await factory(beforeStyle);
    const exterior=await propose(beforeStyle,'Use timber facade and gable roof');
    assert.equal(exterior.command.type,'changeExterior');
    const withStyle=await confirm(beforeStyle,exterior);
    assert.equal(withStyle.revision.geometryHash,beforeStyle.revision.geometryHash);
    assert.notEqual(withStyle.revision.appearanceKey,beforeStyle.revision.appearanceKey);
    assert.notEqual(withStyle.preview.assetVersion,beforeStyle.preview.assetVersion);
    assert.notEqual((await factory(withStyle)).key,beforeStyleFactory.key);
    assert.equal((await call(route(beforeStyle.id)+'/factory-request',{baseRevision:beforeStyle.head,exporterRevision:exporter},409)).code,'stale_revision');
    assert.notEqual(exterior.changes.budget.after.q.roofCoverM2,exterior.changes.budget.before.q.roofCoverM2);
    proof.commands.push('moveDoor','resizePartition','swapAdjacentRooms','changeExterior');

    const learnedCurrent=accepted.get(roots.learned.id);
    const obsolete=await propose(learnedCurrent,shift(learnedCurrent.revision.houseSpec,0,-.025));
    const restored=await call(route(roots.learned.id)+'/restore',{baseRevision:learnedCurrent.head,targetRevision:roots.learned.head});
    assert.deepEqual(restored.revision.houseSpec,learned);
    assert.equal(restored.origin.geometryHash,learned.hash);
    assert.deepEqual(restored.origin.generation,generation);
    assert.equal(restored.history.length,2);
    proof.provenance={originalFileUnchanged:sourceBytes===digest(fs.readFileSync(sourceFile)),originalHash:learned.hash,
      originalCheckpoint:generation.checkpointSha256,restore:restored.head};
    assert(proof.provenance.originalFileUnchanged);
    assert.equal(openStoreRead(dbFile,editor,roots.learned.id).head,restored.head);
    const forward=await call(route(roots.learned.id)+'/restore',{baseRevision:restored.head,targetRevision:learnedCurrent.head});
    assert.equal((await confirm(forward,obsolete,409)).code,'stale_proposal');
    await call(route(roots.learned.id)+'/restore',{baseRevision:forward.head,targetRevision:roots.learned.head});

    const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    try{
      proof.browser=browser.version();
      for(const width of [1280,390]){
        const context=await browser.newContext({viewport:{width,height:880},isMobile:width===390,hasTouch:width===390,reducedMotion:'reduce'});
        try{
          const page=await context.newPage(), errors=[];
          page.on('pageerror',error=>errors.push(error.message));
          const base=await call(route(roots[118].id));
          await page.goto(origin+'/?project='+base.id);
          const prompt=width===390?'Выбери минеральный фасад с камнем и односкатную крышу':
            'Move the entrance door to 5.24 m';
          await page.locator('#architect-text').fill(prompt);
          await page.getByRole('button',{name:'Предложить изменение'}).click();
          await page.locator('#proposal').waitFor(wait);
          await page.getByRole('button',{name:'Отменить предложение'}).click();
          await page.locator('#proposal').waitFor({state:'hidden',...wait});
          assert.equal((await call(route(base.id))).head,base.head);
          await page.getByRole('button',{name:'Предложить изменение'}).click();
          await page.locator('#proposal').waitFor(wait);
          assert.equal((await call(route(base.id))).head,base.head);
          const candidate=await page.locator('#proposal-after svg').getAttribute('data-revision');
          assert.notEqual(candidate,base.head);
          await page.locator('#proposal').screenshot({path:path.join(out,`preview-${width}.png`)});
          await page.getByRole('button',{name:'Подтвердить правку'}).click();
          await page.getByText('Правка подтверждена. Новая версия сохранена.').waitFor(wait);
          const current=await call(route(base.id));
          assert.equal(current.head,candidate);
          assert.equal(await page.locator('#budget').getAttribute('data-revision'),candidate);
          assert.equal(await page.locator('#plan svg').getAttribute('data-revision'),candidate);
          await page.getByRole('button',{name:'3D-эскиз',exact:true}).click();
          await page.getByText('3D-эскиз текущей версии открыт.').waitFor(wait);
          const frame=page.frames().find(item=>item.url().includes(current.preview.url));
          const state=await frame.evaluate(()=>window.__irgeView());
          assert(state.ready&&state.revisionId===candidate&&state.source===current.revision.geometryHash);
          assert.equal(state.assetVersion,current.preview.assetVersion);
          await page.getByRole('button',{name:'Снаружи',exact:true}).click();
          await frame.waitForFunction(()=>window.__irgeView().mode==='aerial',null,wait);
          await page.locator('#scene').screenshot({path:path.join(out,`scene-${width}.png`)});
          await page.locator('#history').selectOption(roots[118].head);
          await page.getByRole('button',{name:'Восстановить',exact:true}).click();
          await page.getByText('Версия восстановлена.').waitFor(wait);
          assert.equal((await call(route(base.id))).head,roots[118].head);
          assert.deepEqual(errors,[]);
        }finally{await context.close();}
      }
    }finally{await browser.close();}
    proof.viewports=[1280,390];
    proof.previewDoesNotCommit=true;
    proof.confirmationRace='single commit';
    proof.undoInvalidatesDrafts=true;
    fs.writeFileSync(path.join(out,'acceptance.json'),JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    store.close();
  }
}
function openStoreRead(file,editor,id){
  const store=openStore(file,editor);
  try{return store.read(id);}finally{store.close();}
}
testRun().catch(error=>{console.error(error);process.exitCode=1;});
