'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const [base, browserPath, output] = process.argv.slice(2);
const { chromium } = require(browserPath);
const timeout = { timeout: 60_000 };

async function verify() {
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await page.goto(new URL('?competition=rehearsal', base).href, { waitUntil: 'domcontentloaded', ...timeout });
    await page.locator('#welcome:modal').waitFor(timeout);
    const answer = async name => {
      await page.locator('#introChoices').getByRole('button', { name, exact: true }).click();
      await page.locator('#introNext').click();
    };
    for (const name of ['Один этаж', 'Трое']) await answer(name);
    await page.locator('#introDetail').fill('72');
    await page.locator('#introNext').click();
    for (const name of ['Две', 'Один', 'Нужна']) await answer(name);
    await page.locator('#intakeLimits summary').click();
    await page.locator('#intakeWidth').fill('20');
    await page.locator('#intakeDepth').fill('20');

    // Reuse the real offer and digests. Stage changes below are controlled browser inputs.
    let realOffer;
    await page.route('**/api/plans/match', async route => {
      const response = await route.fetch();
      realOffer = await response.json();
      assert.equal(realOffer.houseJobs.length, 5);
      await route.fulfill({ response, json: {
        ...realOffer,
        houseJobs: realOffer.houseJobs.map(row => ({
          planId: row.planId, geometryHash: row.geometryHash, status: 'generation_queued'
        }))
      }});
    });
    await page.locator('#projectIntake button[type=submit]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#offerStages li')]
      .filter(row => row.dataset.state === 'queued').length === 5, null, timeout);
    assert.equal(await page.locator('#offerGallery').isVisible(), false);
    assert.equal(await page.locator('#offerProgressBar').getAttribute('value'), '0');
    await page.screenshot({ path: path.join(output, 'fixture-generation-five-queued.png') });

    const makeEntries = state => realOffer.houseJobs.map((row, index) => [
      row.planId,
      index === 4 ? { hash: row.geometryHash, state } : {
        hash: row.geometryHash, state: 'available', assetVersion: row.assetVersion,
        preview: row.preview
      }
    ]);
    const send = rows => page.evaluate(({ key, rows }) =>
      document.dispatchEvent(new CustomEvent('irge:offer-progress', {detail: { key, entries: new Map(rows) }})),
    { key: realOffer.key, rows });
    await send(makeEntries('running'));
    assert.equal(await page.locator('#offerGallery').isVisible(), false);
    assert.equal(await page.locator('#offerProgressBar').getAttribute('value'), '4');
    await page.screenshot({ path: path.join(output, 'fixture-generation-four-ready.png') });

    await send(makeEntries('generation-failed'));
    await page.locator('#offerGallery').waitFor(timeout);
    assert.match(await page.locator('#offerOutcome').textContent(), /4 из 5/);
    assert.equal(await page.locator('#offerCards .offer-plan:visible').count(), 0);
    assert.equal(await page.locator('#workspace').isVisible(), false);
    await page.locator('#offerViewModes [data-preview=plan]').click();
    assert.equal(await page.locator('#offerCards .offer-plan:visible').count(), 5);
    console.log('PASS queued 0/5, running 4/5, explicit partial outcome, plans opt-in, workspace unopened');
  } finally {
    await browser.close();
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
