'use strict';

const E=require('../generative/evaluation.cjs');
const Q=require('./quality.cjs');
const M=require('../generative/model.cjs');
const assets={bed:[2.08,1.48],wardrobe:[.62,1.10],nightstand:[.42,.44]};
const exactBudget=10;
const overlap=(a,b,pad=0)=>a[0]<b[2]+pad-1e-7&&b[0]<a[2]+pad-1e-7&&a[1]<b[3]+pad-1e-7&&b[1]<a[3]+pad-1e-7;
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);

function pool(spec,index){
  const r=spec.p.rooms[index], [x,y,X,Y]=Q.rect(r);
  const openings=spec.p.openings.filter(o=>o.rooms.includes(index));
  const doorZones=openings.map(o=>o.axis==='x'?[o.from-.05,o.fixed-.65,o.to+.05,o.fixed+.65]:
    [o.fixed-.65,o.from-.05,o.fixed+.65,o.to+.05]);
  const windows=spec.walls.filter(o=>o.name==='window-glass').map(o=>[o.x-.12,o.y-.12,o.x+o.w+.12,o.y+o.d+.12]);
  const fixed=E.fixtureMetrics(spec).obstacles.map(o=>o.bounds).filter(o=>overlap(o,Q.rect(r)));
  const keep=[...doorZones,...fixed];
  const sides=['west','north','east','south'];
  function placed(side,asset,f, offset=.10){
    const [d,w]=assets[asset];
    const horizontal=side==='west'||side==='east';
    const min=horizontal?y:x,max=horizontal?Y:X;
    if(max-min<w+.20) return null;
    const v=min+.10+w/2+f*(max-min-w-.20);
    const facing={west:0,north:Math.PI/2,east:Math.PI,south:-Math.PI/2}[side];
    const [a,b,c,e]={west:[x+offset,v-w/2,x+offset+d,v+w/2],east:[X-offset-d,v-w/2,X-offset,v+w/2],
      north:[v-w/2,y+offset,v+w/2,y+offset+d],south:[v-w/2,Y-offset-d,v+w/2,Y-offset]}[side];
    const box=[a,b,c,e];
    if(a<x+.08||b<y+.08||c>X-.08||e>Y-.08||keep.some(o=>overlap(o,box))) return null;
    if(asset==='wardrobe'&&windows.some(o=>overlap(o,box))) return null;
    const service=(edge,forward)=> {
      const [lo,hi]=horizontal?[b,e]:[a,c];
      const candidate=horizontal?[edge+forward*.26,lo+.06,edge+forward*.54,hi-.06]:
        [lo+.06,edge+forward*.26,hi-.06,edge+forward*.54];
      return [Math.min(candidate[0],candidate[2]),Math.min(candidate[1],candidate[3]),
        Math.max(candidate[0],candidate[2]),Math.max(candidate[1],candidate[3])];
    };
    const front=side==='west'?service(c,1):side==='east'?service(a,-1):side==='north'?service(e,1):service(b,-1);
    const access=asset==='bed'?(horizontal?[[a+.45,b-.55,c-.24,b-.25],[a+.45,e+.25,c-.24,e+.55],front]:
      [[a-.55,b+.45,a-.25,e-.24],[c+.25,b+.45,c+.55,e-.24],front]):[front];
    return {asset,side,box,access,position:[(a+c)/2,(b+e)/2,0],yaw:facing,dimensions:[d,w]};
  }
  const options=asset=>sides.flatMap(s=>[.1,.32,.52,.72,.9].map(f=>placed(s,asset,f)).filter(Boolean));
  const beds=options('bed'), wardrobes=options('wardrobe'), tables=options('nightstand');
  const configurations=[];
  for(const bed of beds) for(const wardrobe of wardrobes){
    if(overlap(bed.box,wardrobe.box,.03)) continue;
    const fits=t=>![bed,wardrobe].some(o=>overlap(o.box,t.box,.03));
    const abutting=t=>Q.distance(t.position,bed.position);
    const bedside=t=>{
      const a=bed.box,b=t.box;
      return bed.side==='east'||bed.side==='west'?
        (b[3]<=a[1]||b[1]>=a[3])&&Math.abs(t.position[0]-(bed.side==='west'?a[0]:a[2]))<.85:
        (b[2]<=a[0]||b[0]>=a[2])&&Math.abs(t.position[1]-(bed.side==='north'?a[1]:a[3]))<.85;
    };
    const table=tables.filter(t=>fits(t)&&bedside(t)).sort((a,b)=>abutting(a)-abutting(b))[0];
    const items=[bed,wardrobe,...(table?[table]:[])];
    const targets=[...bed.access,...wardrobe.access,...(table?table.access:[])];
    const eligible=targets.map((t,i)=> {
      const horizontal=(i===0||i===1)?bed.side==='north'||bed.side==='south':t[2]-t[0]<t[3]-t[1];
      const enlarged=items.map(o=>[o.box[0]-.20,o.box[1]-.20,o.box[2]+.20,o.box[3]+.20]);
      const points=[.18,.5,.82].map(f=>horizontal?[t[0]+f*(t[2]-t[0]),(t[1]+t[3])/2]:
        [(t[0]+t[2])/2,t[1]+f*(t[3]-t[1])]);
      return points.filter(([px,py])=>px>=x+.33&&px<=X-.33&&py>=y+.33&&py<=Y-.33
        &&enlarged.every(o=>px<=o[0]||px>=o[2]||py<=o[1]||py>=o[3])).length/3;
    });
    const separation=Math.min(Q.distance(bed.position,wardrobe.position),3)/3;
    const features=[1,eligible[0]+eligible[1],eligible[2],eligible[3],eligible[4]??0,Number(Boolean(table)),separation,
      Number(bed.side===wardrobe.side),Math.min(r.w,r.d)/5];
    const heuristic=features[1]*.24+features[2]*.20+features[3]*.28+features[4]*.06+features[5]*.04+features[6]*.04;
    configurations.push({items,targets,features,heuristic});
  }
  return {configurations,fixed};
}

