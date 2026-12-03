'use strict';

const E = require('../generative/evaluation.cjs');
const EPS = 1e-7;
const rect = ({x, y, w, d}) => [x, y, x + w, y + d];
const mid = o => (o.from + o.to) / 2;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sum = xs => xs.reduce((a, b) => a + b, 0);
const contains = (r, x, y) => x > r[0] + EPS && x < r[2] - EPS && y > r[1] + EPS && y < r[3] - EPS;

function roomRoute(spec, index, solids, {pitch = .20, radius = .25, targets = []} = {}) {
  const room = spec.p.rooms[index];
  const [x0, y0, x1, y1] = rect(room);
  const bounds = [x0 + .08 + radius, y0 + .08 + radius, x1 - .08 - radius, y1 - .08 - radius];
  const eye = spec.nodes.nodes[index].eye;
  if (bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) return {original: false, allPortals: false, targets: targets.map(() => false)};
  const portals = spec.p.openings.filter(o => o.rooms.includes(index));
  const obstacles = solids.filter(b => b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0)
    .map(r => [r[0]-radius, r[1]-radius, r[2]+radius, r[3]+radius]);
  const portal = portals.map(o => {
    const along = mid(o);
    const across = o.axis === 'x' ? (Math.abs(o.fixed-y0) < Math.abs(o.fixed-y1) ? bounds[1] : bounds[3]) :
      (Math.abs(o.fixed-x0) < Math.abs(o.fixed-x1) ? bounds[0] : bounds[2]);
    return {o, candidates: [0, -.25, .25].map(f => {
      const shift = f * Math.max(0, o.to-o.from-2*radius);
      return o.axis === 'x' ? [along+shift, across] : [across, along+shift];
    })};
  });
  const lattice = axis => {
    const lo = bounds[axis], hi = bounds[axis+2];
    const coordinates = [eye[axis], lo, hi, ...portal.flatMap(p=>p.candidates.map(v=>v[axis])),
      ...targets.flatMap(t=>[t[axis],t[axis+2]]), ...obstacles.flatMap(b => [b[axis],b[axis+2]])];
    for (let value = lo + pitch; value < hi-EPS; value += pitch) coordinates.push(value);
    return coordinates.filter(value=>value>=lo-EPS&&value<=hi+EPS).sort((a,b)=>a-b)
      .filter((value,i,values)=>!i||value-values[i-1]>EPS);
  };
  const xs = lattice(0), ys = lattice(1), w = xs.length, h = ys.length;
  const point = k => [xs[k % w], ys[Math.floor(k / w)]];
  const blocked = new Uint8Array(w*h);
  const indexOf = (a, x) => a.findIndex(v=>Math.abs(v-x)<EPS);
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    if(obstacles.some(r=>contains(r,xs[i],ys[j]))) blocked[j*w+i]=1;
  }
  const seed = portal.map(({o,candidates})=>o.to-o.from <= 2*radius+EPS ? [] : candidates.flatMap(([x,y])=>{
    const i=indexOf(xs,x), j=indexOf(ys,y);
    if(i<0||j<0||blocked[j*w+i]) return [];
    // Sweep from threshold to inset so a fixture cannot block the approach.
    const other=o.axis==='x'?[x,o.fixed]:[o.fixed,y];
    return obstacles.some(b=>swept(b,[x,y],other))?[]:[j*w+i];
  }));
  const visited=new Int32Array(w*h), queue=new Int32Array(w*h);
  let original=false, allPortals=false, best=null, bestDistance=Infinity;
  let targetHits=targets.map(()=>false);
  const [eyeX,eyeY]=eye;
  const origins=seed[0]??[];
  for (const [i,start] of origins.entries()) {
    if (visited[start]) continue;
    const mark=i+1;
    let head=0,tail=1;queue[0]=start;visited[start]=mark;
    let near=null, closest=Infinity, center=false;
    const achieved=targets.map(()=>false);
    while(head<tail){
      const k=queue[head++],i=k%w,j=Math.floor(k/w),a=point(k);
      const d=distance(a,eye);
      if(d<closest){closest=d;near=a;}
      if(Math.abs(a[0]-eyeX)<=.20+EPS&&Math.abs(a[1]-eyeY)<=.20+EPS) center=true;
      targets.forEach((r,n)=>{ if(a[0]>=r[0]-EPS&&a[0]<=r[2]+EPS&&a[1]>=r[1]-EPS&&a[1]<=r[3]+EPS) achieved[n]=true; });
      for(const n of [i>0?k-1:-1,i+1<w?k+1:-1,j>0?k-w:-1,j+1<h?k+w:-1]){
        if(n<0||blocked[n]||visited[n]) continue;
        const b=point(n);
        if(obstacles.some(o=>swept(o,a,b))) continue;
        visited[n]=mark;queue[tail++]=n;
      }
    }
    const connects=seed.every(options=>options.some(k=>visited[k]===mark));
    original ||= center && connects;
    if(connects) {
      allPortals = true;
      if(closest<bestDistance){bestDistance=closest;best=near;}
      if(sum(achieved.map(Number))>sum(targetHits.map(Number))) targetHits=achieved;
    }
  }
  return {original, allPortals, best, distance: best ? bestDistance : null, targets: targetHits,
    eyeBlocked: obstacles.some(o=>contains(o,eyeX,eyeY)), portalSeeds: seed.map(s=>s.length)};
}

