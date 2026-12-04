'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {gunzipSync}=require('node:zlib');

const [release,prior,output]=process.argv.slice(2).map(value=>path.resolve(value));
assert(release&&prior&&output,'Usage: benchmark.cjs <Pilot 5 package> <Pilot 4 checkout> <results folder>');
const from=filename=>require(path.join(release,'release/backend',filename));
const House=from('house-spec.cjs'), Match=from('match-cache.js'), decoder=from('research/pilot3/decoder.cjs');
const data=from('research/generative/data.cjs'), model=from('research/generative/model.cjs');
const quality=from('research/pilot4/quality.cjs'), evaluation=from('research/generative/evaluation.cjs');
const {infer,loadCheckpoint,attempts,checkpointSha256}=from('learned/inference.cjs');
const {likeGeometry}=from('learned/dedupe.cjs');
const checkpoint=loadCheckpoint();
const readGzip=filename=>JSON.parse(gunzipSync(fs.readFileSync(path.join(prior,filename))));
const previous=readGzip('research/pilot4/results/cpu-001/fresh-cases.json.gz');
const before=readGzip('research/pilot3/results/cpu-002/attempts.json.gz');
const key=brief=>decoder.normalizeBrief(brief).key;
const known=new Set([...previous,...before,...['train','validation','test'].flatMap(split=>data.briefs(split))]
  .map(row=>key(row.brief??row)));
const audit=previous.map((row,i)=>({...row,seed:76249+2377*i})).filter(row=>row.brief.bath===3&&row.brief.utility);
assert.equal(audit.length,5);

const fresh=[
  [3,3,true,152.41,11.37,4],[4,3,true,166.28,12.79,4],[2,2,false,96.43,10.19,4],
  [3,2,false,127.58,11.31,4],[4,2,false,166.49,13.43,4],[2,1,true,86.37,9.27,4],
].flatMap(([bed,bath,utility,start,width,count],group)=>Array.from({length:count},(_,i)=>{
  const area=Number((start+i*1.89).toFixed(2));
  const w=Number((width+i*.21).toFixed(2)),d=Number((area/w+.77).toFixed(2));
  return {brief:{area,bed,bath,utility,...i===3?{}:i===1?{width:d,depth:w,allowRotation:true}:{width:w,depth:d}},
    seed:147983+group*7867+i*323};
}));
const controls=[
  {area:106.53,bed:3,bath:2,utility:false,width:7,depth:8,allowRotation:true},
  {area:173.93,bed:4,bath:3,utility:true,width:10,depth:10},
].map((brief,i)=>({brief,seed:335831+i,negative:true}));
assert(fresh.concat(controls).every(row=>!known.has(key(row.brief))));

const corpus=data.build().rows;
const shapes=new Map();
for(const {plan} of Object.values(corpus).flat()){
  const group=shapes.get(plan.rooms.length)??[];
  group.push(data.mirrorShapes(plan));shapes.set(plan.rooms.length,group);
}
const novel=spec=>!(shapes.get(spec.p.rooms.length)??[]).some(r=>data.near(data.mirrorShapes(spec.p)[0],r));
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const mean=xs=>xs.length?sum(xs)/xs.length:null;
const percentile=(xs,q)=>xs.slice().sort((a,b)=>a-b)[Math.ceil(q*xs.length)-1];

function proxies(spec){
  const {p}=spec;
  const windows=spec.walls.filter(w=>w.name==='window-glass');
  const occupied=p.rooms.filter(r=>['living','bed','kitchen'].includes(r.t));
  const daylit=occupied.filter(r=>windows.some(w=>{
    const x=w.x+w.w/2,y=w.y+w.d/2;
    return x>=r.x-.08&&x<=r.x+r.w+.08&&y>=r.y-.08&&y<=r.y+r.d+.08;
  })).length;
  const solids=evaluation.fixtureMetrics(spec).obstacles.map(o=>o.bounds);
  const wideRoutes=p.rooms.filter((_,i)=>quality.roomRoute(spec,i,solids,{radius:.32}).allPortals).length;
  return {daylit,occupied:occupied.length,wideRoutes};
}

function proposal(spec){
  return {spec,topology:data.layoutKey(spec.p),quality:quality.spatial(spec),novel:novel(spec)};
}

const evaluate={
  pilot4:row=>infer({...row,policy:'pilot4'},checkpoint),
  pilot5:row=>infer({...row,policy:'pilot5'},checkpoint),
  procedural:({brief,seed})=>{
    const intent=decoder.normalizeBrief(brief),rng=model.random(seed);
    let rawValid=0;
    const candidates=Array.from({length:attempts},(_,i)=>data.procedural(intent,i,Math.floor(rng()*2**32))).flatMap(p=>{
      if(!p||!Match.review(p)||!Match.exactRequirements(p,intent,0))return [];
      const spec=House.validate(House.fromPlan(p));rawValid++;
      return decoder.checked({spec}).clear?[{houseSpec:spec}]:[];
    });
    return {candidates,diagnostics:{attempts,rawValid,rawClear:candidates.length,repaired:0}};
  }
};

