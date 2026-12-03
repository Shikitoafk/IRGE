'use strict';

const assert = require('node:assert/strict');
const engine = require('../../engine.js');
const House = require('../../house-spec.cjs');
const Match = require('../../match-cache.js');
const { doorTopology, geometryKey } = require('../dataset.cjs');
const G = require('./grammar.cjs');
const { random } = require('./model.cjs');

// Programs are split as whole groups, before generating plans or labels.
const programs = {
  train: [[1, 1, false, 52], [2, 1, false, 74], [2, 2, false, 95], [3, 1, false, 91],
    [3, 1, true, 107], [4, 1, false, 112], [4, 2, true, 146], [5, 2, false, 155], [4, 3, false, 151]],
  validation: [[1, 1, true, 63], [4, 2, false, 140], [3, 3, false, 125]],
  test: [[2, 1, true, 76], [3, 2, false, 107], [3, 2, true, 125], [5, 1, false, 147], [4, 3, true, 157]],
};
const negativeControls = [
  { area: 98, bed: 2, bath: 1, utility: false, width: 6, depth: 8 },
  { area: 142, bed: 4, bath: 2, utility: true, width: 8, depth: 9, allowRotation: true },
  { area: 70, bed: 3, bath: 1, utility: false, width: 4.8, depth: 15.5 },
];

function briefs(split) {
  const count = split === 'train' ? 12 : split === 'validation' ? 8 : 10;
  return programs[split].flatMap(([bed, bath, utility, start]) => Array.from({ length: count }, (_, i) => {
    const area = start + 3.1 * i + (i % 2 ? .25 : .60);
    const s = Math.sqrt(area), limit = x => Math.round(x * 100) / 100;
    const widths = [null, 1.22, .96, 1.30, .88], depths = [null, 1.14, 1.28, .88, 1.30];
    const j = i % widths.length;
    return {
      area, bed, bath, utility, ...(j && { width: limit(s * widths[j]), depth: limit(s * depths[j]) }),
      allowRotation: j === 3,
    };
  }));
}

function layoutKey(plan) {
  const rule = G.extract(plan);
  if (rule.family === 'cross') {
    const a = rule.program.join('/'), b = rule.program.slice().reverse().join('/');
    return `cross:${[a, b].sort()[0]}`;
  }
  const [left, right] = rule.program.join(',').split(',/,');
  return `straight:${[left, right].sort().join('|')}`;
}

// Compare exterior and every unlabeled room rectangle after axis swaps and
// reflections. Program splits already guard typed arrangement leakage.
function mirrorShapes(p) {
  const shapes = [];
  for (const swap of [false, true]) for (const flipX of [false, true]) for (const flipY of [false, true]) {
    const boxes = p.rooms.map(r => {
      const x = flipX ? p.width - r.x - r.w : r.x;
      const y = flipY ? p.depth - r.y - r.d : r.y;
      return swap ? [y, x, y + r.d, x + r.w] : [x, y, x + r.w, y + r.d];
    }).sort((a, b) => Math.round(a[0] * 100) - Math.round(b[0] * 100) || a[1] - b[1]);
    shapes.push({ w: swap ? p.depth : p.width, d: swap ? p.width : p.depth, boxes });
  }
  return shapes;
}

function near(shape, variants, tolerance = .18) {
  const close = (a, b) => a.every((value, i) => Math.abs(value - b[i]) <= tolerance);
  return variants.some(r => {
    if (r.boxes.length !== shape.boxes.length || Math.abs(r.w - shape.w) > tolerance ||
        Math.abs(r.d - shape.d) > tolerance) return false;
    if (r.boxes.every((b, i) => close(b, shape.boxes[i]))) return true;
    const edges = shape.boxes.map(a => r.boxes.flatMap((b, i) => close(a, b) ? [i] : []));
    if (edges.some(list => !list.length)) return false;
    const matches = Array(edges.length).fill(-1);
    function match(i, visited) {
      for (const target of edges[i]) {
        if (visited.has(target)) continue;
        visited.add(target);
        if (matches[target] < 0 || match(matches[target], visited)) {
          matches[target] = i;
          return true;
        }
      }
      return false;
    }
    return edges.every((_, i) => match(i, new Set()));
  });
}