function swept(o,a,b){
  if(Math.abs(a[0]-b[0])<=EPS){
    return a[0]>o[0]+EPS&&a[0]<o[2]-EPS&&Math.min(a[1],b[1])<o[3]-EPS&&Math.max(a[1],b[1])>o[1]+EPS;
  }
  return a[1]>o[1]+EPS&&a[1]<o[3]-EPS&&Math.min(a[0],b[0])<o[2]-EPS&&Math.max(a[0],b[0])>o[0]+EPS;
}

function spatial(spec) {
  const {p}=spec, {obstacles}=E.fixtureMetrics(spec);
  const solids=obstacles.map(o=>o.bounds);
  const bad= p.rooms.filter(r=>{
    const short=Math.min(r.w,r.d), long=Math.max(r.w,r.d);
    const min={bed:2.75,living:3.25,kitchen:2.55}[r.t];
    return min&&(short<min||long/short>1.9);
  }).length;
  const byType = t => p.rooms.flatMap((r,i)=>r.t===t?[i]:[]);
  const door = i => {
    const o=p.openings.find(o=>o.kind==='interior'&&o.rooms[0]===i);
    return o ? (o.axis==='x'?[mid(o),o.fixed]:[o.fixed,mid(o)]) : null;
  };
  const entry=p.openings.find(o=>o.kind==='entrance');
  const [living]=byType('living'), [kitchen]=byType('kitchen'), beds=byType('bed');
  const privacy=Math.min(...beds.map(i=>distance([mid(entry),entry.fixed],door(i))));
  const publicDistance=distance(door(living),door(kitchen));
  const [guest,family]=['Гостевой санузел','Семейный санузел'].map(n=>p.rooms.findIndex(r=>r.n===n));
  const familyBathDistance=family<0?null:Math.min(...beds.map(i=>distance(door(i),door(family))));
  const guestDistance=guest<0?null:distance([mid(entry),entry.fixed],door(guest));
  const hall=p.rooms.filter(r=>r.t==='hall').reduce((v,r)=>v+r.area,0)/p.area;
  const routes=p.rooms.map((_,i)=>roomRoute(spec,i,solids));
  const originalRoutes=routes.filter(r=>r.original).length, portalRoutes=routes.filter(r=>r.allPortals).length;
  const old=p.rooms.filter((_,i)=>E.reachRoom(spec,i,obstacles)).length;
  const score = 65 * portalRoutes/p.rooms.length + 20 * originalRoutes/p.rooms.length
    - 3*bad - 8*hall + Math.min(privacy,7)*.7 - Math.min(publicDistance,10)*.45
    - (familyBathDistance??0)*.20 - (guestDistance??0)*.18;
  return {score, old, originalRoutes, portalRoutes, rooms:p.rooms.length, proportionsFlagged:bad,
    bedroomDoorSeparation:privacy, livingKitchenDoorDistance:publicDistance,
    familyBathDistance, guestDistance, circulationFraction:hall, routes};
}

function selectQuality(candidates, limit=5){
  const ordered=[...candidates].sort((a,b)=>b.quality.score-a.quality.score);
  const selected=[], used=new Set();
  const I=require('../pilot3/inference.cjs');
  // Retain distinct architecture while only selecting already cleared plans.
  for(const candidate of ordered){
    if(selected.length>=limit) break;
    if(used.has(candidate.topology)||!I.unique(candidate.spec,selected.map(r=>r.spec))) continue;
    selected.push(candidate);used.add(candidate.topology);
  }
  for(const candidate of ordered){
    if(selected.length>=limit) break;
    if(I.unique(candidate.spec,selected.map(r=>r.spec))) selected.push(candidate);
  }
  return selected;
}

module.exports={roomRoute, spatial, selectQuality, rect, distance};
