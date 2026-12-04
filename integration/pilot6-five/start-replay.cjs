'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const checkpoint = '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4';

function main(softwareArg, dataArg) {
  assert(softwareArg && dataArg, 'Usage: node start-replay.cjs <extracted Pilot 6 software> <extracted Q72 data>');
  const software = path.resolve(softwareArg);
  const data = path.resolve(dataArg);
  const manifest = readJson(path.join(software, 'RELEASE.json'));
  const weights = fs.readFileSync(path.join(software, 'release/backend/research/pilot6/gru-quality.json'));
  assert.equal(manifest.pilot6?.checkpointSha256, checkpoint, 'Expected the accepted Pilot 6 software');
  assert.equal(createHash('sha256').update(weights).digest('hex'), checkpoint, 'Pilot 6 weights failed verification');
  const original = readJson(path.join(data, 'evidence/original-offer.json'));
  assert.equal(original.rows.length, 5);
  const offers = new DatabaseSync(path.join(data, 'offers/offers-pilot6.sqlite'), { readOnly: true });
  try {
    const saved = offers.prepare('SELECT response FROM offers WHERE key=?').get(original.offerKey);
    assert(saved, 'The extracted data must contain its original Q72 offer');
    const rows = JSON.parse(saved.response).rows;
    assert.deepEqual(rows.map(row => row.generation), original.rows.map(row => row.generation));
    assert(rows.every(row => row.generation?.checkpointSha256 === checkpoint));
  } finally { offers.close(); }
  const factory = new DatabaseSync(path.join(data, 'factory/factory.sqlite'), { readOnly: true });
  try {
    const find = factory.prepare('SELECT state, public_id FROM jobs JOIN customer_renders ON jobs.id=job_id WHERE jobs.id=?');
    for (const { spec, jobId } of original.rows) {
      const job = find.get('house-' + spec.hash);
      assert.equal(job?.state, 'built');
      assert.equal(job.public_id, jobId);
    }
  } finally { factory.close(); }
  const port = Number(process.env.PORT ?? 18892);
  assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Expected a valid local port');
  const demo = manifest.demo?.requestId === original.request.requestId &&
    fs.existsSync(path.join(software, 'release/site/competition-offer.js'));
  if (demo) assert.deepEqual(manifest.demo.geometryHashes, original.rows.map(row => row.spec.hash));
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), IRGE_LEARNED: '1', IRGE_LEARNED_MODEL: 'pilot6',
    IRGE_AUTO_GENERATE_OFFERS: '1', IRGE_DEMO_OFFER: demo ? '1' : '0', IRGE_BLENDER: '', IRGE_MONTAGE_DEVICE: 'CPU',
    IRGE_DATA_DIR: path.join(data,'offers'), IRGE_FACTORY_DIR: path.join(data,'factory'), IRGE_PREVIEW_DIR: path.join(data,'previews') };
  const child = spawn(process.execPath, ['server.cjs'], { cwd: software, stdio: 'inherit', windowsHide: true, env });
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => child.kill());
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 0; });
  console.log('IRGE replay · http://127.0.0.1:' + port + (demo ? '/?competition=1' : '/'));
}

try { main(...process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
