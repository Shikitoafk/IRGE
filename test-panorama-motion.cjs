'use strict';
const S=require('node:assert/strict'),fs=require('node:fs'),M=require('./panorama-motion'),P=require('./panorama-plan'),C=require('./cinema-demo'),assets=require('./panorama-assets');
const p=C.plan(),g=P.build(p,Object.fromEntries(assets.map(a=>[a.hotspotId,a])));
for(const [from,to] of [[0,1],[1,0],[0,2],[2,0],[1,5],[5,1],[9,0],[0,9]]){
 const q=M.route(g,from,to,.42,.05);S(q);
 S.deepEqual(q.sample(0).eye,g.nodes[from].eye);
 S.deepEqual(q.sample(1).eye,g.nodes[to].eye);
 S(Math.abs(q.sample(0).yaw-.42)<1e-8);
 S(q.duration>=1300);
 let closest=10,door=g.nodes[from].neighbors.find(x=>x.i===to).xy,dist=0,prev=q.sample(0).eye;
 for(let i=1;i<=240;i++){
  const n=q.sample(i/240).eye;
  S.equal(n[2],1.53);closest=Math.min(closest,Math.hypot(n[0]-door[0],n[1]-door[1]));
  const step=Math.hypot(n[0]-prev[0],n[1]-prev[1]);S(step<.065);dist+=step;prev=n;
 }
 S(closest<.12&&dist>1);
}
S.equal(M.route(g,0,5,0),null);
for(const a of assets){
 const b=fs.readFileSync(a.depth),o=M.mesh(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),a.eye);
 S(o.index.length>100000);S(o.v.every(Number.isFinite));
}
console.log('8 directions connected by true doors, stable motion, no invalid depth');
