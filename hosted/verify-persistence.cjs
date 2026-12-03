'use strict';

const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { readFile, writeFile } = require('node:fs/promises');

async function main() {
  const [phase, url, deploymentId, evidenceFile] = process.argv.slice(2);
  assert(['seed', 'replay'].includes(phase) && url && deploymentId && evidenceFile,
    'Usage: node verify-persistence.cjs <seed|replay> <origin> <deployment ID> <evidence.json>');
  const { origin, protocol, hostname } = new URL(url);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(hostname);
  assert(protocol === 'https:' || (protocol === 'http:' && loopback), 'Use the hosted HTTPS origin');

  const prior = phase === 'replay' ? JSON.parse(await readFile(evidenceFile, 'utf8')).before : null;
  if (phase === 'replay') assert(prior?.reused === false, 'Seed a new offer before redeploying');
  if (prior) {
    assert.equal(origin, prior.origin, 'Use the same staging origin across deployments');
    assert.notEqual(deploymentId, prior.deploymentId, 'Record the new service deployment ID');
  }

  const requestId = prior?.requestId ?? 'staging-persistence-' + randomUUID();
  const response = await fetch(origin + '/api/plans/match', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ requestId, brief: { area: 118, bed: 3, bath: 2, utility: false } }),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000)
  });
  assert.equal(response.status, 200, 'The staging service must return an offer');
  assert.equal(response.headers.get('x-irge-generation'), 'offline');
  const { key, rows, requestId: echoedId, reused } = await response.json();
  assert.equal(echoedId, requestId);
  assert(typeof key === 'string' && key.length > 0);
  assert(Array.isArray(rows) && rows.length > 0, 'Expected compatible plans for the synthetic brief');
  assert.equal(reused, phase === 'replay', 'Expected the existing SQLite offer after redeploy');
  const rowsSha256 = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  const observation = { origin, deploymentId, requestId, key, rows: rows.length, rowsSha256, reused,
    observedAt: new Date().toISOString() };

  if (prior) {
    assert.equal(key, prior.key);
    assert.equal(rowsSha256, prior.rowsSha256, 'The selected rows and geometry must survive unchanged');
  }
  const evidence = prior ? { before: prior, after: observation } : { before: observation };
  await writeFile(evidenceFile, JSON.stringify(evidence, null, 2) + '\n', { flag: prior ? 'w' : 'wx' });
  console.log(JSON.stringify(observation));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
