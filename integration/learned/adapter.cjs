'use strict';

const {spawnSync} = require('node:child_process');
const path = require('node:path');
const House = require('../house-spec.cjs');
const Match = require('../match-cache.js');
const {fixtureMetrics} = require('../research/generative/evaluation.cjs');
const {likeGeometry} = require('./dedupe.cjs');
const {demoHash,demoBrief,demoSeed,demoKey,checkpointSha256,rehearsalRequestId,workerTimeoutMs}=require('./inference.cjs');

function createAdapter({rehearsal=false}={}) {
  const launch=(input,timeout)=>spawnSync(process.execPath,['--max-old-space-size=112',path.join(__dirname,'inference.cjs')],{
    input:JSON.stringify(input),encoding:'utf8',timeout,maxBuffer:4*1024*1024,
    windowsHide:true,env:{...process.env,CUDA_VISIBLE_DEVICES:'-1',NODE_OPTIONS:''},
  });
  const warm=rehearsal?launch({brief:demoBrief,seed:demoSeed,exactDemo:true},10000):null;
  let rehearsalReady=false;
  try {
    rehearsalReady=warm?.status===0&&JSON.parse(warm.stdout).candidates[0]?.houseSpec.hash===demoHash;
  } catch {}
  const isDemo=intent=>rehearsalReady&&intent.key===demoKey;
  function propose(intent,requestId,existing) {
    const {brief,maxWidth,maxDepth,allowRotation}=intent;
    if (brief.bath===3&&brief.utility) return [];
    if (maxWidth!==null&&maxDepth!==null&&maxWidth*maxDepth<brief.area) return [];
    const exactDemo=isDemo(intent);
    const seed=exactDemo?demoSeed:parseInt(House.sha256(intent.key+'|'+requestId).slice(0,8),16);
    const input={brief:{...brief,width:maxWidth,depth:maxDepth,allowRotation},seed,exactDemo};
    const worker=exactDemo?warm:launch(input,workerTimeoutMs);
    if(worker.error||worker.status!==0) return [];
    try {
      return JSON.parse(worker.stdout).candidates.flatMap(({houseSpec,generation})=>{
        House.validate(houseSpec);
        const fixtures=fixtureMetrics(houseSpec);
        if(generation?.kind!=='learned'||generation.checkpointSha256!==checkpointSha256||
          generation.geometryHash!==houseSpec.hash||generation.seed!==seed||generation.rehearsal!==exactDemo||
          !Match.exactRequirements(houseSpec.p,intent,0)||fixtures.fixtureCollisions||fixtures.doorConflicts.length||
          existing.some(p=>likeGeometry(p,houseSpec.p))) return [];
        return [{plan:houseSpec.p,generation,id:houseSpec.hash}];
      });
    } catch { return []; }
  }
  function validates(plan,intent) {
    try {
      const spec=House.validate(House.fromPlan(plan));
      const f=fixtureMetrics(spec);
      return Match.exactRequirements(spec.p,intent,0)&&!f.fixtureCollisions&&!f.doorConflicts.length;
    } catch { return false; }
  }
  return {propose, validates, likeGeometry, rehearsalReady, requestId:(intent,id)=>isDemo(intent)?rehearsalRequestId:id,
    isRehearsalCandidate:g=>Boolean(rehearsal&&g.rehearsal&&g.geometryHash===demoHash)};
}

module.exports={createAdapter};
