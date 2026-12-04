'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { bundleVersion } = require('../../release/backend/house-previews.cjs');
const { validate } = require('../../release/backend/house-spec.cjs');

const route = '/api/site-montage';
const maxRequestBytes = 64 * 1024;
const maxLayerBytes = 24 * 1024 * 1024;
const layerSize = 2400;
const sampleCount = 128;
const files = ['baked.glb', 'roof.glb', 'illumination.png'];
const digestPattern = /^[a-f0-9]{64}$/;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const integer = (value, min, max) => Number.isInteger(value) && within(value, min, max);
const tuple = (values, length, min, max) => Array.isArray(values) && values.length === length &&
  values.every(value => within(value, min, max));

function invalid(statusCode, message) {
  return Object.assign(Error(message), { statusCode });
}

async function readCalibration(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw invalid(415, 'Expected calibration JSON');
  }
  if (Number(req.headers['content-length']) > maxRequestBytes) throw invalid(413, 'Calibration is too large');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxRequestBytes) {
      req.resume();
      throw invalid(413, 'Calibration is too large');
    }
    chunks.push(chunk);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks)); }
  catch { throw invalid(400, 'Malformed calibration'); }
  const { geometryHash, assetVersion, image, camera, house, sun, sky } = input ?? {};
  if (
    typeof geometryHash !== 'string' || !digestPattern.test(geometryHash) ||
    typeof assetVersion !== 'string' || !digestPattern.test(assetVersion) ||
    !integer(image?.width, 16, 16000) || !integer(image?.height, 16, 16000) ||
    Math.max(image.width, image.height) / Math.min(image.width, image.height) > 12 ||
    !within(camera?.hfovDeg, 24, 95) || !within(camera?.horizon, .1, .85) ||
    !within(camera?.rollDeg, -18, 18) || !within(camera?.height, .15, 100) ||
    !tuple(house?.anchor, 2, 0, 1) || house.anchor[1] <= camera.horizon ||
    !within(house?.headingDeg, -180, 180) ||
    !within(sun?.azimuthDeg, -270, 90) || !within(sun?.elevationDeg, 15, 75) ||
    !within(sun?.shadowRatio, .12, .92) || !within(sun?.discDeg, .5, 12) ||
    !within(sun?.kelvin, 3000, 9000) ||
    !tuple(sky?.zenith, 3, 0, 1) || !tuple(sky?.horizon, 3, 0, 1) || !tuple(sky?.ground, 3, 0, 1) ||
    sky?.grid?.cols !== 48 || sky?.grid?.rows !== 32 || !tuple(sky.grid.data, 48 * 32 * 3, 0, 1)
  ) throw invalid(400, 'Invalid montage calibration');
  return {
    geometryHash, assetVersion,
    image: { width: image.width, height: image.height },
    camera: { hfovDeg: camera.hfovDeg, horizon: camera.horizon, rollDeg: camera.rollDeg, height: camera.height },
    house: { anchor: house.anchor, headingDeg: house.headingDeg, sink: .14 },
    sun: { azimuthDeg: sun.azimuthDeg, elevationDeg: sun.elevationDeg, shadowRatio: sun.shadowRatio,
      discDeg: sun.discDeg, kelvin: sun.kelvin },
    sky: { zenith: sky.zenith, horizon: sky.horizon, ground: sky.ground,
      grid: { cols: 48, rows: 32, data: sky.grid.data } }
  };
}

