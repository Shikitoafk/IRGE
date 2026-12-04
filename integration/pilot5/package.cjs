'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const releaseRevision='e57eda85825d3377cd2f926287070b248f641d67';
const pilot4='a16051af78a0887ce94c573db7841c003e0e5294';
const research=['dataset.cjs','generative/data.cjs','generative/evaluation.cjs',
  'generative/grammar.cjs','generative/model.cjs','pilot3/decoder.cjs','pilot3/inference.cjs',
  'pilot4/quality.cjs'];
function edit(filename,changes){
  let source=fs.readFileSync(filename,'utf8').replaceAll('\r\n','\n');
  for(const [before,after] of changes){
    const pos=source.indexOf(before);
    assert(pos>=0&&source.indexOf(before,pos+before.length)<0,'Unexpected source in '+filename+' near '+before);
    source=source.slice(0,pos)+after+source.slice(pos+before.length);
  }
  fs.writeFileSync(filename,source);
}
function copy(from,to){
  fs.mkdirSync(path.dirname(to),{recursive:true});
  fs.copyFileSync(from,to);
}
function allowInterruptedRetry(backend){
  edit(path.join(backend,'factory-queue.cjs'),[
    ["      if (!hasWorker || (job.attempts >= maxAttempts && job.error !== 'asset_unverified')) {",
     "      const resetBudget = job.error === 'asset_unverified' || job.error === 'worker_interrupted';\n      if (!hasWorker || (job.attempts >= maxAttempts && !resetBudget)) {"],
    ["job.error === 'asset_unverified' ? 0 : job.attempts","resetBudget ? 0 : job.attempts"],
  ]);
  edit(path.join(backend,'generation.cjs'),[
    ["job.attempts < maxAttempts || job.error === 'asset_unverified'","job.attempts < maxAttempts || job.error === 'asset_unverified' || job.error === 'worker_interrupted'"],
  ]);
}
function main(releaseArg,pilotArg,outArg){
  assert(releaseArg&&pilotArg&&outArg,'Usage: package.cjs <extracted e57eda8> <Pilot 4 checkout> <new directory>');
  const [release,pilot,out]=[releaseArg,pilotArg,outArg].map(s=>path.resolve(s));
  assert(!fs.existsSync(out),'Choose a fresh output directory');
  const meta=JSON.parse(fs.readFileSync(path.join(release,'RELEASE.json'),'utf8'));
  assert.equal(meta.source,releaseRevision);
  assert.equal(meta.pilot4,pilot4);
  assert.equal(execFileSync('git',['-c','safe.directory='+pilot.replaceAll('\\','/'),'-C',pilot,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pilot4);
  const sourcePaths=research.map(f=>'research/'+f);
  execFileSync('git',['-c','safe.directory='+pilot.replaceAll('\\','/'),'-C',pilot,'diff','--exit-code','HEAD','--',...sourcePaths]);
  fs.cpSync(release,out,{recursive:true});
  const backend=path.join(out,'release/backend');
  for(const file of research)copy(path.join(pilot,'research',file),path.join(backend,'research',file));
  copy(path.resolve(__dirname,'../../research/pilot5/weights.json'),path.join(backend,'research/pilot3/weights.json'));
  for(const file of ['adapter.cjs','inference.cjs','dedupe.cjs'])copy(path.join(__dirname,file),path.join(backend,'learned',file));
  for(const name of ['app.js','offer-gallery.js'])copy(path.resolve(__dirname,'../..',name),path.join(out,'release/site',name));
  copy(path.resolve(__dirname,'../capture-house-previews.cjs'),path.join(out,'integration/capture-house-previews.cjs'));
  allowInterruptedRetry(backend);
  edit(path.join(out,'server.cjs'),[
    ["const host = process.env.HOST ?? '127.0.0.1';",`const host = process.env.HOST ?? '127.0.0.1';
const learn=process.env.IRGE_LEARNED==='1';
if(learn&&(!['127.0.0.1','::1','localhost'].includes(host)||process.env.RAILWAY_ENVIRONMENT_ID)){
  throw Error('Pilot 5 requires a local loopback server');
}
const learned=learn?require('./release/backend/learned/adapter.cjs'):null;`],
    ['{ houseAssetsDir: preferred, generation }','{ houseAssetsDir: preferred, generation, learned }'],
    ['{ houseAssetsDir: variants.reference, generation }','{ houseAssetsDir: variants.reference, generation, learned }'],
    ["path.join(data, 'offers.sqlite')","path.join(data, learn ? 'offers-pilot5.sqlite' : 'offers.sqlite')"],
  ]);
  edit(path.join(backend,'server.cjs'),[
    ['resolve=offer.resolve){','resolve=offer.resolve,learned=null){'],
    ['  match.normalize(brief,opts);','  match.normalize(brief,opts);\n  if(learned)opts.learned=learned;'],
    ['{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR,generation}={}', '{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR,generation,learned=null}={}'],
    ['matchResponse(raw,archive,offers);','matchResponse(raw,archive,offers,offer.resolve,learned);'],
    ['geometryVersion:house.geometryVersion,houseSpec};','geometryVersion:house.geometryVersion,houseSpec,...(row.generation&&{generation:row.generation})};'],
  ]);
  edit(path.join(backend,'unique-offer.js'),[
    ['if(!r?.plan)continue;','if(!r?.plan||opts.learned&&initial.some(row=>opts.learned.likeGeometry(row.plan,r.plan)))continue;'],
    ['  // One distinctly zoned candidate',`  const valid=p=>!opts.learned||
    (opts.learned.validates(p,intent)&&!rooms.some(row=>opts.learned.likeGeometry(row.plan,p)));
  if(opts.learned&&rooms.length<cap){
   for(const {plan,generation,id} of opts.learned.propose(intent,requestId)){
    if(rooms.length===cap)break;
    if(!match.review(plan)||!valid(plan)||avoid.some(p=>opts.learned.likeGeometry(p,plan)))continue;
    avoid.push(plan);
    topologies.add(functionalTopology(plan));
    rooms.push({id:'learned:'+id,plan,source:'new',generation,deltaArea:0});
   }
  }
  const fallback=opts.learned?{generation:{kind:'procedural',reason:'learned-slots-unfilled'}}:{};
  // One distinctly zoned candidate`],
    ['for(let j=0;j<10;j++)','for(let j=0;j<10&&rooms.length<cap;j++)'],
    ['    if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q)))continue;',
     '    if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q))||!valid(p))continue;'],
    ['\n   if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q)))continue;',
     '\n   if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q))||!valid(p))continue;'],
    ["plan:p,source:'new',deltaArea:0});break;","plan:p,source:'new',deltaArea:0,...fallback});break;"],
    ["plan:p,source:'new',deltaArea:0});\n","plan:p,source:'new',deltaArea:0,...fallback});\n"],
  ]);
  fs.writeFileSync(path.join(out,'RELEASE.json'),JSON.stringify({...meta,pilot5:'local-opt-in'},null,2)+'\n');
}
if(require.main===module)main(...process.argv.slice(2));
module.exports={allowInterruptedRetry,packagePilot5:main};
