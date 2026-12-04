'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const timeout = { timeout: 60000 };
const post = (page, route) => page.waitForResponse(r => new URL(r.url()).pathname === route && r.request().method() === 'POST', timeout);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function main() {
  const [base, playwright, chrome, evidenceFile, mode] = process.argv.slice(2);
  assert(base && playwright && chrome && evidenceFile,
    'Usage: node verify-five.cjs <loopback URL> <playwright-core> <chrome executable> <evidence file>');
  const origin = new URL(base).origin;
  assert(['127.0.0.1', '[::1]', 'localhost'].includes(new URL(origin).hostname), 'Use a local test server');
  assert(mode === undefined || mode === '--resume', 'Use --resume to replay a previously recorded offer');
  const previous = mode ? JSON.parse(await fs.readFile(evidenceFile, 'utf8')) : null;
  if (previous) assert.equal(previous.url, origin, 'Resume on the same loopback origin');
  const { chromium } = require(path.resolve(playwright));
  const browser = await chromium.launch({ executablePath: chrome, args: process.platform === 'win32' ?
    ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const request = async (route, options = {}, expected = 200) => {
    const url = new URL(route, origin);
    assert.equal(url.origin, origin);
    const response = await fetch(url, { signal: AbortSignal.timeout(90_000), ...options });
    assert.equal(response.status, expected, route);
    return response;
  };
  const send = async (route, body) => (await request(route, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body) })).json();
  const resolve = (offer, planId) => send('/api/houses/resolve', { offerKey: offer.key, planId });
  const snapshot = async record => {
    const pending = evidenceFile + '.' + randomUUID() + '.tmp';
    const file = await fs.open(pending, 'wx');
    try {
      await file.writeFile(JSON.stringify(record, null, 2) + '\n');
      await file.sync();
    } finally { await file.close(); }
    await fs.rename(pending, evidenceFile);
  };

  try {
    let matched;
    if (previous) {
      const requestId = previous.offerKey.split('|').at(-1);
      await page.addInitScript(saved => {
        if (!localStorage.getItem('shanyraq-brief-v1')) localStorage.setItem('shanyraq-brief-v1', JSON.stringify(saved));
      }, { ...previous.brief, family: 4, workspaceId: requestId, requestId, planId: previous.newOffer[0].planId, variant: 0 });
      [matched] = await Promise.all([post(page, '/api/plans/match'), page.goto(origin)]);
    } else {
      await page.goto(origin);
      await page.getByRole('link', { name: 'Попробовать демо', exact: true }).first().waitFor(timeout);
      await page.locator('#writtenBrief').click();
      await page.locator('#houseDescription').fill('Нас четверо, 60 м², 2 спальни, 1 санузел, без котельной.');
      await page.locator('#describeForm button[type=submit]').click();
      [matched] = await Promise.all([post(page, '/api/plans/match'), page.locator('#projectIntake button[type=submit]').click()]);
    }
    assert.equal(matched.status(), 200);
    const form = matched.request().postDataJSON();
    const offer = await matched.json();
    assert.equal(form.brief.area, 60);
    assert.equal(offer.rows.length, 5, 'Expected a synthetic brief with five compatible alternatives');
    assert(offer.initialCount <= 3);
    assert.equal(offer.houseJobs?.length, 5, 'Questionnaire must enqueue all five without selecting each row');
    assert.equal(new Set(offer.houseJobs.map(job => job.geometryHash)).size, 5);
    assert(offer.houseJobs.every((row, i) => row.planId === offer.rows[i].id));
    if (previous) {
      assert.equal(offer.reused, true);
      assert.equal(offer.key, previous.offerKey);
      assert(offer.houseJobs.every((row, i) => row.geometryHash === previous.newOffer[i].geometryHash &&
        (row.status === 'asset' || row.job?.id === previous.newOffer[i].jobId)), 'Resumed offer has the same five identities');
    } else {
      assert.equal(new Set(offer.houseJobs.map(job => job.job?.id)).size, 5);
      assert(offer.houseJobs.every(row => ['generation_queued', 'generation_running'].includes(row.status) &&
        row.job.geometryHash === row.geometryHash), 'Fresh offer must have five exact uncached Blender jobs');
    }
    const evidence = previous || { url: origin, browser: browser.version(), brief: form.brief, offerKey: offer.key,
      newOffer: offer.houseJobs.map(({ planId, geometryHash, job }) => ({ planId, geometryHash, jobId: job.id, stages: [job.stage] })),
      verified: [] };
    await snapshot(evidence);
    console.log(previous ? 'PASS same five jobs and cached offer replayed after API and worker restart' :
      'PASS normal questionnaire started five uncached jobs before opening their viewers');

    const active = new Set(evidence.newOffer);
    const deadline = Date.now() + 45 * 60_000;
    while (active.size) {
      assert(Date.now() < deadline, 'Five-house Factory acceptance timed out');
      const states = await Promise.all([...active].map(async house => [house,
        (await (await request('/api/house-jobs/' + house.jobId)).json()).job]));
      for (const [house, job] of states) {
        assert.equal(job.geometryHash, house.geometryHash);
        if (house.stages.at(-1) !== job.stage) {
          house.stages.push(job.stage);
          console.log(house.geometryHash.slice(0, 12) + ' · ' + job.stage);
        }
        if (job.status === 'failed') {
          await snapshot(evidence);
          throw Error(job.geometryHash + ' failed: ' + job.error);
        }
        if (job.status === 'ready') {
          if (!previous) assert(house.stages.includes('baking'), 'Did not observe Blender baking');
          assert(job.attempt >= 1);
          house.attempts = job.attempt;
          active.delete(house);
        }
      }
      await snapshot(evidence);
      if (active.size) await delay(2000);
    }

    const cached = await send('/api/plans/match', form);
    assert.equal(cached.key, offer.key);
    assert.equal(cached.reused, true);
    assert.deepEqual(cached.rows, offer.rows);
    assert(cached.houseJobs.every(row => row.status === 'asset'), 'All five offers must now reuse published assets');
    await page.waitForFunction(() => document.getElementById('offer3dCount')?.textContent === '3D готово у 5 из 5 вариантов', null, timeout);
    evidence.readyCards = 5;
    evidence.verified = [];
    for (const [index, row] of offer.rows.entries()) {
      const exact = await resolve(offer, row.id);
      const hash = evidence.newOffer[index].geometryHash;
      assert.equal(exact.status, 'asset');
      assert.equal(exact.assetProfile, 'pbr');
      assert.equal(exact.geometryHash, hash);
      assert.deepEqual(exact.houseSpec.p, row.plan);
      const sizes = {};
      for (const role of ['model', 'roof', 'illumination']) {
        const asset = exact.asset[role];
        assert(asset.url.startsWith('/api/house-assets/' + hash + '/'));
        const response = await request(asset.url);
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.length, asset.byteLength);
        assert.equal(digest(bytes), asset.sha256);
        const tag = response.headers.get('etag');
        assert.equal(tag, '"sha256-' + asset.sha256 + '"');
        await request(asset.url, { method: 'HEAD', headers: { 'if-none-match': tag } }, 304);
        sizes[role] = bytes.length;
      }
      await page.locator('#variants [data-v="' + index + '"]').click(timeout);
      const control = await page.locator('#resultViewer').evaluate(node => node.matches(':modal')) ? '#to3d' : '#workspaceExplore';
      await page.locator(control).click(timeout);
      await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
      const frame = page.frames().find(frame => new URL(frame.url()).pathname === '/viewer/irge.html');
      const view = () => frame.evaluate(() => window.__irgeView());
      assert.equal((await view()).source, hash);
      assert.equal((await view()).lightmapped, true);
      await page.locator('#toWalk').click();
      await frame.waitForFunction(() => window.__irgeView().mode === 'walk', null, timeout);
      const start = (await view()).position;
      await frame.locator('#screen').focus();
      await page.keyboard.down('KeyW');
      try { await frame.waitForFunction(p => Math.hypot(window.__irgeView().position[0] - p[0], window.__irgeView().position[1] - p[1]) > .15, start, timeout); }
      finally { await page.keyboard.up('KeyW'); }
      await page.locator('#toFlight').click();
      await frame.waitForFunction(() => window.__irgeView().mode === 'fly', null, timeout);
      const before = (await view()).camera[1];
      await frame.locator('#screen').focus();
      await page.keyboard.down('Space');
      try { await frame.waitForFunction(height => window.__irgeView().camera[1] > height + .15, before, timeout); }
      finally { await page.keyboard.up('Space'); }
      await page.locator('#closeScene').click();
      evidence.verified.push({ area: row.plan.area, hash, sizes, walk: true, flight: true, cache304: true });
      await snapshot(evidence);
      console.log('PASS detailed house ' + (index + 1) + '/5 · ' + hash.slice(0, 12));
    }

    const last = offer.rows.at(-1);
    const [replay] = await Promise.all([page.waitForResponse(response => {
      const { pathname } = new URL(response.url());
      if (pathname !== '/api/houses/resolve' || response.request().method() !== 'POST') return false;
      const selection = response.request().postDataJSON();
      return selection.offerKey === offer.key && selection.planId === last.id;
    }, timeout), page.reload()]);
    const reopened = await replay.json();
    assert.equal(reopened.planId, last.id);
    assert.deepEqual(reopened.houseSpec.p, last.plan);
    assert.equal(reopened.status, 'asset');
    assert.deepEqual(errors, []);
    evidence.reopened = true;
    await snapshot(evidence);
    console.log('PASS one fresh questionnaire, five verified detailed houses, same cached offers and exact saved reopening');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
