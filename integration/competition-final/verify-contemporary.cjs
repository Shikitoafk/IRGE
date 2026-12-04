'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.argv[2]);

const [origin, out, liveOrigin] = process.argv.slice(3);
const timeout = { timeout: 60_000 };
const matchPath = '/api/plans/match';
const pathname = url => new URL(url).pathname;
const matches = request => pathname(request.url()) === matchPath;
const uuid = '41c33d26-b7f5-4b67-b379-401987ab019a';

async function checkDemo(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 },
    hasTouch: width < 600, isMobile: width < 600, reducedMotion: 'reduce' });
  const snap = (page, name) => page.screenshot({ path: path.join(out, `${width}-${name}.png`) });
  const requests = [], errors = [];
  try {
    const page = await context.newPage();
    page.on('request', request => { if (matches(request)) requests.push(request); });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/');
    await page.locator('#welcome:modal #demoOnlyNote').waitFor(timeout);
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.locator('#offerCards article').count(), 0);
    assert.equal(await page.locator('#workspace').isVisible(), false);
    assert.equal(await page.locator('#introChoices [aria-pressed=true]').count(), 0);
    assert.equal(await page.locator('#projectIntake button[type=submit]').isDisabled(), true);
    assert(await page.locator('#welcome').evaluate(dialog => getComputedStyle(dialog, '::backdrop').backdropFilter.includes('blur')));
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.fonts.check('600 18px Inter','Ә Ғ Қ Ң Ұ ₸')));
    await snap(page,'demo-first-visit');
    await page.locator('#introClose').click();
    const main = await page.locator('#guidedBrief').boundingBox();
    assert(main && main.y + main.height <= (width < 600 ? 844 : 900));
    await snap(page,'landing');
    assert.equal(requests.length, 0);
    const gate = await (await page.request.get(origin + '/api/generation-health')).json();
    assert.deepEqual(gate, { mode: 'demo', blender: false, capture: false, canSubmit: false });
    const refused = await page.request.post(origin + matchPath, { data: {
      brief: { area: 85, bed: 2, bath: 1, utility: true }, options: {}, requestId: uuid
    } });
    assert.equal(refused.status(), 409);
    assert.equal((await refused.json()).error, 'demo_read_only');
    await page.goto(origin + '/?competition=rehearsal');
    await page.locator('#welcome:modal #rehearsalNote').waitFor(timeout);
    await page.locator('#describeOpen').click();
    await page.locator('#houseDescription').fill('Нас трое, 85 м², 2 спальни, 1 санузел, нужна котельная.');
    await page.locator('#describeForm button[type=submit]').click();
    await page.locator('#intakeLimits summary').click();
    await page.locator('#intakeWidth').fill('20');
    await page.locator('#intakeDepth').fill('20');
    await page.locator('#projectIntake button[type=submit]').click();
    await page.waitForFunction(() => document.getElementById('intakeLimitsError').textContent.includes('параметры подготовленного примера'),null,timeout);
    assert.equal(requests.length, 0);
    await page.locator('#intakeWishes').fill('72 м²');
    const [reply] = await Promise.all([
      page.waitForResponse(response => matches(response.request()), timeout),
      page.locator('#projectIntake button[type=submit]').click()
    ]);
    const offer = await reply.json();
    assert.equal(offer.reused,true);
    assert.equal(offer.rows.length,5);
    await page.locator('#offerGallery').waitFor(timeout);
    await page.locator('#offerCompetitionNote:visible').waitFor(timeout);
    await page.locator('.offer-photo:not([hidden])').last().waitFor(timeout);
    const study = await page.evaluate(() => window.IRGECompetitionArchitecture);
    if (study) {
      const row = offer.rows.find(item => item.generation?.geometryHash === study.geometryHash);
      assert(row);
      const reply = await page.request.post(origin + '/api/houses/resolve',{data:{offerKey:offer.key,planId:row.id}});
      const selected = await reply.json();
      assert.equal(selected.assetVersion,study.assetVersion);
      assert.equal(selected.houseSpec.hash,study.geometryHash);
      await page.getByText('Архитектурный вариант · дерево и известняк',{exact:true}).waitFor(timeout);
    }
    await snap(page,'q72-rehearsal');
    if (width >= 600) {
      const files = '**/api/house-assets/**';
      await page.route(files, route => route.abort());
      await page.locator('[data-offer-index="3"] .offer-explore').click();
      await page.locator('#resultViewer[data-asset-state="failed"]').waitFor(timeout);
      for (const selector of ['#view','#technicalView','#technicalWalk','#assetQuality']) {
        assert.equal(await page.locator(selector).isVisible(),false);
      }
      await snap(page,'missing-detail');
      await page.unroute(files);
      await page.locator('#assetRetry').click();
      await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
      await snap(page,'recovered-detail');
    }
    assert.deepEqual(errors, []);
    return { width, beforeSubmitRequests: 0, freshDemoStatus: refused.status(), cachedAlternatives: offer.rows.length };
  } finally { await context.close(); }
}