function audit(spec,index,configuration,fixed){
  const paths=Q.roomRoute(spec,index,[...fixed,...configuration.items.map(r=>r.box)],{targets:configuration.targets});
  const [left,right,foot,storage,side]=paths.targets;
  const count=Number(left)+Number(right);
  const score=Number(paths.allPortals)*.18+count*.14+Number(foot)*.19+Number(storage)*.29+Number(!!side)*.06;
  return {score,left,right,foot,storage,side:!!side,usable:paths.allPortals&&!!foot&&!!storage&&count>0};
}

function training(rooms){
  const data=[];
  const rng=M.random(80489);
  for(const {spec,index} of rooms){
    const {configurations,fixed}=pool(spec,index);
    const ranked=[...configurations].sort((a,b)=>b.heuristic-a.heuristic);
    const chosen=new Set(ranked.slice(0,10));
    for (let j=0;j<18&&ranked.length;j++) chosen.add(ranked[Math.floor(rng()*ranked.length)]);
    for(const c of chosen)data.push({x:c.features,y:audit(spec,index,c,fixed).score});
  }
  const weights=Array(9).fill(0), rate=.018;
  const history=[];
  for(let round=0;round<36;round++){
    let loss=0;
    for(const {x,y} of data){
      const error=y-dot(weights,x);loss+=error*error;
      for(let i=0;i<x.length;i++)weights[i]+=rate*(error*x[i]-.007*weights[i]);
    }
    if(round%5===0)history.push(loss/data.length);
  }
  return {schema:'irge.research.joint-bedroom-surrogate/1',weights,samples:data.length,history,budget:exactBudget};
}

function compare(spec,index,model){
  const start=performance.now();
  const {configurations,fixed}=pool(spec,index);
  const byHeuristic=[...configurations].sort((a,b)=>b.heuristic-a.heuristic);
  const byLearning=[...configurations].sort((a,b)=>dot(model.weights,b.features)-dot(model.weights,a.features));
  const samples=[];
  // A deterministic diversity-aware ordering explores different bed/wardrobe walls
  // before filling remaining exact-route slots.
  const layouts=new Set();
  for(const c of byHeuristic){
    const key=c.items.slice(0,2).map(o=>o.side).join('/');
    if(samples.length>=exactBudget)break;
    if(!layouts.has(key)){samples.push(c);layouts.add(key);}
  }
  const deterministic=[...new Set([...samples,...byHeuristic])].slice(0,exactBudget);
  const selection=candidates=>candidates.map(c=>({items:c.items,judgment:audit(spec,index,c,fixed)}))
    .sort((a,b)=>b.judgment.score-a.judgment.score)[0]??null;
  return {eligibleCombinations:configurations.length,deterministic:selection(deterministic),
    learned:selection(byLearning.slice(0,exactBudget)),timeMs:performance.now()-start};
}

module.exports={training,compare,pool,audit,assets,exactBudget};
