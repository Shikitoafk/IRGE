'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');

const [mode, origin, release, directory] = process.argv.slice(2);
const { chromium } = require(path.resolve(release,'viewer/source/node_modules/playwright-core'));
const evidence = path.resolve(directory);
const gate = `${origin}/api/generation-health`;
const offerApi = `${origin}/api/premium-offer`;
const endpoint = (url, opts) => fetch(url,{...opts,signal:AbortSignal.timeout(30000)});
const bearer = token => ({authorization:'Bearer ' + token});
const sha = data => createHash('sha256').update(data).digest('hex');
const json = async (name,data) => fs.writeFile(path.join(evidence,name),JSON.stringify(data,null,2)+'\n');

async function demo(browser) {
  assert.deepEqual(await (await endpoint(gate)).json(),{mode:'demo',blender:false,capture:false,canSubmit:false});
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const errors = [], submissions = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('request',req => { if (new URL(req.url()).pathname === '/api/plans/match') submissions.push(req.method()); });
  try {
    await page.goto(origin);
    await page.getByText('Демонстрационный режим.',{exact:false}).waitFor();
    assert.equal(new URL(page.url()).search,'');
    assert.equal(await page.locator('#guidedBrief').isVisible(),false);
    assert.equal(await page.locator('#writtenBrief').isVisible(),false);
    await page.getByRole('link',{name:'Открыть демо-анкету'}).click();
    await page.locator('#welcome[open] #rehearsalNote').waitFor();
    assert.equal(new URL(page.url()).search,'?competition=rehearsal');
    assert.deepEqual(submissions,[]);
    await page.goto(`${origin}/?competition=1`);
    await page.locator('#offerGallery').waitFor({timeout:30000});
    assert.equal(new URL(page.url()).search,'?competition=1');
    assert.deepEqual(submissions,['POST']);
    assert.deepEqual(errors,[]);
    await page.screenshot({path:path.join(evidence,'demo-prepared-gallery.png')});
    console.log('PASS demo landing, questionnaire-first rehearsal and explicit prepared gallery in Chromium touch mode');
  } finally { await page.close(); }
}

async function submit(browser) {
  const readiness = await (await endpoint(gate)).json();
  assert.deepEqual(readiness,{mode:'live',blender:true,capture:true,canSubmit:true});
  const page = await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors = [], sceneRequests = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => { if (req.url().includes('/api/house-assets/')) sceneRequests.push(req.url()); });
  try {
    await page.goto(origin);
    await page.locator('#describeOpen').click();
    await page.locator('#houseDescription').fill('Нас трое, 85 м², 2 спальни, 1 санузел, без котельной.');
    await page.locator('#describeForm button[type=submit]').click();
    await page.locator('#intakeLimits summary').click();
    await page.locator('#intakeWidth').fill('20');
    await page.locator('#intakeDepth').fill('20');
    const start = Date.now();
    const [matched] = await Promise.all([page.waitForResponse(res => new URL(res.url()).pathname === '/api/plans/match'),
      page.locator('#projectIntake button[type=submit]').click()]);
    const firstResponseMs = Date.now() - start;
    assert.equal(matched.status(),200,await matched.text());
    const offer = await matched.json();
    const raw = matched.request().postDataJSON();
    assert.equal(raw.brief.area,85);
    assert.equal(offer.reused,false);
    assert(offer.rows.length > 0 && offer.rows.length <= 5 && offer.initialCount <= 3);
    assert.equal(offer.premium.jobs.length,offer.rows.length);
    assert.equal(new Set(offer.premium.jobs.map(job => job.geometryHash)).size,offer.rows.length);
    assert.equal(new Set(offer.premium.jobs.map(job => job.jobId)).size,offer.rows.length);
    assert(offer.premium.jobs.every(job => job.jobId));
    assert(offer.premium.eta?.samples > 0);
    const token = offer.premium.token;
    await json('private-reopen.json',{token,request:raw,key:offer.key,startedAt:start});
    await page.locator('#premiumGeneration').waitFor();
    assert.equal(await page.locator('#offerGallery').isVisible(),false);
    assert.equal(await page.locator('#technicalView,#technicalWalk').count(),0);
    assert.equal(sceneRequests.length,0);
    const bad = await endpoint(offerApi + '/notification',{method:'POST',headers:{...bearer(token),'content-type':'application/json'},
      body:JSON.stringify({email:'irge85-test@example.invalid',consent:false})});
    assert.equal(bad.status,422);
    assert.equal((await (await endpoint(offerApi,{headers:bearer(token)})).json()).offer.premium.notification,'none');
    assert.equal((await endpoint(offerApi,{headers:bearer('x'.repeat(43))})).status,404);
    await page.locator('#premiumGeneration input[type=email]').fill('irge85-test@example.invalid');
    await page.locator('#premiumGeneration input[type=checkbox]').check();
    const [subscribed] = await Promise.all([page.waitForResponse(res => res.url().endsWith('/notification')),
      page.getByRole('button',{name:'Сохранить согласие'}).click()]);
    assert.equal(subscribed.status(),202);
    // The live status independently confirms consent; Chrome may evict the submit response body.
    const enrolled = (await (await endpoint(offerApi,{headers:bearer(token)})).json()).offer.premium;
    assert.equal(enrolled.notification,'subscribed');
    assert.deepEqual(errors,[]);
    await page.screenshot({path:path.join(evidence,'85-preparation.png')});
    await json('85-submission.json',{readiness,firstResponseMs,request:raw,jobs:offer.premium.jobs,
      origins:offer.rows.map(row => ({source:row.source,generation:row.generation})),modelsBeforeReady:sceneRequests.length});
    console.log('PASS normal 85 m² questionnaire, real stage screen, secure persisted offer and explicit test consent');
  } finally { await page.close(); }
}