async function checkLive(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto(liveOrigin + '/');
    await page.locator('#welcome:modal').waitFor(timeout);
    assert.equal(await page.locator('#demoOnlyNote').isVisible(),false);
    assert.equal(await page.locator('#preparedOfferLink').isVisible(),false);
    const localToken = process.env.IRGE_Q85_REOPEN_TOKEN;
    assert.match(localToken ?? '', /^[a-zA-Z0-9_-]{43}$/);
    const [reopened] = await Promise.all([
      page.waitForResponse(response => pathname(response.url())==='/api/premium-offer',timeout),
      page.goto(liveOrigin + '/#resume=' + localToken)
    ]);
    const {offer} = await reopened.json();
    await page.locator('#offerGallery').waitFor(timeout);
    await page.locator('.offer-photo:not([hidden])').last().waitFor(timeout);
    assert.equal(await page.locator('#offerCards article').count(),5);
    assert.equal(await page.locator('#offerCompetitionNote').isVisible(),false);
    assert.match(await page.locator('#offerBrief').textContent(), /85 м²/);
    assert.equal(new URL(page.url()).hash, '');
    await page.screenshot({ path: path.join(out,'1440-live85-reopened.png') });
    await page.locator('[data-offer-index="0"] .offer-explore').click();
    await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
    const frame = page.frames().find(candidate => pathname(candidate.url()) === '/viewer/irge.html');
    assert(frame);
    const state = await frame.evaluate(() => window.__irgeView());
    assert(state.ready && state.lightmapped);
    await page.locator('#closeScene').click();
    await page.locator('[data-offer-index="0"] .offer-approve').click();
    await page.locator('#workspace').waitFor(timeout);
    const selected = await page.evaluate(() => JSON.parse(localStorage.getItem('shanyraq-brief-v1')));
    assert.equal(selected.planId,offer.rows[0].id);
    await page.locator('#backToOffer').click();
    await page.locator('#offerGallery').waitFor(timeout);
    assert.equal(await page.locator('#workspace').isVisible(),false);
    const gate = await (await page.request.get(liveOrigin + '/api/generation-health')).json();
    assert.deepEqual(gate,{ mode: 'live', blender: false, capture: false, canSubmit: false });
    return { area: 85, verifiedAlternatives: 5, firstGeometryHash: state.source, afterWorkerShutdown: true };
  } finally { await context.close(); }
}

(async () => {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome',
    args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  try {
    const demo = await Promise.all([1440,390].map(width => checkDemo(browser,width)));
    const live = liveOrigin ? await checkLive(browser) : null;
    await fs.writeFile(path.join(out,'contemporary-verification.json'),JSON.stringify({ demo, live },null,2)+'\n');
    console.log('PASS demo isolation, genuine Q72 replay and verified-only customer 3D at desktop and touch sizes.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
