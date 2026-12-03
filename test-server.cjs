const {DatabaseSync}=require('node:sqlite'),A=require('node:assert/strict'),{mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path'),{once}=require('node:events'),{createServer}=require('./server.cjs'),O=require('./unique-offer.js');
const E=require('./engine'),C=require('./catalogue-engine'),H=require('./hybrid-catalogue'),M=require('./match-cache');
(async()=>{
 const dir=mkdtempSync(join(tmpdir(),'irge-qa-')),file=join(dir,'db.sqlite');
 let server,url;
 async function start(){server=createServer(file);server.listen(0,'127.0.0.1');await once(server,'listening');url='http://127.0.0.1:'+server.address().port;}
 const request=body=>fetch(url+'/api/plans/match',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 try{
  await start();
  const home=await(await fetch(url)).text();A.match(home,/data-plan-server="enabled"/);A(!home.includes('src="hybrid-catalogue.js"')&&!home.includes('src="unique-offer.js"'));
  const test={brief:{area:61,bed:1,bath:1,utility:false},requestId:'compact-family-a'};
  const gen=await(await request(test)).json();A.equal(gen.plans.length,5);A.equal(gen.initialCount,0);A.equal(gen.newCount,5);
  const named={brief:{area:120,bed:3,bath:2,utility:false},requestId:'ordinary-family-a'};
  const seed=await(await request(named)).json();A.equal(seed.plans.length,5);A.equal(seed.initialCount,3);A.equal(seed.newCount,2);
  const second=await(await request({...named,requestId:'ordinary-family-b'})).json();A.equal(second.plans.length,5);
  A(second.rows.filter(r=>r.source==='new').every(r=>seed.rows.every(s=>O.unlike(r.plan,s.plan))));
  const envelope=await(await request({brief:{area:96,bed:2,bath:2,utility:false},options:{width:10,depth:11,allowRotation:true},requestId:'bath-rotation-a'})).json();
  A.equal(envelope.rows.length,5);A(envelope.rows.every(({plan:p})=>M.review(p)&&E.bathZoning(p).ok&&(p.width<=10+1e-6&&p.depth<=11+1e-6||p.width<=11+1e-6&&p.depth<=10+1e-6)));
  for(const area of [49,55,63,72,84,94,106,118,131,145,161,179,197,219,240]){
   await request({brief:{bed:1,bath:1,area,utility:true},requestId:'additional-a-'+area});
   await request({brief:{bed:2,bath:1,area,utility:false},requestId:'additional-b-'+area});
  }
  await new Promise(r=>server.close(r));
  const db=new DatabaseSync(file);
  A(db.prepare('SELECT COUNT(*) AS n FROM offers').get().n>24);
  const inventory=C.size+H.filter(M.review).length;
  A.equal(db.prepare("SELECT COUNT(*) AS n FROM plan_inventory WHERE source!='generated'").get().n,inventory);
  A(db.prepare("SELECT COUNT(*) AS n FROM plan_inventory WHERE source='generated'").get().n>60);db.close();
  await start();
  const identical=await(await request(test)).json();A(identical.reused);A.deepEqual(identical.rows,gen.rows);
  const wrong=await(await request({...test,options:{width:3,depth:3}})).json();A.equal(wrong.origin,'unavailable');
  A.equal((await request({brief:{...test.brief,utility:'false'}})).status,422);
  for(const target of ['irge-cache.sqlite', 'hybrid-catalogue.js','catalogue-engine.js','unique-offer.js']){
   A.equal((await fetch(url+'/'+target)).status,404);
  }
  const clip=await fetch(url+'/irge-flow-tour.mp4',{headers:{Range:'bytes=0-9'}});A.equal(clip.status,206);A.equal((await clip.arrayBuffer()).byteLength,10);
  console.log(`SQLite: ${inventory} validated starting plans, more than 24 saved requests, capped 3+2, rotated-fit endpoint, and replay after restart.`);
 }finally{if(server?.listening)await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
