'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const { createServer } = require('./server.cjs');
const house = require('./house-spec.cjs');

const cases = [
  [96, 2, 'a4f0bbd48f16d1ac294b64f91fb02a5b813280c952f78dc1415e1ca3c49e028b'],
  [118, 3, '1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406'],
  [160, 4, 'f37d6196a4b629cdfe67f1b57b6822eb08743b3f0767465144fb0e75745f95a5']
];
const exec = promisify(execFile);

async function run() {
  assert(process.argv[2], 'Pass the path to the unpacked House Factory archive');
  const factoryRoot = path.resolve(process.argv[2]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'irge-house-pipeline-'));
  const assetDir = path.join(tmp, 'assets');
  fs.cpSync(path.join(factoryRoot, 'examples'), assetDir, { recursive: true });
  const filename = path.join(tmp, 'offers.sqlite');
  let server;
  let base;
  async function start() {
    server = createServer(filename, { houseAssetsDir: assetDir });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  const stop = () => new Promise(resolve => server.close(resolve));
  const post = (route, body) => fetch(base + route, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  async function match(area, bed, options = { width: 14, depth: 14 }, suffix = 'base') {
    const res = await post('/api/plans/match', {
      brief: { area, bed, bath: 2, utility: false }, options, requestId: 'house-pipeline-' + area + '-' + suffix
    });
    assert.equal(res.status, 200);
    return res.json();
  }
  async function resolve(offer, row) {
    assert(row, 'Offer must contain the selected plan');
    const res = await post('/api/houses/resolve', { offerKey: offer.key, planId: row.id });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.planId, row.id);
    assert.deepEqual(result.houseSpec.p, row.plan);
    assert.equal(result.geometryHash, result.houseSpec.hash);
    house.validate(result.houseSpec);
    return result;
  }
  async function verifyFiles(asset) {
    for (const [role, file] of [['model', asset.model], ['roof', asset.roof], ['light', asset.illumination]]) {
      const response = await fetch(base + file.url);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), role === 'light' ? 'image/png' : 'model/gltf-binary');
      const data = Buffer.from(await response.arrayBuffer());
      assert.equal(data.length, file.byteLength);
      assert.equal(house.sha256(data), file.sha256);
      const head = await fetch(base + file.url, { method: 'HEAD' });
      assert.equal(Number(head.headers.get('content-length')), file.byteLength);
    }
  }

  try {
    await start();
    let reference118;
    for (const [area, bed, hash] of cases) {
      const offered = await match(area, bed);
      const row = offered.rows.find(item => item.id === 'house-' + hash);
      const selected = await resolve(offered, row);
      assert.equal(selected.status, 'asset');
      assert.equal(selected.geometryHash, hash);
      assert.equal(selected.generationRequest, undefined);
      const dir = path.join(assetDir, 'house-' + hash.slice(0, 12));
      const original = JSON.parse(fs.readFileSync(path.join(dir, 'house-spec.json'), 'utf8'));
      assert.deepEqual(selected.houseSpec, original);
      await verifyFiles(selected.asset);
      console.log(area + ' m²: exact geometry ' + hash + ', all three asset downloads verified');
      if (area === 118) reference118 = { offered, row, selected, dir, hash };
    }

    const impossible = await match(118, 3, { width: 3, depth: 3 }, 'impossible');
    assert.equal(impossible.origin, 'unavailable');
    assert.equal(impossible.rows.length, 0);
    assert.equal((await post('/api/houses/resolve', { offerKey: impossible.key, planId: reference118.row.id })).status, 404);
    const options = { width: 10.5, depth: 12 };
    const unrotated = await match(118, 3, options, 'unrotated');
    assert(!unrotated.rows.some(item => item.id === reference118.row.id));
    const rotated = await match(118, 3, { ...options, allowRotation: true }, 'rotated');
    assert.equal((await resolve(rotated, rotated.rows.find(item => item.id === reference118.row.id))).status, 'asset');
    assert.equal((await post('/api/houses/resolve', { offerKey: rotated.key, planId: 'made-up-plan' })).status, 404);
    assert.equal((await post('/api/houses/resolve', { offerKey: rotated.key })).status, 422);
    console.log('Plot limits: 3 × 3 m rejected; 10.5 × 12 m allows the exact 118 m² house only with rotation');

    await stop();
    await start();
    const { offered, row, selected, dir } = reference118;
    assert.equal((await resolve(offered, row)).status, 'asset');
    const roof = path.join(dir, 'roof.glb');
    const originalRoof = fs.readFileSync(roof);
    fs.renameSync(roof, roof + '.missing');
    const missing = await resolve(offered, row);
    assert.equal(missing.status, 'generation_required');
    assert.equal(missing.asset, undefined);
    assert.deepEqual(missing.houseSpec, selected.houseSpec);
    assert.equal((await fetch(base + selected.asset.model.url)).status, 404);
    fs.renameSync(roof + '.missing', roof);
    const foreignRoof = path.join(assetDir, 'house-' + cases[2][2].slice(0, 12), 'roof.glb');
    fs.copyFileSync(foreignRoof, roof);
    assert.equal((await resolve(offered, row)).status, 'generation_required');
    fs.writeFileSync(roof, originalRoof);
    assert.equal((await resolve(offered, row)).status, 'asset');
    const tamperedSpec = structuredClone(selected.houseSpec);
    tamperedSpec.walls[0].x += .5;
    assert.throws(() => house.validate(tamperedSpec));
    console.log('Persisted offer replayed; missing and same-size foreign roof rejected; original bundle restored');

    const other = await match(96, 2, { width: 10, depth: 11 }, 'other');
    const differentPlan = await resolve(other, other.rows.find(item => item.plan.layout === 'cross-hall'));
    assert.notEqual(differentPlan.geometryHash, cases[0][2]);
    assert.equal(differentPlan.status, 'generation_required');
    assert.equal(differentPlan.generationRequest.profile, 'cross-hall-baked-v1');
    assert.equal(differentPlan.asset, undefined);
    const straight = await resolve(other, other.rows.find(item => item.plan.layout !== 'cross-hall'));
    assert.equal(straight.status, 'generation_unsupported');
    assert.equal(straight.reason, 'unsupported_factory_layout');
    assert.equal(straight.asset, undefined);
    console.log('Same-area different plan requires its own render; straight-hall plan returns its exact HouseSpec');

    const env = {
      ...process.env, IRGE_FACTORY_ROOT: factoryRoot, IRGE_FACTORY_DIR: assetDir, IRGE_HOUSE_ASSETS_DIR: assetDir,
      IRGE_FACTORY_ATLAS: '320', IRGE_FACTORY_SAMPLES: '2'
    };
    const cli = async (program, ...args) => JSON.parse((await exec(process.execPath, [program, ...args], {
      cwd: factoryRoot, env, timeout: 15 * 60 * 1000
    })).stdout);
    const bridge = path.join(__dirname, 'house-factory.cjs');
    const specFile = path.join(tmp, 'selection.json');
    fs.writeFileSync(specFile, JSON.stringify(selected));
    assert.equal((await cli(bridge, 'enqueue-spec', specFile)).state, 'asset');
    fs.writeFileSync(specFile, JSON.stringify(straight));
    await assert.rejects(cli(bridge, 'enqueue-spec', specFile), { stderr: /Layout unsupported/ });
    fs.writeFileSync(specFile, JSON.stringify(differentPlan));
    const job = await cli(bridge, 'enqueue-spec', specFile);
    assert.equal(job.id, 'house-' + differentPlan.geometryHash);
    assert.equal(job.state, 'queued');
    assert.deepEqual(await cli(bridge, 'enqueue-spec', specFile), job);
    const queue = new DatabaseSync(path.join(assetDir, 'factory.sqlite'), { readOnly: true });
    try {
      const records = queue.prepare('SELECT * FROM jobs').all();
      assert.equal(records.length, 1);
      assert.deepEqual(JSON.parse(records[0].spec), differentPlan.houseSpec);
    } finally {
      queue.close();
    }
    console.log('The original House Factory queue contains one exact job after two submissions');

    if (process.argv.includes('--blender')) {
      const [built] = await cli(path.join(factoryRoot, 'factory.cjs'), 'work', '1');
      if (built?.error) {
        const log = fs.readFileSync(path.join(assetDir, job.id, 'blender.log'), 'utf8');
        throw new Error(built.error + '\n' + log.split('\n').slice(-24).join('\n'));
      }
      assert.equal(built.id, job.id);
      assert.equal((await resolve(other, other.rows.find(item => item.plan.layout === 'cross-hall'))).status, 'generation_required');
      const manifest = await cli(bridge, 'register', differentPlan.geometryHash);
      assert.equal(manifest.geometryHash, differentPlan.geometryHash);
      const published = await resolve(other, other.rows.find(item => item.plan.layout === 'cross-hall'));
      assert.equal(published.status, 'asset');
      await verifyFiles(published.asset);
      assert.equal((await cli(bridge, 'enqueue-spec', specFile)).state, 'asset');
      console.log('Blender built and registered ' + job.id + ' in ' + built.render.renderMs + ' ms; all served bytes verified');
      assert.deepEqual(await cli(bridge, 'register', differentPlan.geometryHash), manifest);
      const generatedRoof = path.join(assetDir, job.id, 'roof.glb');
      const damaged = fs.readFileSync(generatedRoof);
      damaged[damaged.length - 1] ^= 1;
      fs.writeFileSync(generatedRoof, damaged);
      await assert.rejects(cli(bridge, 'register', differentPlan.geometryHash), { stderr: /changed since registration/ });
      assert.equal((await resolve(other, other.rows.find(item => item.plan.layout === 'cross-hall'))).status, 'generation_required');
      assert.equal((await cli(bridge, 'enqueue-spec', specFile)).state, 'queued');
      console.log('A damaged generated bundle cannot be registered again until the job is rebuilt');
    }
  } finally {
    if (server?.listening) await stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