async function verifyFiles(offer) {
  const outputs = [];
  for (let i=0;i<offer.rows.length;i++) {
    const row = offer.rows[i], job = offer.premium.jobs[i];
    const selection = await endpoint(`${origin}/api/houses/resolve`,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({offerKey:offer.key,planId:row.id})});
    assert.equal(selection.status,200);
    const exact = await selection.json();
    assert.equal(exact.geometryHash,job.geometryHash);
    assert.deepEqual(exact.houseSpec.p,row.plan);
    assert.deepEqual(exact.generation,row.generation);
    const version = sha(JSON.stringify(['irge.pbr-bundle/1',job.geometryHash,
      exact.asset.model.sha256,exact.asset.roof.sha256,exact.asset.illumination.sha256]));
    assert.equal(exact.assetVersion,version);
    assert.equal(exact.preview.assetVersion,version);
    const files = [exact.asset.model,exact.asset.roof,exact.asset.illumination,...Object.values(exact.preview.images)];
    assert.equal(files.length,5);
    for (const descriptor of files) {
      const url = new URL(descriptor.url,origin);
      assert.equal(url.origin,origin);
      const file = await endpoint(url);
      assert.equal(file.status,200);
      const bytes = Buffer.from(await file.arrayBuffer());
      assert.equal(bytes.length,descriptor.byteLength);
      assert.equal(sha(bytes),descriptor.sha256);
      assert.equal((await endpoint(url,{headers:{'if-none-match':file.headers.get('etag')}})).status,304);
    }
    outputs.push({geometryHash:job.geometryHash,jobId:job.jobId,assetVersion:version,files:files.map(x => x.sha256)});
  }
  return outputs;
}

async function pendingReplay(browser) {
  const { token, key } = JSON.parse(await fs.readFile(path.join(evidence,'private-reopen.json')));
  const original = (await (await endpoint(offerApi,{headers:bearer(token)})).json()).offer;
  assert.equal(original.key,key);
  assert.equal(original.premium.notification,'subscribed');
  assert.notEqual(original.premium.state,'ready');
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const errors = [], models = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => { if (req.url().includes('/api/house-assets/')) models.push(req.url()); });
  try {
    const first = page.waitForResponse(res => res.url() === offerApi);
    await page.goto(`${origin}/#resume=${token}`);
    const restored = (await (await first).json()).offer;
    assert.equal(restored.key,key);
    assert.deepEqual(restored.premium.jobs.map(row=>row.jobId),original.premium.jobs.map(row=>row.jobId));
    await page.locator('#premiumGeneration').waitFor();
    assert.equal(await page.locator('#offerGallery').isVisible(),false);
    assert.equal(await page.locator('#technicalView,#technicalWalk').count(),0);
    assert.deepEqual(models,[]);
    assert.deepEqual(errors,[]);
    assert(!new URL(page.url()).hash);
    await page.screenshot({path:path.join(evidence,'85-reopen-pending.png')});
    await json('85-pending-replay.json',{checkpoint:restored.rows.filter(row=>row.generation?.kind==='learned')
      .map(row=>row.generation.checkpointSha256),health:restored.premium.health,
      jobs:restored.premium.jobs,notification:restored.premium.notification,modelRequests:models.length});
    console.log('PASS empty browser context reopened the exact pending 85 m² offer after server restart with no primitive or model requests');
  } finally { await page.close(); }
}

