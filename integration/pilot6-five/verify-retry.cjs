'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../pilot6/verify-product.cjs');

async function main(releaseArg, dataArg) {
  assert(releaseArg && dataArg, 'Usage: verify-retry.cjs <candidate> <Q72 snapshot>');
  const release = path.resolve(releaseArg);
  const data = path.resolve(dataArg);
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'irge-p6-retry-'));
  await fs.cp(path.join(data, 'factory'), scratch, { recursive:true });
  const original = JSON.parse(await fs.readFile(path.join(data, 'evidence/original-offer.json')));
  const {openQueue} = require(path.join(release, 'release/backend/factory-queue.cjs'));
  const queue = openQueue(scratch);
  const worker = 'pilot6-qa-no-render';
  try {
    await run(release, path.join(scratch, 'offers'), 'pilot6', async origin => {
      async function retry(row, expected) {
        const {artifactId} = JSON.parse(queue.job(row.spec.hash).output);
        const asset = path.join(scratch, 'bundles', artifactId, 'house-' + row.spec.hash, 'roof.glb');
        await fs.appendFile(asset, Buffer.from([0]));
        const response = await fetch(origin + '/api/house-jobs/' + row.jobId + '/retry', {method:'POST', signal:AbortSignal.timeout(7000)});
        assert.equal(response.status, expected);
        const {job} = await response.json();
        assert.equal(job.id, row.jobId);
        assert.equal(job.geometryHash, row.spec.hash);
        return job;
      }
      const offline = await retry(original.rows[0], 409);
      assert.equal(offline.status, 'failed');
      assert.equal(offline.error, 'asset_unverified');
      assert.equal(offline.workerOnline, false);
      queue.heartbeat(worker);
      const online = await retry(original.rows[1], 200);
      assert.equal(online.status, 'queued');
      assert.equal(online.attempt, 0);
      assert.deepEqual(JSON.parse(queue.job(online.geometryHash).spec), original.rows[1].spec);
      console.log('PASS direct retry verifies the published bundle, reports offline correctly, and requeues the same exact job once online');
    }, { IRGE_FACTORY_DIR: scratch });
  } finally { queue.offline(worker); queue.close(); }
}

main(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
