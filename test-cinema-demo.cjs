'use strict';
const assert=require('node:assert/strict');
const D=require('./cinema-demo'),P=require('./panorama-plan'),E=require('./engine');
(async()=>{
 const p=D.plan();
 assert.equal(D.hash,'1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406');
 assert.equal(await P.hash(p),D.hash);
 assert.deepEqual(E.audit(p),[]);
 assert.equal(p.rooms.filter(r=>r.t==='bed').length,3);
 assert.equal(p.rooms.filter(r=>r.t==='bath').length,2);
 const {nodes}=P.build(p);
 assert(nodes.every(n=>n.reachable));
 p.rooms.pop();
 assert.equal(D.plan().rooms.length,9);
 console.log('Pinned 118 m² film geometry verified');
})().catch(e=>{console.error(e);process.exitCode=1;});
