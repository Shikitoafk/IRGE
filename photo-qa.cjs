'use strict';
// Reproducible visual capture and frame-rate probe for a packaged offline viewer.
// Usage: node photo-qa.cjs <viewer.html> <output dir> <label> [--swiftshader]
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const [file, output, label = 'shot', ...flags] = process.argv.slice(2);
const gpu = flags.includes('--swiftshader')
  ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
  : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
// Room buttons and modes use the deterministic poses from navigation.cjs, so before/after frames match.
const room = name => page => page.locator('#map').getByRole('button', { name, exact: true }).click();
const views = [
  ['front', page => page.locator('#reset').click()],
  ['entrance', room('Прихожая')],
  ['living', room('Гостиная')],
  ['kitchen', room('Кухня')],
  ['bedroom', room('Спальня 1')],
  ['bathroom', room('Семейный санузел')],
  ['aerial', page => page.getByRole('button', { name: 'Облёт', exact: true }).click()],
  ['dollhouse', async page => {
    await page.getByRole('button', { name: 'Облёт', exact: true }).click();
    await page.getByRole('button', { name: 'Снять крышу' }).click();
  }],
];

(async () => {
  if (!fs.existsSync(file)) throw Error(`No viewer at ${file}`);
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.IRGE_CHROME ? undefined : 'chrome', executablePath: process.env.IRGE_CHROME, args: gpu });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', msg => { if (msg.type() === 'warning' || msg.type() === 'error') errors.push(msg.text()); });
  const started = Date.now();
  await page.goto(pathToFileURL(path.resolve(file)).href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__irgeView?.().ready, null, { timeout: 90000 });
  const readyMs = Date.now() - started;
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  });
  const screen = page.locator('#screen');
  const settle = () => page.evaluate(() => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 350)));
  for (const [name, act] of views) {
    await act(page);
    await settle();
    await screen.screenshot({ path: path.join(output, `${name}-${label}.jpg`), type: 'jpeg', quality: 92 });
  }
  // Frame rate while actually moving: hold a turn key in the living room and count rendered frames.
  await page.locator('#map').getByRole('button', { name: 'Гостиная', exact: true }).click();
  await screen.focus();
  const before = await page.evaluate(() => window.__irgeView().frames);
  const t0 = Date.now();
  await page.keyboard.down('e');
  await page.waitForTimeout(3000);
  await page.keyboard.up('e');
  const fps = ((await page.evaluate(() => window.__irgeView().frames)) - before) / ((Date.now() - t0) / 1000);
  const state = await page.evaluate(() => window.__irgeView());
  const result = { label, file: path.basename(file), bytes: fs.statSync(file).size, renderer, readyMs,
    firstFrameMs: state.firstFrameMs, walkFps: Math.round(fps * 10) / 10, gpuMemory: state.memory ?? null,
    drawCalls: state.drawCalls ?? null, triangles: state.triangles ?? null, errors };
  fs.writeFileSync(path.join(output, `metrics-${label}.json`), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  await browser.close();
})().catch(error => { console.error(error); process.exitCode = 1; });
