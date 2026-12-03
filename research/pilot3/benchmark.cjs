'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const House = require('../../house-spec.cjs');
const Match = require('../../match-cache.js');
const D = require('../generative/data.cjs');
const G = require('../generative/grammar.cjs');
const E = require('../generative/evaluation.cjs');
const M = require('../generative/model.cjs');
const V = require('../generative/visual.cjs');
const C = require('./decoder.cjs');
const I = require('./inference.cjs');
const { cases } = require('./briefs.cjs');

const root = path.join(__dirname, 'results');
const methods = ['procedural', 'untrained', 'learned-rejection', 'learned-repair', 'constrained'];
const caps = { attempts: I.budget, deadlineMs: 90000, heapMiB: 128, retries: 0, gpu: false,
  witnessChecks: C.witnessLimit, perNumericTokenChecks: C.numericLimit, repairChecks: C.repairLimit };
const json = (dir, file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const zipped = (dir, file, data) => fs.writeFileSync(path.join(dir, file), gzipSync(JSON.stringify(data)), { flag: 'wx' });

function trialSet(brief, checkpoint, seed, method, shared = []) {
  const intent = C.normalizeBrief(brief), rng = M.random(seed);
  const decoder = method === 'constrained' ? C.createDecoder(intent, checkpoint) : null;
  const records = [];
  const time = performance.now();
  for (let i = 0; i < I.budget; i++) {
    let draft = null, raw;
    if (method === 'procedural') {
      const p = D.procedural(intent, i, Math.floor(rng() * 2 ** 32));
      raw = p && Match.review(p) && Match.exactRequirements(p, intent, 0) ? C.checked({ p, spec: House.fromPlan(p) }) :
        { houseSpecValid: false, clear: false, rejection: 'procedural-infeasible' };
    } else if (decoder) {
      ({ draft, result: raw } = decoder.decode(rng));
    } else if (method === 'learned-repair') {
      ({ draft, raw } = shared[i]);
    } else {
      draft = M.propose(intent, method === 'untrained' ? null : checkpoint, rng);
      raw = C.assess(intent, draft);
    }
    const repaired = method === 'learned-repair' ?
      C.doorRepair(intent, draft, raw, x => C.assess(intent, x)) : { draft, result: raw, edits: [], probes: 0 };
    records.push({ trial: i, draft, raw, repaired });
  }
  const elapsed = performance.now() - time;
  const accepted = [];
  for (const row of records) {
    if (accepted.length === 5) break;
    if (!row.repaired.result.clear) continue;
    const spec = row.repaired.result.spec;
    if (I.unique(spec, accepted.map(x => x.repaired.result.spec))) accepted.push(row);
  }
  return { records, accepted, ms: elapsed, decoding: decoder?.diagnostics ?? null };
}

function evidence(group, teacherShapes, ruleGroup) {
  const rules = ruleGroup.records.filter(r => r.raw.houseSpecValid).map(r => ({
    shapes: D.mirrorShapes(r.raw.p), topology: D.layoutKey(r.raw.p),
  }));
  const selected = group.accepted.map(r => {
    const { spec, p } = r.repaired.result;
    const shape = D.mirrorShapes(p)[0], topology = D.layoutKey(p);
    return {
      hash: spec.hash, trial: r.trial, topology, family: p.layout ?? 'straight-hall',
      rawValid: r.raw.houseSpecValid, rawClear: r.raw.clear, repairs: r.repaired.edits,
      newToPilot2Corpus: !teacherShapes.some(t => D.near(shape, t)),
      newShapeToPairedRules: !rules.some(r => D.near(shape, r.shapes)),
      newTopologyToPairedRules: !rules.some(r => r.topology === topology), scene: E.sceneMetrics(spec),
    };
  });
  const attempted = group.records.map(r => ({
    trial: r.trial, rawValid: r.raw.houseSpecValid, rawClear: r.raw.clear, reason: r.raw.rejection,
    postValid: r.repaired.result.houseSpecValid, postClear: r.repaired.result.clear,
    rawFixtureCollisions: r.raw.fixtures?.fixtureCollisions ?? null,
    rawDoorConflicts: r.raw.fixtures?.doorConflicts.length ?? null,
    repairChecks: r.repaired.probes,
    repairKeys: r.repaired.edits, draft: r.draft,
    footprintCorrectionMeters: r.raw.widthCorrectionMeters ?? null,
    repairWidthChangeMeters: r.repaired.edits.length && r.raw.p ?
      Math.abs(r.repaired.result.p.width - r.raw.p.width) : null,
    repairMaxDoorFractionChange: r.repaired.edits.length ?
      Math.max(0, ...r.repaired.edits.filter(key => key === 'entrance' || key.startsWith('door:'))
        .map(key => Math.abs(r.repaired.draft.values[key] - r.draft.values[key]))) : null,
  }));
  return { attempted, selected, decoder: group.decoding, milliseconds: group.ms };
}

function summarize(groups) {
  const attempts = groups.flatMap(g => g.attempted), selected = groups.flatMap(g => g.selected);
  const speed = groups.map(r => r.milliseconds).sort((a, b) => a - b);
  const count = key => attempts.filter(a => a[key]).length;
  const totals = key => G.sum(groups.map(r => r.decoder?.[key] ?? 0));
  const rejected = {};
  attempts.filter(a => !a.rawClear).forEach(a => { rejected[a.reason] = (rejected[a.reason] ?? 0) + 1; });
  return {
    briefs: groups.length, attempts: attempts.length,
    rawHouseSpec: count('rawValid'), rawClear: count('rawClear'),
    postHouseSpec: count('postValid'), postClear: count('postClear'),
    fixedByExternalRepair: attempts.filter(r => r.postClear && !r.rawClear).length,
    any: groups.filter(r => r.selected.length).length, five: groups.filter(r => r.selected.length === 5).length,
    selected: selected.length, uniqueOrdersPerBrief: G.sum(groups.map(r => new Set(r.selected.map(x => x.topology)).size)) / groups.length,
    novelShape: selected.filter(r => r.newShapeToPairedRules).length,
    novelOrder: selected.filter(r => r.newTopologyToPairedRules).length,
    novelToPilot2Corpus: selected.filter(r => r.newToPilot2Corpus).length,
    rawDoorConflictPlans: attempts.filter(r => r.rawDoorConflicts > 0).length,
    rawFixtureCollisionPlans: attempts.filter(r => r.rawFixtureCollisions > 0).length,
    postDoorConflictShortlist: selected.filter(r => r.scene.doorObstructions > 0).length,
    postFixtureCollisionShortlist: selected.filter(r => r.scene.fixtureCollisions > 0).length,
    graphConnected: selected.filter(r => r.scene.allRoomsGraphReachable).length,
    roomsWithPortalRoute: G.sum(selected.map(r => r.scene.roomsWithPortalRoute)),
    rooms: G.sum(selected.map(r => r.scene.rooms)),
    p90Ms: speed[Math.ceil(speed.length * .9) - 1],
    numericChecks: totals('numericChecks'), witnessChecks: totals('witnessChecks'),
    numericFallbacks: totals('numericFallbacks'), maskedTokens: totals('maskedTokens'), rejected,
  };
}

function writeExample(dir, name, candidate) {
  const folder = path.join(dir, name);
  fs.mkdirSync(folder, { recursive: true });
  json(folder, 'brief.json', candidate.brief);
  json(folder, 'house-spec.json', candidate.spec);
  json(folder, 'model-actions.json', candidate.draft);
  json(folder, 'evidence.json', candidate.record);
  fs.writeFileSync(path.join(folder, 'plan.svg'), V.compare(candidate.spec, candidate.baseline), { flag: 'wx' });
}

function run(dir) {
  const start = performance.now();
  const checkpoint = I.loadWeights();
  const prior = D.build();
  const key = brief => C.normalizeBrief(brief).key;
  const priorKeys = new Set(['train', 'validation', 'test'].flatMap(s => D.briefs(s).map(key)));
  assert(cases.every(c => !priorKeys.has(key(c.brief))), 'Pilot 3 must use new normalized briefs');
  const teacherShapes = Object.values(prior.rows).flat().map(row => D.mirrorShapes(row.plan));
  const results = [], picked = [];
  for (const [index, input] of cases.entries()) {
    const seed = 18033 + 1193 * index;
    const r = {};
    for (const method of methods) {
      r[method] = trialSet(input.brief, checkpoint, seed, method, r['learned-rejection']?.records);
    }
    const named = Object.fromEntries(methods.map(method => [method, evidence(r[method], teacherShapes, r.procedural)]));
    const ruled = named.procedural;
    if (input.negative) assert(methods.every(m => !named[m].selected.length), 'Negative control produced an offer');
    else if (!ruled.selected.length) console.log('Procedural clearance exhausted:', index);
    for (const [i, record] of named.constrained.selected.entries()) {
      const row = r.constrained.accepted[i], original = row.repaired.result;
      if (!record.newToPilot2Corpus || !record.newShapeToPairedRules || !House.factoryProfile(original.spec) ||
          record.scene.roomsWithPortalRoute !== record.scene.rooms) continue;
      picked.push({ brief: input.brief, spec: C.identify(original.p), draft: row.draft,
        baseline: r.procedural.accepted[0]?.raw.spec, record: { ...record, seed, caseIndex: index,
          preIdentificationHash: original.spec.hash } });
    }
    results.push({ ...input, seed, methods: named });
  }
  const stats = Object.fromEntries(methods.map(method => [method, {
    heldOut: summarize(results.filter(r => !r.negative).map(r => r.methods[method])),
    tightTwoBath: summarize(results.filter(r => r.tight && !r.negative).map(r => r.methods[method])),
  }]));
  const examples = [];
  const prefer = picked.filter(c => c.record.newTopologyToPairedRules);
  // Preserve the novel orders first. Then add a geometrically novel example
  // from a different brief, allowing an already-known order.
  for (const pool of [prefer, picked, picked]) {
    for (const candidate of pool) {
      if (examples.length === 3) break;
      if (pool !== picked || examples.length < 2) {
        if (examples.some(p => p.record.caseIndex === candidate.record.caseIndex)) continue;
      }
      if (!I.unique(candidate.spec, examples.map(p => p.spec))) continue;
      examples.push(candidate);
    }
  }
  for (const [i, c] of examples.entries()) writeExample(dir, `factory-${i + 1}`, {
    ...c, record: { ...c.record, hash: c.spec.hash },
  });
  const metrics = { checkpoint: 'c1b30be floor-plan checkpoint', weightSha256: House.sha256(fs.readFileSync(path.join(__dirname, 'weights.json'))),
    caps, negatives: cases.filter(c => c.negative).length, methods: stats, shortlistedFactoryExamples: examples.length,
    milliseconds: performance.now() - start, maxRssMiB: process.resourceUsage().maxRSS / 1024 };
  json(dir, 'metrics.json', metrics);
  zipped(dir, 'attempts.json.gz', results);
  console.log(JSON.stringify({ methods: Object.fromEntries(methods.map(m => [m, {
    all: stats[m].heldOut, tight: stats[m].tightTwoBath,
  }])), examples: examples.map(c => c.spec.hash), milliseconds: metrics.milliseconds }, null, 2));
}

if (require.main === module) {
  const [mode, name] = process.argv.slice(2);
  if (mode === 'worker') run(name);
  else {
    assert(mode === 'run' && /^[a-z0-9][a-z0-9-]{0,45}$/.test(name ?? ''), 'Usage: benchmark.cjs run <new-id>');
    fs.mkdirSync(root, { recursive: true });
    const destination = path.join(root, name);
    assert(!fs.existsSync(destination), 'Run ID already exists');
    const stage = fs.mkdtempSync(path.join(root, '.stage-'));
    const worker = spawnSync(process.execPath, ['--max-old-space-size=128', '--max-semi-space-size=8', __filename, 'worker', stage], {
      stdio: 'inherit', timeout: caps.deadlineMs, killSignal: 'SIGKILL',
      env: { ...process.env, CUDA_VISIBLE_DEVICES: '-1', UV_THREADPOOL_SIZE: '1', NODE_OPTIONS: '' },
    });
    if (worker.error || worker.status !== 0) throw new Error(`Benchmark stopped. Partial files remain in ${stage}`, { cause: worker.error });
    fs.renameSync(stage, destination);
  }
}

module.exports = { trialSet };