async function renderLayers(blender, dir, calibration, verified, signal, useGpu) {
  const { geometryHash, assetVersion, ...parameters } = calibration;
  const bundle = path.join(dir, 'house');
  const out = path.join(dir, 'layers');
  fs.mkdirSync(bundle);
  const spec = fs.readFileSync(path.join(path.dirname(verified['baked.glb'].full), 'house-spec.json'));
  if (validate(JSON.parse(spec)).hash !== geometryHash) throw invalid(409, 'House identity has changed');
  fs.writeFileSync(path.join(bundle, 'house-spec.json'), spec);
  for (const name of files.slice(0, 2)) {
    const data = fs.readFileSync(verified[name].full);
    if (data.length !== verified[name].size || digest(data) !== verified[name].digest) {
      throw invalid(409, 'Detailed house assets have changed');
    }
    fs.writeFileSync(path.join(bundle, name), data);
  }
  const jobFile = path.join(dir, 'job.json');
  fs.writeFileSync(jobFile, JSON.stringify({
    ...parameters, bundle, out, maxSize: layerSize, samples: sampleCount,
    run: { threads: 4 }
  }));
  if (useGpu) {
    const check = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'if (Get-Process -Name blender -ErrorAction SilentlyContinue) { exit 10 }'],
    { windowsHide: true, timeout: 5000 });
    if (check.status === 10) throw invalid(409, 'Another Blender process is active');
    if (check.status !== 0) throw Error('Could not verify GPU availability');
  }
  const child = spawn(blender, [
    '-b', '--factory-startup', '-t', '4', '--python-exit-code', '1',
    '-P', path.join(__dirname, 'photomontage.py'), '--', jobFile
  ], {
    windowsHide: true, signal, stdio: ['ignore', 'ignore', 'ignore'],
    env: { ...process.env, IRGE_MONTAGE_FORCE_CPU: useGpu ? '0' : '1' }
  });
  const code = await new Promise((resolve, reject) => {
    let failed;
    child.once('error', error => { failed = error; });
    child.once('close', status => failed ? reject(failed) : resolve(status));
  });
  if (code !== 0) throw Error('Blender did not finish the montage');
  signal.throwIfAborted();
  const report = JSON.parse(fs.readFileSync(path.join(out, 'montage.json'), 'utf8'));
  if (report.schema !== 'irge.site-montage/2' || report.geometryHash !== geometryHash ||
      !(useGpu ? ['OPTIX', 'CUDA', 'CPU'] : ['CPU']).includes(report.device) ||
      report.assets?.['baked.glb'] !== verified['baked.glb'].digest ||
      report.assets?.['roof.glb'] !== verified['roof.glb'].digest ||
      !integer(report.image?.width, 16, layerSize) || !integer(report.image?.height, 16, layerSize) ||
      report.samples !== sampleCount || !within(report.reference?.whiteGround, .01, 1)) {
    throw Error('Unexpected montage report');
  }
  const layers = {};
  for (const name of ['house', 'shadow']) {
    const file = path.join(out, name + '.png');
    const info = fs.statSync(file);
    if (!info.isFile() || info.size < 24 || info.size > maxLayerBytes) throw Error('Invalid montage layer');
    const bytes = fs.readFileSync(file);
    if (bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an ||
        bytes.readUInt32BE(16) !== report.image.width || bytes.readUInt32BE(20) !== report.image.height) {
      throw Error('Montage layer dimensions do not match');
    }
    layers[name] = bytes.toString('base64');
  }
  return { geometryHash, assetVersion, width: report.image.width, height: report.image.height,
    whiteGround: report.reference.whiteGround, elapsedMs: report.totalMs, device: report.device, ...layers };
}

function createMontage({ host, blender, resolveFiles }) {
  const enabled = host === '127.0.0.1' && !process.env.RAILWAY_ENVIRONMENT_ID &&
    typeof blender === 'string' && fs.statSync(blender, { throwIfNoEntry: false })?.isFile();
  const useGpu = process.platform === 'win32' && process.env.IRGE_DEMO_OFFER === '1' &&
    process.env.IRGE_MONTAGE_DEVICE === 'GPU';
  let active;
  function respond(res, status, data) {
    if (res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  async function http(req, res, pathname) {
    if (pathname !== route) return false;
    if (!enabled) { respond(res, 404, { error: 'Detailed export is unavailable' }); return true; }
    const expectedHost = '127.0.0.1:' + req.socket.localPort;
    if (req.headers.host !== expectedHost || req.headers.origin !== 'http://' + expectedHost ||
        req.headers['sec-fetch-site'] !== 'same-origin') {
      respond(res, 403, { error: 'Open the local IRGE workspace to render' });
      return true;
    }
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      respond(res, 405, { error: 'POST only' });
      return true;
    }
    if (active) { respond(res, 409, { error: 'Another montage is rendering' }); return true; }
    const controller = new AbortController();
    active = controller;
    const interrupt = () => controller.abort();
    res.once('close', interrupt);
    const timer = setTimeout(interrupt, 15 * 60_000);
    let dir;
    try {
      const calibration = await readCalibration(req);
      const selected = resolveFiles(calibration.geometryHash);
      if (!selected || bundleVersion(calibration.geometryHash, files.map(name => selected[name]?.digest ?? '')) !==
          calibration.assetVersion) throw invalid(409, 'The selected house version is unavailable');
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'irge-hq-'));
      const result = await renderLayers(blender, dir, calibration, selected, controller.signal, useGpu);
      respond(res, 200, result);
    } catch (error) {
      if (!error.statusCode && !res.destroyed) console.error('IRGE detailed montage:', error.message);
      respond(res, error.statusCode ?? 503, { error: error.statusCode ? error.message : 'Detailed render unavailable' });
    } finally {
      clearTimeout(timer);
      res.removeListener('close', interrupt);
      if (dir) {
        try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
        catch (error) { console.error('IRGE montage cleanup:', error.message); }
      }
      active = null;
    }
    return true;
  }
  return { enabled, http, close: () => active?.abort() };
}

module.exports = { createMontage };
