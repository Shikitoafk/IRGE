'use strict';

const {spawnSync}=require('node:child_process');
const path=require('node:path');
const House=require('../house-spec.cjs');
const Match=require('../match-cache.js');
const {fixtureMetrics}=require('../research/generative/evaluation.cjs');
const {checkpointSha256,workerTimeoutMs}=require('./inference.cjs');
const {likeGeometry}=require('./dedupe.cjs');

function validates(plan,intent){
  try {
    const spec=House.validate(House.fromPlan(plan));
    const fixture=fixtureMetrics(spec);
    return Match.exactRequirements(spec.p,intent,0)&&!fixture.fixtureCollisions&&!fixture.doorConflicts.length;
  } catch { return false; }
}

function propose(intent,requestId){
  const {brief,maxWidth,maxDepth,allowRotation}=intent;
  if(maxWidth!==null&&maxDepth!==null&&maxWidth*maxDepth<brief.area)return [];
  const seed=parseInt(House.sha256(intent.key+'|'+requestId).slice(0,8),16);
  const input={brief:{...brief,width:maxWidth,depth:maxDepth,allowRotation},seed};
  const child=spawnSync(process.execPath,['--max-old-space-size=112',path.join(__dirname,'inference.cjs')],{
    input:JSON.stringify(input),encoding:'utf8',timeout:workerTimeoutMs,maxBuffer:4*1024*1024,
    windowsHide:true,env:{...process.env,CUDA_VISIBLE_DEVICES:'-1',NODE_OPTIONS:''},
  });
  if(child.error||child.status!==0)return [];
  try {
    return JSON.parse(child.stdout).candidates.flatMap(({houseSpec,generation})=>{
      House.validate(houseSpec);
      if(generation?.kind!=='learned'||generation.checkpointSha256!==checkpointSha256||
        generation.geometryHash!==houseSpec.hash||generation.seed!==seed||!validates(houseSpec.p,intent))return [];
      return [{plan:houseSpec.p,generation,id:houseSpec.hash}];
    });
  } catch { return []; }
}

module.exports={propose,validates,likeGeometry};
