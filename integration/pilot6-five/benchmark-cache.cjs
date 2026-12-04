'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function run(baselineArg, candidateArg, dataArg, out) {
  assert(baselineArg && candidateArg && dataArg && out, 'Usage: benchmark-cache.cjs <baseline> <candidate> <Q72 data> <report>');
  const backend = directory => path.resolve(directory, 'release/backend');
  const before = backend(baselineArg);
  const after = backend(candidateArg);
  const root = path.resolve(dataArg, 'previews');
  const results = JSON.parse(fs.readFileSync(path.resolve(dataArg, 'evidence/fresh-results.json')));
  const labels = ['model','roof','illumination'];
  const names = ['baked.glb','roof.glb','illumination.png'];
  const approved = new Map(results.assets.map(item => [item.geometryHash, { generated: true,
    files: Object.fromEntries(names.map((file,i) => [file,{digest:item.files[labels[i]].sha256}])) }]));
  const services = [before, after].map(p => require(path.join(p,'house-previews.cjs')).createPreviews(root, hash => approved.get(hash)));
  for (const hash of approved.keys()) assert.deepEqual(services[0].describe(hash), services[1].describe(hash));
  const repetitions = 500;
  const runs = [];
  for (let index = 0; index < 6; index++) {
    const stage = index % 2;
    const service = services[stage];
    let reads = 0;
    const read = fs.readFileSync;
    fs.readFileSync = (file, ...args) => {
      if (String(file).startsWith(root + path.sep)) reads++;
      return read(file, ...args);
    };
    const start = performance.now();
    try {
      for (let i = 0; i < repetitions; i++) {
        for (const hash of approved.keys()) assert.equal(service.describe(hash).status, 'ready');
      }
      runs.push({ stage: stage ? 'warm candidate' : 'baseline', calls: repetitions * approved.size,
        payloadReads: reads, elapsedMs: Math.round(performance.now() - start) });
    } finally { fs.readFileSync = read; }
  }
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(),'irge-perf-'));
  const first = results.assets[0];
  const spec = JSON.parse(fs.readFileSync(path.resolve(dataArg,'evidence/original-offer.json'))).rows[0].spec;
  const candidate = require(path.join(after,'house-previews.cjs'));
  const pair = path.join(fixture,first.geometryHash,first.assetVersion);
  fs.cpSync(path.join(root,first.geometryHash,first.assetVersion),pair,{recursive:true});
  const preview = candidate.createPreviews(fixture, hash => approved.get(hash));
  assert.equal(preview.describe(first.geometryHash).status, 'ready');
  const image = path.join(pair,'poster-interior.webp');
  const info = fs.statSync(image);
  const content = fs.readFileSync(image);
  content[content.length - 1] ^= 1;
  fs.writeFileSync(image,content);
  fs.utimesSync(image,info.atime,info.mtime);
  assert.equal(preview.describe(first.geometryHash).status,'unavailable');

  const { openQueue, leaseMs } = require(path.join(after,'factory-queue.cjs'));
  let now = Date.now();
  const queue = openQueue(fixture,() => now);
  const writer = new DatabaseSync(path.join(fixture,'factory.sqlite'));
  try {
    queue.heartbeat('first');
    const job = queue.selection(spec).job;
    assert.equal(queue.claim('first').public_id,job.public_id);
    writer.exec('BEGIN IMMEDIATE');
    const started = performance.now();
    assert.equal(queue.status(job.public_id).job.state, 'running');
    const readUnderWriteLockMs = performance.now() - started;
    writer.exec('ROLLBACK');
    now += leaseMs + 1;
    const recovery = queue.status(job.public_id);
    assert.equal(recovery.job.state,'queued');
    assert.equal(recovery.job.error,'worker_interrupted');
    queue.heartbeat('second');
    assert.equal(queue.claim('second').public_id,job.public_id);
    assert.equal(queue.finish(job.id,'first',{},null),false);
    fs.writeFileSync(out,JSON.stringify({runs,readUnderWriteLockMs,corruptPairRejected:true,
      sameJobRecovered:true,expiredWriterFenced:true},null,2) + '\n');
  } finally { writer.close(); queue.close(); }
}

run(...process.argv.slice(2));
