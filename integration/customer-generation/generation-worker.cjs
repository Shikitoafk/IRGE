'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');
const house = require('./house-spec.cjs');
const { createManifest, files, manifestName, specName } = require('./house-assets.cjs');
const { openQueue } = require('./factory-queue.cjs');
const { rendererVersion } = require('./generation.cjs');

const blenderStages = new Set(['modeling', 'furnishing', 'baking', 'exporting']);
const maxAssetBytes = 64 * 1024 * 1024;
const intermediates = ['lightmap-raw.exr', 'lightmap-denoised.exr', 'sky-carrier.jpg'];

function settings(env) {
  for (const key of ['IRGE_FACTORY_DIR', 'IRGE_FACTORY_ROOT', 'IRGE_RENDER_ASSETS']) {
    if (!env[key]) throw Error('Set ' + key + ' before starting the Blender worker');
  }
  const exporter = path.resolve(env.IRGE_FACTORY_ROOT, 'export_pbr.py');
  const materials = path.resolve(env.IRGE_RENDER_ASSETS);
  assert(fs.statSync(exporter).isFile());
  assert(fs.statSync(materials).isDirectory());
  const blender = env.IRGE_BLENDER || 'blender';
  const threads = Number(env.IRGE_FACTORY_THREADS || 4);
  const samples = Number(env.IRGE_FACTORY_SAMPLES || 256);
  const timeout = Number(env.IRGE_FACTORY_TIMEOUT_MS || 15 * 60_000);
  const directory = path.resolve(env.IRGE_FACTORY_DIR);
  if (process.platform === 'win32') {
    assert(path.join(directory, 'work', 'r-AAAAAA', 'lightmap-denoised.exr').length < 240,
      'Set IRGE_FACTORY_DIR to a shorter Windows path so Blender can open the render files');
  }
  assert(Number.isInteger(threads) && threads >= 1 && threads <= 32, 'Expected 1–32 Blender threads');
  assert(Number.isInteger(samples) && samples >= 1 && samples <= 2048, 'Expected 1–2048 bake samples');
  assert(Number.isInteger(timeout) && timeout >= 5000 && timeout <= 60 * 60_000, 'Expected a bounded render timeout');
  return { directory, exporter, materials, blender, threads, samples, timeout };
}

