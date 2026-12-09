'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { DatabaseSync } = require('node:sqlite');
const { pinned,makePlanner,contract,checkpoint,limits,sha } = require('./runtime.cjs');

const briefs = [
  {requestId:'v1-acceptance-91m2-001',brief:{area:91,bed:2,bath:1,utility:false},
    options:{width:14.1,depth:13.8,allowRotation:false}},
  {requestId:'v1-acceptance-137m2-002',brief:{area:137,bed:3,bath:2,utility:false},
    options:{width:15.4,depth:14.2,allowRotation:true}}
];
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
const stamp = text => Date.parse(text);
const sessions = new Map();
const sessionPattern = /^__Host-irge-pilot=[A-Za-z0-9_-]{43}$/;
const dataRoot = () => path.resolve(process.env.IRGE_PILOT_DATA);
const start = () => pinned(process.env.IRGE_PILOT_BASELINE,process.env.IRGE_PILOT_BASELINE_MANIFEST);
function record(file,report) {
  fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
}
function database(check) {
  const db = new DatabaseSync(path.join(dataRoot(),'pilot.sqlite'),{readOnly:true});
  try {return check(db);} finally {db.close();}
}
function planned(root) {
  const planner = makePlanner(root);
  const seen = new Set();
  return briefs.map(request => {
    const rows = planner.plan(planner.normalize(request),[]);
    assert.equal(rows.length,5,'Select a feasible five-result brief');
    assert(rows.filter(row=>row.source==='initial').length<=3);
    assert(rows.some(row=>row.generation?.checkpointSha256===checkpoint),'Expected genuine frozen Pilot 6');
    for (const {spec} of rows) {
      assert(!seen.has(spec.hash),'Unexpected repeated geometry between fixtures');
      seen.add(spec.hash);
    }
    return {area:request.brief.area,hashes:rows.map(row=>row.spec.hash),
      catalog:rows.filter(row=>row.source==='initial').length,learned:rows.filter(row=>row.generation?.kind==='learned').length};
  });
}
function pilotOrigin() {
  const origin = new URL(process.env.IRGE_PILOT_ORIGIN);
  assert(origin.protocol==='https:' && origin.href===origin.origin+'/' && !origin.username && !origin.password,'The acceptance endpoint must use real HTTPS');
  return origin;
}
async function signIn() {
  const origin = pilotOrigin();
  for (let index=0;index<briefs.length;index++) {
    const existing=process.env['IRGE_TEST_SESSION_'+(index+1)];
    if (existing) {
      assert(sessionPattern.test(existing),'Invalid private test session');
      sessions.set(index,existing);
      continue;
    }
    const code=process.env['IRGE_TEST_INVITE_'+(index+1)];
    assert(/^[A-Za-z0-9_-]{43}$/.test(code??''),'Set one invitation for each synthetic customer');
    const response=await fetch(new URL('/api/pilot/invitation',origin),{method:'POST',redirect:'error',
      headers:{origin:origin.origin,'content-type':'application/json'},body:JSON.stringify({code}),signal:AbortSignal.timeout(10000)});
    assert.equal(response.status,201);
    await response.arrayBuffer();
    const cookie=response.headers.get('set-cookie') ?? '';
    assert.match(cookie,/; HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/);
    const value=cookie.split(';')[0];
    assert(sessionPattern.test(value),'Expected protected session');
    sessions.set(index,value);
  }
  assert.notEqual(sessions.get(0),sessions.get(1),'Separate customer sessions required');
}
function client(index) {
  const origin = pilotOrigin();
  const cookie=sessions.get(index);
  return async (route,body) => {
    assert(route.startsWith('/api/pilot/'));
    const response=await fetch(new URL(route,origin),{
      method:body===undefined?'GET':'POST',headers:{cookie,
        ...(body===undefined?{}:{origin:origin.origin,'content-type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(120000)
    });
    return response;
  };
}
async function requestOffers(output) {
  const expected = planned(start());
  assert(process.env.IRGE_PILOT_DATA,'Run submit beside the isolated control-plane database');
  database(db=>{
    assert.equal(db.prepare('SELECT count(*) AS n FROM offers').get().n,0,'Use a fresh isolated acceptance database');
    assert.equal(db.prepare('SELECT count(*) AS n FROM jobs').get().n,0,'Acceptance must start with no Factory jobs');
    assert.equal(fs.readdirSync(path.join(dataRoot(),'objects')).length,0,'Acceptance must start with no assets');
  });
  await signIn();
  for (let i=0;i<briefs.length;i++) {
    const response=await client(i)('/api/pilot/offers');
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),[],'Acceptance accounts must have no saved offers');
  }
  const requestedAt=new Date().toISOString(), offers=[];
  for (let i=0;i<briefs.length;i++) {
    const response=await client(i)('/api/pilot/offers',briefs[i]);
    assert.equal(response.status,201);
    const value=await response.json();
    assert.equal(value.ready,0);
    assert.deepEqual(value.rows.map(row=>row.geometryHash),expected[i].hashes);
    offers.push({offerId:value.offerId,requestId:value.requestId,...expected[i],jobIds:value.rows.map(row=>row.jobId)});
    const other=await client(1-i)('/api/pilot/offers/'+value.offerId);
    assert.equal(other.status,404,'Other customer can read this offer');
  }
  record(output,{schema:'irge.pilot-cold-start/1',requestedAt,offers});
}
function inspectJob(input,jobId) {
  assert(input.offers.some(offer=>offer.jobIds.includes(jobId)),'Choose a job from this cold run');
  return database(db=>{
    const row=db.prepare('SELECT id,stage,state,attempts,worker,lease,expires,created,changed FROM jobs WHERE id=?').get(jobId);
    assert(row,'Job is absent from this database');
    const {lease,...safe}=row;
    return {...safe,leaseDigest:lease?sha(lease):null,observedAt:new Date().toISOString()};
  });
}
function interrupted(input,jobId,output) {
  const row=inspectJob(input,jobId);
  assert(row.state==='running' && row.stage==='baking' && row.worker && row.leaseDigest,
    'Record the active baking attempt immediately before stopping its process');
  record(output,row);
}
function readEvents(log) {
  return fs.readFileSync(log,'utf8').split(/\r?\n/).flatMap(line=>{
    try {
      const event=JSON.parse(line);
      return event.schema==='irge.pilot-worker-event/1'?[event]:[];
    } catch {return [];}
  });
}
function audit(input,before,restored,logs,processProof,billing) {
  assert.equal(input.schema,'irge.pilot-cold-start/1');
  const verify=contract(start());
  const events=logs.flatMap(readEvents).sort((a,b)=>stamp(a.at)-stamp(b.at));
  const proof=read(processProof);
  assert(typeof proof.workerStopEvidence==='string' && proof.workerStopEvidence.trim() &&
    typeof proof.replacementStartEvidence==='string' && proof.replacementStartEvidence.trim() &&
    stamp(proof.stoppedAt)>=stamp(before.observedAt) && stamp(proof.replacementStartedAt)>stamp(proof.stoppedAt),
    'Attach observed worker process stop and replacement records');
  const recovered=inspectJob(input,before.id);
  assert.equal(recovered.state,'built');
  assert(recovered.attempts>before.attempts && recovered.worker!==before.worker,'Expected lease recovery by another worker');
  assert(events.some(event=>event.event==='stage' && event.jobId===before.id && event.stage==='baking' &&
    stamp(event.at)>=stamp(input.requestedAt) && stamp(event.at)<=stamp(before.observedAt)),'First process never logged baking');
  assert(events.some(event=>event.event==='claimed' && event.jobId===before.id && stamp(event.at)>=stamp(proof.replacementStartedAt) &&
    stamp(event.at)>=before.expires),
    'Replacement process claim not found');
  const restoredDb = new DatabaseSync(path.join(restored,'pilot.sqlite'),{readOnly:true});
  try {
    assert.equal(restoredDb.prepare('PRAGMA quick_check').get().quick_check,'ok');
    const restoredJobs=restoredDb.prepare(`SELECT jobs.id,jobs.geometry,jobs.bundle,jobs.finished_lease,jobs.attempts
      FROM jobs JOIN variants ON variants.job=jobs.id WHERE variants.offer=? ORDER BY variants.position`);
    for (const offer of input.offers) {
      const from=database(db=>db.prepare(`SELECT jobs.id,jobs.geometry,jobs.bundle,jobs.finished_lease,jobs.attempts
        FROM jobs JOIN variants ON variants.job=jobs.id WHERE variants.offer=? ORDER BY variants.position`).all(offer.offerId));
      assert.deepEqual(restoredJobs.all(offer.offerId),from);
    }
  } finally {restoredDb.close();}
  const result=database(db=>input.offers.map(offer=>{
    const rows=db.prepare(`SELECT jobs.* FROM jobs JOIN variants ON variants.job=jobs.id
      WHERE variants.offer=? ORDER BY variants.position`).all(offer.offerId);
    assert.deepEqual(rows.map(row=>row.id),offer.jobIds);
    assert.deepEqual(rows.map(row=>row.geometry),offer.hashes);
    return {offerId:offer.offerId,area:offer.area,jobs:rows.map(job=>{
      assert.equal(job.state,'built');
      const {spec,bundle,geometry,id,attempts,finished_lease}=job;
      const dir=path.join(dataRoot(),'objects',id,finished_lease);
      const expected=JSON.parse(bundle);
      assert.deepEqual(verify(dir,JSON.parse(spec)),expected);
      assert.deepEqual(verify(path.join(restored,'objects',id,finished_lease),JSON.parse(spec)),expected);
      const build=read(path.join(dir,'build-report.json'));
      assert.equal(build.device,'OPTIX');
      const published=events.filter(event=>event.jobId===id && event.event==='published');
      assert.equal(published.length,1,'Require a unique published measurement from the real worker');
      const run=published[0];
      assert.equal(run.assetVersion,expected.version);
      assert(stamp(run.at)>=stamp(input.requestedAt) && run.renderMs===build.totalMs && run.bakeMs===build.bakeMs &&
        run.device==='OPTIX' && run.captureMs>0 && run.uploadMs>0);
      const uploadBytes=[...limits.keys()].reduce((total,name)=>total+fs.statSync(path.join(dir,name)).size,0);
      assert.equal(run.uploadBytes,uploadBytes);
      return {id,geometry,attempts,assetVersion:expected.version,files:expected.files,worker:run};
    })};
  }));
  const charge=billing?read(billing):null;
  if (charge) assert(Number.isFinite(charge.amount) && charge.amount>=0 &&
    /^[A-Z]{3}$/.test(charge.currency) && charge.source && Number.isFinite(charge.billedSeconds) && charge.billedSeconds>0,
    'Actual cost must come from the provider invoice or an attributable usage export');
  return {schema:'irge.pilot-cold-evidence/1',recovery:{jobId:before.id,previousAttempts:before.attempts,
    attempts:recovered.attempts,processProof:proof},backupCompared:true,offers:result,actualCost:charge,
    costStatus:charge?'provider_usage_recorded':'provider_usage_pending'};
}
async function checkRemote(input,audited,network) {
  assert.equal(audited.schema,'irge.pilot-cold-evidence/1');
  assert(network?.trim(),'Record the second network label, without addresses or credentials');
  await signIn();
  const report=[];
  for (const [index,offer] of input.offers.entries()) {
    const exact=audited.offers.find(result=>result.offerId===offer.offerId);
    assert(exact,'Missing audited offer');
    const get=client(index), route='/api/pilot/offers/'+offer.offerId;
    const started=performance.now();
    const response=await get(route);
    assert.equal(response.status,200);
    const value=await response.json();
    assert.equal(value.state,'ready');
    assert.deepEqual(value.rows.map(row=>row.geometryHash),offer.hashes);
    assert.deepEqual(value.rows.map(row=>row.jobId),offer.jobIds);
    assert.equal((await client(1-index)(route)).status,404);
    let bytes=0, files=0;
    for (const row of value.rows) {
      assert.equal(row.assetVersion,row.preview.assetVersion);
      const expected=exact.jobs.find(job=>job.id===row.jobId);
      assert.equal(row.assetVersion,expected.assetVersion);
      const assets=[row.asset.model,row.asset.roof,row.asset.illumination,...Object.values(row.preview.images)];
      for (const item of assets) {
        const name=new URL(item.url,pilotOrigin()).pathname.split('/').pop();
        assert.equal(item.sha256,expected.files[name]?.sha256);
        assert.equal(item.byteLength,expected.files[name]?.byteLength);
        const file=await get(item.url);
        assert.equal(file.status,200);
        const body=Buffer.from(await file.arrayBuffer());
        assert.equal(body.length,item.byteLength);
        assert.equal(sha(body),item.sha256);
        bytes+=body.length; files++;
      }
      assert.equal((await client(1-index)(assets[0].url)).status,404);
    }
    report.push({area:offer.area,files,bytes,millis:Math.round(performance.now()-started),
      assetVersions:value.rows.map(row=>row.assetVersion)});
  }
  return {schema:'irge.pilot-second-network/1',network,observedAt:new Date().toISOString(),offers:report};
}

async function main() {
  const [mode,...args]=process.argv.slice(2);
  if (mode==='preflight') { console.log(JSON.stringify(planned(start()),null,2));return; }
  if (mode==='submit') { await requestOffers(args[0]);return; }
  if (mode==='before-stop') { interrupted(read(args[0]),args[1],args[2]);return; }
  if (mode==='status') { console.log(JSON.stringify(inspectJob(read(args[0]),args[1])));return; }
  if (mode==='audit') {
    const [input,before,restored,firstLog,secondLog,processProof,output,billing]=args;
    record(output,audit(read(input),read(before),path.resolve(restored),[firstLog,secondLog],processProof,billing));return;
  }
  if (mode==='second-network') { record(args[2],await checkRemote(read(args[0]),read(args[1]),args[3]));return; }
  throw Error('See COLD_ACCEPTANCE.md for the acceptance commands');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
