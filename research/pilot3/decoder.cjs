'use strict';

const House = require('../../house-spec.cjs');
const Match = require('../../match-cache.js');
const G = require('../generative/grammar.cjs');
const M = require('../generative/model.cjs');
const E = require('../generative/evaluation.cjs');

const witnessLimit = 3500;
const numericLimit = 2;
const repairLimit = 18;
const unavailable = Symbol('No feasible completion within the decoder budget');
const EPS = 1e-8;

function assess(intent, draft) {
  const result = G.compilePlan(intent, draft);
  if (!result.spec) return { ...result, houseSpecValid: false, clear: false };
  return checked(result);
}

function checked(result) {
  const fixtures = E.fixtureMetrics(result.spec);
  const clear = !fixtures.fixtureCollisions && !fixtures.doorConflicts.length;
  return { ...result, houseSpecValid: true, clear, fixtures,
    rejection: clear ? null : fixtures.fixtureCollisions ? 'fixture-collision' : 'door-clearance' };
}

function normalizeBrief(raw) {
  const allowed = ['area', 'bed', 'bath', 'utility', 'width', 'depth', 'allowRotation'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      Object.keys(raw).some(k => !allowed.includes(k))) throw new RangeError('Use only normalized brief fields');
  return G.normalize(raw);
}

function program(family, prefix) {
  if (family === 'cross') return { left: [], right: [], rear: prefix, front: ['vestibule', 'living', 'bath', 'kitchen'] };
  const divider = prefix.indexOf('/');
  return { left: divider < 0 ? prefix : prefix.slice(0, divider), right: divider < 0 ? [] : prefix.slice(divider + 1),
    front: [], rear: [] };
}

function options(intent, family, prefix) {
  const b = intent.brief;
  const remaining = family === 'cross' ? [0, 0, b.bed, 1, 0] : G.roomCounts(b);
  for (const t of prefix) if (t !== '/') remaining[G.kinds.indexOf(t)]--;
  const count = G.sum(remaining);
  const split = family === 'straight' && !prefix.includes('/');
  if (!count) return [];
  const types = (split && count === 1) ? [] : G.kinds.filter((_, i) => remaining[i] > 0);
  if (split && prefix.length) types.push('/');
  return types;
}

function possible(intent, family, prefix) {
  const { brief: b } = intent;
  if (family === 'cross' && !G.crossEligible(b)) return false;
  const { left, right } = program(family, prefix);
  const adjacentBaths = side => side.some((room, i) => room === 'bath' && side[i - 1] === 'bath');
  if (family === 'straight' && b.bath === 2 && (adjacentBaths(left) || adjacentBaths(right))) return false;
  const minWidth = side => Math.max(1.48, ...side.map(t => G.minWidth[t]));
  const roomDepth = side => G.sum(side.map(t => G.minDepth[t]));
  const w = family === 'cross' ? Math.max(b.bed * 2.75 + 2.44, 3.25 + 1.42 + 1.80 + 2.55) :
    minWidth(left) + 1.18 + minWidth(right);
  const d = family === 'cross' ? 3.05 + 1.26 + 2.90 : Math.max(roomDepth(left), roomDepth(right));
  return (intent.allowRotation ? [false, true] : [false]).some(turn => {
    const limit = Match.bounds(intent, turn);
    return Math.max(w, b.area / (limit.depth ?? 100)) <= Math.min(limit.width ?? 100, d ? b.area / d : 100) + EPS;
  });
}

function neutral(intent, family, sequence, aspect = 0, style = 0) {
  const bands = program(family, sequence);
  const cross = family === 'cross';
  const values = { aspect, hall: cross ? 1.48 : 1.34, split: style ? .54 : .49, entrance: .50 };
  if (cross) Object.assign(values, { spine: 1.34, front: style ? .44 : .50, guest: 1.85 });
  const dim = Math.sqrt(intent.brief.area) * Math.exp(cross ? aspect : -aspect);
  const weights = { living: 8, kitchen: 4, bed: 3, bath: .22, utility: .4 };
  for (const [key, rooms] of Object.entries(bands)) {
    const minimum = rooms.map(t => key === 'rear' ? (t === 'bath' ? 2.44 : 2.75) : G.minDepth[t]);
    const size = Math.max(dim, G.sum(minimum));
    const total = G.sum(rooms.map(r => weights[r] ?? 1));
    rooms.forEach((t, i) => {
      if (key !== 'front') {
        values[`span:${key}:${i}`] = (minimum[i] + (size - G.sum(minimum)) * weights[t] / total) / size;
      }
      values[`door:${key}:${i}`] = key === 'front' ? [.50, .63, .42, .5][i] :
        style && t === 'bath' ? (i === 0 ? .35 : .58) : .50;
    });
  }
  return { family, sequence, bands, values };
}