function verify(dir, spec, original) {
  assert(fs.readFileSync(path.join(dir, specName)).equals(original), 'Exporter changed the selected HouseSpec');
  const report = JSON.parse(fs.readFileSync(path.join(dir, 'build-report.json'), 'utf8'));
  assert.equal(report.hash, spec.hash, 'Exporter reported unrelated geometry');
  assert.equal(report.customer, true, 'Expected the customer HouseSpec renderer');
  assert.equal(report.atlas, 2048, 'Expected a full resolution lighting atlas');
  assert.equal(report.textureProfile, 'full', 'Expected full material textures');
  assert(report.faces?.shell > 0 && report.faces?.cover > 0 && report.faces?.props > 0,
    'Expected populated shell, roof and furniture meshes');
  assert.equal(report.doors, spec.p.openings.length, 'Rendering report lost openings');
  assert.equal(report.windows, spec.walls.filter(box => box.name === 'window-glass').length,
    'Rendering report lost windows');
  assert(Number.isFinite(report.lightmapMean) && report.lightmapMean > 0 && report.materials > 0,
    'Expected lighting and material evidence');
  const furniture = { bed: 'bed', bath: 'toilet', living: 'sofa', kitchen: 'worktop' };
  const furnished = new Set(report.furnishedRooms?.map(room => `${room.index}:${room.type}:${room.piece}`));
  for (const [index, room] of spec.p.rooms.entries()) {
    const piece = furniture[room.t];
    if (piece) assert(furnished.has(`${index}:${room.t}:${piece}`), 'Missing required room furniture: ' + room.n);
  }
  const sizes = {};
  for (const name of Object.keys(files)) {
    const filename = path.join(dir, name);
    const info = fs.lstatSync(filename);
    assert(info.isFile() && info.size >= 256 && info.size <= maxAssetBytes, 'Asset outside supported limits: ' + name);
    if (name.endsWith('.glb')) {
      const bytes = fs.readFileSync(filename);
      const jsonLength = bytes.readUInt32LE(12);
      assert(jsonLength > 0 && jsonLength <= bytes.length - 20 && bytes.readUInt32LE(16) === 0x4e4f534a, 'Invalid GLB scene');
      const scene = JSON.parse(bytes.subarray(20, 20 + jsonLength));
      assert(scene.scenes?.length && scene.meshes?.length && scene.materials?.length, 'Missing detailed GLB content');
      assert(![...(scene.images || []), ...(scene.buffers || [])].some(item => item.uri && !item.uri.startsWith('data:')),
        'Expected self-contained GLB assets');
      const extensions = [...(scene.extensionsUsed || []), ...(scene.extensionsRequired || [])];
      assert(!extensions.some(name => ['KHR_texture_basisu', 'KHR_draco_mesh_compression', 'EXT_meshopt_compression'].includes(name)),
        'GLB requires an unreleased decoder');
    } else {
      const png = fs.readFileSync(filename);
      assert.equal(png.readUInt32BE(16), 2048, 'Expected 2048 px lightmap width');
      assert.equal(png.readUInt32BE(20), 2048, 'Expected 2048 px lightmap height');
    }
    sizes[name] = info.size;
  }
  const manifest = { ...createManifest(dir, spec), renderer: rendererVersion, profile: 'pbr', factoryBuiltAt: Date.now() };
  fs.writeFileSync(path.join(dir, manifestName), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return sizes;
}

async function render(job, config, dir, onStage, setChild) {
  const spec = house.validate(JSON.parse(job.spec));
  assert.equal(job.id, 'house-' + spec.hash);
  const input = Buffer.from(JSON.stringify(spec) + '\n');
  const source = path.join(dir, specName);
  fs.writeFileSync(source, input, { flag: 'wx' });
  const log = path.join(dir, 'blender.log');
  const child = spawn(config.blender,
    ['-b', '-t', String(config.threads), '--python-exit-code', '1', '-P', config.exporter, '--', 'project'], {
      cwd: path.dirname(config.exporter), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, BLENDER_USER_CONFIG: path.join(config.directory, 'blender-config'),
        IRGE_SPEC: source, IRGE_OUT: dir, IRGE_RENDER_ASSETS: config.materials, IRGE_CUSTOMER_RENDER: '1',
        IRGE_FURNISH: '1', IRGE_ATLAS: '2048', IRGE_BAKE_SAMPLES: String(config.samples),
        IRGE_TEXTURE_PROFILE: 'full', IRGE_IMAGE_FORMAT: 'WEBP' }
    });
  setChild(child);
  let timedOut = false;
  let stageError;
  const stream = createInterface({ input: child.stdout });
  stream.on('line', line => {
    try {
      fs.appendFileSync(log, line + '\n');
      const stage = /^IRGE_STAGE ([a-z]+)$/.exec(line)?.[1];
      if (blenderStages.has(stage)) onStage(stage);
    } catch (error) { stageError = error; child.kill('SIGKILL'); }
  });
  child.stderr.on('data', chunk => {
    try { fs.appendFileSync(log, chunk); }
    catch (error) { stageError = error; child.kill('SIGKILL'); }
  });
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, config.timeout);
  try {
    const status = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (stageError) throw stageError;
    if (timedOut) throw Object.assign(Error('Blender timed out'), { code: 'render_timeout' });
    assert.equal(status, 0, 'Blender exited without a complete render');
    onStage('verifying');
    const sizes = verify(dir, spec, input);
    for (const name of intermediates) fs.rmSync(path.join(dir, name), { force: true });
    return sizes;
  } finally {
    clearTimeout(timer);
    stream.close();
    setChild(null);
  }
}

