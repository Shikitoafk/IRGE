'use strict';
const TourRoute=(()=>{
 const mid=r=>[r.x+r.w/2,r.y+r.d/2], hallIndex=p=>p.rooms.findIndex(r=>r.t==='hall');
 const contains=(r,x,y)=>x>=r.x-1e-5&&x<=r.x+r.w+1e-5&&y>=r.y-1e-5&&y<=r.y+r.d+1e-5;
 const roomAt=(p,x,y)=>{const h=hallIndex(p);return h>=0&&contains(p.rooms[h],x,y)?h:p.rooms.findIndex(r=>contains(r,x,y));};
 function route(p,from,to){
  if(p.layout==='cross-hall')return walkGraph(p,from,to);
  const h=hallIndex(p),hx=mid(p.rooms[h])[0],idx=roomAt(p,...from),target=mid(p.rooms[to]),way=[from];
  if(idx===to)return [from,target];
  if(idx!==h&&idx>=0){const op=p.openings.find(o=>o.kind==='interior'&&o.rooms[0]===idx);const y=(op.from+op.to)/2;const r=p.rooms[idx];way.push([mid(r)[0],y],[hx,y]);}
  else way.push([hx,from[1]]);
  if(to!==h){const op=p.openings.find(o=>o.kind==='interior'&&o.rooms[0]===to);const y=(op.from+op.to)/2;way.push([hx,y],[target[0],y]);}
  way.push(target);
  return way.filter((a,i)=>!i||Math.hypot(a[0]-way[i-1][0],a[1]-way[i-1][1])>1e-4);
 }
 function walkGraph(p,from,to){
  const start=roomAt(p,...from);if(start<0||!p.rooms[to])return [from];
  const q=[start],came=new Map([[start,null]]);
  for(let i=0;i<q.length&&!came.has(to);i++)for(const o of p.openings){
   if(o.kind!=='interior'||!o.rooms.includes(q[i]))continue;
   const next=o.rooms.find(k=>k!==q[i]);if(came.has(next))continue;
   came.set(next,{room:q[i],o});q.push(next);
  }
  if(!came.has(to))return [from];
  const chain=[];for(let at=to;at!==start;){const record=came.get(at);chain.unshift([record.room,at,record.o]);at=record.room;}
  const path=[from],pad=(room,o)=>{
   const m=mid(p.rooms[room]),k=(o.from+o.to)/2;
   return o.axis==='x'?[k,o.fixed+Math.sign(m[1]-o.fixed)*.30]:[o.fixed+Math.sign(m[0]-o.fixed)*.30,k];
  };
  for(const [a,b,o] of chain)path.push(pad(a,o),pad(b,o));
  path.push(mid(p.rooms[to]));return path.filter((a,i)=>!i||Math.hypot(a[0]-path[i-1][0],a[1]-path[i-1][1])>1e-4);
 }
 function clear(p,walls,x,y,r=.14){
  if(x<r||y<r||x>p.width-r||y>p.depth-r)return false;
  return !walls.some(b=>x>b.x-r&&x<b.x+b.w+r&&y>b.y-r&&y<b.y+b.d+r);
 }
 function blocking(b){return b.z<1.51&&b.z+b.h>.12&&!/^floor-|^foundation/.test(b.name);}
 return {mid,hallIndex,roomAt,walkGraph,route,clear,blocking};
})();
if(typeof module!=='undefined')module.exports=TourRoute;
