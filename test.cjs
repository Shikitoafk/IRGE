const assert=require('node:assert/strict'),{generate,mesh,obj,audit,minimumConceptArea}=require('./engine.js');
let valid=0,rejected=0,zoneRejected=0;
for(let area=45;area<=240;area+=5)for(let bed=1;bed<=5;bed++)for(let bath=1;bath<=3;bath++)for(const utility of [false,true]){
 if(area<minimumConceptArea({bed,bath,utility})){assert.throws(()=>generate({area,bed,bath,utility}));rejected++;continue;}
 const plans=[0,1,2,3,4].flatMap(i=>{try{return [generate({area,bed,bath,utility},i)];}catch(e){assert(bath>1);assert.match(e.message,/развести гостевой и семейный санузлы/);zoneRejected++;return [];}});
 assert(plans.every(p=>Math.abs(p.width*p.depth-area)<1e-6));
 for(const p of plans){assert.deepEqual(audit(p),[]);assert.equal(p.rooms.length,3+bed+bath+Number(utility));
 assert.equal(p.rooms.filter(r=>r.t==='bed').length,bed);assert.equal(p.rooms.filter(r=>r.t==='bath').length,bath);
 const doors=p.openings, entrance=doors.find(d=>d.kind==='entrance');
 assert.equal(doors.length,p.rooms.length); assert.equal(entrance.fixed,0);
 const visited=new Set(entrance.rooms);
 for(const d of doors.filter(x=>x.kind==='interior')){assert(visited.has(d.rooms[1]));visited.add(d.rooms[0]);assert(d.to>d.from&&d.height<p.height);}
 assert.equal(visited.size,p.rooms.length);
 const m=mesh(p),b=mesh(p,true);assert(b.length===m.length+1 && b.at(-1).name.includes('roof'));
 const s=obj(p,true).split('\n');assert.equal(s.filter(l=>l.startsWith('v ')).length,b.length*8);
 assert(s.filter(l=>l.startsWith('f ')).every(l=>l.slice(2).split(' ').every(x=>+x>0&&+x<=b.length*8)));
 assert(m.every(x=>[x.x,x.y,x.z,x.w,x.d,x.h].every(Number.isFinite)));
 valid++;}
}
assert.throws(()=>generate({area:NaN,bed:2,bath:1}));
console.log({verifiedPlanVariants:valid,rejectedInfeasibleBriefs:rejected,zoneRejectedVariants:zoneRejected});
