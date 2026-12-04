'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {gunzipSync}=require('node:zlib');
const P=require('./protocol.cjs');
const I=require('./infer.cjs');
const {procedural}=require('./evaluate.cjs');

const suiteSeed=279113;
const samplesPerGroup=16;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const round=x=>Number(x.toFixed(2));

function suite(R,pilot4){
  const {usedKeys}=P.cohorts(R,pilot4);
  const rng=R.Model.random(suiteSeed);
  function record(brief,group,id,negative=false){
    const key=R.Decoder.normalizeBrief(brief).key;
    assert(!usedKeys.has(key), 'Expanded brief overlaps a previous cohort: '+key);
    usedKeys.add(key);
    return {id,group,negative,brief,seed:Math.floor(rng()*2**32)};
  }
  const positives=P.holdouts.flatMap(({bed,bath,utility,low,high,kind},group)=>
    Array.from({length:samplesPerGroup},(_,i)=>{
      const area=round(low+(i+.18+.64*rng())*(high-low)/samplesPerGroup);
      const ratio=[[1.17,1.13],[.97,1.28],[1.22,.99],[1.10,1.20]][i%4];
      const dimensions=ratio.map(r=>round(r*Math.sqrt(area)));
      const rotated=i%4===2;
      const [width,depth]=rotated?dimensions.reverse():dimensions;
      const brief={area,bed,bath,utility,...i%4?{width,depth,allowRotation:rotated}:{}};
      assert(P.reserved(brief));
      return {...record(brief,group,'E'+String(group*samplesPerGroup+i+1).padStart(2,'0')),kind};
    }));
  return [...positives,record({area:89.63,bed:2,bath:1,utility:true,width:4,depth:9},6,'N1',true),
    record({area:167.35,bed:4,bath:3,utility:true,width:6,depth:8,allowRotation:true},6,'N2',true),
    record({area:133.08,bed:3,bath:2,utility:false,width:7,depth:9},6,'N3',true)];
}

const metrics={
  quality:q=>q.score,
  proportionFlags:q=>q.proportionsFlagged/q.occupied,
  privacyMeters:q=>q.bedroomDoorSeparation,
  livingKitchenMeters:q=>q.livingKitchenDoorDistance,
  glazingShare:q=>q.sufficientGlazing/q.occupied,
  viewpoints:q=>q.originalRoutes/q.rooms,
};
function paired(rows,name,baseline,metric,R){
  const groups=new Map(),rng=R.Model.random(suiteSeed);
  for(const row of rows){
    const a=row.arms[name].picked,b=row.arms[baseline].picked;
    if(a.length!==5||b.length!==5)continue;
    const xs=groups.get(row.group)??[];
    xs.push(P.mean(a.map(x=>metrics[metric](x.quality)))-P.mean(b.map(x=>metrics[metric](x.quality))));
    groups.set(row.group,xs);
  }
  const lists=[...groups.values()], points=lists.flat();
  if(!points.length)return null;
  const scores=Array.from({length:2000},()=>P.mean(lists.flatMap(()=>lists[Math.floor(rng()*lists.length)]))).sort((a,b)=>a-b);
  return {matched:points.length, meanDifference:P.mean(points), exploratoryClusterBootstrap95:[scores[50],scores[1949]], blocks:lists.length};
}

function summarize(rows,name){
  const runs=rows.map(row=>row.arms[name]);
  const picked=runs.flatMap(run=>run.picked);
  const times=runs.map(run=>run.inferenceMs).sort((a,b)=>a-b);
  return {briefs:rows.length,five:runs.filter(r=>r.picked.length===5).length,
    tried:rows.length*P.draws,rawValid:sum(runs.map(r=>r.rawValid)),rawClear:sum(runs.map(r=>r.rawClear)),
    repaired:sum(runs.map(r=>r.repaired)),nearExcluded:sum(runs.map(r=>r.nearExcluded)),
    selected:picked.length,unfilled:rows.length*5-picked.length,crossHall:picked.filter(r=>r.family==='cross-hall').length,
    meanOrders:P.mean(runs.map(r=>r.orders)),p90Ms:times[Math.ceil(times.length*.9)-1],
    ...Object.fromEntries(Object.entries(metrics).map(([key,fn])=>[key,P.mean(picked.map(x=>fn(x.quality)))]))};
}