async function finish(browser) {
  const { token, key, startedAt } = JSON.parse(await fs.readFile(path.join(evidence,'private-reopen.json')));
  const states = [];
  let offer;
  let mark = '';
  for (let i=0;i<900;i++) {
    const loaded = await endpoint(offerApi,{headers:bearer(token)});
    assert.equal(loaded.status,200);
    ({offer} = await loaded.json());
    assert.equal(offer.key,key);
    const state = offer.premium.jobs.map(job => job.stage).join(' ');
    if (state !== mark) {
      mark = state;
      states.push({elapsedMs:Date.now()-startedAt,stages:state});
      await json('85-stages.json',states);
      console.log(state);
    }
    if (offer.premium.state === 'ready' && offer.premium.notification === 'queued_in_development_outbox') break;
    if (offer.premium.jobs.some(row => row.stage === 'failed')) throw Error('Factory failure: ' + JSON.stringify(offer.premium.jobs));
    await pause(2500);
  }
  assert.equal(offer.premium.state,'ready');
  assert.equal(offer.premium.notification,'queued_in_development_outbox');
  const outputs = await verifyFiles(offer);
  const page = await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  try {
    const first = page.waitForResponse(res => res.url() === offerApi, {timeout:45000});
    await page.goto(`${origin}/#resume=${token}`);
    const restored = await (await first).json();
    assert.equal(restored.offer.key,key);
    await page.locator('#offerGallery').waitFor({timeout:45000});
    await page.waitForFunction(total => [...document.querySelectorAll('.offer-photo')]
      .filter(img => !img.hidden && img.naturalWidth > 0).length === total,offer.rows.length,{timeout:45000});
    await page.screenshot({path:path.join(evidence,'85-reopened.png')});
    await page.locator('[data-offer-index="0"] .offer-explore').click();
    await page.locator('#liveHouse[data-visible=true]').waitFor({timeout:45000});
    const frame = page.frames().find(item => item.url().includes('/viewer/irge.html'));
    await frame.waitForFunction(hash => window.__irgeView?.().source===hash&&window.__irgeView().lightmapped,
      outputs[0].geometryHash,{timeout:45000});
    await page.locator('#toWalk').click();
    await frame.waitForFunction(() => window.__irgeView().mode === 'walk',null,{timeout:45000});
    await page.screenshot({path:path.join(evidence,'85-walk.png')});
    await json('85-final.json',{outputs,states,notification:offer.premium.notification,verifiedAndReopened:true});
    console.log('PASS complete exact 85 m² offer, verified assets, development outbox, resume and real walkthrough');
  } finally { await page.close(); }
}

async function offlineReplay(browser) {
  assert.deepEqual(await (await endpoint(gate)).json(),{mode:'live',blender:false,capture:false,canSubmit:false});
  const { token, key } = JSON.parse(await fs.readFile(path.join(evidence,'private-reopen.json')));
  const previous = JSON.parse(await fs.readFile(path.join(evidence,'85-final.json')));
  const { offer } = await (await endpoint(offerApi,{headers:bearer(token)})).json();
  assert.equal(offer.key,key);
  assert.equal(offer.premium.state,'ready');
  assert.equal(offer.premium.notification,'queued_in_development_outbox');
  assert.deepEqual(await verifyFiles(offer),previous.outputs);
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  try {
    await page.goto(`${origin}/#resume=${token}`);
    await page.locator('#offerGallery').waitFor({timeout:45000});
    assert.equal(await page.locator('.offer-explore:enabled').count(),offer.rows.length);
    assert.equal(await page.locator('#technicalView').count(),0);
    await page.screenshot({path:path.join(evidence,'85-offline-worker-replay.png')});
    await json('85-offline-worker-replay.json',{worker:offer.premium.health,ready:offer.premium.ready,
      outputs:previous.outputs,notification:offer.premium.notification});
    console.log('PASS all 25 exact bytes and ready gallery after restart with both workers offline');
  } finally { await page.close(); }
}

async function main() {
  const tasks = {demo,submit,pending:pendingReplay,finish,offline:offlineReplay};
  assert(Object.hasOwn(tasks,mode),'Usage: verify-browser.cjs <demo|submit|pending|finish|offline> <origin> <package> <evidence>');
  await fs.mkdir(evidence,{recursive:true});
  const browser = await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try { await tasks[mode](browser); }
  finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode=1; });
