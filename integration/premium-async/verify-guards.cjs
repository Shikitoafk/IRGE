'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const [releaseArg, dataArg, scratchArg] = process.argv.slice(2);
assert(releaseArg && dataArg && scratchArg,'Usage: verify-guards.cjs <staged release> <Q72 archive directory> <new scratch directory>');
const release = path.resolve(releaseArg), source = path.resolve(dataArg), scratch = path.resolve(scratchArg);
const endpoint = '/api/plans/match';
const liveId = 'guard-local-stale-marker';
const testEmail = 'irge-q72-test@example.invalid';

async function useServer(mode, check) {
  const processHandle = spawn(process.execPath, ['server.cjs'], { cwd:release, windowsHide:true, env:{ ...process.env,
    HOST:'127.0.0.1',PORT:'0',IRGE_LEARNED:'1',IRGE_LEARNED_MODEL:'pilot6',IRGE_AUTO_GENERATE_OFFERS:'1',
    IRGE_PREMIUM_MODE:mode,IRGE_LAUNCH_ID:liveId,IRGE_DEVELOPMENT_OUTBOX:'1',IRGE_BLENDER:'',
    IRGE_DATA_DIR:path.join(scratch,'offers'),IRGE_FACTORY_DIR:path.join(scratch,'factory'),IRGE_PREVIEW_DIR:path.join(scratch,'previews') } });
  const stopped = once(processHandle,'exit');
  let log = '';
  processHandle.stderr.on('data',chunk => {log += chunk;});
  try {
    const port = await Promise.race([
      new Promise(resolve => processHandle.stdout.on('data',chunk => {
        const result = /127\.0\.0\.1:(\d+)/.exec(String(chunk)); if(result)resolve(result[1]);
      })), stopped.then(([code]) => {throw Error('API stopped ' + code + ': ' + log);}),
      new Promise((_,reject) => setTimeout(()=>reject(Error('Startup timed out')),15000).unref())
    ]);
    const origin = 'http://127.0.0.1:' + port;
    const call = (route,opts) => fetch(origin + route,{...opts,signal:AbortSignal.timeout(15000)});
    const post = (route,value,token) => call(route,{method:'POST',headers:{'content-type':'application/json',
      ...(token && {authorization:'Bearer ' + token})},body:JSON.stringify(value)});
    return await check(call,post,origin);
  } finally {
    if (processHandle.exitCode === null) processHandle.kill();
    await stopped;
  }
}

async function main() {
  await fs.mkdir(scratch);
  for (const dir of ['offers','factory','previews']) await fs.cp(path.join(source,dir),path.join(scratch,dir),{recursive:true});
  const seed = JSON.parse(await fs.readFile(path.join(source,'evidence/original-offer.json')));
  const changed = {...seed.request,brief:{...seed.request.brief,area:85}};
  const unknown = {...changed,requestId:'guard-new-85-request'};
  const dbPath = path.join(scratch,'offers/offers-pilot6.sqlite');
  // A fresh-looking marker from an unrelated launcher cannot authorize this process.
  await fs.writeFile(path.join(scratch,'previews/capture-worker.json'),JSON.stringify({launchId:'different',expiresAt:Date.now()+25000}));
  const factory = new DatabaseSync(path.join(scratch,'factory/factory.sqlite'));
  try {
    factory.prepare('INSERT INTO customer_render_workers VALUES(?,?)').run('previous-launch-worker',Date.now()+60000);
  } finally { factory.close(); }
  await useServer('demo',async (call,post) => {
    assert.equal((await call('/',{redirect:'manual'})).status,200);
    assert.equal((await call('/?competition=rehearsal',{redirect:'manual'})).status,200);
    assert.equal((await post(endpoint,changed)).status,409);
    assert.equal((await post(endpoint,unknown)).status,409);
    const cached = await post(endpoint,seed.request);
    assert.equal(cached.status,200);
    const offer = await cached.json();
    assert.equal(offer.key,seed.offerKey);
    assert.equal(offer.reused,true);
    assert.equal(offer.premium,undefined);
    assert.equal((await call('/api/premium-offer')).status,404);
  });
  const token = await useServer('live',async (call,post) => {
    const status = await (await call('/api/generation-health')).json();
    assert.deepEqual(status,{mode:'live',blender:false,capture:false,canSubmit:false});
    const health = await call('/healthz');
    assert.equal(health.headers.get('x-irge-generation'),'offline');
    assert.equal((await health.json()).generation,'offline');
    const blocked = await post(endpoint,unknown);
    assert.equal(blocked.status,503);
    assert.equal((await blocked.json()).error,'generation_workers_unavailable');
    const offer = await (await post(endpoint,seed.request)).json();
    assert.equal(offer.premium.state,'ready');
    const token = offer.premium.token;
    const subscription = '/api/premium-offer/notification';
    assert.equal((await post(subscription,{email:testEmail,consent:false},token)).status,422);
    assert.equal((await post(subscription,{email:testEmail,consent:true},'z'.repeat(43))).status,404);
    for(let i=0;i<3;i++) {
      const ack = await post(subscription,{email:testEmail,consent:true},token);
      assert.equal(ack.status,202);
      assert.deepEqual(await ack.json(),{notification:'queued_in_development_outbox',delivery:'development_outbox_only'});
    }
    return token;
  });
  await useServer('live',async (call,post) => {
    const response = await call('/api/premium-offer',{headers:{authorization:'Bearer ' + token}});
    assert.equal(response.status,200);
    const {offer} = await response.json();
    assert.equal(offer.key,seed.offerKey);
    assert.equal(offer.premium.ready,5);
    assert.equal(offer.premium.notification,'queued_in_development_outbox');
    const db = new DatabaseSync(dbPath,{readOnly:true});
    try {
      assert.equal(db.prepare('SELECT count(*) AS n FROM offers').get().n,1);
      const rows = db.prepare('SELECT * FROM premium_outbox').all();
      assert.equal(rows.length,1);
      assert.equal(rows[0].reopen_path,'/#resume=' + token);
    } finally { db.close(); }
  });
  console.log('PASS separate demo and live gates, exact cached restart, stale readiness rejection, consent, opaque reopen link and exactly one development outbox record');
}

main().catch(error => {console.error(error);process.exitCode=1;});