function main(release,pilot4,data,out,...models){
  assert.equal(models.length,3,'Pass exactly three independently trained GRU checkpoint files');
  const R=P.runtime(release),check=R.Existing.loadCheckpoint(),cohort=suite(R,pilot4);
  const manifest=read(path.join(data,'data-manifest.json'));
  const bytes=fs.readFileSync(path.join(data,'geometry.json.gz'));
  assert.equal(P.digest(bytes),manifest.sha256['geometry.json.gz']);
  const novel=P.geometryIndex(R.Data), shapes=JSON.parse(gunzipSync(bytes));
  for(const p of shapes)novel.add(p);
  for(const {plan} of Object.values(R.Data.build().rows).flat())novel.add(plan);
  const weights=models.map(file=>{
    const checkpoint=I.loadCheckpoint(file);
    assert(checkpoint.architecture==='gru'&&checkpoint.qualityWeighted);
    assert.equal(checkpoint.datasetSha256,manifest.sha256['actions.json.gz']);
    return checkpoint;
  });
  assert.deepEqual(weights.map(w=>w.seed),[19427,31817,73139]);
  const planners={
    'pilot5-native':row=>R.Existing.infer(row,check),
    'pilot5-common':row=>I.direct(R,row,check,true),
    procedural:row=>procedural(R,row),
    ...Object.fromEntries(weights.map(w=>['gru-'+w.seed,row=>I.direct(R,row,w)])),
  };
  const names=Object.keys(planners),warm={brief:{area:122.61,bed:3,bath:2,utility:false},seed:68127};
  for(const planner of Object.values(planners))planner(warm);
  const cases=cohort.map((row,i)=>{
    const arms={};
    for(const name of names.slice(i%names.length).concat(names.slice(0,i%names.length))){
      const started=performance.now(),{candidates,diagnostics}=planners[name](row);
      const inferenceMs=performance.now()-started;
      const available=candidates.filter(c=>!novel.has(c.houseSpec.p)).map(({houseSpec:spec})=>({
        spec,topology:R.Data.layoutKey(spec.p),quality:P.attributes(spec,R),
      }));
      const picked=R.Quality.selectQuality(available).map(({spec,topology,quality})=>({
        hash:spec.hash,family:spec.p.layout??'straight-hall',topology,quality,
      }));
      if(row.negative)assert.equal(picked.length,0,name+' returned a plan outside its plot');
      arms[name]={...diagnostics,inferenceMs,nearExcluded:candidates.length-available.length,
        orders:new Set(available.map(x=>x.topology)).size,picked};
    }
    if((i+1)%12===0||row.negative)console.log(row.id, names.map(name=>arms[name].picked.length).join(' '));
    return {...row,arms};
  });
  const positives=cases.filter(r=>!r.negative),controls=cases.filter(r=>r.negative);
  const summary=rows=>Object.fromEntries(names.map(name=>[name,summarize(rows,name)]));
  const contrasts=weights.flatMap(({seed})=>['pilot5-native','pilot5-common','procedural'].map(baseline=>({
    name:'gru-'+seed,baseline,metrics:Object.fromEntries(Object.keys(metrics).map(metric=>[
      metric,paired(positives,'gru-'+seed,baseline,metric,R),
    ])),
  })));
  fs.mkdirSync(out,{recursive:true});
  P.write(path.join(out,'expanded-holdout.json'),cohort);
  P.write(path.join(out,'expanded-cases.json'),cases);
  P.write(path.join(out,'expanded-metrics.json'),{suiteSeed,pointsPerGroup:samplesPerGroup,newShapesSearched:shapes.length,
    sourceWeights:weights.map(w=>({seed:w.seed,sha256:w.sha256,parameters:w.parameters})),
    positive:summary(positives),unseenPrograms:summary(positives.filter(r=>r.kind==='unseen-program')),
    unseenAreaBands:summary(positives.filter(r=>r.kind==='unseen-area-band')),impossible:summary(controls),contrasts});
}

if(require.main===module){
  const [release,pilot4,data,out,...weights]=process.argv.slice(2);
  assert(release&&pilot4&&data&&out,'Usage: evaluate-expanded.cjs <package> <Pilot 4> <dataset> <out> <19427> <31817> <73139>');
  main(release,pilot4,data,out,...weights);
}
