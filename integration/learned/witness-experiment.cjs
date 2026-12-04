'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');

// Exact Pilot 4 misses, with the original case indices and seeds.
const cases=[
 [147.37,10.4,14.97,false],[150,10.72,14.79,false],[152.63,14.63,11.04,true],[155.26,11.36,14.47,false],[157.89],
];
const limit=192;
function examine(backend){
 const House=require(path.join(backend,'house-spec.cjs'));
 const D=require(path.join(backend,'research/generative/data.cjs'));
 const C=require(path.join(backend,'research/pilot3/decoder.cjs'));
 const M=require(path.join(backend,'research/generative/model.cjs'));
 const I=require(path.join(backend,'learned/inference.cjs'));
 const checkpoint=JSON.parse(fs.readFileSync(path.join(backend,'research/pilot3/weights.json'),'utf8'));
 return cases.map(([area,width,depth,allowRotation],i)=>{
  const brief={area,bed:3,bath:3,utility:true,width,depth,allowRotation};
  const intent=C.normalizeBrief(brief), seed=76249+2377*(15+i);
  const start=performance.now();
  const run=draft=>I.assessDraft(intent,draft);
  const decoder=C.createDecoder(intent,checkpoint,{assessDraft:run});
  const emitted=decoder.decode(M.random(seed));
  const rng=M.random(seed), seen=new Set();
  let rawValid=0,clear=0,repair=0;
  for(let j=0;j<limit;j++){
   const draft=M.propose(intent,checkpoint,rng);
   const result=run(draft);
   if(result.houseSpecValid)rawValid++;
   if(result.clear)clear++;
   const next=result.clear?result:C.doorRepair(intent,draft,result,run,6).result;
   if(next.clear){
    if(!result.clear)repair++;
    seen.add(House.validate(House.fromPlan(next.p)).hash);
   }
  }
  const source=M.random(seed);
  const rules=Array.from({length:24},(_,j)=>D.procedural(intent,j,Math.floor(source()*2**32))).filter(Boolean);
  const eligible=rules.filter(p=>C.checked({spec:House.validate(House.fromPlan(p))}).clear);
  assert(eligible.length>0,'Expected a feasible procedural option');
  return {brief,seed,constrained:{emitted:!!emitted.draft,...decoder.diagnostics},
    direct:{attempts:limit,rawValid,clear,extraClearFromRepair:repair,uniqueClearHashes:seen.size},
    procedural:{attempts:24,valid:rules.length,clear:eligible.length},elapsedMs:performance.now()-start};
 });
}
if(require.main===module){
 const [a,b]=process.argv.slice(2);
 if(a==='worker')console.log(JSON.stringify(examine(path.resolve(b)),null,2));
 else {
  assert(a,'Usage: witness-experiment.cjs <packaged backend>');
  const child=spawnSync(process.execPath,['--max-old-space-size=128',__filename,'worker',a],{
   stdio:'inherit',timeout:25000,env:{...process.env,CUDA_VISIBLE_DEVICES:'-1',NODE_OPTIONS:''},
  });
  assert(!child.error&&child.status===0,'Bounded witness experiment failed');
 }
}
