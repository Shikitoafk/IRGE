'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const House = require('../../house-spec.cjs');
const Match = require('../../match-cache.js');
const G = require('../generative/grammar.cjs');
const D = require('../generative/data.cjs');
const C = require('./decoder.cjs');
const I = require('./inference.cjs');

const root = process.argv[2] ?? path.join(__dirname, 'results', 'cpu-002');
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const metrics = read('metrics.json');
assert.equal(House.sha256(fs.readFileSync(path.join(__dirname, 'weights.json'))), metrics.weightSha256);
const results = JSON.parse(gunzipSync(fs.readFileSync(path.join(root, 'attempts.json.gz'))));
const checkpoint = I.loadWeights();
assert.equal(results.length, 40);
for (const row of results) {
  const intent = C.normalizeBrief(row.brief);
  for (const record of row.methods.constrained.attempted) {
    if (!record.draft) {
      assert(row.negative && !record.rawValid);
      continue;
    }
    const recomputed = C.assess(intent, record.draft);
    assert.equal(recomputed.houseSpecValid, record.rawValid);
    assert.equal(recomputed.clear, record.rawClear);
    House.validate(recomputed.spec);
  }
  for (const m of Object.values(row.methods)) {
    assert(m.selected.every(r => !r.scene.fixtureCollisions && !r.scene.doorObstructions));
    if (row.negative) assert.equal(m.selected.length, 0);
  }
}
const official = new Set();
for (const i of [1, 2, 3]) {
  const spec = House.validate(read(`factory-${i}/house-spec.json`));
  const brief = read(`factory-${i}/brief.json`);
  const evidence = read(`factory-${i}/evidence.json`);
  const draft = read(`factory-${i}/model-actions.json`);
  assert.equal(evidence.hash, spec.hash);
  assert(evidence.newToPilot2Corpus && evidence.newShapeToPairedRules);
  assert.equal(House.factoryProfile(spec), 'cross-hall-baked-v1');
  assert(C.checked({ spec }).clear);
  assert(I.unique(spec, [...official]));
  official.add(spec);
  const intent = C.normalizeBrief(brief);
  assert(Match.exactRequirements(spec.p, intent, 0));
  assert.deepEqual(C.identify(G.compilePlan(intent, draft).p), spec);
  const replay = I.guarded(brief, { seed: evidence.seed, checkpoint });
  assert(replay.outputs.some(row => row.houseSpec.hash === spec.hash));
  if (fs.existsSync(path.join(root, `factory-${i}/asset-manifest.json`))) {
    const manifest = read(`factory-${i}/asset-manifest.json`);
    assert.equal(manifest.geometryHash, spec.hash);
    assert.equal(manifest.specSha256, House.sha256(fs.readFileSync(path.join(root, `factory-${i}/house-spec.json`))));
  }
}
if (fs.existsSync(path.join(root, 'factory-1/native-evidence.json'))) {
  const native = read('factory-1/native-evidence.json');
  const html = fs.readFileSync(path.join(root, 'factory-1/offline-demo.html'), 'utf8');
  const embeddedSpec = html.match(/id="house-data">([^<]+)<\/script>/u)[1];
  const embeddedGlb = html.match(/id="asset-base">data:model\/gltf-binary;base64,([^<]+)<\/script>/u)[1];
  const glb = Buffer.from(embeddedGlb, 'base64');
  assert.deepEqual(House.validate(JSON.parse(embeddedSpec)), read('factory-1/house-spec.json'));
  assert.equal(House.sha256(glb), native.presentedGlbSha256);
  assert.equal(House.sha256(glb.subarray(20 + glb.readUInt32LE(12))), native.geometrySha256);
  assert.equal(read('factory-1/browser-evidence.json').hash, native.hash);
}

const sample = read('factory-1/brief.json');
const catalog = [];
for (let n = 0; n < 16; n++) {
  const intent = C.normalizeBrief(sample);
  const plan = D.procedural(intent, n, 28 + n);
  if (plan && Match.review(plan)) catalog.push(House.fromPlan(plan));
}
const defaultOffer = I.hybrid(sample, { catalog });
assert(defaultOffer.outputs.length && defaultOffer.outputs.every(r => r.origin !== 'learned'));
const optIn = I.hybrid(sample, { catalog, learned: true });
assert(optIn.outputs.filter(r => r.origin === 'catalog').length <= 3 && optIn.outputs.length <= 5);
assert(optIn.outputs.every(r => C.checked({ spec: r.houseSpec }).clear));
const unavailable = I.hybrid(sample, { learned: true, checkpoint: {} });
assert.equal(unavailable.learnedStatus, 'unavailable');
assert(unavailable.outputs.length && unavailable.outputs.every(r => r.origin === 'procedural'));
assert.throws(() => I.guarded({ ...sample, address: 'private input' }), /normalized brief/);
console.log('Verified 864 raw emitted drafts, impossible briefs, three Factory replay identities, and opt-in fallback.');
