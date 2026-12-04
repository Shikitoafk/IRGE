'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

const [url, out, dependency, mode = 'qa'] = process.argv.slice(2);
const { chromium } = require(dependency);
const origin = new URL(url).origin;
const viewport = { width: 1440, height: 900 };
const rehearsal = origin + '/?competition=rehearsal';
const timeout = { timeout: 60_000 };
const isMatch = request => new URL(request.url()).pathname === '/api/plans/match';

async function checkStart(page, href) {
  const apiCalls = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiCalls.push(request.url());
  });
  await page.goto(href);
  await page.locator('#welcome:modal').waitFor(timeout);
  assert.equal(await page.locator('#introQuestion').textContent(), 'Сколько этажей в вашем доме?');
  assert.equal(await page.locator('#introNext').isDisabled(), true);
  assert.equal(await page.locator('#introChoices [aria-pressed=true]').count(), 0);
  assert.equal(await page.locator('#frontDoor').isVisible(), true);
  assert.match(await page.locator('#welcome').evaluate(dialog =>
    getComputedStyle(dialog, '::backdrop').backdropFilter), /blur\(/);
  assert.equal(await page.locator('#customerOffer').isVisible(), false);
  assert.equal(await page.locator('#workspace').isVisible(), false);
  assert.equal(await page.locator('#offerCards > *').count(), 0);
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)
    .filter(key => key !== 'irge-customer-visited-v1')), []);
  assert.deepEqual(apiCalls, []);
  return apiCalls;
}

async function fillBrief(page, { area, plot, pace = 0 }) {
  const answer = async name => {
    await page.locator('#introChoices').getByRole('button', { name, exact: true }).click();
    await sleep(pace);
    await page.locator('#introNext').click();
  };
  await answer('Один этаж');
  await answer('Трое');
  await page.locator('#introDetail').fill(String(area));
  await sleep(pace);
  await page.locator('#introNext').click();
  await answer('Две');
  await answer('Один');
  await answer('Нужна');
  if (!plot) return;
  await page.locator('#intakeRate').fill('300000');
  await page.locator('#intakeLimits summary').click();
  await page.locator('#intakeWidth').fill('20');
  await page.locator('#intakeDepth').fill('20');
}

async function submit(page) {
  const [response] = await Promise.all([
    page.waitForResponse(response => isMatch(response.request()), timeout),
    page.locator('#projectIntake button[type=submit]').click()
  ]);
  assert(response.ok());
  const match = await response.json();
  assert.equal(match.rows.length, 5);
  assert.equal(new Set(match.rows.map(row => row.id)).size, 5);
  await page.locator('#offerCards > article').last().waitFor({ state: 'attached', ...timeout });
  return { request: response.request().postDataJSON(), reused: match.reused };
}

async function verify(browser) {
  const standard = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  try {
    const page = await standard.newPage();
    const apiCalls = await checkStart(page, origin + '/');
    await page.screenshot({ path: path.join(out, 'first-visit.png') });
    await page.locator('#introClose').click();
    assert.equal(await page.locator('#customerOffer').isVisible(), false);
    assert.equal(await page.locator('#workspace').isVisible(), false);
    await page.locator('#guidedBrief').click();
    await fillBrief(page, { area: 84, plot: false });
    assert.deepEqual(apiCalls, []);
    const normal = await submit(page);
    assert.equal(normal.request.brief.area, 84);
    assert.equal(normal.reused, false);
    assert.equal(await page.locator('#offerCompetitionNote').isVisible(), false);
    assert.equal(await page.locator('#workspace').isVisible(), false);
  } finally { await standard.close(); }

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce'
  });
  try {
    const page = await mobile.newPage();
    await checkStart(page, origin + '/');
    await page.screenshot({ path: path.join(out, 'first-visit-mobile.png') });
    const [response] = await Promise.all([
      page.waitForResponse(response => isMatch(response.request()), timeout),
      page.locator('#preparedOfferLink').click()
    ]);
    assert.equal((await response.json()).reused, true);
    await page.locator('#offerCompetitionNote').waitFor(timeout);
    await page.locator('[data-offer-index="3"] .offer-approve').click(timeout);
    await page.locator('#workspace').waitFor(timeout);
    await page.locator('#brandHome').click();
    await page.waitForURL(origin + '/');
    await page.locator('#frontDoor').waitFor(timeout);
    assert.equal(await page.locator('#customerOffer').isVisible(), false);
    assert.equal(await page.locator('#workspace').isVisible(), false);
    assert.equal(await page.locator('#savedProjectsOpen').isVisible(), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('shanyraq-brief-v1')), null);
    await page.evaluate(() => {
      for (const key of ['shanyraq-brief-v1', 'irge-project-versions-v1']) {
        const demoValue = localStorage.getItem(key + ':competition');
        if (!demoValue) throw new Error('Expected an isolated demonstration record');
        localStorage.setItem(key, demoValue);
      }
      localStorage.removeItem('irge-customer-visited-v1');
    });
    await page.reload();
    await page.locator('#welcome:modal').waitFor(timeout);
    assert.equal(await page.locator('#customerOffer').isVisible(), false);
    assert.equal(await page.locator('#workspace').isVisible(), false);
    assert.equal(await page.locator('#savedProjectsOpen').isVisible(), false);
  } finally { await mobile.close(); }
}

async function verifyRehearsal(browser, record) {
  const context = await browser.newContext({
    viewport,
    ...(record ? { recordVideo: { dir: out, size: viewport } } : { reducedMotion: 'reduce' })
  });
  try {
    const page = await context.newPage();
    const apiCalls = await checkStart(page, rehearsal);
    const start = Date.now();
    await page.locator('#rehearsalNote').waitFor(timeout);
    if (record) await sleep(3000);
    await fillBrief(page, { area: 72, plot: true, pace: record ? 1600 : 0 });
    if (record) await sleep(2000);
    assert.deepEqual(apiCalls, []);
    const replay = await submit(page);
    assert.equal(replay.request.brief.area, 72);
    assert.equal(replay.request.options.width, 20);
    assert.equal(replay.request.options.depth, 20);
    assert.equal(replay.reused, true);
    await page.locator('#offerCompetitionNote').waitFor(timeout);
    await page.locator('#offerGallery').waitFor(timeout);
    await page.locator('.offer-photo:not([hidden])').last().waitFor(timeout);
    await page.screenshot({ path: path.join(out, 'rehearsal-results.png') });
    if (record) {
      await sleep(Math.max(0, 32_000 - (Date.now() - start)));
      const video = page.video();
      await context.close();
      const capture = path.join(out, 'rehearsal-capture.webm');
      await video.saveAs(capture);
      assert((await fs.stat(capture)).size > 0, 'Expected a playable screen recording');
    }
    await fs.writeFile(path.join(out, 'rehearsal.json'), JSON.stringify({
      initialStorage: 'empty', preSubmitApiRequests: 0, replay
    }, null, 2) + '\n');
  } finally { await context.close(); }
}

(async () => {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    if (mode !== 'record') await verify(browser);
    await verifyRehearsal(browser, mode === 'record');
    console.log('PASS clean entry, onboarding-first competition rehearsal and exact reuse disclosure');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
