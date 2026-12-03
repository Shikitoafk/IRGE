'use strict';
const A=require('node:assert/strict');
const C=require('./catalogue-engine.js'), P=require('./panorama-plan.js'),E=require('./engine.js');
(async()=>{
 const plan=C.byId('irge-p2-120-3-2-n-1').plan,g=P.build(plan),current=g.nodes[g.start],living=g.nodes[plan.rooms.findIndex(r=>r.t==='living')];
 A.equal(current.name,'Коридор');A.equal(living.name,'Гостиная');
 A(P.canJump(g,current.index,living.index));A(P.canJump(g,living.index,current.index));
 A(!P.canJump(g,living.index,plan.rooms.findIndex(r=>r.t==='kitchen')),'a wall/doorless jump cannot enter the kitchen');
 A.equal(living.yaw,plan.rooms[living.index].x===0?-Math.PI/2:Math.PI/2);
 for(const n of g.nodes){const r=plan.rooms[n.index];A(n.reachable);A(n.eye[0]>r.x&&n.eye[0]<r.x+r.w);A(n.eye[1]>r.y&&n.eye[1]<r.y+r.d);}
 const key=await P.hash(plan);
 A.notEqual(key,'69da406153bbff98f9dc51fe4afc1290bafd9f6e9eece7abbb69cdf1c253a039','old geometry cannot reuse the old sphere');
 const candidate={kind:'ai-illustration',approved:true,geometryVersion:P.version,planHash:key,hotspotId:living.id,
  eye:living.eye,yaw:living.yaw,pitch:0,image:'data:image/png;base64,c2FtcGxl'};
 A.equal(P.boundAsset([candidate],key,living),candidate);
 A.equal(P.boundAsset([candidate,candidate],key,living),null,'duplicate asset fails closed');
 A.equal(P.boundAsset([candidate],key,current),null,'different room');
 A.equal(P.boundAsset([candidate],await P.hash(C.byId('irge-p2-120-3-2-n-2').plan),living),null,'different variant');
 const edited=structuredClone(plan);edited.openings.find(o=>o.kind==='interior'&&o.rooms[0]===living.index).fixed+=.25;
 A.equal(P.boundAsset([candidate],await P.hash(edited),living),null,'changed door');
 A(!P.canJump(P.build(edited),current.index,living.index),'nonshared doorway is ignored');
 A.equal(P.boundAsset([{...candidate,approved:false}],key,living),null);
 A.equal(P.boundAsset([{...candidate,image:'https://example.test/photo.png'}],key,living),null);
 A.equal(P.boundAsset([{...candidate,yaw:living.yaw+.25}],key,living),null);
 A.equal(P.boundAsset([{...candidate,eye:[...living.eye.slice(0,2),1.70]}],key,living),null);
 A.deepEqual(P.project(living.yaw,0,living.yaw),[.5,.5]);
 A.deepEqual(P.project(living.yaw+Math.PI/2,Math.PI/2,living.yaw),[.75,0]);
 const alt=C.byId('irge-p2-120-3-2-n-2').plan;A.notDeepEqual(P.build(alt).nodes[alt.rooms.findIndex(r=>r.t==='living')].eye,living.eye);
 let n=0;
 for(const area of [45,54,65,90,120,170,240])for(let bed=1;bed<=5;bed++)for(let bath=1;bath<=3;bath++)for(const utility of [false,true])for(let i=0;i<3;i++){
  let p;try{p=E.generate({area,bed,bath,utility},i);}catch{continue;}
  const s=P.build(p);A(s?.nodes.every(x=>x.reachable));A.equal(s.links.length,p.rooms.length-1);n++;
 }
 console.log('Panorama: exact hash/camera binding, direct doors only, orientation, '+n+' generated variants passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