function run(row,index){
  const names=Object.keys(evaluate);
  const measured={};
  for(const name of names.slice(index%3).concat(names.slice(0,index%3))){
    const start=performance.now(),result=evaluate[name](row);
    measured[name]={result,ms:performance.now()-start};
  }
  return Object.fromEntries(names.map(name=>{
    const {result,ms}=measured[name];
    const candidates=result.candidates.map(c=>proposal(c.houseSpec)).filter(c=>c.novel);
    const chosen=quality.selectQuality(candidates).map(c=>({...c,proxies:proxies(c.spec)}));
    return [name,{...result.diagnostics,ms,valid:result.candidates.length,novel:candidates.length,chosen}];
  }));
}
function summarize(cases,name){
  const xs=cases.map(c=>c[name]),plans=xs.flatMap(x=>x.chosen);
  const values=key=>plans.map(x=>x.quality[key]);
  return {briefs:xs.length,five:xs.filter(x=>x.chosen.length===5).length,empty:xs.filter(x=>!x.chosen.length).length,
    fallbackSlots:sum(xs.map(x=>5-x.chosen.length)),rawValid:sum(xs.map(x=>x.rawValid)),clear:sum(xs.map(x=>x.rawClear)),
    recoveredByDoorRepair:sum(xs.map(x=>x.repaired)),validatedUnique:sum(xs.map(x=>x.valid)),
    selected:plans.length,meanOrders:mean(xs.map(x=>new Set(x.chosen.map(c=>c.topology)).size)),
    crossHall:plans.filter(x=>x.spec.p.layout==='cross-hall').length,p90Ms:percentile(xs.map(x=>x.ms),.9),
    meanQuality:mean(values('score')),proportionFlags:sum(values('proportionsFlagged')),rooms:sum(values('rooms')),
    privacyDistanceM:mean(values('bedroomDoorSeparation')),openPortals:sum(values('portalRoutes')),
    daylitRooms:sum(plans.map(x=>x.proxies.daylit)),occupiedRooms:sum(plans.map(x=>x.proxies.occupied)),
    widerEnvelopeRooms:sum(plans.map(x=>x.proxies.wideRoutes)),
    legacyExportProfile:plans.filter(x=>House.factoryProfile(x.spec)).length};
}

const collect=rows=>rows.map((row,i)=>({brief:row.brief,seed:row.seed,...run(row,i)}));
const suites={fresh:collect(fresh),historical:collect(audit),impossible:collect(controls)};
assert(suites.impossible.every(row=>Object.keys(evaluate).every(name=>!row[name].valid)));
const report={checkpointSha256,attempts,trainingShapes:Object.values(corpus).flat().length,
  ...Object.fromEntries(Object.entries(suites).map(([suite,rows])=>[suite,Object.fromEntries(
    Object.keys(evaluate).map(name=>[name,summarize(rows,name)]))])),
  matched: Object.fromEntries(Object.keys(evaluate).map(name=>[name,summarize(
    suites.fresh.filter(row=>Object.keys(evaluate).every(n=>row[n].chosen.length===5)),name)]))};
const compact=Object.fromEntries(Object.entries(suites).map(([k,rows])=>[k,rows.map(({brief,seed,...methods})=>({brief,seed,
  ...Object.fromEntries(Object.entries(methods).map(([name,{chosen,...stats}])=>[name,{...stats,
    chosen:chosen.map(({spec,topology,quality:{routes,...q},proxies})=>({hash:spec.hash,topology,quality:q,proxies}))}]))}))]));
fs.mkdirSync(output,{recursive:true});
const write=(file,value)=>fs.writeFileSync(path.join(output,file),JSON.stringify(value,null,2)+'\n');
write('metrics.json',report);
write('cases.json',compact);
const matched=suites.fresh.find(row=>row.pilot4.chosen.length===5&&row.pilot5.chosen.length===5);
const rescued=suites.historical.find(row=>!row.pilot4.chosen.length&&row.pilot5.chosen.length);
const examples=[matched,rescued].filter(Boolean).map(row=>({brief:row.brief,seed:row.seed,
  ...Object.fromEntries(Object.keys(evaluate).map(name=>[name,row[name].chosen[0]?.spec??null]))}));
write('examples.json',examples);
const {compare}=require(path.join(prior,'research/generative/visual.cjs'));
for(const [i,row] of examples.entries()){
  fs.writeFileSync(path.join(output,'plan-'+(i+1)+'.svg'),compare(row.pilot5,row.procedural));
}
const {lVariant,openVariant}=require(path.join(prior,'research/pilot4/variant.cjs'));
const parents=suites.fresh.flatMap(row=>row.pilot5.chosen.map(({spec})=>({spec,brief:row.brief})));
const models=[lVariant,openVariant].map(make=>{
  for(const {spec,brief} of parents){
    const test=make(spec,brief);
    if(test)return {brief,shape:test.result,validation:test.validation};
  }
  return null;
});
write('topology-probes.json',{scope:'deterministic research transforms of held-out learned layouts',
  candidatesExamined:parents.length,models});
console.log(JSON.stringify(report,null,2));
