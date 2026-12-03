'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const manifest = require('./release/graphics-manifests.json');
const references = require('./release/backend/house-asset-references.json');
const base = new URL(process.argv[2] || 'http://127.0.0.1:18789');
const bedrooms = {96: 2, 118: 3, 160: 4};
const files = { model: 'baked.glb', roof: 'roof.glb', illumination: 'illumination.png' };
const referenceHeader = { 'x-irge-assets': 'reference' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function request(route, options = {}) {
  const url = new URL(route, base);
  assert.equal(url.origin, base.origin);
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(90_000), ...options });
}
async function post(route, body, headers = {}, expected = 200) {
  const response = await request(route, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body)
  });
  assert.equal(response.status, expected, route);
  assert.equal(response.headers.get('x-irge-generation'), 'offline');
  return response.json();
}
const match = (area, bed, options = { width: 14, depth: 14 }, suffix = '') =>
  post('/api/plans/match', { brief: { area, bed, bath: area === 61 ? 1 : 2, utility: false },
    options, requestId: 'hosted-rc-smoke-' + area + suffix });
const resolve = (offer, row, headers) => post('/api/houses/resolve', { offerKey: offer.key, planId: row.id }, headers);

async function download(descriptor, hash, name, expectedDigest, headers) {
  assert.equal(descriptor.url, '/api/house-assets/' + hash + '/' + name);
  assert.equal(descriptor.sha256, expectedDigest);
  const asset = await request(descriptor.url, { headers });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('content-type'), name.endsWith('.glb') ? 'model/gltf-binary' : 'image/png');
  assert.equal(asset.headers.get('vary')?.toLowerCase(), 'x-irge-assets');
  const tag = asset.headers.get('etag');
  assert.equal(tag, '"sha256-' + descriptor.sha256 + '"');
  const content = Buffer.from(await asset.arrayBuffer());
  assert.equal(content.length, descriptor.byteLength);
  assert.equal(sha(content), descriptor.sha256);
  assert.equal((await request(descriptor.url, { headers: { ...headers, 'if-none-match': tag } })).status, 304);
  return { bytes: content.length, tag };
}

async function main() {
  const healthy = await request('/healthz');
  assert.equal(healthy.status, 200);
  assert.deepEqual(await healthy.json(), { status: 'ok', backend: '87304cc', references: 3, pbr: 3, generation: 'offline' });
  const index = await (await request('/')).text();
  assert.match(index, /data-plan-server="enabled"/);
  assert.match(index, /data-asset-variants="enabled"/);
  assert.match(index, /Генерация новых 3D-моделей временно недоступна/);
  for (const route of ['/offers.sqlite', '/catalogue-engine.js', '/hybrid-catalogue.js', '/match-cache.js',
    '/unique-offer.js', '/catalogue-ui.js', '/release/backend/server.cjs', '/api/catalogue']) {
    assert.equal((await request(route)).status, 404, route);
  }
  let bytes = 0;
  for (const { area, manifest: expected } of manifest) {
    const { geometryHash: hash } = expected;
    const offer = await match(area, bedrooms[area]);
    assert(offer.rows.length <= 5 && offer.initialCount <= 3);
    assert.equal(offer.rows.length, offer.initialCount + offer.newCount);
    assert.equal(new Set(offer.rows.map(row => JSON.stringify(row.plan.rooms.map(r => [r.t,r.x,r.y,r.w,r.d])))).size,
      offer.rows.length);
    const row = offer.rows.find(item => item.id === 'house-' + hash);
    assert.equal(row?.source, 'initial');
    const [pbr, reference] = await Promise.all([resolve(offer, row), resolve(offer, row, referenceHeader)]);
    for (const result of [pbr, reference]) {
      assert.equal(result.status, 'asset');
      assert.equal(result.geometryHash, hash);
      assert.equal(result.houseSpec.schema, 'irge.house-spec/1');
      assert.deepEqual(result.houseSpec.p, row.plan);
    }
    for (const [role, name] of Object.entries(files)) {
      const upgraded = await download(pbr.asset[role], hash, name, expected.files[name], {});
      const minimal = await download(reference.asset[role], hash, name, references[area].files[name], referenceHeader);
      assert.notEqual(upgraded.tag, minimal.tag);
      const switched = await request(reference.asset[role].url, {
        method: 'HEAD', headers: { ...referenceHeader, 'if-none-match': upgraded.tag }
      });
      assert.equal(switched.status, 200);
      assert.equal(switched.headers.get('etag'), minimal.tag);
      bytes += upgraded.bytes + minimal.bytes;
    }
    const replay = await match(area, bedrooms[area]);
    assert.equal(replay.reused, true);
    assert.deepEqual(replay.rows, offer.rows);
    if (area === 118) {
      const incompatible = offer.rows.find(item => item.plan.layout !== 'cross-hall');
      const result = await resolve(offer, incompatible);
      assert.equal(result.status, 'generation_unsupported');
      assert.equal(result.asset, undefined);
    }
    console.log('PASS ' + area + ' m² catalog provenance, exact HouseSpec, both variants and cache separation');
  }

  const compact = await match(61, 1);
  assert.equal(compact.initialCount, 0);
  assert.equal(compact.newCount, 5);
  assert(compact.rows.every(row => row.source === 'new' && row.plan.area === 61));
  const tight = await match(118, 3, { width: 3, depth: 3 }, '-impossible');
  assert.equal(tight.origin, 'unavailable');
  assert.equal(tight.rows.length, 0);
  const custom = await match(136, 3);
  const candidate = custom.rows.find(item => item.plan.layout === 'cross-hall');
  assert(candidate);
  const pending = await resolve(custom, candidate);
  assert.equal(pending.status, 'generation_required');
  assert.equal(pending.asset, undefined);
  assert((await request('/api/house-assets/' + '0'.repeat(64) + '/baked.glb')).status === 404);
  assert.equal((await request('/api/houses/generate', { method: 'POST' })).status, 404);
  assert.equal((await post('/api/houses/resolve', {}, {}, 422)).error, 'Invalid house selection');
  console.log('PASS private catalog, generated floor-plan-only alternatives, no match on 3 × 3 m, worker offline and error handling');
  console.log('PASS ' + bytes + ' SHA-256-verified bytes via ' + base.origin);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
