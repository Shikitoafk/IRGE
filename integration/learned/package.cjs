'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const graphicsRC='2249a380b828dc6e5401482748d8ad4c8bb73e4d';
const pilot='a16051af78a0887ce94c573db7841c003e0e5294';
const expectedHash='169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8';
const pilotSpecSha='bd832d4e89d6343f32d58a151172a2f939c956d3ed066ff2a68d1fe00f62c09a';
const pilotAssets={
  'baked.glb':['base','1e4f68153fc4b45067e32782be6ae020d439379edbfd0b4d259e4aab180eedaa'],
  'roof.glb':['roof','169639aacb87e09c0fdd14d20985185ce3f273966de74250a18540eb2c5630ae'],
  'illumination.png':['atlas','e80000a8bd1e16340657f7b44c0df266af866581a0c52d1c35edbb48952a4700'],
};
const siteInputs={
  'app.js':'bb19319ea24f7a76bc69e756776f1fecae4b5fa64ef8df04e322a433a4631d73',
  'brief.js':'e50f513c02439262c5ee40c5d0db8f4ff0a886c36ce637508d7fe41c765eacfb',
  'index.html':'ceaefc4a7a9f9c939ce588fb392a8cebbdf64bc5a092dc6a0491b8c9e69a1efe',
  'onboarding.js':'974f855eb9628973d0910d5070727b3087bd0be6010824be53dd64a836841b7e',
  'onboarding.css':'05771428a47f5d96fde6c4f9c978c9d0c2358224736e1ebedf98ea41e5b979fc',
  'viewer/irge-host.js':'6a91428dc2287efac5b5fcde2d3a77be09126437e8df36f4256726091deceaf3',
  'viewer/irge.html':'9809d3b78bddd48d5b77cadeddad46e5c08ff7b5aa2529760f41d676c8fc8046',
};
const read=(root,name)=>fs.readFileSync(path.join(root,name),'utf8').replaceAll('\r\n','\n');
const put=(root,name,data)=>fs.writeFileSync(path.join(root,name),data);

function update(root,name,changes){
  let input=read(root,name);
  for(const [before,after] of changes){
    const i=input.indexOf(before);
    assert(i>=0&&input.indexOf(before,i+before.length)<0,`Unexpected release source in ${name}`);
    input=input.slice(0,i)+after+input.slice(i+before.length);
  }
  put(root,name,input);
}

function assetBundle(source,destination){
  const spec=fs.readFileSync(path.join(source,'house-spec.json'));
  const proof=JSON.parse(read(source,'native-evidence.json'));
  const html=read(source,'offline-demo.html');
  const extract=id=>{
    const marker=`id="${id}">`;
    const start=html.indexOf(marker);
    assert(start>=0);
    return html.slice(start+marker.length,html.indexOf('</script>',start)).trim();
  };
  const parsed=JSON.parse(spec);
  assert.equal(sha(spec),pilotSpecSha);
  assert.equal(parsed.hash,expectedHash);
  assert.deepEqual(JSON.parse(extract('house-data')),parsed);
  const files={};
  fs.mkdirSync(destination,{recursive:true});
  for(const [name,[id,digest]] of Object.entries(pilotAssets)){
    const matched=/^data:[^;]+;base64,([A-Za-z0-9+/]+=*)$/.exec(extract('asset-'+id));
    assert(matched);
    const bytes=Buffer.from(matched[1],'base64'); files[name]=sha(bytes);
    assert.equal(files[name],digest,name+' differs from the pinned Pilot 4 asset');
    if(id==='base'){
      assert.equal(files[name],proof.presentedGlbSha256);
      assert.equal(sha(bytes.subarray(20+bytes.readUInt32LE(12))),proof.geometrySha256);
    }
    put(destination,name,bytes);
  }
  put(destination,'house-spec.json',spec);
  put(destination,'house-assets.json',JSON.stringify({schema:'irge.house-assets/1',houseSpecSchema:'irge.house-spec/1',
    geometryVersion:'irge-pano-geometry-v1',geometryHash:expectedHash,specSha256:sha(spec),files},null,2)+'\n');
}

