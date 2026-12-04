'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');

async function main(input){
  const release=path.resolve(input);
  const state=await fs.mkdtemp(path.join(os.tmpdir(),'irge-pilot5-'));
  const House=require(path.join(release,'release/backend/house-spec.cjs'));
  const match=require(path.join(release,'release/backend/match-cache.js'));
  const adapter=require(path.join(release,'release/backend/learned/adapter.cjs'));
  const {resolve}=require(path.join(release,'release/backend/unique-offer.js'));
  const {openQueue,leaseMs,maxAttempts}=require(path.join(release,'release/backend/factory-queue.cjs'));
  const env={...process.env,HOST:'127.0.0.1',PORT:'0',IRGE_DATA_DIR:state,IRGE_FACTORY_DIR:'',
    IRGE_PREVIEW_DIR:'',IRGE_AUTO_GENERATE_OFFERS:'0',RAILWAY_ENVIRONMENT_ID:''};
  const forbidden=path.join(state,'forbidden');
  for(const blocked of [{HOST:'0.0.0.0'},{RAILWAY_ENVIRONMENT_ID:'test'}]){
    const rejected=spawnSync(process.execPath,['server.cjs'],{cwd:release,encoding:'utf8',windowsHide:true,timeout:6000,
      env:{...env,...blocked,IRGE_LEARNED:'1',IRGE_DATA_DIR:forbidden}});
    assert.equal(rejected.status,1);
    assert.match(rejected.stderr,/requires a local loopback/);
  }
  await assert.rejects(fs.access(forbidden),{code:'ENOENT'});
  async function run(mode,fn){
    const child=spawn(process.execPath,['server.cjs'],{cwd:release,windowsHide:true,
      env:{...env,IRGE_LEARNED:mode?'1':'0'}});
    const exit=once(child,'exit');
    let log='';
    child.stdout.on('data',chunk=>log+=chunk.toString());
    child.stderr.on('data',chunk=>log+=chunk.toString());
    try{
      for(let i=0;i<150&&child.exitCode===null&&!log.match(/127\.0\.0\.1:\d+/);i++)await delay(100);
      const address=log.match(/127\.0\.0\.1:\d+/)?.[0];
      assert(address,log);
      return await fn(async(endpoint,data)=>{
        const response=await fetch('http://'+address+endpoint,{method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
        assert.equal(response.status,200);
        return response.json();
      });
    }finally{child.kill();await exit;}
  }
  const fixed={brief:{area:60,bed:2,bath:1,utility:false},requestId:'pilot5-mode-test-60'};
  const tests=[fixed,
    {brief:{area:118,bed:3,bath:2,utility:false},requestId:'pilot5-mode-test-118'},
    {brief:{area:150,bed:3,bath:3,utility:true},requestId:'pilot5-mode-test-bath'},
    {...fixed,requestId:'pilot5-mode-test-impossible',options:{width:3,depth:3}},
  ];
  const summary=await run(true,async send=>{
    const records=[];
    for(const test of tests){
      const offer=await send('/api/plans/match',test),intent=match.normalize(test.brief,test.options??{});
      assert(offer.rows.length<=5);
      assert(offer.initialCount<=3);
      for(const [index,row] of offer.rows.entries()){
        const spec=House.validate(House.fromPlan(row.plan));
        assert(match.exactRequirements(row.plan,intent,row.source==='initial'?intent.tolerance:0));
        assert(!offer.rows.slice(0,index).some(prior=>adapter.likeGeometry(prior.plan,row.plan)));
        if(row.source!=='initial'){
          assert(adapter.validates(row.plan,intent));
          assert(['learned','procedural'].includes(row.generation?.kind));
        }
        const resolution=await send('/api/houses/resolve',{offerKey:offer.key,planId:row.id});
        assert.equal(resolution.geometryHash,spec.hash);
        assert.deepEqual(resolution.generation,row.generation);
      }
      records.push({area:test.brief.area,rows:offer.rows.length,catalogue:offer.initialCount,
        learned:offer.rows.filter(row=>row.generation?.kind==='learned').length,
        fallback:offer.rows.filter(row=>row.generation?.kind==='procedural').length});
    }
    assert.equal(records[0].learned,5);
    assert.equal(records[1].catalogue,3);
    assert(records[2].learned>0,'Expected at least one learned three-bathroom proposal');
    assert.equal(records[3].rows,0);
    return records;
  });
  await run(false,async send=>{
    const normal=await send('/api/plans/match',fixed);
    assert.equal(normal.reused,false);
    assert.equal(normal.rows.length,5);
    assert(normal.rows.every(row=>!row.generation));
  });
  await run(true,async send=>{
    const replay=await send('/api/plans/match',fixed);
    assert.equal(replay.reused,true);
    assert.equal(replay.rows.length,5);
    assert(replay.rows.every(row=>row.generation?.kind==='learned'));
  });
  const emptyWorker={...adapter,propose:()=>[]};
  const fallback=resolve(fixed.brief,{requestId:'pilot5-verification-no-model',learned:emptyWorker,
    offers:{get:()=>null,history:()=>[],put:()=>{}}});
  const generated=fallback.rows.filter(row=>row.source==='new');
  assert.equal(fallback.rows.length,5);
  assert(generated.length>0);
  assert(generated.every(row=>row.generation?.kind==='procedural'&&adapter.validates(row.plan,match.normalize(fixed.brief))));
  let now=Date.now();
  const queue=openQueue(path.join(state,'lease-test'),()=>now);
  try{
    const worker='pilot5-lease-test';
    queue.heartbeat(worker);
    const spec=House.fromPlan(generated[0].plan);
    const original=queue.selection(spec).job;
    for(let attempt=0;attempt<maxAttempts;attempt++){
      queue.heartbeat(worker);
      assert.equal(queue.claim(worker).public_id,original.public_id);
      now+=leaseMs+1;
    }
    assert.equal(queue.status(original.public_id).job.error,'worker_interrupted');
    assert.equal(queue.retry(original.public_id).conflict,'Worker is offline');
    queue.heartbeat(worker);
    const retry=queue.retry(original.public_id).job;
    assert.equal(retry.public_id,original.public_id);
    assert.equal(retry.state,'queued');
    assert.equal(retry.attempts,0);
    assert.deepEqual(JSON.parse(retry.spec),spec);
    for(let attempt=0;attempt<maxAttempts;attempt++){
      assert.equal(queue.claim(worker).public_id,original.public_id);
      assert(queue.finish(original.id,worker,null,'render_failed'));
      if(attempt<maxAttempts-1)assert.equal(queue.retry(original.public_id).job.state,'queued');
    }
    assert.equal(queue.retry(original.public_id).conflict,'Retry limit reached');
  }finally{queue.close();}
  console.log(JSON.stringify({summary,hostedGuard:true,modeIsolation:true,persistedReplay:true,
    emptyWorkerProceduralFallback:generated.length,explicitInterruptedRetry:true,rendererRetryCap:true},null,2));
}
main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
