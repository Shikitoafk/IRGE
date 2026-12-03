'use strict';

// Door-graph hotspots and the asset binding shared by the viewer and calibration tool.
const IRGEPanoramaPlan=(()=>{
 const version='irge-pano-geometry-v1', Z=1.53, EPS=1e-5, hashMemo=new WeakMap();
 const finite=(a)=>a.every(x=>typeof x==='number'&&Number.isFinite(x));
 const mid=(a,b)=>(a+b)/2;
 function spans(r,axis){return axis==='x'?[[r.x,r.x+r.w],[r.y,r.y+r.d]]:[[r.y,r.y+r.d],[r.x,r.x+r.w]];}
 function edge(p,o){
  if(o?.kind!=='interior'||!['x','y'].includes(o.axis)||!Array.isArray(o.rooms)||o.rooms.length!==2||
      !finite([o.fixed,o.from,o.to,o.height])||o.to-o.from<.55||o.height<Z+.04||o.height>p.height) return null;
  const [a,b]=o.rooms;if(!Number.isInteger(a)||!Number.isInteger(b)||a===b||!p.rooms[a]||!p.rooms[b])return null;
  const [[a0,a1],[ae0,ae1]]=spans(p.rooms[a],o.axis),[[b0,b1],[be0,be1]]=spans(p.rooms[b],o.axis);
  const f=o.fixed;
  if(!(Math.abs(ae0-f)<EPS&&Math.abs(be1-f)<EPS||Math.abs(ae1-f)<EPS&&Math.abs(be0-f)<EPS) ||
      o.from<Math.max(a0,b0)-EPS||o.to>Math.min(a1,b1)+EPS) return null;
  return {a,b,xy:o.axis==='x'?[mid(o.from,o.to),f]:[f,mid(o.from,o.to)]};
 }
 function build(p,cameras={}){
  if(!p||!Array.isArray(p.rooms)||!Array.isArray(p.openings)||!finite([p.width,p.depth,p.height])||p.height<Z+.12)return null;
  if(!p.rooms.length||p.rooms.some(r=>!r||!finite([r.x,r.y,r.w,r.d])||r.w<.55||r.d<.55)) return null;
  const adj=p.rooms.map(()=>[]),links=[];
  for(const o of p.openings){const e=edge(p,o);if(!e||adj[e.a].some(d=>d.i===e.b))continue;
   adj[e.a].push({i:e.b,xy:e.xy});adj[e.b].push({i:e.a,xy:e.xy});links.push(e);
  }
  let start=p.rooms.findIndex(r=>r.t==='hall');if(start<0)start=adj.findIndex(a=>a.length);if(start<0)start=0;
  const todo=[start],reachable=new Set(todo);
  for(let i=0;i<todo.length;i++)for(const d of adj[todo[i]])if(!reachable.has(d.i)){reachable.add(d.i);todo.push(d.i);}
  const nodes=p.rooms.map((r,i)=>{
   const x=r.x+r.w/2,y=r.y+r.d/2,entry=adj[i].find(d=>d.i===start)||adj[i][0];
   // Coordinate convention: +y is yaw 0; +x is yaw +π/2; +z is up.
   // Ordinary rooms face away from their entry across the room. The hall faces +y.
   const dx=entry?x-entry.xy[0]:0,dy=entry?y-entry.xy[1]:1;
   const id='room-'+(i+1),cam=cameras[id];
   const safe=cam&&Array.isArray(cam.eye)&&cam.eye.length===3&&finite(cam.eye)&&cam.eye[2]===Z&&
    cam.eye[0]>r.x+.14&&cam.eye[0]<r.x+r.w-.14&&cam.eye[1]>r.y+.14&&cam.eye[1]<r.y+r.d-.14&&
    finite([cam.yaw,cam.pitch])&&Math.abs(cam.yaw)<=Math.PI&&Math.abs(cam.pitch)<1.4;
   return {id,index:i,name:r.n,eye:safe?cam.eye.slice():[x,y,Z],yaw:safe?cam.yaw:i===start?0:Math.atan2(dx,dy),pitch:safe?cam.pitch:0,
    reachable:reachable.has(i),neighbors:adj[i].slice().sort((a,b)=>a.i-b.i)};
  });
  const outside=cameras.outside;
  const front=p.openings.find(o=>o.kind==='entrance'&&o.axis==='x'&&Math.abs(o.fixed)<EPS&&o.rooms?.length===1&&o.rooms[0]===start);
  if(outside&&front&&Array.isArray(outside.eye)&&outside.eye.length===3&&finite(outside.eye)&&outside.eye[2]===Z&&outside.eye[1]<-.8&&outside.eye[1]>-12&&outside.eye[0]>0&&outside.eye[0]<p.width&&finite([outside.yaw,outside.pitch])&&Math.abs(outside.yaw)<=Math.PI&&Math.abs(outside.pitch)<1.4){
   const i=nodes.length,xy=[mid(front.from,front.to),front.fixed];
   nodes[start].neighbors.push({i,xy});
   nodes.push({id:'outside',index:i,name:'Перед домом',eye:outside.eye.slice(),yaw:outside.yaw,pitch:outside.pitch,reachable:true,neighbors:[{i:start,xy}]});
   links.push({a:start,b:i,xy});
  }
  return {start,nodes,links};
 }
 const canJump=(graph,from,to)=>Boolean(graph?.nodes[from]?.neighbors.some(n=>n.i===to)&&graph.nodes[to]?.reachable);
 function canonical(p){
  return JSON.stringify([version,p.schema??null,p.source??null,p.catalogueId??null,p.variant??null,p.width,p.depth,p.height,
   p.rooms.map(r=>[r.t,r.n,r.x,r.y,r.w,r.d]),p.openings.map(o=>[o.kind,o.axis,o.fixed,o.from,o.to,o.height,o.rooms])]);
 }
 function hash(p){
  if(hashMemo.has(p))return hashMemo.get(p);
  let promise;
  if(typeof module!=='undefined'&&module.exports)promise=Promise.resolve(require('node:crypto').createHash('sha256').update(canonical(p)).digest('hex'));
  else if(globalThis.crypto?.subtle&&typeof TextEncoder==='function')promise=crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(p)))
   .then(b=>Array.from(new Uint8Array(b),c=>c.toString(16).padStart(2,'0')).join('')).catch(()=>null);
  else promise=Promise.resolve(null); // No cryptographic binding, so no photo is ever shown.
  hashMemo.set(p,promise);return promise;
 }
 const eq=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<1e-7;
 function boundAsset(manifest,planHash,node){
  if(!/^[0-9a-f]{64}$/.test(planHash||'')||!node?.reachable||!Array.isArray(manifest))return null;
  const candidates=manifest.filter(a=>a?.approved===true&&['ai-illustration','geometry-render'].includes(a.kind)&&a.geometryVersion===version&&
   a.planHash===planHash&&a.hotspotId===node.id&&Array.isArray(a.eye)&&a.eye.length===3&&a.eye.every((x,i)=>eq(x,node.eye[i]))&&
   eq(a.yaw,node.yaw)&&eq(a.pitch,node.pitch)&&typeof a.image==='string'&&a.image.length<=8500000&&
   (a.kind==='geometry-render' ? eq(a.imageYaw,0)&&(/^panoramas\/irge-118-(room-[1-9]|outside)\.webp$/.test(a.image)||/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(a.image)) :
   /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/.test(a.image)));
  return candidates.length===1?candidates[0]:null;
 }
 function project(yaw,pitch,startYaw){
  const frac=x=>x-Math.floor(x),tau=2*Math.PI;
  return [frac(.5+(yaw-startYaw)/tau),.5-pitch/Math.PI];
 }
 return {version,build,canJump,canonical,hash,boundAsset,project};
})();

if(typeof module!=='undefined')module.exports=IRGEPanoramaPlan;
