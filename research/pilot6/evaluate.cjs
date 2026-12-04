'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const P = require('./protocol.cjs');
const I = require('./infer.cjs');
const topology = require('./topology.cjs');

const sum = xs => xs.reduce((a, b) => a + b, 0);
const p90 = xs => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * .9) - 1];
const proportion = a => a.proportionsFlagged / a.occupied;
const glazing = a => a.sufficientGlazing / a.occupied;
const stats = {
  quality: a => a.score, flaggedRoomShare: proportion, privacyM: a => a.bedroomDoorSeparation,
  livingKitchenM: a => a.livingKitchenDoorDistance, familyBathroomM: a => a.familyBathDistance,
  guestBathroomM: a => a.guestDistance, glazingShare: glazing, glazingRatio: a => a.averageGlazingRatio,
  portalReach: a => a.portalRoutes / a.rooms, viewpoints: a => a.originalRoutes / a.rooms,
  widePortalShare: a => a.wideRoutes / a.rooms,
  circulationAreaShare: a => a.circulationFraction,
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const shorthand = catalogue => Object.fromEntries(Object.entries(stats).map(([key, read]) =>
  [key, P.mean(catalogue.map(c => read(c.quality)).filter(x => x !== null))]));

function procedural(R, row) {
  const {Data, Model, House, Match, Decoder} = R;
  const intent = Decoder.normalizeBrief(row.brief), rng = Model.random(row.seed);
  const diagnostics = {attempts: P.draws, rawValid: 0, rawClear: 0, repaired: 0};
  const candidates = [], seen = new Set();
  for (let i = 0; i < P.draws; i++) {
    const p = Data.procedural(intent, i, Math.floor(rng() * 2 ** 32));
    if (!p || !Match.review(p) || !Match.exactRequirements(p, intent, 0)) continue;
    const houseSpec = House.validate(House.fromPlan(p));
    diagnostics.rawValid++;
    if (!Decoder.checked({spec: houseSpec}).clear) continue;
    diagnostics.rawClear++;
    if (seen.has(houseSpec.hash)) continue;
    seen.add(houseSpec.hash);
    candidates.push({houseSpec});
  }
  return {candidates, diagnostics};
}

function summary(rows, name) {
  const cases = rows.map(row => row.methods[name]);
  const chosen = cases.flatMap(row => row.chosen);
  const attempted = sum(cases.map(row => row.attempts));
  return {
    briefs: rows.length, complete: cases.filter(row => row.chosen.length === 5).length,
    empty: cases.filter(row => !row.chosen.length).length,
    unfilledSlots: rows.length * 5 - chosen.length, attempted,
    validBeforeRepair: sum(cases.map(row => row.rawValid)),
    clearBeforeRepair: sum(cases.map(row => row.rawClear)),
    recovered: sum(cases.map(row => row.repaired)),
    nearCorpusExcluded: sum(cases.map(row => row.nearCorpusExcluded)),
    selected: chosen.length,
    crossHall: chosen.filter(x => x.spec.p.layout === 'cross-hall').length,
    distinctOrdersPerBrief: P.mean(cases.map(row => new Set(row.chosen.map(x => x.topology)).size)),
    meanOrdersAcrossAllClear: P.mean(cases.map(row => row.allOrders)),
    inferenceP90Ms: p90(cases.map(row => row.inferenceMs)),
    shortlistP90Ms: p90(cases.map(row => row.shortlistMs)),
    ...shorthand(chosen),
  };
}

function paired(rows, left, right, key, random) {
  const blocks = new Map();
  for (const row of rows) {
    const a = row.methods[left].chosen, b = row.methods[right].chosen;
    if (a.length !== 5 || b.length !== 5) continue;
    const x = shorthand(a)[key], y = shorthand(b)[key];
    if (x === null || y === null) continue;
    const program = P.program(row.brief);
    const block = blocks.get(program) ?? [];
    block.push(x - y);
    blocks.set(program, block);
  }
  const cohorts = [...blocks.values()];
  if (!cohorts.length) return null;
  const differences = cohorts.flat();
  const boot = Array.from({length: 2000}, () =>
    P.mean(cohorts.flatMap(() => cohorts[Math.floor(random() * cohorts.length)]))).sort((a, b) => a - b);
  return {briefs: differences.length, programBlocks: cohorts.length, difference: P.mean(differences),
    exploratoryClusterBootstrap95: [boot[50], boot[1949]]};
}

function evaluate(release, pilot4, dataset, modelDir, out, seedOffset = 0) {
  const R = P.runtime(release), check = R.Existing.loadCheckpoint();
  const manifest = read(path.join(dataset, 'data-manifest.json'));
  for (const [filename, hash] of Object.entries(manifest.sha256)) {
    assert.equal(P.digest(fs.readFileSync(path.join(dataset, filename))), hash, filename);
  }
  const {test, impossible} = read(path.join(dataset, 'holdout.json'));
  const expected = P.cohorts(R, pilot4);
  assert.deepEqual({test, impossible}, {test: expected.test, impossible: expected.impossible});
  const index = P.geometryIndex(R.Data);
  const geometry = JSON.parse(gunzipSync(fs.readFileSync(path.join(dataset, 'geometry.json.gz'))));
  for (const p of geometry) index.add(p);
  const older = Object.values(R.Data.build().rows).flat();
  for (const {plan} of older) index.add(plan);

  const training = read(path.join(modelDir, 'training.json'));
  const models = Object.fromEntries(Object.keys(training.arms).map(name => {
    const checkpoint = I.loadCheckpoint(path.join(modelDir, name + '.json'));
    assert.equal(checkpoint.sha256, training.arms[name].checkpointSha256);
    assert.equal(checkpoint.datasetSha256, manifest.sha256['actions.json.gz']);
    const parity = I.verifyParity(checkpoint, read(path.join(modelDir, name + '-parity.json')));
    return [name, {checkpoint, parity}];
  }));
  assert(models.linear && models['gru-quality'] && models.gru && models.mlp && models['mlp-quality']);
  assert.equal(models.linear.checkpoint.parameters, sum(Object.values(check.weights).map(h => h.length * h[0].length)));

  const arms = {
    'pilot5-native': row => R.Existing.infer(row, check),
    'pilot5-common': row => I.direct(R, row, check, true),
    ...Object.fromEntries(Object.entries(models).map(([name, {checkpoint}]) =>
      [name, row => I.direct(R, row, checkpoint)])),
    procedural: row => procedural(R, row),
  };
  const names = Object.keys(arms);
  const parents = [];
  for (const run of Object.values(arms)) run({brief: {bed: 3, bath: 2, utility: false, area: 121.67}, seed: 49918});
  const samples = [...test, ...impossible].map(({seed, ...source}, i) => {
    const row = {...source, seed: (seed + seedOffset) >>> 0};
    const cycle = i % names.length, methods = {};
    for (const name of names.slice(cycle).concat(names.slice(0, cycle))) {
      const start = performance.now();
      const {candidates, diagnostics} = arms[name](row);
      const inferenceMs = performance.now() - start;
      const mark = performance.now();
      const novel = candidates.filter(c => !index.has(c.houseSpec.p)).map(c => ({
        spec: c.houseSpec, generation: c.generation, actions: c.actions,
        topology: R.Data.layoutKey(c.houseSpec.p), quality: P.attributes(c.houseSpec, R),
      }));
      if (name === 'gru-quality' && row.kind !== 'impossible') {
        parents.push(...novel.map(({spec, generation}) => ({spec, generation, brief: row.brief})));
      }
      methods[name] = {...diagnostics, inferenceMs, shortlistMs: 0,
        nearCorpusExcluded: candidates.length - novel.length,
        allOrders: new Set(novel.map(x => x.topology)).size, chosen: R.Quality.selectQuality(novel)};
      methods[name].shortlistMs = performance.now() - mark;
      for (const candidate of methods[name].chosen) {
        const {spec, quality} = candidate;
        const solids = R.Fixtures.fixtureMetrics(spec).obstacles.map(item => item.bounds);
        quality.wideRoutes = spec.p.rooms.filter((_, i) =>
          R.Quality.roomRoute(spec, i, solids, {radius: .32}).allPortals).length;
      }
    }
    console.log(row.id, names.map(name => methods[name].chosen.length).join(' '));
    return {...row, methods};
  });
  const fresh = samples.slice(0, test.length);
  const controls = samples.slice(test.length);
  for (const row of controls) assert(Object.values(row.methods).every(r => r.chosen.length === 0 && r.rawValid === 0));
  const analyze = rows => Object.fromEntries(names.map(name => [name, summary(rows, name)]));
  const driver = R.Model.random(85424);
  const comparisons = [
    ['gru-quality', 'pilot5-native'], ['gru-quality', 'pilot5-common'], ['gru-quality', 'procedural'],
    ['linear', 'pilot5-common'], ['mlp', 'linear'], ['gru', 'linear'], ['gru', 'mlp'],
    ['gru-quality', 'gru'], ['mlp-quality', 'mlp'], ['gru-quality', 'mlp-quality'],
  ];
  const contrasts = comparisons.map(([left, right]) => ({left, right,
    metrics: Object.fromEntries(Object.keys(stats).map(key => [key, paired(fresh, left, right, key, driver)]))}));
  const report = {
    drawsPerBrief: P.draws, seedOffset, newShapesSearched: geometry.length, priorShapesSearched: older.length,
    nearToleranceM: P.tolerance, frozenParameters: sum(Object.values(check.weights).map(h => h.length * h[0].length)),
    frozenSha256: R.Existing.checkpointSha256, modelParity: Object.fromEntries(Object.entries(models).map(([k, v]) => [k, v.parity])),
    test: analyze(fresh), unseenPrograms: analyze(fresh.filter(r => r.kind === 'unseen-program')),
    unseenAreaBands: analyze(fresh.filter(r => r.kind === 'unseen-area-band')), impossible: analyze(controls),
    allArmsComplete: analyze(fresh.filter(r => names.every(name => r.methods[name].chosen.length === 5))), contrasts,
  };

  fs.mkdirSync(out, {recursive: true});
  P.write(path.join(out, 'metrics.json'), report);
  P.write(path.join(out, 'cases.json'), samples.map(({methods, ...brief}) => ({...brief,
    methods: Object.fromEntries(Object.entries(methods).map(([name, {chosen, ...stats}]) => [name, {
      ...stats, chosen: chosen.map(({spec, topology, quality, generation}) => ({
        hash: spec.hash, family: spec.p.layout ?? 'straight-hall', topology, quality, generation,
      })),
    }]))})));

  // Use the first eligible brief per program, in frozen cohort order.
  const visual = require(path.resolve(pilot4, 'research/generative/visual.cjs'));
  function example(row, model, label) {
    const [baseline] = row.methods.procedural.chosen;
    const folder = path.join(out, label);
    fs.mkdirSync(folder, {recursive: true});
    P.write(path.join(folder, 'request.json'), {brief: row.brief, seed: row.seed});
    P.write(path.join(folder, 'house-spec.json'), model.spec);
    P.write(path.join(folder, 'generation.json'), {generation: model.generation, actions: model.actions,
      quality: model.quality, proceduralHash: baseline?.spec.hash});
    fs.writeFileSync(path.join(folder, 'plan.svg'), visual.compare(model.spec, baseline?.spec));
  }
  const named = new Set();
  for (const row of fresh) {
    const name = P.program(row.brief), [model] = row.methods['gru-quality'].chosen;
    if (!model || named.has(name)) continue;
    named.add(name);
    example(row, model, row.id);
  }
  assert(named.size >= 4);
  for (const row of fresh) {
    const cross = row.methods['gru-quality'].chosen.find(item => item.spec.p.layout === 'cross-hall');
    if (!cross) continue;
    example(row, cross, 'cross-hall');
    break;
  }
  const shortlist = new Set(fresh.flatMap(({methods}) => methods['gru-quality'].chosen.map(({spec}) => spec.hash)));
  const variants = topology.probe(R, pilot4, parents, shortlist);
  P.write(path.join(out, 'topology.json'), {scope: 'separate deterministic graph prototype', variants});
}

if (require.main === module) {
  const args = process.argv.slice(2);
  assert(args.length === 5 || args.length === 6,
    'Usage: evaluate.cjs <Pilot 5 package> <Pilot 4 checkout> <data> <models> <results> [seed offset]');
  const offset = Number(args[5] ?? 0);
  assert(Number.isInteger(offset) && offset >= 0 && offset <= 0xffffffff);
  evaluate(...args.slice(0, 5), offset);
}

module.exports = {procedural};
