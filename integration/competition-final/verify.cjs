'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');

const [url, out, photo, dependency, layout = 'desktop', hq] = process.argv.slice(2);
const origin = new URL(url).origin;
const { chromium, webkit } = require(dependency);
const mobile = layout !== 'desktop';
const wait = { timeout: 60_000 };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const api = response => new URL(response.url()).pathname;

async function record(browserContext, page, directory) {
  const cdp = await browserContext.newCDPSession(page);
  const output = path.join(directory, 'demonstration.webm');
  const encoder = spawn(process.env.IRGE_FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '10', '-c:v', 'mjpeg',
    '-i', 'pipe:0', '-an', '-c:v', 'libvpx', '-deadline', 'realtime', '-pix_fmt', 'yuv420p', output
  ], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let errorOutput = '', latest, frames = 0;
  encoder.stderr.on('data', chunk => { errorOutput += chunk; });
  encoder.stdin.on('error', error => { errorOutput += error.message; });
  const done = new Promise(resolve => encoder.on('close', resolve));
  encoder.on('error', error => { errorOutput += error.message; });
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    latest = Buffer.from(data, 'base64');
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 74, maxWidth: 1280, maxHeight: 800 });
  const timer = setInterval(() => {
    if (!latest || encoder.stdin.destroyed || encoder.stdin.writableNeedDrain) return;
    encoder.stdin.write(latest);
    frames++;
  }, 100);
  return async () => {
    clearInterval(timer);
    await cdp.send('Page.stopScreencast');
    encoder.stdin.end();
    assert.equal(await done, 0, errorOutput);
    assert(frames > 20, 'Expected an actual browser recording');
  };
}

