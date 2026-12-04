'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const P = require('./protocol.cjs');

function loadCheckpoint(file) {
  const bytes = fs.readFileSync(file);
  const model = JSON.parse(bytes);
  assert.equal(model.schema, 'irge.research.pilot6-checkpoint/1');
  assert.deepEqual(model.stages, P.stages);
  assert.equal(model.classes, P.classes);
  assert(['linear', 'mlp', 'gru'].includes(model.architecture));
  return {...model, sha256: P.digest(bytes)};
}

function affine(matrix, bias, x) {
  return matrix.map((row, i) => {
    let sum = bias[i];
    for (let j = 0; j < row.length; j++) sum += row[j] * x[j];
    return sum;
  });
}

const sigmoid = x => 1 / (1 + Math.exp(-x));

function predictor(checkpoint) {
  const {weights: w, architecture, classes, features} = checkpoint;
  if (architecture === 'linear') return {
    logits(stage, vector) {
      assert.equal(vector.length, features);
      const [bath, remaining] = [vector[2] + 2, vector[18] * 3];
      const x = [1, ...vector, Number(bath > 1 && Math.abs(bath - remaining) < .00001),
        vector[27] * vector[17], vector[28] * vector[17]];
      const matrix = w[`linear.${stage}.weight`];
      return [...affine(matrix, new Array(matrix.length).fill(0), x), ...new Array(classes - matrix.length).fill(0)];
    },
    commit() {},
  };
  const hiddenSize = w['head.weight'][0].length;
  let hidden = Array(hiddenSize).fill(0), previous = 0;
  return {
    logits(stage, vector) {
      assert.equal(vector.length, features);
      const x = [...vector, ...w['stage.weight'][stage]];
      if (architecture === 'gru') {
        x.push(...w['previous.weight'][previous]);
        const input = affine(w['gru.weight_ih_l0'], w['gru.bias_ih_l0'], x);
        const recurrent = affine(w['gru.weight_hh_l0'], w['gru.bias_hh_l0'], hidden);
        hidden = hidden.map((h, j) => {
          const reset = sigmoid(input[j] + recurrent[j]);
          const update = sigmoid(input[j + hiddenSize] + recurrent[j + hiddenSize]);
          const n = j + hiddenSize * 2;
          return (1 - update) * Math.tanh(input[n] + reset * recurrent[n]) + update * h;
        });
        return affine(w['head.weight'], w['head.bias'], hidden);
      }
      const first = affine(w['hidden1.weight'], w['hidden1.bias'], x).map(a => Math.max(0, a));
      const next = affine(w['hidden2.weight'], w['hidden2.bias'], first).map(a => Math.max(0, a));
      return affine(w['head.weight'], w['head.bias'], next);
    },
    commit(stage, index) { previous = 1 + stage * classes + index; },
  };
}

function sample(logits, allowed, temperature, rng) {
  const scores = allowed.map(i => logits[i] / temperature);
  const peak = Math.max(...scores);
  const weights = scores.map(score => Math.exp(score - peak));
  let position = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < allowed.length - 1; i++) {
    position -= weights[i];
    if (position < 0) return allowed[i];
  }
  return allowed.at(-1);
}

function propose(R, intent, checkpoint, rng) {
  const {Grammar} = R, policy = predictor(checkpoint);
  return Grammar.walk(intent, event => {
    const stage = P.stages.indexOf(event.stage);
    // Forced actions still advance the recurrent state and the previous token.
    const logits = checkpoint.architecture === 'gru' || event.allowed.length > 1 ?
      policy.logits(stage, P.features(intent, event, Grammar)) : null;
    const index = event.allowed.length === 1 ? event.allowed[0] :
      sample(logits, event.allowed, stage < 2 ? .90 : .85, rng);
    policy.commit(stage, index);
    return {index, value: Grammar.ranges[event.stage] ? Grammar.binValue(event.stage, index, rng()) : undefined};
  });
}

function direct(R, row, checkpoint, frozen = false) {
  const {Grammar, House, Match, Decoder, Existing, Model} = R;
  const intent = Decoder.normalizeBrief(row.brief);
  assert(Number.isInteger(row.seed) && row.seed >= 0 && row.seed < 2 ** 32, 'Expected a 32-bit seed');
  const rng = Model.random(row.seed);
  const assess = draft => Existing.assessDraft(intent, draft);
  const candidates = [], seen = new Set();
  const diagnostics = {attempts: P.draws, rawValid: 0, rawClear: 0, repaired: 0, unique: 0};
  for (let trial = 0; trial < P.draws; trial++) {
    let actions = frozen ? Model.propose(intent, checkpoint, rng) : propose(R, intent, checkpoint, rng);
    let result = assess(actions);
    diagnostics.rawValid += Number(result.houseSpecValid);
    diagnostics.rawClear += Number(result.clear);
    if (result.houseSpecValid && !result.clear) {
      const repair = Decoder.doorRepair(intent, actions, result, assess, 6);
      result = repair.result;
      actions = repair.draft;
      diagnostics.repaired += Number(result.clear);
    }
    if (!result.clear) continue;
    const houseSpec = House.validate(House.fromPlan(result.p));
    assert(Match.exactRequirements(houseSpec.p, intent, 0));
    assert(Decoder.checked({spec: houseSpec}).clear);
    if (seen.has(houseSpec.hash)) continue;
    seen.add(houseSpec.hash);
    candidates.push({houseSpec, actions, generation: {
      kind: 'learned', checkpoint: frozen ? 'pilot-4-a16051a' : checkpoint.name,
      checkpointSha256: frozen ? Existing.checkpointSha256 : checkpoint.sha256,
      seed: row.seed, trial, geometryHash: houseSpec.hash, decoding: 'sample-validate-repair',
    }});
  }
  diagnostics.unique = seen.size;
  return {candidates, diagnostics};
}

function verifyParity(checkpoint, fixture) {
  const model = predictor(checkpoint);
  let maxAbsError = 0;
  fixture.trace.forEach(([stage, , index, vector], j) => {
    const predicted = model.logits(stage, vector);
    predicted.forEach((value, k) => {
      maxAbsError = Math.max(maxAbsError, Math.abs(value - fixture.logits[j][k]));
    });
    model.commit(stage, index);
  });
  assert(maxAbsError < .00003, 'Exported checkpoint differs from CPU PyTorch');
  return {events: fixture.trace.length, maxAbsError};
}

if (require.main === module) {
  const [release, file, briefFile] = process.argv.slice(2);
  assert(release && file && briefFile, 'Usage: infer.cjs <Pilot 5 package> <checkpoint> <request JSON>');
  const row = JSON.parse(fs.readFileSync(briefFile, 'utf8'));
  console.log(JSON.stringify(direct(P.runtime(release), row, loadCheckpoint(file)), null, 2));
}

module.exports = {loadCheckpoint, direct, verifyParity};
