'use strict';

// Developer calibration only: render a full equirectangular reference from the
// exact geometry, not fabricated media. Usage: node export-panorama-reference.cjs
// [output.png] [catalogue ID] [hotspot ID] [even width, 512 to 1536].
const fs=require('node:fs'),zlib=require('node:zlib');
const C=require('./catalogue-engine.js'),S=require('./panorama-plan.js'),E=require('./engine.js');
const {roomFixtures}=require('./fixtures.js');
const [, ,out='irge-living-calibration-v2.png',id='irge-p2-120-3-2-n-1',point='living',size='1024']=process.argv;
const p=C.byId(id)?.plan, node=p&&S.build(p)?.nodes.find(n=>(n.id===point||point==='living'&&p.rooms[n.index].t==='living')&&n.reachable), width=Number(size),height=width/2;
if(!node||!Number.isInteger(height)||width<512||width>1536)throw Error('Use a known plan, reachable point, and even width from 512 to 1536.');
const box=(name,x,y,z,w,d,h,color)=>({name,x,y,z,w,d,h,color});
const objects=[...E.mesh(p,false),...roomFixtures(p),box('ceiling',0,0,p.height,p.width,p.depth,.05,'#eee4d1'),
 box('outside ground',-100,-100,-.38,200,200,.1,'#a9a18d')];
for(const r of p.rooms)if(r.t==='living'||r.t==='bed'){
 const left=r.x===0,d=Math.min(r.d*.50,1.85),w=Math.min(r.w*.43,1.57),x=left?r.x+.20:r.x+r.w-w-.20,y=r.y+.19;
 if(r.t==='living')objects.push(box('cabinet',x,y,0,Math.min(.64,w),d,.57,'#96745a'),box('cabinet-top',x-.03,y-.03,.57,Math.min(.70,w),d+.06,.07,'#e1cbb0'));
 else objects.push(box('bed-base',x,y,0,w,d,.30,'#99795d'),box('bed-linen',x+.04,y+.04,.30,w-.08,d-.08,.13,'#c3ac8a'),box('pillow',x+.11,y+.11,.43,w-.22,.31,.09,'#f2e8d4'));
}
const boxes=objects.map(b=>({name:b.name,lo:[b.x,b.y,b.z],hi:[b.x+b.w,b.y+b.d,b.z+b.h],
 rgb:[1,3,5].map(i=>parseInt(b.color.slice(i,i+2),16))}));
function intersect(o,inv,b,limit){
 let near=-Infinity,far=limit,axis=0,farAxis=0;
 for(let i=0;i<3;i++){
  const q=inv[i];if(!Number.isFinite(q)){if(o[i]<b.lo[i]||o[i]>b.hi[i])return null;continue;}
  const u=(b.lo[i]-o[i])*q,v=(b.hi[i]-o[i])*q;
  const lo=Math.min(u,v),hi=Math.max(u,v);
  if(lo>near){near=lo;axis=i;}if(hi<far){far=hi;farAxis=i;}
  if(near>far)return null;
 }
 if(near>.01&&near<limit)return {t:near,axis,sign:inv[axis]>0?-1:1};
 if(near<=.01&&far>.01&&far<limit)return {t:far,axis:farAxis,sign:inv[farAxis]>0?1:-1};
 return null;
}
const rgb=Buffer.alloc(height*(width*3+1));
for(let j=0;j<height;j++){
 const pitch=(.5-(j+.5)/height)*Math.PI,cp=Math.cos(pitch),dz=Math.sin(pitch);
 for(let i=0;i<width;i++){
  const a=node.yaw+((i+.5)/width-.5)*Math.PI*2,dx=Math.sin(a)*cp,dy=Math.cos(a)*cp,dir=[dx,dy,dz],inv=dir.map(d=>1/d);
  let hit=null,visual=null,n=120;
  for(const b of boxes){const h=intersect(node.eye,inv,b,n);if(h){n=h.t;hit=h;visual=b;}}
  const k=j*(width*3+1)+1+i*3;
  if(!hit){rgb[k]=211;rgb[k+1]=219;rgb[k+2]=225;continue;}
  let light=[.95,.86,.98][hit.axis] + (hit.sign===1?.05:0);
  const x=node.eye[0]+dx*n,y=node.eye[1]+dy*n,z=node.eye[2]+dz*n;
  if(visual.name.startsWith('floor-')&&hit.axis===2){const edge=(v,b)=>{const f=v/b-Math.floor(v/b);return f<.014||f>.986;};if(edge(x,.22)||edge(y,1.1))light*=.88;}
  if(z<.12&&hit.axis!==2)light*=.89;
  const attenuation=Math.max(.79,1-n*.013);
  for(let c=0;c<3;c++)rgb[k+c]=Math.max(0,Math.min(255,Math.round(visual.rgb[c]*light*attenuation+7)));
 }
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type,data){
 const name=Buffer.from(type), head=Buffer.alloc(4), tail=Buffer.alloc(4),d=Buffer.concat([name,data]);
 let crc=0xffffffff;for(const b of d)crc=(crc>>>8)^crcTable[(crc^b)&255];
 head.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([head,d,tail]);
}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(rgb)),chunk('IEND',Buffer.alloc(0))]);
S.hash(p).then(planHash=>{
 const meta={kind:'geometry-calibration-not-photo',geometryVersion:S.version,catalogueId:id,planHash,hotspotId:node.id,room:node.name,
  eye:node.eye,yaw:node.yaw,pitch:node.pitch,width,height,convention:'Facing yaw at centre, forward +y at yaw 0, +x at yaw pi/2, zenith at top (latitude +pi/2).'};
 if(out==='-')process.stdout.write(png);
 else {fs.writeFileSync(out,png);fs.writeFileSync(out+'.json',JSON.stringify(meta,null,2)+'\n');console.error(JSON.stringify(meta));}
});
