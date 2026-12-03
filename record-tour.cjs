'use strict';
// Real-time screen recording of an offline viewer: guided entry, free WASD/turning, room jumps, cutaway.
// Usage: node record-tour.cjs <viewer.html> <output dir>   (writes tour.mp4; GPU rendering, 1280x720)
// Frames come from the browser compositor (CDP screencast) with their real timestamps; the system ffmpeg
// encodes them at their true variable frame rate, so the video shows the actual delivered frame rate.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright-core');

const [file, output] = process.argv.slice(2);
(async () => {
  if (!fs.existsSync(file)) throw Error(`No viewer at ${file}`);
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.IRGE_CHROME ? undefined : 'chrome', executablePath: process.env.IRGE_CHROME,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, offline: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', frame => {
    frames.push({ data: frame.data, t: frame.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await page.goto(pathToFileURL(path.resolve(file)).href);
  await page.waitForFunction(() => window.__irgeView?.().ready, null, { timeout: 90000 });
  const screen = page.locator('#screen');
  const wait = ms => page.waitForTimeout(ms);
  const hold = async (key, ms) => { await page.keyboard.down(key); await wait(ms); await page.keyboard.up(key); };
  const room = name => page.locator('#map').getByRole('button', { name, exact: true }).click();
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1280, maxHeight: 720 });
  await wait(1200);
  await page.locator('#go').click();                         // guided walk from the street to the living room
  await page.waitForFunction(() => window.__irgeView().room === 2, null, { timeout: 30000 });
  await wait(800);
  await screen.focus();
  await hold('q', 1700);                                     // look around the living room
  await hold('w', 900);
  await hold('e', 2600);
  await room('Кухня'); await wait(900); await hold('q', 1500); await hold('e', 1200);
  await room('Спальня 1'); await wait(900); await hold('e', 1400);
  await room('Семейный санузел'); await wait(1200);
  await page.getByRole('button', { name: 'Облёт', exact: true }).click(); await wait(1600);
  await page.getByRole('button', { name: 'Снять крышу' }).click(); await wait(1600);
  const box = await screen.boundingBox();
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .72, box.y + box.height * .5, { steps: 40 });
  await page.mouse.up();
  await wait(1500);
  await cdp.send('Page.stopScreencast');
  await browser.close();
  const dir = fs.mkdtempSync(path.join(path.resolve(output), 'frames-'));   // concat paths must be absolute
  const posix = p => p.split(path.sep).join('/');
  const names = frames.map((f, i) => {
    const name = posix(path.join(dir, String(i).padStart(5, '0') + '.jpg'));
    fs.writeFileSync(name, Buffer.from(f.data, 'base64'));
    return name;
  });
  const list = names.flatMap((name, i) => [`file '${name}'`,
    `duration ${Math.max(.001, (frames[i + 1]?.t ?? frames[i].t + 1 / 30) - frames[i].t).toFixed(4)}`]);
  fs.writeFileSync(path.join(dir, 'list.txt'), [...list, `file '${names.at(-1)}'`, ''].join('\n'));
  const target = path.join(output, 'tour.mp4');
  execFileSync(process.env.IRGE_FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vf', 'scale=1280:-2', '-fps_mode', 'vfr', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', target]);
  fs.rmSync(dir, { recursive: true });
  const seconds = frames.length ? frames.at(-1).t - frames[0].t : 0;
  console.log(JSON.stringify({ target, frames: frames.length, seconds: +seconds.toFixed(1), meanFps: +(frames.length / seconds).toFixed(1) }));
})().catch(error => { console.error(error); process.exitCode = 1; });
