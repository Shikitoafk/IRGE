'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../research/pilot6/protocol.cjs');
const I = require('../research/pilot6/infer.cjs');

const checkpointSha256 = '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4';
const checkpointName = 'pilot-6-d286507-gru-quality';
const workerTimeoutMs = 6000;

function infer(request) {
  const checkpoint = I.loadCheckpoint(path.join(__dirname, '../research/pilot6/gru-quality.json'));
  assert.equal(checkpoint.sha256, checkpointSha256, 'Expected the accepted Pilot 6 GRU');
  const R = P.runtime(path.resolve(__dirname, '../../..'));
  const {candidates, diagnostics} = I.direct(R, request, checkpoint);
  const scored = candidates.map(({houseSpec, generation}) => ({
    spec: houseSpec,
    topology: R.Data.layoutKey(houseSpec.p),
    quality: R.Quality.spatial(houseSpec),
    generation: {...generation, checkpoint: checkpointName, geometry: 'deterministic', rehearsal: false},
  }));
  const selected = R.Quality.selectQuality(scored, P.draws);
  return {diagnostics, candidates: selected.map(({spec, generation}) => ({houseSpec: spec, generation}))};
}

if (require.main === module) {
  try {
    const request = JSON.parse(fs.readFileSync(process.argv[2] ?? 0, 'utf8'));
    process.stdout.write(JSON.stringify(infer(request)) + '\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {infer,checkpointSha256,checkpointName,workerTimeoutMs};