function augmentedDoors(p, rng) {
  const revised = { ...p, openings: p.openings.map(o => {
    const room = p.rooms[o.rooms[0]];
    let wall;
    if (o.kind === 'entrance') wall = { from: p.lW, to: p.xr };
    else wall = engine.isCross(p) ? engine.crossBorder(room, p.rooms[o.rooms[1]]) :
      { from: room.y, to: room.y + room.d };
    const lo = wall.from + .12 - o.from, hi = wall.to - .12 - o.to;
    if (lo > hi) return o;
    const shift = G.clamp((rng() - .5) * .32, lo, hi);
    return { ...o, from: o.from + shift, to: o.to + shift };
  }) };
  const labeled = engine.labelBathZones(revised);
  return Match.review(labeled) ? labeled : p;
}

const knownFailures = new Set(['Cross layout does not fit', 'Cross layout not eligible',
  'В этих габаритах не удалось развести гостевой и семейный санузлы. Увеличьте площадь или измените габариты.',
  'Для просторных комнат увеличьте площадь или сократите их количество.']);

function procedural(intent, trial, seed, family) {
  const cross = family === 'cross' || (family === undefined && G.crossEligible(intent.brief) && trial % 3 === 0);
  const bounds = Match.bounds(intent, trial % 2 === 1);
  try {
    return cross ? engine.generateCross(intent.brief, seed, bounds) : engine.generate(intent.brief, trial % 5, seed, bounds);
  } catch (error) {
    if (!knownFailures.has(error.message)) throw error;
    return null;
  }
}

function build() {
  const rows = {}, stats = {};
  const referenceShapes = [];
  const seenGeometry = new Set();
  const owners = new Map();
  for (const split of ['test', 'validation', 'train']) {
    rows[split] = [];
    stats[split] = { briefs: briefs(split).length, attempts: 0, rejected: 0, repeated: 0, nearCrossSplit: 0,
      augmented: 0, straight: 0, cross: 0 };
    for (const [i, brief] of briefs(split).entries()) {
      const intent = G.normalize(brief);
      const families = G.crossEligible(intent.brief) ? ['straight', 'cross'] : ['straight'];
      for (const family of families) {
        // Reuse the existing engine with several variants, seeds and plot constraints.
        for (let k = 0; k < (split === 'train' ? 5 : 3); k++) {
          const trial = i + k, seed = (i + 1) * 3719 + (k + 1) * 193 + split.length * 2041;
          stats[split].attempts++;
          const p = procedural(intent, trial, seed, family);
          if (!p || !Match.review(p) || !Match.exactRequirements(p, intent, 0)) {
            stats[split].rejected++;
            continue;
          }
          const plan = augmentedDoors(p, random(seed));
          const spec = House.fromPlan(plan);
          House.validate(spec);
          const key = geometryKey(plan), topology = doorTopology(spec), layout = layoutKey(plan);
          for (const id of [JSON.stringify(brief), topology, layout]) {
            assert(!owners.has(id) || owners.get(id) === split, `Cross-split brief or topology: ${id}`);
            owners.set(id, split);
          }
          if (seenGeometry.has(key)) {
            stats[split].repeated++;
            continue;
          }
          const shape = mirrorShapes(plan)[0];
          if (referenceShapes.some(r => r.split !== split && near(shape, r.variants))) {
            stats[split].nearCrossSplit++;
            continue;
          }
          seenGeometry.add(key);
          stats[split][family]++;
          if (plan !== p) stats[split].augmented++;
          referenceShapes.push({ split, variants: mirrorShapes(plan) });
          rows[split].push({ brief, plan, split, family, topology, layout, geometry: key, hash: spec.hash, seed,
            augmentedDoors: plan !== p });
        }
      }
    }
  }
  assert(Object.values(rows).every(group => group.length > 50), 'Insufficient validated corpus coverage');
  return { rows, stats };
}

module.exports = { briefs, negativeControls, layoutKey, mirrorShapes, near, procedural, build };
