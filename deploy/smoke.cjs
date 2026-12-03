'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:18787');
const cases = [
  [96, 2, 'a4f0bbd48f16d1ac294b64f91fb02a5b813280c952f78dc1415e1ca3c49e028b'],
  [118, 3, '1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406'],
  [160, 4, 'f37d6196a4b629cdfe67f1b57b6822eb08743b3f0767465144fb0e75745f95a5']
];
const sha256 = data => createHash('sha256').update(data).digest('hex');
const expectedType = { model: 'model/gltf-binary', roof: 'model/gltf-binary', illumination: 'image/png' };

function request(path, options = {}) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin, 'Staging assets must be same-origin');
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(45_000), ...options });
}

async function post(path, body, status = 200) {
  const response = await request(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal(response.status, status, path);
  return response.json();
}

async function main() {
  const home = await request('/');
  assert.equal(home.status, 200, 'Staging storefront');
  const html = await home.text();
  assert.match(html, /data-plan-server="enabled"/);
  assert.match(html, /data-irge-staging/);
  const viewer = await request('/viewer/irge.html', { method: 'HEAD' });
  assert.equal(viewer.status, 200, '3D viewer is served');
  assert.equal((await request('/offers.sqlite')).status, 404, 'Database is kept off the web root');

  let bytes = 0;
  for (const [area, bedrooms, hash] of cases) {
    const body = {
      brief: { area, bed: bedrooms, bath: 2, utility: false },
      options: { width: 14, depth: 14 }, requestId: 'irge-staging-smoke-' + area
    };
    const offer = await post('/api/plans/match', body);
    const row = offer.rows.find(candidate => candidate.id === 'house-' + hash);
    assert(row, 'Exact catalogue asset must be offered for ' + area + ' m²');
    const resolved = await post('/api/houses/resolve', { offerKey: offer.key, planId: row.id });
    assert.equal(resolved.status, 'asset');
    assert.equal(resolved.geometryHash, hash);
    assert.equal(resolved.houseSpec.hash, hash);
    assert.deepEqual(resolved.houseSpec.p, row.plan);
    for (const [role, contentType] of Object.entries(expectedType)) {
      const file = resolved.asset[role];
      const response = await request(file.url);
      assert.equal(response.status, 200, role + ' for ' + area + ' m²');
      assert.equal(response.headers.get('content-type')?.split(';')[0], contentType);
      const data = Buffer.from(await response.arrayBuffer());
      assert.equal(data.length, file.byteLength);
      assert.equal(sha256(data), file.sha256);
      bytes += data.length;
    }
    const replay = await post('/api/plans/match', body);
    assert.equal(replay.reused, true);
    assert.deepEqual(replay.rows, offer.rows);
    console.log('PASS ' + area + ' m² · matched, resolved, downloaded three verified assets, replayed');
  }

  const tight = await post('/api/plans/match', {
    brief: { area: 118, bed: 3, bath: 2, utility: false },
    options: { width: 3, depth: 3 }, requestId: 'irge-staging-impossible-plot'
  });
  assert.equal(tight.origin, 'unavailable');
  assert.deepEqual(tight.rows, []);
  const miss = '/api/house-assets/' + '0'.repeat(64) + '/baked.glb';
  assert.equal((await request(miss)).status, 404);
  console.log('PASS impossible plot and missing assets · ' + bytes + ' verified asset bytes via ' + base.origin);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
