'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync} = require('node:zlib');
const P = require('./protocol.cjs');

function build(release, pilot4, out) {
  const R = P.runtime(release);
  const {Grammar, Decoder, Existing, House, Match, Data, Model} = R;
  const checkpoint = Existing.loadCheckpoint();
  const cohorts = P.cohorts(R, pilot4);
  const splitNames = ['validation', 'train'];
  const partition = {};
  const validationShapes = P.geometryIndex(Data);
  const geometry = [], hashes = new Set();
  const composition = {};

  for (const split of splitNames) {
    const examples = [], counts = {attempts: 0, invalid: 0, clearance: 0, duplicate: 0,
      nearValidation: 0, accepted: 0, bySource: {}, byFamily: {}, byProgram: {},
      byPlot: {bounded: 0, unbounded: 0}, quality: [], qualityWeight: []};
    let briefsWithPlans = 0;
    for (const {brief, seed} of cohorts[split]) {
      const intent = Decoder.normalizeBrief(brief);
      const rng = Model.random(seed);
      const localShapes = P.geometryIndex(Data), pool = [];
      for (let i = 0; i < 36; i++) {
        counts.attempts++;
        const source = i % 2 === 0 ? 'procedural' : 'frozen-sampled';
        let p;
        if (source === 'procedural') {
          p = Data.procedural(intent, i / 2, Math.floor(rng() * 2 ** 32));
          if (!p || !Match.review(p) || !Match.exactRequirements(p, intent, 0)) {
            counts.invalid++;
            continue;
          }
        } else {
          const raw = Existing.assessDraft(intent, Model.propose(intent, checkpoint, rng));
          if (!raw.houseSpecValid) { counts.invalid++; continue; }
          if (!raw.clear) { counts.clearance++; continue; }
          p = raw.p;
        }
        const spec = House.validate(House.fromPlan(p));
        if (!Decoder.checked({spec}).clear) { counts.clearance++; continue; }
        if (hashes.has(spec.hash) || localShapes.has(spec.p)) { counts.duplicate++; continue; }
        if (split === 'train' && validationShapes.has(spec.p)) { counts.nearValidation++; continue; }
        const family = Grammar.extract(spec.p).family;
        const actions = [];
        Grammar.trace(intent, spec.p, (event, target) => actions.push([
          P.stages.indexOf(event.stage), event.allowed.reduce((b, i) => b | (1 << i), 0),
          target, P.features(intent, event, Grammar),
        ]));
        const q = P.attributes(spec, R);
        // Convert plan metrics into within-brief preferences. The floor on
        // weights keeps low-scoring but valid room orders represented.
        const merit = q.score - 8 * q.proportionsFlagged / q.occupied +
          4 * q.sufficientGlazing / q.occupied + 10 * Math.min(q.averageGlazingRatio, .30);
        pool.push({actions, merit});
        hashes.add(spec.hash);
        localShapes.add(spec.p);
        if (split === 'validation') validationShapes.add(spec.p);
        const {width, depth, rooms} = spec.p;
        geometry.push({width, depth, rooms: rooms.map(({x, y, w, d}) => ({x, y, w, d}))});
        counts.accepted++;
        counts.bySource[source] = (counts.bySource[source] ?? 0) + 1;
        counts.byFamily[family] = (counts.byFamily[family] ?? 0) + 1;
        const key = P.program(brief);
        counts.byProgram[key] = (counts.byProgram[key] ?? 0) + 1;
        counts.byPlot[brief.width ? 'bounded' : 'unbounded']++;
        counts.quality.push(merit);
      }
      if (pool.length) {
        briefsWithPlans++;
        const center = P.mean(pool.map(row => row.merit));
        for (const {merit, actions} of pool) {
          const weight = Grammar.clamp(Math.exp((merit - center) / 3), .35, 3.5);
          counts.qualityWeight.push(weight);
          examples.push([weight, actions]);
        }
      }
    }
    assert(examples.length > (split === 'train' ? 4000 : 600), 'Insufficient dataset coverage');
    counts.meanMerit = P.mean(counts.quality);
    counts.meanWeight = P.mean(counts.qualityWeight);
    delete counts.quality;
    delete counts.qualityWeight;
    composition[split] = {...counts, briefs: cohorts[split].length, briefsWithPlans,
      events: examples.reduce((total, [, actions]) => total + actions.length, 0),
      stochasticEvents: examples.reduce((total, [, actions]) =>
        total + actions.filter(([, mask]) => (mask & (mask - 1)) !== 0).length, 0)};
    partition[split] = examples;
    console.log(split, JSON.stringify(composition[split]));
  }

  fs.mkdirSync(out, {recursive: true});
  const artifacts = {
    'actions.json.gz': gzipSync(JSON.stringify({stages: P.stages, classes: P.classes, ...partition})),
    'geometry.json.gz': gzipSync(JSON.stringify(geometry)),
    'holdout.json': JSON.stringify({test: cohorts.test, impossible: cohorts.impossible}, null, 2) + '\n',
  };
  for (const [file, bytes] of Object.entries(artifacts)) fs.writeFileSync(path.join(out, file), bytes);
  const sha256 = Object.fromEntries(Object.entries(artifacts).map(([name, bytes]) => [name, P.digest(bytes)]));
  P.write(path.join(out, 'data-manifest.json'), {
    seed: 621943, oldBriefKeysExcluded: cohorts.historicBriefKeys, frozenCheckpoint: Existing.checkpointSha256,
    nearMeters: P.tolerance, externalTrainingPlans: 0, candidateTrialsPerBrief: 36, sha256, composition,
  });
}

if (require.main === module) {
  const [release, pilot4, out] = process.argv.slice(2);
  assert(release && pilot4 && out, 'Usage: build-data.cjs <Pilot 5 package> <Pilot 4 checkout> <output>');
  build(release, pilot4, out);
}
