const assert=require('node:assert/strict'),{generate,mesh,obj,audit}=require('./engine.js');
let valid=0,rejected=0;
for(let area=65;area<=240;area+=5)for(let bed=1;bed<=5;bed++)for(let bath=1;bath<=3;bath++)for(const utility of [false,true]){
 if(area<55+bed*10+bath*4+(utility?6:0)){assert.throws(()=>generate({area,bed,bath,utility}));rejected++;continue;}
 const plans=[0,1,2].map(i=>generate({area,bed,bath,utility},i));
 assert.equal(new Set(plans.map(p=>p.width)).size,3);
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
console.log({verifiedPlanVariants:valid,rejectedInfeasibleBriefs:rejected});
