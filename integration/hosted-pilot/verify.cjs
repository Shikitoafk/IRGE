'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { performance } = require('node:perf_hooks');
const { setTimeout:delay } = require('node:timers/promises');
const { DatabaseSync } = require('node:sqlite');
const { createPilot } = require('./server.cjs');
const { openStore } = require('./store.cjs');
const { transport } = require('./worker.cjs');
const { hardware,checkpoint,limits,sha } = require('./runtime.cjs');
const { customerWeb } = require('./customer-web.cjs');

const [root,q72,a85,data,manifestDigest] = process.argv.slice(2).map((arg,index) => index<4?path.resolve(arg):arg);
assert(root && q72 && a85 && data && manifestDigest,'Usage: verify.cjs <CORE release> <synthetic Q72 data> <synthetic 85 data> <new scratch directory> <CORE manifest digest>');
const viewerRoot=process.env.IRGE_PILOT_VIEWER;
assert(viewerRoot,'Build the versioned viewer pair and set IRGE_PILOT_VIEWER');
const {IRGE_TEST_TLS_KEY:tlsKey,IRGE_TEST_TLS_CERT:tlsCert}=process.env;
assert.equal(Boolean(tlsKey),Boolean(tlsCert));
const origin = (tlsKey?'https:':'http:')+'//127.0.0.1:'+String(process.env.IRGE_TEST_PORT || 18896);
const parse = file => JSON.parse(fs.readFileSync(file));
let clock = Date.now();
let server, proxy;
const now=()=>clock;
const proof = {fixtureBytes:true,blenderLaunched:false,offers:[],workerRecovery:{},checks:[]};
const integrated = process.env.IRGE_TEST_CUSTOMER_UI==='1';
const customerSite = integrated?customerWeb(path.resolve(__dirname,'../..'),root):undefined;

