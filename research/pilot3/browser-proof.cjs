'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const House = require('../../house-spec.cjs');

async function verify(viewer, browserPath, html, specFile, output) {
  const { chromium } = require(path.resolve(viewer, 'node_modules', 'playwright-core'));
  const spec = House.validate(JSON.parse(fs.readFileSync(specFile, 'utf8')));
  const living = spec.p.rooms.findIndex(r => r.t === 'living');
  const browser = await chromium.launch({ executablePath: browserPath, args: [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking',
  ] });
  try {
    const page = await browser.newPage({ viewport: { width: 1180, height: 760 }, offline: true });
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
    const started = performance.now();
    await page.goto(pathToFileURL(path.resolve(html)).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__irgeView?.().ready, null, { timeout: 22000 });
    const readyMilliseconds = Math.round(performance.now() - started);
    const state = () => page.evaluate(() => window.__irgeView());
    const screen = page.locator('#screen');
    const shot = async filename => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await screen.screenshot({ path: path.join(output, filename), type: 'jpeg', quality: 91 });
    };
    const spawn = await state();
    assert.equal(spawn.source, spec.hash);
    assert.equal(spawn.room, -1, 'Expected exterior spawn');
    await screen.focus();
    await page.keyboard.down('w');
    try {
      await page.waitForFunction(y => window.__irgeView().position[1] > y + .21, spawn.position[1], { timeout: 7000 });
    } finally {
      await page.keyboard.up('w');
    }
    const walked = await state();
    await page.locator('#reset').click();
    await page.locator('#go').click();
    await page.waitForFunction(room => window.__irgeView().room === room, living, { timeout: 22000 });
    const arrival = await state();
    await shot('interactive-living.jpg');
    const roomIds = [];
    for (const t of ['kitchen', 'bed', 'bath']) {
      const i = spec.p.rooms.findIndex(r => r.t === t);
      await page.locator('#map').getByRole('button', { name: spec.p.rooms[i].n, exact: true }).click();
      await page.waitForFunction(room => window.__irgeView().room === room, i, { timeout: 5000 });
      roomIds.push(i);
    }
    await page.getByRole('button', { name: 'Облёт', exact: true }).click();
    assert((await state()).roofVisible, 'Orbit must initially show roof');
    await page.getByRole('button', { name: 'Снять крышу' }).click();
    assert(!(await state()).roofVisible, 'Roof must be hidden in cutaway');
    await shot('interactive-dollhouse.jpg');
    await page.getByRole('button', { name: 'Сверху', exact: true }).click();
    assert.equal((await state()).mode, 'plan');
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    const evidence = { hash: spec.hash, browser: browser.version(), readyMilliseconds, webglFrames: (await state()).frames,
      offline: true, externalRequests: requests.length, browserErrors: errors.length,
      walkDeltaMeters: walked.position[1] - spawn.position[1], exteriorRoom: spawn.room,
      reachedLivingRoom: arrival.room, verifiedRoomHotspots: roomIds, orbit: true, cutaway: true, planMode: true };
    fs.writeFileSync(path.join(output, 'browser-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  verify(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
}
