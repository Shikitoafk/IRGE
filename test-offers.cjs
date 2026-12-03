const A=require('node:assert/strict'),O=require('./unique-offer.js'),E=require('./engine'),M=require('./match-cache');
const b={area:120,bed:3,bath:2,utility:false};
const first=O.resolve(b,{requestId:'test-fresh-family-1'});
A.equal(first.rows.length,5);A.equal(first.initialCount,3);A.equal(first.newCount,2);
const same=O.resolve(b,{requestId:'test-fresh-family-1'});A(same.reused);A.deepEqual(same.plans,first.plans);
const history=[...first.rows];
for(let i=0;i<12;i++){
 const result=O.resolve(b,{requestId:'test-fresh-family-x'+i});
 A.equal(result.rows.length,5);A.equal(result.initialCount,3);A.equal(result.newCount,2);
 for(const r of result.rows.filter(x=>x.source==='new')){
  A(history.every(q=>O.unlike(r.plan,q.plan)));A.deepEqual(E.audit(r.plan),[]);A(M.review(r.plan));history.push(r);
 }
}
const c={area:61,bed:1,bath:1,utility:false};
const compact=O.resolve(c,{requestId:'test-compact-family-1'});A.equal(compact.rows.length,5);A.equal(compact.initialCount,0);A.equal(compact.newCount,5);
A.equal(O.resolve(c,{requestId:'test-compact-family-2',width:3,depth:3}).origin,'unavailable');
console.log('Five when possible: 3+2 and 0+5, same request replay, 24 different fresh plans across later 120 m² requests, impossible footprint refused.');
