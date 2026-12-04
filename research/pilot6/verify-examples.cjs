'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {direct, loadCheckpoint} = require('./infer.cjs');
const {runtime} = require('./protocol.cjs');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const [release, checkpointFile, results] = process.argv.slice(2);
assert(release && checkpointFile && results, 'Usage: verify-examples.cjs <Pilot 5 package> <checkpoint> <results>');
const R = runtime(release), checkpoint = loadCheckpoint(checkpointFile), seen = new Set();
for (const entry of fs.readdirSync(results, {withFileTypes: true}).filter(entry => entry.isDirectory())) {
  const folder = path.join(results, entry.name);
  const row = read(path.join(folder, 'request.json'));
  const spec = R.House.validate(read(path.join(folder, 'house-spec.json')));
  const {generation, actions} = read(path.join(folder, 'generation.json'));
  const replay = direct(R, row, checkpoint).candidates.find(candidate => candidate.generation.trial === generation.trial);
  assert(replay, entry.name);
  assert.deepEqual(replay, {houseSpec: spec, generation, actions});
  assert(R.Decoder.checked({spec}).clear);
  assert(!seen.has(spec.hash));
  seen.add(spec.hash);
  console.log(entry.name, spec.p.layout ?? 'straight-hall', spec.hash);
}
assert(seen.size >= 6, 'Expected at least six independent example plans');
