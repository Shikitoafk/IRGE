'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),D=require('./cinema-demo'),P=require('./panorama-plan'),assets=require('./panorama-assets');
(async()=>{
 const plan=D.plan(),key=await P.hash(plan), cams=Object.fromEntries(assets.map(a=>[a.hotspotId,a]));
 const g=P.build(plan,cams),ids=new Map(g.nodes.map(x=>[x.id,x]));
 A.equal(key,D.hash);
 A.equal(assets.length,5);
 for(const a of assets){
  const n=ids.get(a.hotspotId);
  A.equal(P.boundAsset(assets,key,n),a);
  A.equal(P.boundAsset([{...a,image:'https://example.com/a.webp'}],key,n),null);
  A.equal(P.boundAsset([{...a,image:'panoramas/../data.webp'}],key,n),null);
  A.equal(P.boundAsset([{...a,eye:[a.eye[0],a.eye[1],a.eye[2]+.2]}],key,n),null);
  const b=fs.readFileSync(a.image);
  A.equal(b.toString('ascii',0,4),'RIFF');A.equal(b.toString('ascii',8,12),'WEBP');
 }
 A(P.canJump(g,0,2)&&P.canJump(g,0,1)&&P.canJump(g,1,5));
 A(!P.canJump(g,0,5));
 A.notDeepEqual(P.build(plan,{'room-3':{eye:[100,100,1.53],yaw:0,pitch:0}}).nodes[2].eye,[100,100,1.53]);
 console.log('5 local full spheres bound to exact door graph and reviewed aisle cameras');
})().catch(e=>{console.error(e);process.exitCode=1});
