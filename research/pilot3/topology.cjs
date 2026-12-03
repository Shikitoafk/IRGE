'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const House = require('../../house-spec.cjs');
const D = require('../generative/data.cjs');
const G = require('../generative/grammar.cjs');
const E = require('../generative/evaluation.cjs');
const C = require('./decoder.cjs');
const I = require('./inference.cjs');

const sum = G.sum;
const cross = row => row.family === 'cross-hall' || row.family === 'cross';
const order = row => row.topology;

function selections(data, field) {
  const groups = data.map(field);
  const list = groups.flat();
  return {
    briefs: data.length, selections: list.length, cross: list.filter(cross).length,
    straight: list.filter(row => !cross(row)).length,
    briefsWithCross: groups.filter(g => g.some(cross)).length,
    briefsWithBoth: groups.filter(g => g.some(cross) && g.some(row => !cross(row))).length,
    fiveDistinct: groups.filter(g => g.length === 5).length,
    meanDistinctOrders: sum(groups.map(g => new Set(g.map(order)).size)) / groups.length,
  };
}

function replayPilot2(checkpoint) {
  const data = D.build(), replay = E.benchmark(data, checkpoint);
  const prior = replay.details.filter(row => !row.negativeControl);
  const eligible = prior.filter(r => G.crossEligible(r.brief));
  const possible = eligible.filter(r => C.familyFitsPlot(G.normalize(r.brief), 'cross'));
  const teacher = data.rows.train;
  const teacherEligible = teacher.filter(r => G.crossEligible(r.brief));
  return {
    distinctGeometryHashes: new Set(replay.exampleCandidates.map(r => r.model.spec.hash)).size,
    flatRoofs: replay.exampleCandidates.filter(r => r.model.spec.roof.every(part => part.name === 'flat-concept-roof')).length,
    warmNeutral: replay.exampleCandidates.filter(r => r.model.spec.style === 'warm-neutral').length,
    training: { plans: teacher.length, cross: teacher.filter(cross).length,
      plansEligibleByProgram: teacherEligible.length, crossAmongProgramEligible: teacherEligible.filter(cross).length },
    all: selections(prior, r => r.methods.trained.selected),
    programEligible: selections(eligible, r => r.methods.trained.selected),
    plotMinimumFit: selections(possible, r => r.methods.trained.selected),
  };
}

function diversityShortlist(row) {
  const intent = C.normalizeBrief(row.brief);
  const validated = row.methods.constrained.attempted.filter(r => r.rawClear).map(r => {
    const { spec, clear } = C.assess(intent, r.draft);
    assert(clear);
    return { spec, family: r.draft.family, topology: D.layoutKey(spec.p) };
  });
  const firstCross = validated.find(cross);
  const firstStraight = validated.find(r => !cross(r));
  const preferred = [firstCross, firstStraight].filter(Boolean);
  const chosen = [];
  for (const r of [...preferred, ...validated]) {
    if (chosen.length === 5) break;
    if (I.unique(r.spec, chosen.map(c => c.spec))) chosen.push(r);
  }
  assert(chosen.length >= row.methods.constrained.selected.length || chosen.length === 5,
    'Diversity ordering cannot reduce offer coverage');
  assert(chosen.every(r => C.checked({ spec: r.spec }).clear));
  return { chosen, hasClearDrawFromEachFamily: Boolean(firstCross && firstStraight) };
}

function run(root) {
  const coefficient = I.loadWeights();
  const pilot2 = replayPilot2(coefficient);
  assert.equal(pilot2.all.selections, 244);
  assert.equal(pilot2.all.cross, 24);
  const rows = JSON.parse(gunzipSync(fs.readFileSync(path.join(root, 'attempts.json.gz')))).filter(r => !r.negative);
  const eligible = rows.filter(r => G.crossEligible(r.brief));
  const possible = eligible.filter(r => C.familyFitsPlot(C.normalizeBrief(r.brief), 'cross'));
  const views = Object.fromEntries(Object.keys(rows[0].methods).map(method => {
    const selected = r => r.methods[method].selected;
    const draws = possible.flatMap(r => r.methods[method].attempted).filter(record => record.draft);
    const crossDraws = draws.filter(r => r.draft.family === 'cross');
    return [method, {
      all: selections(rows, selected), programEligible: selections(eligible, selected),
      plotMinimumFit: selections(possible, selected),
      fittedPlotCrossDraws: draws.length ? { totalDraws: draws.length, crossDraws: crossDraws.length,
        clearCrossDraws: crossDraws.filter(r => r.rawClear).length } : null,
    }];
  }));
  const counterfactual = rows.map(row => diversityShortlist(row));
  const evidence = {
    definition: 'Two corridor families. Orders are typed room-bank sequences invariant to mirror swaps. The plot slice checks grammar minimums and plot bounds.',
    pilot2, pilot3: views, heldOutBriefsWithClearDrawsFromBothFamilies: counterfactual
      .filter(r => r.hasClearDrawFromEachFamily).length,
    clearancePreservingOneOfEach: selections(counterfactual, r => r.chosen),
    styling: { roof: 'flat', palette: 'warm-neutral', outputsDerivedBy: 'unchanged HouseSpec engine' },
  };
  verifyDiversity(evidence);
  fs.writeFileSync(path.join(root, 'topology.json'), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(evidence, null, 2));
}

function verifyDiversity(evidence) {
  const reference = evidence.pilot3.constrained.all;
  assert.equal(evidence.clearancePreservingOneOfEach.selections, reference.selections);
  assert.equal(evidence.clearancePreservingOneOfEach.fiveDistinct, reference.fiveDistinct);
  assert(evidence.clearancePreservingOneOfEach.briefsWithBoth >= reference.briefsWithBoth);
}

if (require.main === module) {
  run(process.argv[2] ?? path.join(__dirname, 'results', 'cpu-002'));
}
