'use strict';
const A=require('node:assert/strict'),E=require('./engine'),M=require('./match-cache'),O=require('./unique-offer'),G=require('./panorama-plan'),T=require('./tour-route'),F=require('./fixtures');
const cases=[[96,2,10,11],[118,3],[120,3],[160,4,15,13]];
let plans=0,routes=0;
for(const [area,bed,width,depth] of cases){
 const brief={area,bed,bath:2,utility:false}, limits={width,depth};
 const requestId='cross-acceptance-'+area, response=O.resolve(brief,{requestId,...limits});
 A.equal(response.plans.length,5);A(response.initialCount<=3&&response.newCount>=2);
 A.equal(response.plans.filter(E.isCross).length,1);
 A.deepEqual(O.resolve(brief,{requestId,...limits}).plans,response.plans);
 for(let seed=0;seed<32;seed++){
  const p=E.generateCross(brief,7291*seed,limits),g=G.build(p),walls=E.mesh(p,false).filter(T.blocking);
  A(M.review(p));A(M.exactRequirements(p,M.normalize(brief,limits),0));A(g.nodes.every(n=>n.reachable));plans++;
  const z=E.bathZoning(p),family=p.rooms[z.family];
  const f=F.roomFixtures(p).filter(x=>x.x>family.x&&x.x+x.w<family.x+family.w&&x.y>family.y&&x.y+x.d<family.y+family.d);
  for(const n of ['bath-shell','bath-basin','toilet-seat'])A(f.some(x=>x.name===n),n);
  A.equal(E.mesh(p,false).filter(b=>b.name==='window-glass').length,bed+2);
  for(let a=0;a<p.rooms.length;a++)for(let b=0;b<p.rooms.length;b++){
   const path=T.route(p,T.mid(p.rooms[a]),b);
   A.deepEqual(path.at(-1),T.mid(p.rooms[b]));
   for(let j=1;j<path.length;j++){
    const [x,y]=path[j-1],[xx,yy]=path[j],steps=Math.max(1,Math.ceil(Math.hypot(xx-x,yy-y)/.10));
    for(let i=0;i<=steps;i++) A(T.clear(p,walls,x+(xx-x)*i/steps,y+(yy-y)*i/steps),`wall crossing ${area}/${seed}/${a}/${b}`);
   }
   routes++;
  }
  const bad=structuredClone(p);bad.openings[1].fixed+=.12;A(!M.review(bad));
  const bad2=structuredClone(p);bad2.openings[2].rooms=[bad2.openings[2].rooms[0],z.guest];A(!M.review(bad2));
 }
}
for(const b of [{area:84,bed:1,bath:2,utility:false},{area:84,bed:2,bath:2,utility:true},{area:84,bed:2,bath:1,utility:false}])A.throws(()=>E.generateCross(b));
A.throws(()=>E.generateCross({area:96,bed:2,bath:2,utility:false},0,{width:8,depth:12}));
console.log({plans,routes,caseOffers:cases.length});