function fixture(directory,requestFile) {
  const {request}=parse(path.join(directory,'evidence',requestFile));
  const db = new DatabaseSync(path.join(directory,'factory/factory.sqlite'),{readOnly:true});
  const rows = db.prepare("SELECT id,output FROM jobs WHERE state='built'").all();
  db.close();
  const byHash = new Map(rows.map(row => {
    const hash=row.id.slice('house-'.length);
    const bundle=path.join(directory,'factory/bundles',JSON.parse(row.output).artifactId,row.id);
    const version=fs.readdirSync(path.join(directory,'previews',hash),{withFileTypes:true})
      .find(entry=>entry.isDirectory() && fs.existsSync(path.join(directory,'previews',hash,entry.name,'house-preview.json'))).name;
    return [hash,{bundle,preview:path.join(directory,'previews',hash,version)}];
  }));
  return {request,byHash};
}
async function start(verified) {
  server=createPilot({root,data,publicOrigin:origin,manifestDigest:verified?manifestDigest:undefined,viewerRoot,now,customerSite});
  server.listen(tlsKey?0:Number(new URL(origin).port),'127.0.0.1');
  await once(server,'listening');
  if (tlsKey) {
    proxy=https.createServer({key:fs.readFileSync(tlsKey),cert:fs.readFileSync(tlsCert)},(req,res)=>{
      const next=http.request({hostname:'127.0.0.1',port:server.address().port,path:req.url,headers:req.headers,method:req.method},upstream=>{
        res.writeHead(upstream.statusCode,upstream.headers);
        upstream.pipe(res);
      });
      next.on('error',()=>res.destroy());
      req.pipe(next);
    });
    proxy.listen(Number(new URL(origin).port),'127.0.0.1');
    await once(proxy,'listening');
  }
  await delay(350); // Let Node's client discard any sockets closed by the prior listener.
}
async function stop() {
  if (proxy?.listening) {
    const closed=once(proxy,'close');
    proxy.close();
    proxy.closeAllConnections();
    await closed;
  }
  if (!server?.listening) return;
  const closed=once(server,'close');
  server.close();
  await closed;
}
async function call(route,{cookie,body,method,expected=200,headers={}}={}) {
  const result=await fetch(origin+route,{method:method ?? (body!==undefined?'POST':'GET'),headers:{connection:'close',...headers,
    ...(body!==undefined && {'content-type':'application/json',origin}),
    ...(cookie && {cookie})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await result.json();
  assert.equal(result.status,expected,JSON.stringify(value));
  return {value,headers:result.headers};
}
const offers='/api/pilot/offers', invitations='/api/pilot/invitation';
function leaseRoute({jobId},action) { return `jobs/${jobId}/${action}`; }
async function main() {
  fs.mkdirSync(data);
  const operator=openStore(data,now);
  const alice=operator.addInvite(1), bob=operator.addInvite(2);
  const worker1=operator.addWorker(), worker2=operator.addWorker();
  operator.close();
  const samples=[fixture(q72,'original-offer.json'),fixture(a85,'private-reopen.json')];
  await start(true);
  await call(offers,{expected:401});
  await call('/api/worker/lease',{method:'POST',expected:401});
  await call(invitations,{method:'POST',headers:{origin:'https://elsewhere.invalid','content-type':'application/json'},expected:403});
  async function signIn(code) {
    const result=await call(invitations,{body:{code},expected:201});
    const header=result.headers.get('set-cookie');
    assert.match(header,/HttpOnly/);assert.match(header,/SameSite=Strict/);
    if (tlsKey) assert.match(header,/^__Host-irge-pilot=.*; Secure$/);
    return header.split(';')[0];
  }
  const cookies=[await signIn(alice.code),await signIn(bob.code)];
  await call(invitations,{body:{code:alice.code},expected:401});
  assert.equal((await call(offers,{body:samples[0].request,cookie:cookies[0],expected:503})).value.error,'generation_workers_unavailable');
  const firstWorker=transport(origin,worker1.token);
  const nextWorker=transport(origin,worker2.token);
  await assert.rejects(firstWorker('heartbeat',{body:{...hardware,samples:64}}),{status:422});
  await firstWorker('heartbeat',{body:hardware});
  for (const [index,sample] of samples.entries()) {
    const cookie=cookies[index], started=performance.now();
    const {value}=await call(offers,{cookie,body:sample.request,expected:201});
    sample.offer=value;
    assert.equal(value.total,5);
    assert.equal(value.ready,0);
    assert.equal(new Set(value.rows.map(row=>row.geometryHash)).size,5);
    assert(value.rows.every(row=>sample.byHash.has(row.geometryHash) && row.houseSpec.hash===row.geometryHash));
    const learned=value.rows.filter(row=>row.generation?.kind==='learned');
    const catalog=value.rows.filter(row=>row.source==='initial');
    assert.equal(learned.length,index===0?5:2);
    assert.equal(catalog.length,index===0?0:3);
    for (const row of learned) assert.equal(row.generation.checkpointSha256,checkpoint);
    const same=(await call(offers,{cookie,body:sample.request})).value;
    assert.equal(same.offerId,value.offerId);
    assert.deepEqual(same.rows.map(row=>row.jobId),value.rows.map(row=>row.jobId));
    const conflicting = {...sample.request,brief:{...sample.request.brief,area:sample.request.brief.area+1}};
    await call(offers,{cookie,body:conflicting,expected:409});
    await call(offers+'/'+value.offerId,{cookie:cookies[1-index],expected:404});
    await call(offers+'/'+value.offerId+'/jobs/'+value.rows[0].jobId+'/retry',{body:{},cookie:cookies[1-index],expected:404});
    proof.offers.push({area:sample.request.brief.area,planningAndAdmissionMs:Math.round(performance.now()-started),
      catalog:catalog.length,learned:learned.length,hashes:value.rows.map(row=>row.geometryHash),bytes:0,assets:0});
    clock+=100;
  }
  await call(offers,{cookie:cookies[0],body:{...samples[0].request,requestId:randomUUID()},expected:429});
  await call(offers,{cookie:cookies[1],body:{...samples[1].request,requestId:randomUUID()},expected:409});
  await call(offers,{cookie:cookies[1],body:{...samples[1].request,photo:'private-image'},expected:422});
  const {assignment:interrupted}=await firstWorker('lease');
  await firstWorker(leaseRoute(interrupted,'advance'),{lease:interrupted.lease,body:{stage:'baking'}});
  await assert.rejects(firstWorker('lease'),{status:409});
  clock+=46000;
  await stop();
  await start(false);
  const stalled=(await call(offers+'/'+samples[0].offer.offerId,{cookie:cookies[0]})).value;
  assert.equal(stalled.state,'paused');
  assert(stalled.rows.some(row=>row.jobId===interrupted.jobId&&row.stage==='queued'));
  await nextWorker('heartbeat',{body:hardware});
  await assert.rejects(firstWorker(leaseRoute(interrupted,'complete'),{lease:interrupted.lease}),{status:409});
  for (let i=0;i<10;i++) {
    const {assignment}=await nextWorker('lease');
    const {houseSpec:spec,jobId,lease}=assignment;
    const index=samples.findIndex(sample=>sample.byHash.has(spec.hash));
    const sample=samples[index];
    const from=sample.byHash.get(spec.hash), target=sample.offer.rows.find(row=>row.jobId===jobId);
    assert.equal(target.geometryHash,spec.hash);
    if (i===0) {
      assert.equal(jobId,interrupted.jobId);assert.notEqual(lease,interrupted.lease);
      proof.workerRecovery={sameJobId:true,fencedExpiredCompletion:true,stagedAgainAfterApiRestart:true};
      await nextWorker(leaseRoute(assignment,'fail'),{lease,body:{code:'interrupted'}});
      const retry=offers+'/'+sample.offer.offerId+'/jobs/'+jobId+'/retry';
      await call(retry,{cookie:cookies[index],body:{}});
      await call(retry,{cookie:cookies[index],body:{}});
      const again=(await nextWorker('lease')).assignment;
      assert.equal(again.jobId,jobId);
      assert.notEqual(again.lease,lease);
      assignment.lease=again.lease;
      proof.workerRecovery.explicitRetryDeduplicated=true;
    }
    const binding={lease:assignment.lease};
    await nextWorker(leaseRoute(assignment,'advance'),{...binding,body:{stage:'uploading'}});
    assert.deepEqual(Object.keys(assignment).sort(),['expires','houseSpec','jobId','lease']);
    for (const name of limits.keys()) {
      const preview=name.startsWith('poster-')||name==='house-preview.json';
      await nextWorker(leaseRoute(assignment,'files/'+name),{...binding,file:path.join(preview?from.preview:from.bundle,name)});
    }
    if (i===0) {
      const file=path.join(data,'test-bad-preview.bin'), name='poster-interior.webp';
      const bad=fs.readFileSync(path.join(from.preview,name));
      bad[bad.length-1]^=1;
      fs.writeFileSync(file,bad);
      await nextWorker(leaseRoute(assignment,'files/'+name),{...binding,file});
      await assert.rejects(nextWorker(leaseRoute(assignment,'complete'),binding),{status:422});
      await nextWorker(leaseRoute(assignment,'files/'+name),{...binding,file:path.join(from.preview,name)});
      proof.checks.push('modified preview rejected before publication');
    }
    const published=await nextWorker(leaseRoute(assignment,'complete'),binding);
    assert.deepEqual(await nextWorker(leaseRoute(assignment,'complete'),binding),published);
  }
  assert.equal((await nextWorker('lease')).assignment,null);
  const savedOffer = offers+'/'+samples[0].offer.offerId;
  const first = (await call(savedOffer,{cookie:cookies[0]})).value.rows[0];
  const confirmation = {jobId:first.jobId,assetVersion:first.assetVersion};
  const savedSelection = {...confirmation,geometryHash:first.geometryHash};
  await call(savedOffer+'/export',{cookie:cookies[0],expected:409});
  await call(savedOffer+'/selection',{cookie:cookies[1],body:confirmation,expected:404});
  await call(savedOffer+'/selection',{cookie:cookies[0],body:{...confirmation,assetVersion:'0'.repeat(64)},expected:409});
  assert.deepEqual((await call(savedOffer+'/selection',{cookie:cookies[0],body:confirmation})).value,savedSelection);
  clock+=46000;
  await stop();
  await start(false);
  assert.deepEqual((await call(savedOffer,{cookie:cookies[0]})).value.selection,savedSelection);
  await call(savedOffer+'/export',{cookie:cookies[1],expected:404});
  const exported = (await call(savedOffer+'/export',{cookie:cookies[0]})).value;
  assert.equal(exported.schema,'irge.pilot-export/1');
  for (const key of ['jobId','planId','geometryHash','assetVersion','houseSpec','asset','preview']) assert.deepEqual(exported[key],first[key]);
  proof.checks.push('owner-only exact selection and export identity persisted after restart');
  for (const [index,sample] of samples.entries()) {
    const outcome=(await call(offers+'/'+sample.offer.offerId,{cookie:cookies[index]})).value;
    assert.equal(outcome.state,'ready');
    assert.equal(outcome.ready,5);
    assert.equal(outcome.workerAvailable,false);
    for (const row of outcome.rows) {
      const assetFiles=[row.asset.model,row.asset.roof,row.asset.illumination,...Object.values(row.preview.images)];
      assert.equal(row.assetVersion,row.preview.assetVersion);
      assert.equal(row.geometryHash,row.preview.geometryHash);
      for (const item of assetFiles) {
        const download=await fetch(origin+item.url,{headers:{connection:'close',cookie:cookies[index]}});
        assert.equal(download.status,200);
        const bytes=Buffer.from(await download.arrayBuffer());
        assert.equal(bytes.length,item.byteLength);
        assert.equal(sha(bytes),item.sha256);
        assert.equal((await fetch(origin+item.url,{headers:{cookie:cookies[index],'if-none-match':download.headers.get('etag')}})).status,304);
        await call(item.url,{cookie:cookies[1-index],expected:404});
        proof.offers[index].bytes+=bytes.length;proof.offers[index].assets++;
      }
      const range=await fetch(origin+row.asset.model.url,{headers:{cookie:cookies[index],range:'bytes=0-3'}});
      assert.equal(range.status,206);assert.equal(await range.text(),'glTF');
      await call('/api/house-assets/'+row.geometryHash+'/baked.glb',{cookie:cookies[index],expected:404});
      const viewer='/viewer/irge.html?hash='+row.geometryHash+'&assetVersion='+row.assetVersion;
      await call(viewer,{cookie:cookies[1-index],expected:404});
      await call(viewer,{expected:401});
      await call(viewer.replace(row.assetVersion,'0'.repeat(64)),{cookie:cookies[index],expected:404});
      await call(row.asset.model.url.replace(row.assetVersion,'0'.repeat(64)),{cookie:cookies[index],expected:404});
    }
  }
  const operatorRead=new DatabaseSync(path.join(data,'pilot.sqlite'),{readOnly:true});
  assert.equal(operatorRead.prepare('SELECT count(*) AS n FROM jobs').get().n,10);
  assert.equal(operatorRead.prepare('SELECT count(*) AS n FROM offers').get().n,2);
  assert.equal(operatorRead.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  const target=samples[0].offer.rows[0];
  const saved=operatorRead.prepare('SELECT finished_lease FROM jobs WHERE id=?').get(target.jobId);
  operatorRead.close();
  const previewFile=path.join(data,'objects',target.jobId,saved.finished_lease,'poster-interior.webp');
  const original=fs.readFileSync(previewFile), corrupted=Buffer.from(original);
  corrupted[corrupted.length-1]^=1;
  fs.writeFileSync(previewFile,corrupted);
  try {
    const changed=(await call(offers+'/'+samples[0].offer.offerId,{cookie:cookies[0]})).value;
    assert.equal(changed.ready,4);
    assert.equal(changed.rows[0].status,'asset_unverified');
    assert.equal(changed.rows[0].preview,undefined);
    await call(savedOffer+'/selection',{cookie:cookies[0],body:confirmation,expected:409});
    await call(savedOffer+'/export',{cookie:cookies[0],expected:409});
  } finally { fs.writeFileSync(previewFile,original); }
  proof.checks.push('stored corruption drops ready count and hides unverified preview');
  if (integrated) {
    const { verifyCustomer } = require('./verify-customer.cjs');
    const originStore = openStore(data,now);
    let entry, fresh;
    try {
      entry = [alice,bob].map(({customer})=>originStore.addInvite(undefined,customer).code);
      fresh = originStore.addInvite(1).code;
    } finally { originStore.close(); }
    proof.customerBrowser = await verifyCustomer({origin,root,data,entry,fresh,samples,
      makeWorkerAvailable:()=>nextWorker('heartbeat',{body:hardware})});
    proof.checks.push('English browser redeemed invitations, reopened owner offers and exported confirmed identity');
  } else if (process.env.IRGE_TEST_BROWSER==='1') {
    const { chromium }=require(path.join(root,'viewer/source/node_modules/playwright-core'));
    const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    try {
      for (const [index,width] of [1440,390].entries()) {
        const ctx=await browser.newContext({ignoreHTTPSErrors:Boolean(tlsKey),viewport:{width,height:850},hasTouch:index===1});
        const split=cookies[index].indexOf('=');
        await ctx.addCookies([{name:cookies[index].slice(0,split),value:cookies[index].slice(split+1),url:origin,
          secure:Boolean(tlsKey),httpOnly:true,sameSite:'Strict'}]);
        const page=await ctx.newPage(), errors=[], modelRequests=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('request',req=>{
          const {pathname}=new URL(req.url());
          if (/\.(glb|png)$/.test(pathname) && pathname.startsWith('/api/')) modelRequests.push(pathname);
        });
        await page.goto(origin);
        const card=page.locator('#variants article').first();
        await page.getByText('5 из 5 готовы.').waitFor();
        await card.getByRole('button',{name:'Открыть 3D'}).click();
        await page.getByText('Детальная модель готова.').waitFor({timeout:60000});
        const frame=page.frames().find(item=>new URL(item.url()).pathname==='/viewer/irge.html');
        const offer=(await call(offers+'/'+samples[index].offer.offerId,{cookie:cookies[index]})).value;
        const row=offer.rows[0];
        await frame.waitForFunction(({hash,version})=>window.__irgeView?.()?.source===hash&&
          window.__irgeView().assetVersion===version&&window.__irgeView().lightmapped,
          {hash:row.geometryHash,version:row.assetVersion},{timeout:60000});
        assert.deepEqual(modelRequests.sort(),Object.values(row.asset).filter(entry=>entry.url).map(entry=>entry.url).sort());
        await page.getByRole('button',{name:'Прогулка',exact:true}).press('Enter',{timeout:60000});
        await frame.waitForFunction(()=>window.__irgeView?.()?.mode==='walk',null,{timeout:60000});
        await page.screenshot({path:path.join(data,`verified-walk-${width}.png`)});
        assert.deepEqual(errors,[]);
        await ctx.close();
      }
    } finally { await browser.close(); }
    proof.checks.push('desktop and touch Chromium fetched the three exact owner-only versioned files and opened the lightmapped private walk');
  }
  proof.tls=Boolean(tlsKey);
  await call('/api/pilot/logout',{cookie:cookies[0],body:{}});
  await call(offers+'/'+samples[0].offer.offerId,{cookie:cookies[0],expected:401});
  proof.checks.push('logout invalidates the durable session');
  proof.checks.push('two distinct planner offers and frozen Pilot 6 provenance','expired worker attempt fenced','duplicate retry/completion deduped',
    'owner-only offers, job actions and 50 file requests','uncached admission denied offline','quota, one active offer, idempotency',
    '50 exact authorized assets after two API restarts with conditional and range requests');
  fs.writeFileSync(path.join(data,'acceptance.json'),JSON.stringify(proof,null,2)+'\n');
  console.log(JSON.stringify({...proof,offers:proof.offers.map(({hashes,...value})=>value)},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(stop);
