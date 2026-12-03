const assert=require('node:assert/strict'),E=require('./engine'),F=require('./fixtures'),H=require('./hybrid-catalogue'),C=require('./catalogue-engine');
const all=[...H,...C.search({limit:12}).matches.map(r=>r.plan)];
for(const p of all){
 const objects=F.roomFixtures(p);
 assert(objects.some(b=>b.name==='kitchen-cabinet'));
 assert(objects.some(b=>b.name==='kitchen-sink'));
 assert(objects.some(b=>b.name==='bath-shell'));
 const baths=p.rooms.filter(r=>r.t==='bath');
 if(baths.length>1&&!baths.some(r=>r.n==='Гостевой санузел')||baths.length>2)assert(objects.some(b=>b.name==='shower-tray'));
 for(const b of objects)assert(p.rooms.filter(r=>r.t==='bath'||r.t==='kitchen').some(r=>b.x>=r.x-1e-7&&b.y>=r.y-1e-7&&b.x+b.w<=r.x+r.w+1e-7&&b.y+b.d<=r.y+r.d+1e-7));
 if(p.catalogueId){assert.deepEqual(E.audit(p),[]);assert(E.mesh(p,true).length>25);}
}
console.log('Fixtures fit tested plans, including the 15 experimental entries. Distinct plumbing and kitchen present.');
