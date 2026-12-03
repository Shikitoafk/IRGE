'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const House=require('../../house-spec.cjs');
const Engine=require('../../engine.js');
const C=require('../pilot3/decoder.cjs');
const Q=require('./quality.cjs');
const {draw,fresh}=require('./run.cjs');

const EPS=1e-6;
const colors={living:'#e8bd86',kitchen:'#d4dcb1',bed:'#bed6d8',bath:'#b8c3d4',hall:'#eee6d8',utility:'#dbbbac'};
const areaOf=polygon=>Math.abs(polygon.reduce((sum,[x,y],i)=>{
  const [a,b]=polygon[(i+1)%polygon.length];return sum+x*b-a*y;
},0))/2;
const near=(a,b)=>Math.abs(a-b)<EPS;
const copy=p=>structuredClone(p);

function validate(v,brief,parent){
  assert.equal(v.schema,'irge.research.room-graph/1');
  assert.equal(v.parentHouseSpecHash,parent.hash);
  const p=v.geometry, polygon=v.footprint;
  assert.equal(p.rooms.length,parent.p.rooms.length);
  assert.deepEqual(p.rooms.map(r=>r.t),parent.p.rooms.map(r=>r.t));
  assert(polygon.every(([x,y],i)=>{
    const [a,b]=polygon[(i+1)%polygon.length];
    return (near(x,a)!==near(y,b))&&x>=0&&y>=0&&x<=p.width+EPS&&y<=p.depth+EPS;
  }));
  assert(Math.abs(areaOf(polygon)-brief.area)<EPS, 'Footprint area must match the brief');
  assert.equal(Engine.audit(p).length,0);
  const inside=(x,y)=> {
    let found=false;
    for(let i=0;i<polygon.length;i++){
      const [a,b]=polygon[i],[c,d]=polygon[(i+1)%polygon.length];
      if((near(a,x)&&near(c,x)&&y>=Math.min(b,d)-EPS&&y<=Math.max(b,d)+EPS)||
        (near(b,y)&&near(d,y)&&x>=Math.min(a,c)-EPS&&x<=Math.max(a,c)+EPS))return true;
      if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)found=!found;
    }
    return found;
  };
  const xs=[...new Set(polygon.map(x=>x[0]))],ys=[...new Set(polygon.map(x=>x[1]))];
  for(const r of p.rooms){
    assert(near(r.area,r.w*r.d));
    const points=(low,span,edges)=>[low,low+span,...edges.filter(v=>v>low&&v<low+span)].sort((a,b)=>a-b)
      .flatMap((v,i,a)=>i?[v,(v+a[i-1])/2]:[v]);
    for(const x of points(r.x,r.w,xs))for(const y of points(r.y,r.d,ys))assert(inside(x,y),'Room covers an exterior notch');
  }
  const intents=C.normalizeBrief(brief);
  const fit=(w,d)=>(intents.maxWidth===null||w<=intents.maxWidth+EPS)&&
    (intents.maxDepth===null||d<=intents.maxDepth+EPS);
  assert(fit(p.width,p.depth)||(intents.allowRotation&&fit(p.depth,p.width)));
  const exterior=p.openings.filter(o=>o.kind==='entrance');
  assert.equal(exterior.length,1);
  assert(near(exterior[0].fixed,0)&&exterior[0].axis==='x');
  const links=p.rooms.map(()=>[]);
  for(const o of p.openings.filter(o=>o.kind==='interior')){
    const [i,j]=o.rooms, shared=Engine.crossBorder(p.rooms[i],p.rooms[j]);
    assert(shared&&shared.axis===o.axis&&near(o.fixed,shared.fixed)&&o.from>=shared.from+.12-EPS&&
      o.to<=shared.to-.12+EPS&&o.to-o.from>=.75-EPS);
    links[i].push(j);links[j].push(i);
  }
  const visited=new Set(exterior[0].rooms),todo=[...visited];
  for(let i=0;i<todo.length;i++)for(const n of links[todo[i]])if(!visited.has(n)){visited.add(n);todo.push(n);}
  assert.equal(visited.size,p.rooms.length);
  const proxy={p,fixtures:parent.fixtures,nodes:parent.nodes};
  const fixtures=C.checked({spec:proxy});
  assert(fixtures.clear,'Prototype preserves fixed-fixture clearance');
  const routeCount=p.rooms.filter((_,i)=>Q.roomRoute(proxy,i,fixtures.fixtures.obstacles.map(o=>o.bounds)).allPortals).length;
  assert.equal(routeCount,p.rooms.length,'Every experimental portal must connect in the room probe');
  return {rooms:p.rooms.length,polygonCorners:polygon.length,navigableDoorGraph:visited.size,
    roomsWithConnectedPortals:routeCount,cycles:p.openings.length-p.rooms.length,area:areaOf(polygon)};
}
const build=(kind,parent,geometry,footprint)=>({
  schema:'irge.research.room-graph/1',kind,parentHouseSpecHash:parent.hash,geometry,footprint,
  provenance:'deterministic research transformation of an exact learned parent',
});

