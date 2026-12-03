'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const House = require('../../house-spec.cjs');
const Match = require('../../match-cache.js');
const Offer = require('../../unique-offer.js');
const D = require('../generative/data.cjs');
const G = require('../generative/grammar.cjs');
const M = require('../generative/model.cjs');
const E = require('../generative/evaluation.cjs');
const C = require('./decoder.cjs');
const { geometryKey } = require('../dataset.cjs');

const budget = 24;
const weightsPath = path.join(__dirname, 'weights.json');
const loadWeights = () => JSON.parse(fs.readFileSync(weightsPath, 'utf8'));

function unique(spec, accepted) {
  const shape = D.mirrorShapes(spec.p)[0], geometry = geometryKey(spec.p);
  return !accepted.some(other => geometryKey(other.p) === geometry || D.near(shape, D.mirrorShapes(other.p)));
}

function guarded(brief, { seed = 271828, limit = 5, checkpoint = loadWeights(), avoid = [] } = {}) {
  const intent = C.normalizeBrief(brief);
  assert(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32, 'Expected an unsigned 32-bit seed');
  assert(Number.isInteger(limit) && limit >= 0 && limit <= 5, 'Expected up to five plans');
  const rng = M.random(seed);
  const decoder = C.createDecoder(intent, checkpoint);
  const outputs = [];
  for (let trial = 0; trial < budget && outputs.length < limit; trial++) {
    const { draft, result } = decoder.decode(rng);
    if (!result.clear) break;
    const spec = C.identify(result.p);
    if (!unique(spec, [...avoid, ...outputs.map(row => row.houseSpec)])) continue;
    outputs.push({ trial, provenance: 'learned-constraint-decoder', houseSpec: spec, modelActions: draft,
      sceneMetrics: E.sceneMetrics(spec) });
  }
  return { brief, seed, outputs, decoding: decoder.diagnostics };
}

// Explicit opt-in adapter. All catalog records are provided by the caller.
// This research entry point owns neither the private catalog nor production.
function hybrid(brief, { catalog = [], learned = false, seed = 271828, checkpoint } = {}) {
  const intent = C.normalizeBrief(brief), options = { allowRotation: intent.allowRotation, width: intent.maxWidth,
    depth: intent.maxDepth, storage: null, forceGenerate: true };
  assert(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32, 'Expected an unsigned 32-bit seed');
  const accepted = [];
  let learnedStatus = learned ? 'ready' : 'disabled';
  function add(spec, origin, tolerance) {
    House.validate(spec);
    if (!Match.exactRequirements(spec.p, intent, tolerance) ||
        !unique(spec, accepted.map(s => s.houseSpec)) ||
        accepted.some(row => !Offer.unlike(row.houseSpec.p, spec.p))) return;
    if (!C.checked({ spec }).clear) return;
    accepted.push({ origin, houseSpec: spec });
  }
  for (const spec of catalog) {
    if (accepted.length === 3) break;
    add(spec, 'catalog', intent.tolerance);
  }
  if (learned) {
    try {
      const { outputs } = guarded(brief, { seed, checkpoint, limit: 5 - accepted.length, avoid: accepted.map(s => s.houseSpec) });
      outputs.forEach(row => add(row.houseSpec, 'learned', 0));
      if (!outputs.length) learnedStatus = 'no-proposals';
    } catch {
      learnedStatus = 'unavailable';
    }
  }
  if (accepted.length < 5) {
    const requestId = 'pilot3-' + String(seed).padStart(8, '0');
    const offer = Offer.resolve(brief, {
      ...options, requestId, archive: { get: () => [], catalogue: () => [], nearby: () => [] },
      offers: { get: () => undefined, history: () => [], put: () => false },
    });
    for (const row of offer.rows) {
      if (accepted.length === 5) break;
      add(House.fromPlan(row.plan), 'procedural', 0);
    }
  }
  return { brief, learnedStatus, outputs: accepted };
}

if (require.main === module) {
  try {
    const [mode, file, seed = '271828', optIn] = process.argv.slice(2);
    assert(['generate', 'hybrid'].includes(mode) && file, 'Usage: inference.cjs generate|hybrid <brief.json> [seed] [--learned]');
    const brief = JSON.parse(fs.readFileSync(file, 'utf8'));
    const n = Number(seed);
    console.log(JSON.stringify(mode === 'generate' ? guarded(brief, { seed: n }) :
      hybrid(brief, { seed: n, learned: optIn === '--learned' }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { budget, loadWeights, unique, guarded, hybrid };
