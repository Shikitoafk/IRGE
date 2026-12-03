'use strict';
const A=require('node:assert/strict'), E=require('./engine.js'), M=require('./match-cache'), O=require('./unique-offer'), H=require('./hybrid-catalogue'), C=require('./catalogue-engine');
const P=require('./panorama-plan'), F=require('./fixtures'), BR=require('./brief.js'), {matchResponse}=require('./server.cjs');
const opts={allowRotation:true}, cases=[['baseline',120,3,{}],['family-a',118,3,{}],['family-b',96,2,{width:10,depth:11}],['family-c',160,4,{width:15,depth:13}]];
function inspect(row, n, o){
 const p=row.plan,z=E.bathZoning(p),rooms=p.rooms,graph=P.build(p),h=graph.start;
 A.deepEqual(E.audit(p),[]);A(M.review(p));A(z.ok);A(graph.nodes.every(a=>a.reachable));
 A.equal(rooms.filter(r=>r.t==='bed').length,n);A.equal(rooms.filter(r=>r.t==='bath').length,2);
 A.equal(rooms[z.guest].n,'Гостевой санузел');A.equal(rooms[z.family].n,'Семейный санузел');
 if(o.width)A((p.width<=o.width+1e-6&&p.depth<=o.depth+1e-6)||(o.allowRotation&&p.width<=o.depth+1e-6&&p.depth<=o.width+1e-6));
 if(E.isCross(p)){
  A(z.entryDistance<4);A(z.familyBedDistance<=6);
  const [entry,spine]=rooms.flatMap((r,i)=>r.t==='hall'?[i]:[]);
  A(graph.nodes[z.guest].neighbors.some(q=>q.i===entry));A(graph.nodes[z.family].neighbors.some(q=>q.i===spine));
  for(const [i,r] of rooms.entries())if(r.t==='bed')A.deepEqual(graph.nodes[i].neighbors.map(q=>q.i),[spine]);
  return z.familyBedDistance;
 }
 const byType=t=>rooms.flatMap((r,i)=>r.t===t?[i]:[]);
 const hallDoor=i=>{
  const link=graph.links.find(e=>e.a===i&&e.b===h||e.a===h&&e.b===i);
  A(link,`${rooms[i].n} has no direct corridor entrance`);A.equal(graph.nodes[i].neighbors.length,1,'no use as pass-through');return link.xy;
 };
 const guest=hallDoor(z.guest),family=hallDoor(z.family),bed=byType('bed').map(hallDoor),kitchen=hallDoor(byType('kitchen')[0]);
 const doorPath=(a,b)=>Math.abs(a[1]-b[1])+Math.abs(a[0]-b[0]);
 const familyD=Math.min(...bed.map(x=>doorPath(family,x)));
 A(guest[1]<Math.min(...bed.map(x=>x[1])));A(kitchen[1]<Math.min(...bed.map(x=>x[1])));
 A(familyD<Math.min(...bed.map(x=>doorPath(guest,x))));A(familyD<=6);A.equal(familyD,z.familyBedDistance);
 const g=rooms[z.guest],f=rooms[z.family];
 const x=Math.min(g.x+g.w,f.x+f.w)-Math.max(g.x,f.x),y=Math.min(g.y+g.d,f.y+f.d)-Math.max(g.y,f.y);
 A(!(Math.abs(x)<1e-6&&y>.2||Math.abs(y)<1e-6&&x>.2));
 const localFixtures=F.roomFixtures(p).filter(b=>b.x>g.x&&b.x+b.w<g.x+g.w&&b.y>g.y&&b.y+b.d<g.y+g.d);
 A(localFixtures.some(b=>b.name==='toilet-seat'));A(localFixtures.some(b=>b.name==='bath-basin'));
 A(!localFixtures.some(b=>b.name==='bath-shell'||b.name==='shower-tray'));
 return familyD;
}
for(const [name,area,bed,limits] of cases){
 const brief={area,bed,bath:2,utility:false},options={...opts,...limits};
 const [code,r]=matchResponse(JSON.stringify({brief,options,requestId:`zoning-${name}-api`}));
 A.equal(code,200);A.equal(r.rows.length,5);A(r.initialCount<=3&&r.newCount>=2);
 A.equal(new Set(r.plans.map(O.functionalTopology)).size,5);
 const d=r.rows.map(row=>inspect(row,bed,options));
 console.log(name,`${r.initialCount} seed + ${r.newCount} new`,`${Math.min(...d).toFixed(2)}–${Math.max(...d).toFixed(2)} m closest bedroom-to-family bath via hall`);
}
const invalid=H.find(p=>p.catalogueId==='ML-01');A(!M.review(invalid));A(!E.bathZoning(invalid).ok);
const old=Object.freeze({id:'irge-p1-120-3-2-n-1'});A.equal(C.byId(old.id),null);
A.deepEqual(BR.parseBriefDescription('4 человека, 96 м², 2 спальни, 2 санузла, без котельной, 10×11 м, поворот разрешён'),
  {family:4,area:96,bed:2,bath:2,utility:false,width:10,depth:11,allowRotation:true});
const [code,none]=matchResponse(JSON.stringify({brief:{area:120,bed:3,bath:2,utility:false},options:{width:7,depth:8,allowRotation:true},requestId:'zoning-impossible'}));
A.equal(code,200);A.equal(none.origin,'unavailable');A.equal(none.rows.length,0);
console.log('Bath paths, room count/fixtures, both orientations, non-mirror topology, hybrid exclusion, and impossible envelope verified.');