function lVariant(parent,brief){
  const p=copy(parent.p), rear=p.rooms.filter(r=>near(r.y+r.d,p.depth)).sort((a,b)=>a.x-b.x);
  if(!p.layout||rear.length<3) return null;
  for(const left of [true,false]){
    const corner=left?rear[0]:rear.at(-1);
    // Limit the transformation to bedroom geometry. Fixed fixtures stay in
    // their original positions and their deterministic output stays exact.
    if(corner.t!=='bed')continue;
    // Other rooms only extend outwards. The prototype freezes fixed fixtures
    // at their parent transforms.
    const oldD=p.depth, cut=Math.min(.75,corner.d-2.90);
    if(cut<.40)continue;
    const grow=cut*corner.w/(p.width-corner.w);
    const geometry=copy(p);geometry.depth+=grow;
    for(const r of geometry.rooms.filter(r=>near(r.y+r.d,oldD))){r.d+=near(r.x,corner.x)?-cut:grow;r.area=r.w*r.d;}
    const cornerDepth=oldD-cut,x=left?corner.w:corner.x;
    const polygon=left?[[0,0],[p.width,0],[p.width,geometry.depth],[x,geometry.depth],[x,cornerDepth],[0,cornerDepth]]:
      [[0,0],[p.width,0],[p.width,cornerDepth],[x,cornerDepth],[x,geometry.depth],[0,geometry.depth]];
    const result=build('L-shaped-rear-court',parent,geometry,polygon);
    try{return {parent,brief,result,validation:validate(result,brief,parent)};}catch(error){
      if(error.code!=='ERR_ASSERTION')throw error;
    }
  }
  return null;
}

function openVariant(parent,brief){
  const p=copy(parent.p);
  const indices=['living','kitchen'].map(t=>p.rooms.findIndex(r=>r.t===t));
  const wall=Engine.crossBorder(...indices.map(i=>p.rooms[i]));
  if(!wall||wall.to-wall.from<2.00) return null;
  const middle=(wall.from+wall.to)/2;
  p.openings.push({kind:'interior',axis:wall.axis,fixed:wall.fixed,from:middle-.83,to:middle+.83,height:2.12,rooms:indices});
  const result=build('open-day-zone-loop',parent,p,[[0,0],[p.width,0],[p.width,p.depth],[0,p.depth]]);
  try{return {parent,brief,result,validation:validate(result,brief,parent)};}catch(error){
    if(error.code!=='ERR_ASSERTION')throw error;
    return null;
  }
}

function svg(outputs){
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 590" font-family="Arial,sans-serif">'+
    '<rect width="900" height="590" fill="#fbfaf5"/><text x="36" y="50" font-size="27" fill="#25332c">Exploring new architectural layouts</text>'+
    outputs.map(({result},i)=>{
      const p=result.geometry,k=Math.min(360/p.width,430/p.depth);
      const rooms=p.rooms.map(r=>`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.d}" stroke="#33443d" stroke-width=".085" fill="${colors[r.t]}"/><text x="${r.x+r.w/2}" y="${r.y+r.d/2}" font-size=".40" text-anchor="middle">${r.t}</text>`).join('');
      const doors=p.openings.map((o,i)=>`<path d="${o.axis==='x'?`M${o.from},${o.fixed} H${o.to}`:`M${o.fixed},${o.from} V${o.to}`}" stroke="${result.kind==='open-day-zone-loop'&&i===p.openings.length-1?'#297686':'#fff'}" stroke-width=".14"/>`).join('');
      return `<g transform="translate(${36+i*430} 90)"><text y="12" font-size="17" fill="#25332c">${i===0?'L-shaped footprint with rear court':'Connected living and kitchen loop'}</text><g transform="translate(0 42) scale(${k})">${rooms}${doors}</g></g>`;
    }).join('')+'</svg>\n';
}

function run(dir){
  let court,open;
  for(const [i,row] of fresh.entries()){
    if(court&&open)break;
    for(const item of draw(row,i,true).out.filter(Boolean)){
      if(!court&&item.spec.p.layout)court=lVariant(item.spec,row.brief);
      if(!open&&!item.spec.p.layout)open=openVariant(item.spec,row.brief);
      if(court&&open)break;
    }
  }
  assert(court&&open,'Expected both prototypes from the frozen cohort');
  const outputs=[court,open];
  fs.writeFileSync(path.join(dir,'experimental-topologies.json'),JSON.stringify(outputs,null,2)+'\n');
  fs.writeFileSync(path.join(dir,'experimental-topologies.svg'),svg(outputs));
  console.log(outputs.map(o=>({kind:o.result.kind,...o.validation})));
}
if(require.main===module)run(process.argv[2]);
module.exports={validate,lVariant,openVariant};
