'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const checkpoint = '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4';
const description = 'Нас трое, 72 м², 2 спальни, 1 санузел, нужна котельная.';
const roles = ['exterior', 'interior'];
const models = ['model', 'roof', 'illumination'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const step = { timeout: 45_000 };

async function writeJson(file, data) {
  const next = file + '.new';
  await fs.writeFile(next, JSON.stringify(data, null, 2) + '\n');
  await fs.rename(next, file);
}

async function questionnaire(page, origin, requestId) {
  if (requestId) await page.route(new URL('/api/plans/match', origin).href, route => {
    const normal = route.request().postDataJSON();
    return route.continue({ postData: JSON.stringify({ ...normal, requestId }) });
  });
  await page.goto(origin);
  await page.locator('#describeOpen').click();
  await page.locator('#houseDescription').fill(description);
  await page.locator('#describeForm button[type=submit]').click();
  await page.locator('#intakeRate').fill('300000');
  await page.locator('#intakeLimits summary').click();
  await page.locator('#intakeWidth').fill('20');
  await page.locator('#intakeDepth').fill('20');
  const startedAt = Date.now();
  const [response] = await Promise.all([
    page.waitForResponse(res => new URL(res.url()).pathname === '/api/plans/match', step),
    page.locator('#projectIntake button[type=submit]').click()
  ]);
  assert.equal(response.status(), 200);
  const request = response.request().postDataJSON();
  assert.deepEqual(request.brief, { area: 72, bed: 2, bath: 1, utility: true });
  assert.deepEqual(request.options, { width: 20, depth: 20, allowRotation: false });
  return { request, offer: await response.json(), startedAt, responseMs: Date.now() - startedAt };
}

async function json(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
  assert.equal(response.status, 200, String(url));
  return response.json();
}

function learnedOffer(offer, House) {
  assert.equal(offer.rows.length, 5);
  assert.equal(offer.houseJobs.length, 5);
  assert.equal(offer.initialCount, 0);
  assert.equal(offer.newCount, 5);
  const rows = offer.rows.map((row, i) => {
    const spec = House.validate(House.fromPlan(row.plan));
    assert.equal(row.generation.kind, 'learned');
    assert.equal(row.generation.checkpointSha256, checkpoint);
    assert.equal(row.generation.geometryHash, spec.hash);
    assert.equal(row.generation.rehearsal, false);
    const entry = offer.houseJobs[i];
    assert.equal(entry.planId, row.id);
    assert.equal(entry.geometryHash, spec.hash);
    assert.equal(entry.job.geometryHash, spec.hash);
    return { id: row.id, jobId: entry.job.id, spec, generation: row.generation };
  });
  assert.equal(new Set(rows.map(row => row.spec.hash)).size, 5);
  assert.equal(new Set(rows.map(row => row.jobId)).size, 5);
  return rows;
}

async function screenshotPlans(page, out) {
  await page.locator('#offerProgressBar').waitFor(step);
  if (!await page.locator('#offerGallery').isVisible()) await page.locator('#offerBrowse').click();
  assert.equal(await page.locator('.offer-origin').getByText('План от обученной модели', { exact: true }).count(), 5);
  await page.screenshot({ path: path.join(out, '01-five-plans.png') });
}

async function checkFile(origin, descriptor, method = 'GET') {
  const asset = new URL(descriptor.url, origin);
  assert.equal(asset.origin, origin);
  const response = await fetch(asset, { method, signal: AbortSignal.timeout(45_000) });
  assert.equal(response.status, 200, asset.href);
  const validator = response.headers.get('etag');
  assert(validator?.includes(descriptor.sha256));
  assert.equal(Number(response.headers.get('content-length')), descriptor.byteLength);
  if (method === 'GET') assert.equal(sha(Buffer.from(await response.arrayBuffer())), descriptor.sha256);
  else await response.body?.cancel();
  const cached = await fetch(asset, { headers: { 'If-None-Match': validator }, signal: AbortSignal.timeout(30_000) });
  assert.equal(cached.status, 304);
  return { ...descriptor, validator, conditionalStatus: cached.status };
}

async function verifyAll(origin, seed, status, method) {
  return Promise.all(seed.rows.map(async (row, i) => {
    const { spec, jobId, generation } = row;
    const exact = await json(new URL('/api/houses/resolve', origin), {
      method:'POST', headers:{ 'content-type':'application/json' },
      body:JSON.stringify({ offerKey:seed.offerKey, planId:row.id })
    });
    assert.equal(exact.status, 'asset');
    assert.equal(exact.job.id, jobId);
    assert.equal(exact.geometryHash, spec.hash);
    assert.deepEqual(exact.houseSpec, spec);
    assert.deepEqual(exact.generation, generation);
    const assetVersion = sha(JSON.stringify(['irge.pbr-bundle/1', spec.hash,
      ...models.map(role => exact.asset[role].sha256)]));
    assert.equal(exact.assetVersion, assetVersion);
    assert.equal(status[i].assetVersion, assetVersion);
    assert.deepEqual(exact.preview, status[i].preview);
    const files = {};
    for (const role of models) {
      assert.equal(exact.asset[role].url, '/api/house-assets/' + spec.hash + '/' +
        { model:'baked.glb', roof:'roof.glb', illumination:'illumination.png' }[role]);
      files[role] = await checkFile(origin, exact.asset[role], method);
    }
    for (const role of roles) {
      const image = exact.preview.images[role];
      assert.equal(image.url, '/api/house-previews/' + spec.hash + '/' + assetVersion + '/' + image.sha256 + '.webp');
      assert.equal(image.width, 1200);
      assert.equal(image.height, 750);
      files[role] = await checkFile(origin, image);
    }
    return { geometryHash:spec.hash, jobId, generation, assetVersion, files };
  }));
}

async function statuses(origin, rows) {
  return Promise.all(rows.map(async row => {
    const { job } = await json(new URL('/api/house-jobs/' + row.jobId, origin));
    assert.equal(job.id, row.jobId);
    assert.equal(job.geometryHash, row.spec.hash);
    return job;
  }));
}

function isReady(job) { return job.status === 'ready' && job.preview?.status === 'ready'; }

async function watch(origin, seed, out) {
  const transitions = [];
  let previous = '';
  let ready;
  while (Date.now() - seed.startedAt < 75 * 60_000) {
    const jobs = await statuses(origin, seed.rows);
    const states = jobs.map(job => ({ stage: job.stage, preview: job.preview?.status, attempt: job.attempt }));
    const mark = JSON.stringify(states);
    if (mark !== previous) {
      previous = mark;
      const ms = Date.now() - seed.startedAt;
      transitions.push({ ms, states });
      console.log(Math.round(ms / 1000) + 's', states.map(row => row.stage + '/' + row.preview).join(' '));
      await writeJson(path.join(out,'live-progress.json'), transitions);
    }
    if (jobs.some(job => job.status === 'failed')) throw Error('Factory failed: ' + JSON.stringify(jobs));
    if (jobs.every(isReady)) { ready = jobs; break; }
    await delay(2500);
  }
  assert(ready, 'Timed out waiting for the five original Factory jobs');
  const assets = await verifyAll(origin, seed, ready, 'GET');
  await writeJson(path.join(out, 'fresh-results.json'), { elapsedMs: Date.now() - seed.startedAt, transitions, assets });
}

async function verifyCached(origin, seed, fresh, method) {
  const health = await json(new URL('/healthz', origin));
  assert.equal(health.generation, 'offline');
  const jobs = await statuses(origin, seed.rows);
  assert(jobs.every(job => isReady(job) && !job.workerOnline));
  const assets = await verifyAll(origin, seed, jobs, method);
  assert.deepEqual(assets, fresh.assets);
  return assets;
}
async function replay(origin, release, out, seed) {
  const started = Date.now();
  const fresh = JSON.parse(await fs.readFile(path.join(out,'fresh-results.json'),'utf8'));
  const assets = await verifyCached(origin, seed, fresh, 'HEAD');
  const House = require(path.join(release,'release/backend/house-spec.cjs'));
  const { chromium } = require(path.join(release,'viewer/source/node_modules/playwright-core'));
  const cachedApiMs = Date.now() - started;
  const browser = await chromium.launch({ channel:'chrome', args:['--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const recordings = [];
  let cachedMatchMs;
  try {
    for (const [index, row] of seed.rows.entries()) {
      const page = await browser.newPage({ viewport:{width:1440,height:900}, reducedMotion:'reduce' });
      try {
        const transfers = new Set();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => {
          const name = new URL(request.url()).pathname;
          if (name.startsWith('/api/house-assets/')) transfers.add(name);
        });
        const result = await questionnaire(page, origin, seed.request.requestId);
        cachedMatchMs ??= result.responseMs;
        assert(result.offer.reused);
        assert.equal(result.offer.key, seed.offerKey);
        assert.deepEqual(learnedOffer(result.offer, House), seed.rows);
        await page.locator('#offerProgressBar').waitFor(step);
        if (!await page.locator('#offerGallery').isVisible()) await page.locator('#offerBrowse').click();
        const card = page.locator('[data-offer-index="' + index + '"]');
        await page.locator('#offerViewModes [data-preview=exterior]').click();
        await card.locator('.offer-photo:visible').waitFor(step);
        if (index === 0) await page.screenshot({path:path.join(out,'02-cached-facades.png')});
        await page.locator('#offerViewModes [data-preview=interior]').click();
        await card.locator('.offer-photo:visible').waitFor(step);
        if (index === 0) await page.screenshot({path:path.join(out,'03-cached-interiors.png')});
        assert.equal(transfers.size, 0);
        const pickAt = Date.now();
        const [response] = await Promise.all([
          page.waitForResponse(res => new URL(res.url()).pathname === '/api/houses/resolve', step),
          card.locator('.offer-explore').click()
        ]);
        const exact = await response.json();
        assert.equal(exact.geometryHash, row.spec.hash);
        assert.equal(exact.assetVersion, assets[index].assetVersion);
        assert.deepEqual(exact.generation, row.generation);
        await page.locator('#liveHouse[data-visible=true]').waitFor(step);
        const frame = page.frames().find(item => new URL(item.url()).pathname === '/viewer/irge.html');
        assert(frame);
        await frame.waitForFunction(hash => window.__irgeView?.()?.source === hash && window.__irgeView().lightmapped,
          row.spec.hash, step);
        const firstFrameMs = Date.now() - pickAt;
        await page.locator('#toWalk').click();
        await frame.waitForFunction(() => window.__irgeView().mode === 'walk', null, step);
        const living = row.spec.p.rooms.findIndex(room => room.t === 'living');
        const rooms = frame.locator('#rooms-picker');
        if (!await rooms.evaluate(node => node.open)) await rooms.locator('summary').click();
        await frame.locator('#map').getByRole('button', {name:row.spec.p.rooms[living].n,exact:true}).click();
        await frame.waitForFunction(living => window.__irgeView().room === living, living, step);
        await page.screenshot({path:path.join(out,'walk-' + (index + 1) + '.png')});
        await page.locator('#toFlight').click();
        await frame.waitForFunction(() => window.__irgeView().mode === 'fly', null, step);
        await page.locator('#toDollhouse').click();
        await frame.waitForFunction(() => !window.__irgeView().roofVisible, null, step);
        assert.deepEqual([...transfers].sort(), models.map(role => exact.asset[role].url).sort());
        assert.deepEqual(errors, []);
        recordings.push({ hash:row.spec.hash, jobId: row.jobId, firstFrameMs, walk:true, flight:true, cutaway:true, assetRequests:transfers.size });
        console.log('PASS saved scene ' + (index + 1) + ' reopened exactly with walkthrough and flight');
      } finally { await page.close(); }
    }
    await writeJson(path.join(out,'offline-replay.json'), {
      blenderOffline:true, cachedApiMs, cachedMatchMs, browser:browser.version(), assets, walkthroughs:recordings
    });
  } finally { await browser.close(); }
}

async function main() {
  const [mode, suppliedOrigin, suppliedRelease, suppliedOut] = process.argv.slice(2);
  assert(['submit','watch','replay','cache'].includes(mode) && suppliedOrigin && suppliedRelease && suppliedOut,
    'Usage: verify-five.cjs <submit|watch|replay|cache> <loopback URL> <release directory> <local evidence directory>');
  const origin = new URL(suppliedOrigin).origin;
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const release = path.resolve(suppliedRelease);
  const out = path.resolve(suppliedOut);
  await fs.mkdir(out, { recursive:true });
  const file = path.join(out,'original-offer.json');
  if (mode === 'watch') return watch(origin, JSON.parse(await fs.readFile(file,'utf8')), out);
  if (mode === 'replay') return replay(origin, release, out, JSON.parse(await fs.readFile(file,'utf8')));
  if (mode === 'cache') {
    const seed = JSON.parse(await fs.readFile(file,'utf8'));
    const fresh = JSON.parse(await fs.readFile(path.join(out,'fresh-results.json'),'utf8'));
    await verifyCached(origin, seed, fresh, 'GET');
    console.log('PASS five cached HouseSpecs, exact versions and all 25 file digests with Blender offline');
    return;
  }
  await assert.rejects(fs.stat(file), { code:'ENOENT' });
  const House = require(path.join(release,'release/backend/house-spec.cjs'));
  const { chromium } = require(path.join(release, 'viewer/source/node_modules/playwright-core'));
  const browser = await chromium.launch({ channel:'chrome', args:['--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport:{width:1440,height:900}, reducedMotion:'reduce' });
    const scene = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/house-assets/')) scene.push(request.url());
    });
    const result = await questionnaire(page, origin);
    assert.equal(result.offer.reused, false);
    const rows = learnedOffer(result.offer, House);
    assert(result.offer.houseJobs.every(row => row.job.workerOnline && ['queued','running'].includes(row.job.status)));
    const previous = require('../../research/pilot6/product-results/questionnaire/product.json');
    const previousHashes = new Set(previous.pilot6.houses.map(row => row.geometryHash));
    assert(rows.every(row => !previousHashes.has(row.spec.hash)), 'The new Q72 offer must use five previously unseen geometries');
    await writeJson(file, { request:result.request, offerKey:result.offer.key, startedAt:result.startedAt,
      matchMs:result.responseMs, rows });
    await screenshotPlans(page, out);
    assert.deepEqual(scene, []);
    assert.deepEqual(errors, []);
    console.log('PASS browser submitted five new Pilot 6 HouseSpecs; match request completed in ' + result.responseMs + ' ms');
    rows.forEach(row => console.log(row.jobId, row.spec.hash));
  } finally { await browser.close(); }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
