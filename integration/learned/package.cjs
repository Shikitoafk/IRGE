'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pilot='a16051af78a0887ce94c573db7841c003e0e5294';
const expectedHash='169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8';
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
  assert.equal(parsed.hash,expectedHash);
  assert.deepEqual(JSON.parse(extract('house-data')),parsed);
  const files={};
  fs.mkdirSync(destination,{recursive:true});
  for(const [name,id] of [['baked.glb','base'],['roof.glb','roof'],['illumination.png','atlas']]){
    const matched=/^data:[^;]+;base64,([A-Za-z0-9+/]+=*)$/.exec(extract('asset-'+id));
    assert(matched);
    const bytes=Buffer.from(matched[1],'base64'); files[name]=sha(bytes);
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
  assert(releaseArg&&pilotArg&&destinationArg,'Usage: package.cjs <packaged 22ee747 release> <Pilot 4 checkout> <new folder>');
  const [release,source,dest]=[releaseArg,pilotArg,destinationArg].map(x=>path.resolve(x));
  assert(!fs.existsSync(dest),'Use a new destination');
  const baseline=JSON.parse(read(release,'RELEASE.json'));
  assert.equal(baseline.source,'22ee747de13be09f3b523f457250caf69334cd3b');
  assert.equal(baseline.backend,'87304ccfe31e599b21ed7fe450e45cae627de535');
  assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pilot);
  const cleanInputs=['research/generative','research/pilot3','research/dataset.cjs','research/pilot4/results/cpu-001/demo'];
  const tracked=path.join(source,'research/pilot4/results/cpu-001/demo');
  execFileSync('git',['-C',source,'diff','--exit-code','HEAD','--',...cleanInputs]);
  fs.mkdirSync(dest,{recursive:true});
  for(const entry of ['release','server.cjs']) fs.cpSync(path.join(release,entry),path.join(dest,entry),{recursive:true});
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
    ["const engines = {",`const learnedEnabled=process.env.IRGE_LEARNED==='1';
const rehearsal=learnedEnabled&&process.env.IRGE_LEARNED_REHEARSAL==='1';
if(learnedEnabled && (!['127.0.0.1','::1','localhost'].includes(host)||process.env.RAILWAY_ENVIRONMENT_ID)){
  throw Error('The competition preview requires a local loopback server');
}
const learned=learnedEnabled?require('./release/backend/learned/adapter.cjs').createAdapter({rehearsal}):null;
const learnedRoot=path.join(release,'assets','learned');
if(learnedEnabled){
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
    ["pbr: upgraded, generation: 'offline'","pbr: upgraded, generation: 'offline', learnedPlanning: learnedEnabled, learnedRehearsal: !!learned?.rehearsalReady"],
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
