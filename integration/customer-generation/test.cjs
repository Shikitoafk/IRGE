'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');

async function main() {
  assert(process.argv[2], 'Usage: node test.cjs <customer generation payload>');
  const payload = path.resolve(process.argv[2]);
  const { openQueue, leaseMs } = require(path.join(payload, 'release/backend/factory-queue.cjs'));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'irge-customer-factory-test-'));
  const factory = path.join(root, 'factory');
  const queue = openQueue(factory);
  const worker = randomUUID();
  const server = spawn(process.execPath, ['server.cjs'], { cwd: payload, windowsHide: true,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', IRGE_DATA_DIR: path.join(root, 'data'), IRGE_FACTORY_DIR: factory }
  });
  const stopped = once(server, 'exit');
  try {
    let errors = '';
    server.stderr.on('data', chunk => { errors += chunk; });
    const port = await Promise.race([
      new Promise(resolve => server.stdout.on('data', chunk => {
        const address = /127\.0\.0\.1:(\d+)/.exec(String(chunk));
        if (address) resolve(address[1]);
      })),
      stopped.then(([code]) => { throw Error('Packaged API exited ' + code + ': ' + errors); }),
      new Promise((_, reject) => setTimeout(() => reject(Error('Packaged API startup timed out')), 15000).unref())
    ]);
    const origin = 'http://127.0.0.1:' + port;
    const request = async (route, status, options = {}) => {
      const response = await fetch(origin + route, { signal: AbortSignal.timeout(20_000), ...options });
      assert.equal(response.status, status, route);
      return response.json();
    };
    const post = (route, body) => request(route, 200, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body) });

    const smoke = spawnSync(process.execPath, [path.join(payload, 'smoke.cjs'), origin], { encoding: 'utf8', timeout: 90_000 });
    process.stdout.write(smoke.stdout || '');
    assert.equal(smoke.status, 0, smoke.stderr);
    const match = await post('/api/plans/match', {
      requestId: 'factory-test-' + randomUUID(), brief: { area: 60, bed: 2, bath: 1, utility: false }
    });
    const selection = { offerKey: match.key, planId: match.rows[0].id };
    const resolve = () => post('/api/houses/resolve', selection);
    const offline = await resolve();
    assert.equal(offline.status, 'generation_unavailable');
    assert.equal(offline.job, undefined);
    assert.deepEqual(offline.houseSpec.p, match.rows[0].plan);
    assert.equal(queue.job(offline.geometryHash), undefined);

    queue.heartbeat(worker);
    const replies = await Promise.all(Array.from({ length: 6 }, resolve));
    const id = replies[0].job.id;
    assert(replies.every(item => item.status === 'generation_queued' && item.job.id === id &&
      item.job.geometryHash === offline.geometryHash));
    const route = '/api/house-jobs/' + id;
    await request('/api/house-jobs/' + offline.geometryHash, 404);
    assert.equal((await request(route, 200)).job.stage, 'queued');

    const claimed = queue.claim(worker);
    assert.deepEqual(JSON.parse(claimed.spec), offline.houseSpec);
    assert.equal(queue.claim(randomUUID()), null);
    queue.stage(claimed.id, worker, 'modeling');
    const running = await resolve();
    assert.equal(running.status, 'generation_running');
    assert.equal(running.job.stage, 'modeling');
    assert.equal(running.job.attempt, 1);
    assert.equal(queue.finish(claimed.id, randomUUID(), null, 'render_failed'), false);
    assert(queue.finish(claimed.id, worker, null, 'render_failed'));
    queue.offline(worker);
    assert.equal((await resolve()).status, 'generation_failed');
    const rejected = await request(route + '/retry', 409, { method: 'POST' });
    assert.equal(rejected.job.canRetry, false);
    queue.heartbeat(worker);
    const retry = await request(route + '/retry', 200, { method: 'POST' });
    assert.equal(retry.job.id, id);
    assert.equal(retry.job.status, 'queued');
    assert.equal(queue.claim(worker).attempts, 2);
    console.log('PASS API matches 60 m², protects the exact HouseSpec, deduplicates six selections and gates retry by heartbeat');

    let time = Date.now();
    const expiring = openQueue(path.join(root, 'lease-test'), () => time);
    const next = randomUUID();
    try {
      expiring.heartbeat(worker);
      const seeded = expiring.selection(offline.houseSpec).job;
      assert.equal(expiring.claim(worker).public_id, seeded.public_id);
      time += leaseMs + 1;
      expiring.heartbeat(next);
      assert.equal(expiring.claim(next).public_id, seeded.public_id);
      assert.equal(expiring.finish(seeded.id, worker, null, 'render_failed'), false);
      assert(expiring.finish(seeded.id, next, null, 'render_failed'));
      assert.equal(expiring.status(seeded.public_id).job.attempts, 2);
    } finally { expiring.close(); }
    console.log('PASS reclaimed job cannot be published by a stale worker lease');
  } finally {
    server.kill();
    await stopped;
    queue.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
