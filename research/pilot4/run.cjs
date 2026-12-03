'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {gunzipSync,gzipSync}=require('node:zlib');
const House=require('../../house-spec.cjs');
const Fixtures=require('../../fixtures.js');
const Match=require('../../match-cache.js');
const G=require('../generative/grammar.cjs');
const D=require('../generative/data.cjs');
const M=require('../generative/model.cjs');
const E=require('../generative/evaluation.cjs');
const C=require('../pilot3/decoder.cjs');
const I=require('../pilot3/inference.cjs');
const V=require('../generative/visual.cjs');
const Q=require('./quality.cjs');
const F=require('./interior.cjs');

const checkpoint=I.loadWeights();
const base=path.join(__dirname,'../pilot3/results/cpu-002');
const root=path.join(__dirname,'results');
const fresh=[
  [2,2,true,106.37,8.95],[3,2,false,126.37,9.7],[4,2,false,158.37,12.1],
  [3,3,true,147.37,10.4],[5,1,true,164.37,11.1],[1,2,false,83.37,7.65],
].flatMap(([bed,bath,utility,area,w],group)=>Array.from({length:5},(_,i)=>{
  const a=Number((area+i*2.63).toFixed(2));
  const width=Number((w+i*.32).toFixed(2)),depth=Number((a/width+.8).toFixed(2));
  return {group,i,brief:{area:a,bed,bath,utility,...(i===4?{}:i===2?
    {width:depth,depth:width,allowRotation:true}:{width,depth})}};
}));
const totals=values=>values.reduce((a,b)=>a+b,0);
const mean=values=>values.length?totals(values)/values.length:null;
const p90=values=>values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*.9)-1];
const key=brief=>C.normalizeBrief(brief).key;
const record=(dir,name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const write=(dir,name,value)=>fs.writeFileSync(path.join(dir,name),value,{flag:'wx'});
const prior=()=>JSON.parse(gunzipSync(fs.readFileSync(path.join(base,'attempts.json.gz'))));

function lightweight(intent,draft){
  const result=G.compilePlan(intent,draft,{materialize:false});
  if(!result.p)return {...result,clear:false,houseSpecValid:false};
  const test=C.checked({...result,spec:{p:result.p,fixtures:Fixtures.roomFixtures(result.p)}});
  delete test.spec;
  return test;
}
function makeDecoder(intent,fast){
  return C.createDecoder(intent,checkpoint,fast?{assessDraft:draft=>lightweight(intent,draft)}:undefined);
}
function draw(row,index,fast){
  const intent=C.normalizeBrief(row.brief),rng=M.random(76249+2377*index);
  const start=performance.now(), decoder=makeDecoder(intent,fast);
  const out=Array.from({length:24},()=>decoder.decode(rng)).map(r=>r.result.clear?
    {draft:r.draft,spec:House.fromPlan(r.result.p)}:null);
  return {out,ms:performance.now()-start,diagnostics:decoder.diagnostics};
}
function auditPrevious(rows){
  const failures=[], known=[];
  for(const row of rows.filter(r=>!r.negative)){
    const intent=C.normalizeBrief(row.brief), m=row.methods.constrained;
    for(const selected of m.selected){
      const spec=C.assess(intent,m.attempted[selected.trial].draft).spec;
      assert.equal(spec.hash,selected.hash);
      known.push(spec);
      const {obstacles}=E.fixtureMetrics(spec), solids=obstacles.map(o=>o.bounds);
      for (const [i,room] of spec.p.rooms.entries()) {
        if(E.reachRoom(spec,i,obstacles)) continue;
        const fine=E.reachRoom(spec,i,obstacles,.065);
        const route=Q.roomRoute(spec,i,solids);
        const cause=fine?'grid-resolution-sensitive':route.original?'portal-anchoring-or-grid':
          route.allPortals?(route.eyeBlocked?'viewpoint-in-fixture-envelope':'viewpoint-off-route'):'no-verified-portal-connection';
        failures.push({hash:spec.hash,roomIndex:i,type:room.t,cause,legacyFinerGrid:fine,robustOriginal:route.original,
          fallback:route.best,fallbackDistance:route.distance,portalSeeds:route.portalSeeds});
      }
    }
  }
  assert.equal(failures.length,55);
  return {failures,known,summary:Object.fromEntries([...new Set(failures.map(f=>f.cause))].map(c=>[c,failures.filter(f=>f.cause===c).length]))};
}
function candidate(spec,draft){
  return {spec,draft,topology:D.layoutKey(spec.p),quality:Q.spatial(spec)};
}
function firstFive(list){
  const selected=[];
  for(const r of list){
    if(selected.length===5)break;
    if(I.unique(r.spec,selected.map(x=>x.spec)))selected.push(r);
  }
  return selected;
}
function summarize(list){
  const plans=list.flat(), stats=plans.map(s=>s.quality);
  const buckets=Object.groupBy(plans,r=>r.spec.p.layout??'straight-hall');
  return {plans:plans.length,briefsWithFive:list.filter(x=>x.length===5).length,
    distinctOrdersPerBrief:mean(list.map(group=>new Set(group.map(c=>c.topology)).size)),
    crossHall:buckets['cross-hall']?.length??0, meanScore:mean(stats.map(s=>s.score)),
    rooms:totals(stats.map(s=>s.rooms)),legacyRoutes:totals(stats.map(s=>s.old)),
    originalViewRoutes:totals(stats.map(s=>s.originalRoutes)),allPortalRoutes:totals(stats.map(s=>s.portalRoutes)),
    proportionsFlagged:totals(stats.map(s=>s.proportionsFlagged)),bedroomDoorSeparationM:mean(stats.map(s=>s.bedroomDoorSeparation)),
    livingKitchenDoorDistanceM:mean(stats.map(s=>s.livingKitchenDoorDistance)),circulationFraction:mean(stats.map(s=>s.circulationFraction)),
    guestBathEntryDistanceM:mean(stats.flatMap(s=>s.guestDistance===null?[]:[s.guestDistance])),
    nearestBedFamilyBathDistanceM:mean(stats.flatMap(s=>s.familyBathDistance===null?[]:[s.familyBathDistance]))};
}
function interiorRooms(plans,maximum){
  const set=new Set();
  return plans.flatMap(spec=>{
    const index=spec.p.rooms.findIndex(r=>r.t==='bed');
    return index>=0?[{spec,index}]:[];
  }).filter(({spec})=>{
    const id=spec.hash;
    if(set.has(id))return false;
    set.add(id);return true;
  }).slice(0,maximum);
}
function short(c){
  return {hash:c.spec.hash,topology:c.topology,quality:c.quality};
}
function run(dir){
  const started=performance.now(), rows=prior(), previous=auditPrevious(rows), training=D.build();
  const oldKeys=new Set([...rows.map(r=>r.brief),...Object.keys(training.rows).flatMap(s=>D.briefs(s))].map(key));
  assert(fresh.every(row=>!oldKeys.has(key(row.brief))));
  const shapes=new Map();
  for(const spec of [...previous.known,...Object.values(training.rows).flat().map(r=>({p:r.plan}))]){
    const n=spec.p.rooms.length;
    if(!shapes.has(n))shapes.set(n,[]);
    shapes.get(n).push(D.mirrorShapes(spec.p));
  }
  const novel=spec=>!(shapes.get(spec.p.rooms.length)??[]).some(p=>D.near(D.mirrorShapes(spec.p)[0],p));
  const latency=[];
  const cases=fresh.map((row,index)=>{
    const modes=index%2?[true,false]:[false,true];
    const runs=new Map(modes.map(fast=>[fast,draw(row,index,fast)]));
    const slow=runs.get(false), fast=runs.get(true);
    assert.deepEqual(fast.out,slow.out,'Optimization must preserve draft and exact HouseSpec');
    assert.deepEqual(fast.diagnostics,slow.diagnostics);
    latency.push({baseMs:slow.ms,fastMs:fast.ms,...fast.diagnostics});
    const valid=fast.out.filter(Boolean);
    const uniqueLearned=valid.filter(({spec})=>novel(spec));
    const learned=uniqueLearned.map(({spec,draft})=>candidate(spec,draft));
    const intent=C.normalizeBrief(row.brief);
    const rng=M.random(76249+2377*index);
    const rules=Array.from({length:24},(_,j)=>D.procedural(intent,j,Math.floor(rng()*2**32))).flatMap(p=>{
      if(!p||!Match.review(p)||!Match.exactRequirements(p,intent,0))return [];
      const spec=House.fromPlan(p);
      return C.checked({spec}).clear&&novel(spec)?[candidate(spec,null)]:[];
    });
    return {...row,valid:valid.length,novel:uniqueLearned.length,ruleAttempts:rules.length,
      first:firstFive(learned),better:Q.selectQuality(learned),rules:Q.selectQuality(rules),ruleFirst:firstFive(rules)};
  });
  const ordered=cases.flatMap((r,caseIndex)=>r.better.map(c=>({...c,caseIndex,brief:r.brief,base:r.first[0]})))
    .filter(c=>House.factoryProfile(c.spec)&&c.quality.portalRoutes===c.quality.rooms&&c.quality.originalRoutes===c.quality.rooms);
  ordered.sort((a,b)=>(b.quality.score-(b.base?.quality.score??0))-(a.quality.score-(a.base?.quality.score??0)));
  const demo=ordered[0];
  assert(demo,'Expected a fresh Factory-compatible proposal with verified room routes');
  const demoDir=path.join(dir,'demo');fs.mkdirSync(demoDir);
  record(demoDir,'brief.json',demo.brief);
  // Keep a portable byte format for the Factory's spec checksum.
  write(demoDir,'house-spec.json',JSON.stringify(demo.spec));
  record(demoDir,'model-actions.json',demo.draft);
  record(demoDir,'quality.json',{caseIndex:demo.caseIndex,seed:76249+2377*demo.caseIndex,selected:short(demo),
    priorPolicy:demo.base?short(demo.base):null});
  write(demoDir,'plan.svg',V.compare(demo.spec,cases[demo.caseIndex].ruleFirst[0]?.spec));
  const teacher=training.rows.train.filter((_,i)=>i%13===0).map(r=>House.fromPlan(r.plan));
  const teacherRooms=interiorRooms(teacher,38);
  const freshRooms=interiorRooms(cases.map(r=>r.better[0]?.spec).filter(Boolean),30);
  const furniture=F.training(teacherRooms);
  const placements=freshRooms.map(({spec,index})=>({hash:spec.hash,index,...F.compare(spec,index,furniture)}));
  const metric=k=>({usable:placements.filter(p=>p[k]?.judgment.usable).length,
    meanScore:mean(placements.map(p=>p[k]?.judgment.score??0)),chosen:placements.filter(p=>p[k]).length});
  const picked=placements.find(p=>p.learned?.judgment.usable&&p.deterministic?.judgment.usable&&
    Math.abs(p.learned.judgment.score-p.deterministic.judgment.score)>.005)??placements.find(p=>p.learned);
  if(picked){
    const {spec}=freshRooms.find(r=>r.spec.hash===picked.hash);
    record(dir,'bedroom-example.json',{spec,placement:picked});
  }
  record(dir,'furniture-weights.json',furniture);
  record(dir,'previous-55.json',previous.failures);
  record(dir,'interior.json',placements);
  write(dir,'fresh-cases.json.gz',gzipSync(JSON.stringify(cases.map(c=>({
    ...c,first:c.first.map(short),better:c.better.map(short),rules:c.rules.map(short),ruleFirst:c.ruleFirst.map(short),
  })))));
  const metrics={
    priorFailureCauses:previous.summary, priorCases:previous.failures.length,
    priorNewReachableViewpoints:previous.failures.filter(f=>f.fallback).length,
    normalizedBriefs:cases.length,layoutNoveltyGate:'18 cm against Pilot 2 corpus and Pilot 3 shortlist',
    rawEquivalentValidDraws:totals(cases.map(c=>c.valid)),
    novelDraws:totals(cases.map(c=>c.novel)),
    methods:Object.fromEntries(['first','better','ruleFirst','rules'].map(k=>[k,summarize(cases.map(c=>c[k]))])),
    efficiency:{baseP90:p90(latency.map(x=>x.baseMs)),fastP90:p90(latency.map(x=>x.fastMs)),sameOutputs:true,
      peakRssMiB:process.resourceUsage().maxRSS/1024, samples:latency},
    interior:{trainRooms:teacherRooms.length,testRooms:freshRooms.length,exactBudget:F.exactBudget,
      noFit:placements.filter(p=>!p.eligibleCombinations).length,deterministic:metric('deterministic'),learned:metric('learned'),
      meanMs:mean(placements.map(r=>r.timeMs))},
    milliseconds:performance.now()-started,
  };
  record(dir,'metrics.json',metrics);
  console.log(JSON.stringify({...metrics,efficiency:{...metrics.efficiency,samples:undefined}},null,2));
}

if(require.main===module){
  const [mode,id]=process.argv.slice(2);
  if(mode==='worker')run(id);
  else {
    assert(mode==='run'&&/^[a-z0-9-]{1,40}$/.test(id??''),'Usage: run.cjs run <new-id>');
    fs.mkdirSync(root,{recursive:true});
    const final=path.join(root,id);assert(!fs.existsSync(final));
    const staging=fs.mkdtempSync(path.join(root,'.partial-'));
    const child=spawnSync(process.execPath,['--max-old-space-size=144','--max-semi-space-size=8',__filename,'worker',staging],{
      stdio:'inherit',timeout:115000,killSignal:'SIGKILL',env:{...process.env,CUDA_VISIBLE_DEVICES:'-1',NODE_OPTIONS:''},
    });
    if(child.error||child.status!==0)throw new Error('Experiment stopped; partial evidence at '+staging,{cause:child.error});
    fs.renameSync(staging,final);
  }
}

module.exports={lightweight,draw,fresh,auditPrevious};