function build(releaseArg,pilotArg,destinationArg){
  assert(releaseArg&&pilotArg&&destinationArg,'Usage: package.cjs <packaged 2249a38 release> <Pilot 4 checkout> <new folder>');
  const [release,source,dest]=[releaseArg,pilotArg,destinationArg].map(x=>path.resolve(x));
  assert(!fs.existsSync(dest),'Use a new destination');
  const baseline=JSON.parse(read(release,'RELEASE.json'));
  assert.equal(baseline.source,graphicsRC);
  assert.equal(baseline.backend,'87304ccfe31e599b21ed7fe450e45cae627de535');
  assert.equal(baseline.graphics,'0ee33201d5667661af6515dd0fd5bcc26ec051b9');
  assert.equal(baseline.pilot4,pilot);
  for(const [name,digest] of Object.entries(siteInputs)){
    assert.equal(sha(fs.readFileSync(path.join(release,'release/site',name))),digest,name+' differs from Graphics RC');
  }
  assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pilot);
  const cleanInputs=['research/generative','research/pilot3','research/dataset.cjs','research/pilot4/results/cpu-001/demo'];
  const tracked=path.join(source,'research/pilot4/results/cpu-001/demo');
  execFileSync('git',['-C',source,'diff','--exit-code','HEAD','--',...cleanInputs]);
  fs.mkdirSync(dest,{recursive:true});
  for(const entry of ['release','server.cjs','smoke.cjs','RELEASE.json']){
    fs.cpSync(path.join(release,entry),path.join(dest,entry),{recursive:true});
  }
  const backend=path.join(dest,'release/backend'),site=path.join(dest,'release/site');
  for(const dir of ['learned','research/generative','research/pilot3'])fs.mkdirSync(path.join(backend,dir),{recursive:true});
  for(const file of ['inference.cjs','adapter.cjs','dedupe.cjs']){
    fs.copyFileSync(path.join(__dirname,file),path.join(backend,'learned',file));
  }
  for(const file of ['dataset.cjs','generative/data.cjs','generative/evaluation.cjs','generative/grammar.cjs',
    'generative/model.cjs','pilot3/decoder.cjs','pilot3/weights.json']){
    fs.copyFileSync(path.join(source,'research',file),path.join(backend,'research',file));
  }
  const demo=path.join(dest,'release/assets/learned','house-'+expectedHash);
  assetBundle(tracked,demo);
  const House=require(path.join(backend,'house-spec.cjs'));
  assert.equal(House.validate(JSON.parse(read(demo,'house-spec.json'))).hash,expectedHash);
  assert(require(path.join(backend,'house-assets.cjs')).createAssetStore(path.dirname(demo)).find(expectedHash));
  update(backend,'server.cjs',[
    ['resolve=offer.resolve){','resolve=offer.resolve, learned=null){'],
    ['  match.normalize(brief,opts);','  const intent=match.normalize(brief,opts);\n  if(learned){opts.learned=learned;opts.requestId=learned.requestId(intent,requestId);}'],
    ['const selection={planId,geometryHash:houseSpec.hash,geometryVersion:house.geometryVersion,houseSpec};',
      'const selection={planId,geometryHash:houseSpec.hash,geometryVersion:house.geometryVersion,houseSpec,...(row.generation&&{generation:row.generation})};'],
    ['{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR}={})','{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR,learned=null,learnedAssetsDir}={})'],
    [' const houseAssets=createAssetStore(houseAssetsDir);',` const baseAssets=createAssetStore(houseAssetsDir);
 const extraAssets=createAssetStore(learnedAssetsDir);
 const houseAssets={...baseAssets, find:hash=>baseAssets.find(hash)??extraAssets.find(hash),
  resolve:spec=>baseAssets.resolve(spec)??extraAssets.resolve(spec)};`],
    ['raw=>matchResponse(raw,archive,offers)','raw=>matchResponse(raw,archive,offers,offer.resolve,learned)'],
  ]);
  update(backend,'unique-offer.js',[
    ['if(!r?.plan)continue;','if(!r?.plan)continue;\n   if(opts.learned&&initial.some(row=>!unlike(row.plan,r.plan)||opts.learned.likeGeometry(row.plan,r.plan)))continue;'],
    ['  // One distinctly zoned candidate per eligible request.',`  const distinct=p=>!opts.learned||
    (!rooms.some(row=>opts.learned.likeGeometry(row.plan,p))&&opts.learned.validates(p,intent));
  if(opts.learned){
   const candidates=opts.learned.propose(intent,requestId,rooms.map(r=>r.plan));
   for(const {plan:p,generation,id} of candidates){
    if(rooms.length>=cap)break;
    if(!match.review(p)||!match.exactRequirements(p,intent,0)||!distinct(p))continue;
    if(avoid.some(q=>!unlike(p,q))&&!opts.learned.isRehearsalCandidate(generation))continue;
    const t=functionalTopology(p);
    if(b.bath>1&&topologies.has(t)&&!opts.learned.isRehearsalCandidate(generation))continue;
    avoid.push(p);topologies.add(t);rooms.push({id:'learned:'+id,plan:p,generation,source:'new',deltaArea:0});
   }
  }
  // One distinctly zoned candidate per eligible request.`],
    ['for(let j=0;j<10;j++)','for(let j=0;j<10&&rooms.length<cap;j++)'],
    ['\n    if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q)))continue;',
      '\n    if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q))||!distinct(p))continue;'],
    ['\n   if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q)))continue;',
      '\n   if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q))||!distinct(p))continue;'],
  ]);
  update(dest,'server.cjs',[
    ["const host = process.env.HOST ?? '127.0.0.1';",`const host = process.env.HOST ?? '127.0.0.1';
const learnedEnabled=process.env.IRGE_LEARNED==='1';
const rehearsal=learnedEnabled&&process.env.IRGE_LEARNED_REHEARSAL==='1';
if(learnedEnabled && (!['127.0.0.1','::1','localhost'].includes(host)||process.env.RAILWAY_ENVIRONMENT_ID)){
  throw Error('The competition preview requires a local loopback server');
}`],
    ["const engines = {",`const referenceCount=approved.reference.size;
const learned=learnedEnabled?require('./release/backend/learned/adapter.cjs').createAdapter({rehearsal}):null;
const learnedRoot=rehearsal?path.join(release,'assets','learned'):undefined;
if(rehearsal){
  const hash='${expectedHash}',name='house-'+hash;
  const baked=createAssetStore(learnedRoot).find(hash);
  if(!baked)throw Error('Missing checksummed Pilot 4 assets');
  const bundle=register(learnedRoot,name,baked);
  approved.default.set(hash,bundle);
  approved.reference.set(hash,bundle);
  fs.symlinkSync(path.join(learnedRoot,name),path.join(preferred,name),process.platform==='win32'?'junction':'dir');
}
const engines = {`],
    ['{ houseAssetsDir: preferred }','{ houseAssetsDir: preferred, learned }'],
    ['{ houseAssetsDir: variants.reference }','{ houseAssetsDir: variants.reference, learnedAssetsDir: learnedEnabled ? learnedRoot : undefined }'],
    ["references: approved.reference.size, pbr: upgraded, generation: 'offline'",
      "references: referenceCount, pbr: upgraded, generation: 'offline',\n        ...(learnedEnabled && { learnedPlanning: true, learnedRehearsal: learned.rehearsalReady })"],
  ]);
  for(const name of ['app.js','brief.js','onboarding.js'])fs.copyFileSync(path.resolve(__dirname,'../..',name),path.join(site,name));
  for(const id of ['intakeWidth','intakeDepth'])update(site,'index.html',[
    [`id="${id}" min="1" max="100" step=".1"`,`id="${id}" min="1" max="100" step=".01"`],
  ]);
  put(dest,'rehearsal-request.json',JSON.stringify({brief:{area:163.63,bed:4,bath:2,utility:false,width:13.64,depth:12.74,allowRotation:true},seed:104773,exactDemo:true},null,2)+'\n');
  fs.copyFileSync(path.join(__dirname,'Start Learned Rehearsal.cmd'),path.join(dest,'Start Learned Rehearsal.cmd'));
  console.log(dest);
}

if(require.main===module)build(...process.argv.slice(2));
