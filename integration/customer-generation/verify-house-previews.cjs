'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const { bundleVersion } = require('./house-previews.cjs');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function main() {
  const [payload, dataRoot] = process.argv.slice(2).map(value => path.resolve(value));
  assert(payload && dataRoot, 'Usage: node verify-house-previews.cjs <package> <five-house synthetic QA data>');
  const offers = path.join(dataRoot, 'offers');
  const factory = path.join(dataRoot, 'factory');
  const previews = await fs.mkdtemp(path.join(dataRoot, 'verify-previews-'));
  await fs.cp(path.join(dataRoot, 'previews'), previews, { recursive: true });
  const source = new DatabaseSync(path.join(offers, 'offers.sqlite'), { readOnly: true });
  const [known] = source.prepare('SELECT key FROM offers').all();
  source.close();
  assert(known, 'Expected a saved synthetic offer');
  const [constraints, requestId] = known.key.split('|');
  const [, area, bed, bath, utility, width, depth, allowRotation] = JSON.parse(constraints);
  const request = { requestId, brief: { area, bed, bath, utility }, options: { width, depth, allowRotation } };
  const server = spawn(process.execPath, ['server.cjs'], { cwd: payload, windowsHide: true, env: {
    ...process.env, HOST: '127.0.0.1', PORT: '0', IRGE_DATA_DIR: offers, IRGE_FACTORY_DIR: factory,
    IRGE_PREVIEW_DIR: previews, IRGE_AUTO_GENERATE_OFFERS: '1'
  } });
  const stopped = once(server, 'exit');
  try {
    let stderr = '';
    server.stderr.on('data', bytes => { stderr += bytes; });
    const port = await Promise.race([
      new Promise(resolve => server.stdout.on('data', bytes => {
        const address = /127\.0\.0\.1:(\d+)/.exec(String(bytes));
        if (address) resolve(address[1]);
      })),
      stopped.then(([code]) => { throw Error('Server exited ' + code + '\n' + stderr); }),
      new Promise((_, reject) => setTimeout(() => reject(Error('Server did not start')), 15_000).unref())
    ]);
    const origin = 'http://127.0.0.1:' + port;
    const call = (route, options) => fetch(origin + route, { signal: AbortSignal.timeout(20_000), ...options });
    const post = async (route, value, headers = {}) => {
      const response = await call(route, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(value) });
      assert.equal(response.status, 200);
      return response.json();
    };
    const match = () => post('/api/plans/match', request);
    const offer = await match();
    assert.equal(offer.reused, true);
    assert.equal(offer.houseJobs.length, 5);
    let totalBytes = 0;
    for (const [index, row] of offer.houseJobs.entries()) {
      assert.equal(row.status, 'asset');
      assert.equal(row.preview.status, 'ready');
      assert.equal(row.preview.geometryHash, row.geometryHash);
      assert.equal(row.preview.assetVersion, row.assetVersion);
      assert.equal(row.job.status, 'ready');
      assert.deepEqual(row.job.preview, row.preview);
      const exact = await post('/api/houses/resolve', { offerKey: offer.key, planId: row.planId });
      assert.equal(exact.status, 'asset');
      assert.deepEqual(exact.houseSpec.p, offer.rows[index].plan);
      assert.equal(exact.geometryHash, row.geometryHash);
      assert.equal(exact.assetVersion, bundleVersion(row.geometryHash,
        ['model', 'roof', 'illumination'].map(role => exact.asset[role].sha256)));
      assert.equal(exact.assetVersion, row.assetVersion);
      for (const image of Object.values(row.preview.images)) {
        const response = await call(image.url);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), 'image/webp');
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.length, image.byteLength);
        assert.equal(digest(bytes), image.sha256);
        totalBytes += bytes.length;
        const etag = '"sha256-' + image.sha256 + '"';
        assert.equal(response.headers.get('etag'), etag);
        assert.equal((await call(image.url, { method: 'HEAD', headers: { 'if-none-match': etag } })).status, 304);
        assert.equal((await call(image.url.replace(row.assetVersion, '0'.repeat(64)))).status, 404);
      }
    }
    console.log('PASS five exact offer rows and ten checksummed exterior/interior images · ' + totalBytes + ' bytes');

    const first = offer.houseJobs[0];
    const { assetVersion, geometryHash } = first;
    const jobUrl = '/api/house-jobs/' + first.job.id;
    const job = async () => (await (await call(jobUrl)).json()).job;
    const house = path.join(previews, geometryHash);
    const pair = path.join(house, assetVersion);
    const held = pair + '.held';
    const heartbeat = path.join(previews, 'capture-worker.json');
    const failed = path.join(house, assetVersion + '.failed.json');
    const imageUrl = first.preview.images.exterior.url;
    await fs.rename(pair, held);
    assert.equal((await job()).preview.status, 'unavailable');
    await fs.writeFile(heartbeat, JSON.stringify({ expiresAt: Date.now() + 25_000 }));
    const pending = await job();
    assert.equal(pending.status, 'ready');
    assert.equal(pending.preview.status, 'pending');
    assert.equal(pending.preview.assetVersion, assetVersion);
    assert.equal(pending.preview.images, undefined);
    const reopened = (await match()).houseJobs[0];
    assert.equal(reopened.job.id, first.job.id);
    assert.equal(reopened.preview.status, 'pending');
    const asset = await post('/api/houses/resolve', { offerKey: offer.key, planId: first.planId });
    assert.equal(asset.status, 'asset');
    assert.equal(asset.assetVersion, assetVersion);
    await fs.writeFile(failed, JSON.stringify({ geometryHash, assetVersion }));
    assert.equal((await job()).preview.status, 'unavailable');
    await fs.rm(failed);
    await fs.writeFile(heartbeat, JSON.stringify({ expiresAt: Date.now() - 1 }));
    assert.equal((await job()).preview.status, 'unavailable');
    assert.equal((await call(imageUrl)).status, 404);
    await fs.rename(held, pair);
    assert.equal((await job()).preview.status, 'ready');
    await fs.writeFile(path.join(pair, 'poster-interior.webp'), Buffer.from('damaged'));
    assert.equal((await job()).preview.status, 'unavailable');
    assert.equal((await call(imageUrl)).status, 404, 'Invalid member withholds the whole pair');
    assert.equal((await post('/api/houses/resolve', { offerKey: offer.key, planId: first.planId })).status, 'asset');
    assert.equal((await call(imageUrl, { method: 'POST' })).status, 405);
    console.log('PASS live capture and expiry, failed marker, atomic pair, stale cache rejection and independent exact PBR');
  } finally {
    server.kill();
    await stopped;
    await fs.rm(previews, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