async function main() {
  await fs.mkdir(out, { recursive: true });
  const browser = layout === 'webkit' ? await webkit.launch() : await chromium.launch({
    channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  const viewport = { width: mobile ? 390 : 1440, height: mobile ? 844 : 900 };
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile,
    reducedMotion: 'reduce', acceptDownloads: true });
  const page = await context.newPage();
  const stopRecording = layout !== 'webkit' && process.env.IRGE_FFMPEG ? await record(context, page, out) : null;
  const screenshot = name => page.screenshot({ path: path.join(out, name + '.png'), animations: 'disabled' });
  const call = pathname => page.waitForResponse(response => api(response) === pathname, wait);
  const info = { viewport, layout, models: [], previews: [], exports: [] };
  const requests = [];
  const errors = [];
  page.on('request', request => requests.push({ url: request.url(), method: request.method() }));
  page.on('pageerror', error => errors.push(error.message));
  async function download(trigger, hash, prefix, timeout = 60_000) {
    const [result] = await Promise.all([
      page.waitForEvent('download', { timeout }), page.locator(trigger).click()
    ]);
    const filename = prefix + hash.slice(0, 12) + '.png';
    assert.equal(result.suggestedFilename(), filename);
    const file = path.join(out, filename);
    await result.saveAs(file);
    const bytes = await fs.readFile(file);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    assert.equal(Math.max(...size), 2400);
    info.exports.push({ filename, size, sha256: digest(bytes) });
  }
  try {
    const [response] = await Promise.all([call('/api/plans/match'), page.goto(url)]);
    const offer = await response.json();
    assert.equal(offer.reused, true);
    assert.equal(offer.rows.length, 5);
    const hashes = new Set(offer.rows.map(row => row.generation.geometryHash));
    assert.equal(hashes.size, 5);
    assert(offer.rows.every(row => row.generation.kind === 'learned' &&
      row.generation.checkpointSha256 === '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4'));
    const gallery = page.locator('#offerGallery');
    if (!await gallery.isVisible() && await page.locator('#offerBrowse').isVisible()) {
      await page.locator('#offerBrowse').click();
    }
    await gallery.waitFor(wait);
    await page.locator('#offerProgressBar[value="5"]').waitFor({ state: 'attached', ...wait });
    for (const mode of ['exterior', 'interior']) {
      await page.locator('#offerViewModes [data-preview="' + mode + '"]').click();
      const role = mode === 'exterior' ? 'Фасад' : 'Интерьер';
      await page.waitForFunction(prefix => [...document.querySelectorAll('.offer-photo')]
        .filter(image => !image.hidden && image.naturalWidth > 0 && image.alt.startsWith(prefix)).length === 5, role, wait);
      await screenshot('01-' + mode);
    }
    assert.equal(requests.filter(item => item.url.includes('/api/house-assets/')).length, 0);
    const photos = new Set(requests.filter(item => item.url.includes('/api/house-previews/')).map(item => item.url));
    assert.equal(photos.size, 10);
    for (const [index, row] of offer.rows.entries()) {
      const exact = await fetch(origin + '/api/houses/resolve', { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offerKey: offer.key, planId: row.id }) });
      assert.equal(exact.status, 200);
      const selection = await exact.json();
      assert.equal(selection.status, 'asset');
      assert.equal(selection.geometryHash, row.generation.geometryHash);
      assert.equal(selection.houseSpec.hash, selection.geometryHash);
      assert.deepEqual(selection.generation, row.generation);
      for (const desc of Object.values(selection.asset).filter(item => typeof item === 'object')) {
        const reply = await fetch(new URL(desc.url, origin));
        const bytes = Buffer.from(await reply.arrayBuffer());
        assert.equal(reply.status, 200);
        assert.equal(bytes.length, desc.byteLength);
        assert.equal(digest(bytes), desc.sha256);
        info.models.push(desc.sha256);
      }
      const exactPreviews = [...photos].filter(url => url.includes(selection.geometryHash + '/' + selection.assetVersion));
      assert.equal(exactPreviews.length, 2);
      for (const url of exactPreviews) {
        const reply = await fetch(url);
        assert.equal(reply.status, 200);
        assert(new URL(url).pathname.endsWith(digest(Buffer.from(await reply.arrayBuffer())) + '.webp'));
        info.previews.push(url);
      }
      if (index === 3) info.chosen = { index, row: row.id, hash: selection.geometryHash, version: selection.assetVersion };
    }
    await page.locator('#offerCompare').click();
    await page.locator('#pairViewModes [data-preview="plan"]').click();
    assert.equal(await page.locator('#pairPlans svg').count(), 2);
    await screenshot('02-compare');
    await page.getByRole('button', { name: 'Закрыть сравнение' }).click();

    const card = page.locator('[data-offer-index="' + info.chosen.index + '"]');
    await card.locator('.offer-explore').click();
    await page.locator('#liveHouse[data-visible=true]').waitFor(wait);
    const frame = page.frames().find(item => new URL(item.url()).pathname === '/viewer/irge.html');
    assert(frame);
    assert.equal(await frame.evaluate(() => window.__irgeView().source), info.chosen.hash);
    await page.locator('#toWalk').click();
    await frame.waitForFunction(() => window.__irgeView().mode === 'walk', null, wait);
    await screenshot('03-walk');
    await page.locator('#closeScene').click();
    await card.locator('.offer-approve').click();
    await page.locator('#workspace').waitFor(wait);
    const renderedWorkspace = page.waitForFunction(hash => {
      const viewer = document.querySelector('#resultViewer[data-workspace-scene=true]');
      const frame = viewer?.querySelector('#liveHouse');
      const view = frame?.contentWindow?.__irgeView?.();
      return view?.ready && view.source === hash;
    }, info.chosen.hash, wait);
    await renderedWorkspace.catch(async error => {
      await screenshot('04-workspace-unready');
      throw error;
    });
    await screenshot('04-workspace');
    await page.locator('#workspaceBudget').click();
    await page.locator('#costEstimate:visible').waitFor(wait);
    assert.equal(await page.locator('#costEstimate [name=material]').count(), 1);
    await screenshot('05-budget');
    await page.locator('#workspaceProject').click();
    await page.locator('#workspaceProjectPanel:visible').waitFor(wait);
    await screenshot('06-project');
    await page.locator('#projectHistoryOpen').click();
    await page.locator('#projectHistoryDialog[open] #projectHistoryList button').first().waitFor(wait);
    await screenshot('06-history');
    await page.locator('#projectHistoryDialog button[type=submit]').click();
    await page.locator('#siteOpen').click();
    await page.locator('#siteFile').setInputFiles(photo);
    const dialog = page.locator('#siteDialog[data-montage-state=ready]');
    await dialog.waitFor(wait);
    assert.equal(await dialog.getAttribute('data-geometry-hash'), info.chosen.hash);
    assert.equal(await dialog.getAttribute('data-asset-version'), info.chosen.version);
    const prepared = await page.evaluate(() => window.IRGECompetitionMontage);
    if (prepared) {
      const example = page.getByRole('link', {name:'Готовый пример фотомонтажа'});
      await example.waitFor(wait);
      assert.equal(prepared.geometryHash, info.chosen.hash);
      assert.equal(prepared.assetVersion, info.chosen.version);
      assert.equal(await example.getAttribute('href'), prepared.illustration);
      const photoReply = await fetch(new URL(prepared.illustration, origin));
      assert.equal(photoReply.status, 200);
      assert.equal(photoReply.headers.get('content-type'), 'image/jpeg');
      assert.equal(digest(Buffer.from(await photoReply.arrayBuffer())), prepared.sha256);
      info.preparedMontage = prepared;
    }
    await page.evaluate(() => {
      const setting = { X: 39, Y: 51, Scale: 52, Angle: -24, Horizon: 44, Lens: 63.4, Sun: 64, Elevation: 33 };
      for (const [key, value] of Object.entries(setting)) {
        const input = document.getElementById('site' + key);
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await screenshot('07-land');
    await download('#siteSave', info.chosen.hash, 'IRGE-site-');
    if (hq === 'hq') {
      const submitted = page.waitForRequest(request => new URL(request.url()).pathname === '/api/site-montage', wait);
      const rendered = page.waitForResponse(response => api(response) === '/api/site-montage', { timeout: 900_000 });
      const pending = download('#siteSaveDetailed', info.chosen.hash, 'IRGE-site-detailed-', 900_000)
        .then(() => null, error => error);
      const request = (await submitted).postDataJSON();
      await fs.writeFile(path.join(out, 'montage-calibration.json'), JSON.stringify(request, null, 2));
      assert.deepEqual(Object.keys(request).sort(), ['assetVersion', 'camera', 'geometryHash', 'house', 'image', 'sky', 'sun']);
      assert.equal(request.geometryHash, info.chosen.hash);
      assert.equal(request.assetVersion, info.chosen.version);
      assert.equal(request.sky.grid.data.length, 48 * 32 * 3);
      const reply = await rendered;
      if (!reply.ok()) {
        throw Error('Detailed export returned ' + reply.status() + ' ' + await reply.text());
      }
      const layers = await reply.json();
      console.log('HQ layers returned', layers.device, layers.elapsedMs, layers.width, layers.height);
      assert.equal(layers.geometryHash, info.chosen.hash);
      assert.equal(layers.assetVersion, info.chosen.version);
      info.detail = { renderMs: layers.elapsedMs, device: layers.device, layerSize: [layers.width, layers.height] };
      const completion = await Promise.race([
        pending,
        page.waitForFunction(() => {
          const status = document.querySelector('#siteStatus')?.textContent || '';
          if (/Не удалось|недоступен|изменил/.test(status)) return status;
        }, null, { timeout: 60_000 }).then(async error => Error(await error.jsonValue()), error => error)
      ]);
      if (completion) throw completion;
      await screenshot('08-detailed-ready');
    }
    assert.equal(requests.some(item => item.url.startsWith('http') && new URL(item.url).origin !== origin), false);
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(out, 'integrated.json'), JSON.stringify(info, null, 2) + '\n');
    console.log('PASS ' + layout + ': 5 models, 15 scene digests, 10 preview digests, comparison, walkthrough, project, budget and Land');
  } finally {
    try { if (stopRecording) await stopRecording(); }
    finally { await context.close(); await browser.close(); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