async function main() {
  const config = settings(process.env);
  const version = execFileSync(config.blender, ['--version'], { encoding: 'utf8', timeout: 10_000, windowsHide: true });
  assert(/^Blender /m.test(version), 'Expected the Blender executable');
  const queue = openQueue(config.directory);
  const bundles = path.join(config.directory, 'bundles');
  const work = path.join(config.directory, 'work');
  fs.mkdirSync(bundles, { recursive: true });
  fs.mkdirSync(work, { recursive: true });
  const worker = randomUUID();
  const launchId = process.env.IRGE_LAUNCH_ID;
  const readyMarker = path.join(config.directory, 'blender-worker.json');
  async function advertise() {
    if (!launchId) return;
    const temporary = readyMarker + '.' + worker + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({ launchId, expiresAt: Date.now() + 25_000 }));
      for (let attempt = 0; ; attempt++) {
        try { await fs.promises.rename(temporary, readyMarker); break; }
        catch (error) {
          if (!['EPERM','EBUSY','EACCES'].includes(error.code) || attempt === 5) throw error;
          await delay(40);
        }
      }
    } finally { fs.rmSync(temporary, { force: true }); }
  }
  let stopping = false;
  let active = null;
  let child = null;
  const stop = () => { stopping = true; child?.kill('SIGKILL'); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.once('disconnect', stop);
  queue.heartbeat(worker);
  await advertise();
  const heartbeat = setInterval(() => {
    try {
      if (!queue.heartbeat(worker, active?.id)) child?.kill('SIGKILL');
      else void advertise().catch(error => console.error('Worker readiness marker:',error.message));
    } catch (error) {
      console.error('Worker heartbeat failed:', error.message);
      stop();
    }
  }, 5000);
  console.log('IRGE Blender worker online · ' + version.split('\n')[0]);
  try {
    while (!stopping) {
      active = queue.claim(worker);
      if (!active) { await delay(750); continue; }
      const artifactId = randomUUID();
      const destination = path.join(bundles, artifactId);
      const finalBundle = path.join(destination, active.id);
      let temporary;
      let published = false;
      try {
        const started = performance.now();
        const stageMs = {};
        temporary = fs.mkdtempSync(path.join(work, 'r-'));
        const sizes = await render(active, config, temporary, stage => {
          stageMs[stage] = Math.round(performance.now() - started);
          queue.stage(active.id, worker, stage);
        },
          process => { child = process; });
        const verifiedMs = Math.round(performance.now() - started);
        fs.mkdirSync(destination);
        fs.renameSync(temporary, finalBundle);
        temporary = null;
        published = queue.finish(active.id, worker, { artifactId, renderer: rendererVersion, sizes }, null);
        if (published) {
          const totalMs = Math.round(performance.now() - started);
          const timing = { jobId: active.public_id, stageMs, verifiedMs, publishMs: totalMs - verifiedMs, totalMs };
          console.log('Verified detailed asset · ' + active.id);
          console.log('IRGE_FACTORY_TIMING ' + JSON.stringify(timing));
        }
      } catch (error) {
        const failure = stopping ? 'worker_interrupted' : error.code === 'render_timeout' ? 'render_timeout' : 'render_failed';
        const log = path.join(config.directory, 'last-worker-error.log');
        const rendererLog = path.join(temporary || finalBundle, 'blender.log');
        const lastOutput = fs.existsSync(rendererLog) ? fs.readFileSync(rendererLog, 'utf8').slice(-6000) : '';
        fs.writeFileSync(log, failure + ' · ' + active.id + '\n' + error.message + '\n' + lastOutput);
        queue.finish(active.id, worker, null, failure);
        console.error(failure + ' · ' + active.id + ' · ' + error.message);
      } finally {
        if (temporary && path.dirname(temporary) === work) fs.rmSync(temporary, { recursive: true, force: true });
        if (!published && path.dirname(destination) === bundles) fs.rmSync(destination, { recursive: true, force: true });
        active = null;
      }
    }
  } finally {
    clearInterval(heartbeat);
    queue.offline(worker);
    if (launchId) {
      try {
        const marker = JSON.parse(fs.readFileSync(readyMarker, 'utf8'));
        if (marker.launchId === launchId) fs.rmSync(readyMarker, { force: true });
      } catch (error) { if (error.code !== 'ENOENT') console.error('Worker readiness cleanup:', error.message); }
    }
    queue.close();
  }
}

module.exports = { main };