function doorRepair(intent, draft, raw, run, max = repairLimit) {
  if (raw.clear) return { result: raw, draft, probes: 0, edits: [] };
  let probes = 0;
  const check = values => {
    if (probes >= max) return null;
    probes++;
    const test = { ...draft, values };
    const result = run(test);
    return result.clear ? { result, draft: test, probes, edits: Object.keys(values)
      .filter(key => Math.abs(draft.values[key] - values[key]) > EPS) } : null;
  };
  const names = Object.keys(draft.values).filter(k => k.startsWith('door:'));
  if (raw.fixtures?.doorConflicts.length && !raw.fixtures.fixtureCollisions) {
    // Compiler door order is front then rear in cross layouts and bank order
    // otherwise. Move the flagged door on its existing wall first.
    const ordered = draft.family === 'cross' ?
      [...names.filter(k => k.includes(':front:')), ...names.filter(k => k.includes(':rear:'))] : names;
    const affected = raw.fixtures.doorConflicts.map(i => i ? ordered[i - 1] : 'entrance');
    for (const fraction of [.25, .75, .35, .65, .50, .15, .85]) {
      const values = { ...draft.values };
      for (const k of affected) values[k] = fraction;
      const repaired = check(values);
      if (repaired) return repaired;
    }
  }
  for (const amount of [.18, -.18, .30, -.30]) {
    const values = { ...draft.values };
    for (const k of names) values[k] = G.clamp(values[k] + amount, .15, .85);
    const repaired = check(values);
    if (repaired) return repaired;
  }
  const witness = neutral(intent, draft.family, draft.sequence, draft.values.aspect, 1);
  for (const amount of [.25, .50, .75]) {
    const values = Object.fromEntries(Object.entries(draft.values).map(([k, v]) =>
      [k, v + (witness.values[k] - v) * amount]));
    const repaired = check(values);
    if (repaired) return repaired;
  }
  return { result: raw, draft, probes, edits: [] };
}

function searchFor(intent, diagnostics, assessDraft) {
  const memo = new Map();
  const account = draft => {
    diagnostics.witnessChecks++;
    return assessDraft(draft);
  };
  function certificate(family, prefix) {
    const key = family + ':' + prefix.join(',');
    if (memo.has(key)) return memo.get(key);
    if (diagnostics.witnessChecks >= witnessLimit || !possible(intent, family, prefix)) return null;
    const legal = options(intent, family, prefix);
    let proof;
    if (!legal.length) {
      for (const [aspect, style] of [[.06, 0], [-.12, 1], [.16, 1], [0, 1]]) {
        if (diagnostics.witnessChecks >= witnessLimit) break;
        const draft = neutral(intent, family, prefix, aspect, style);
        let result = account(draft);
        if (result.clear) {
          proof = { draft, result };
          break;
        }
        if (result.houseSpecValid && result.fixtures.doorConflicts.length && diagnostics.witnessChecks < witnessLimit - 5) {
          const repaired = doorRepair(intent, draft, result, account, 5);
          result = repaired.result;
          if (result.clear) {
            proof = { draft: repaired.draft, result };
            break;
          }
        }
      }
    } else {
      const priority = ['bath', 'kitchen', 'living', 'utility', 'bed'];
      const half = prefix.length * 2 >= G.sum(G.roomCounts(intent.brief));
      if (half) priority.unshift('/');
      else priority.push('/');
      for (const token of priority.filter(t => legal.includes(t))) {
        proof = certificate(family, [...prefix, token]);
        if (proof) break;
      }
    }
    memo.set(key, proof ?? null);
    return proof;
  }
  return certificate;
}

function createDecoder(intent, checkpoint, { assessDraft = draft => assess(intent, draft) } = {}) {
  if (checkpoint?.schema !== M.schema) throw new RangeError('Unsupported generator checkpoint');
  const diagnostics = { witnessChecks: 0, maskedTokens: 0, numericChecks: 0, numericFallbacks: 0, unavailable: 0 };
  const proof = searchFor(intent, diagnostics, assessDraft);
  function decode(rng) {
    let chosen;
    try {
      const draft = G.walk(intent, (event, state) => {
        if (event.stage === 'family' || event.stage === 'room') {
          const possibilities = new Map(event.allowed.map(index => [index, event.stage === 'family' ?
            proof(G.familyNames[index], []) : proof(event.family, [...state.sequence, G.tokens[index]])]));
          const allowed = event.allowed.filter(i => possibilities.get(i));
          if (!allowed.length) throw unavailable;
          diagnostics.maskedTokens += event.allowed.length - allowed.length;
          const selected = M.action(intent, checkpoint, rng, { ...event, allowed });
          chosen = possibilities.get(selected.index);
          return selected;
        }
        const { key, stage } = event;
        const available = [...event.allowed];
        for (let i = 0; i < numericLimit; i++) {
          const proposed = M.action(intent, checkpoint, rng, { ...event, allowed: available });
          available.splice(available.indexOf(proposed.index), 1);
          const next = { ...chosen.draft, values: { ...chosen.draft.values, [key]: proposed.value } };
          diagnostics.numericChecks++;
          const result = assessDraft(next);
          if (result.clear) {
            chosen = { draft: next, result };
            return proposed;
          }
        }
        diagnostics.numericFallbacks++;
        const value = chosen.draft.values[key];
        return { index: G.valueBin(stage, value), value };
      });
      return { draft, result: chosen.result };
    } catch (error) {
      if (error !== unavailable) throw error;
      diagnostics.unavailable++;
      return { draft: null, result: { rejection: 'no-witness', houseSpecValid: false, clear: false } };
    }
  }
  return { decode, diagnostics };
}

function identify(p) {
  const spec = House.fromPlan({ ...p, source: 'research-generative-pilot-3' });
  return House.validate(spec);
}

const familyFitsPlot = (intent, family) => possible(intent, family, []);

module.exports = { assess, checked, normalizeBrief, createDecoder, doorRepair, identify, familyFitsPlot,
  witnessLimit, numericLimit, repairLimit };
