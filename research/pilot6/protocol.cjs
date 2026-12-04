'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {gunzipSync} = require('node:zlib');

const stages = ['family', 'room', 'aspect', 'hall', 'spine', 'front', 'guest', 'split', 'span', 'entrance', 'door'];
const classes = 24;
const draws = 24;
const tolerance = .18;
const digest = value => createHash('sha256').update(value).digest('hex');
const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

function runtime(directory) {
  const root = path.join(path.resolve(directory), 'release/backend');
  const use = relative => require(path.join(root, relative));
  const Grammar = use('research/generative/grammar.cjs');
  assert.deepEqual(Grammar.stages, stages);
  assert.equal(Grammar.bins, classes);
  return {
    root, Grammar,
    House: use('house-spec.cjs'),
    Match: use('match-cache.js'),
    Data: use('research/generative/data.cjs'),
    Model: use('research/generative/model.cjs'),
    Decoder: use('research/pilot3/decoder.cjs'),
    Existing: use('learned/inference.cjs'),
    Quality: use('research/pilot4/quality.cjs'),
    Fixtures: use('research/generative/evaluation.cjs'),
  };
}

function features(intent, event, Grammar) {
  const b = intent.brief, root = Math.sqrt(b.area);
  const plot = value => value === null ? 0 : Grammar.clamp(value / root, .4, 2) - 1;
  return [
    (b.area - 120) / 80, (b.bed - 3) / 2, b.bath - 2, Number(b.utility),
    plot(intent.maxWidth), plot(intent.maxDepth), Number(intent.maxWidth !== null),
    Number(intent.maxDepth !== null), Number(intent.allowRotation),
    Number(event.family === 'cross'), Number(event.family === 'straight'),
    (event.position ?? 0) / 5, (event.bandCount ?? 0) / 5, event.priorValue, event.span ?? 0,
    ...event.remaining.map((n, i) => n / [1, 1, 5, 3, 1][i]),
    ...[-1, 0, 1, 2, 3, 4, 5].map(i => Number(event.previous === i)),
    ...Grammar.groups.map(group => Number(event.group === group)),
    ...Grammar.roles.map(role => Number(event.role === role)),
  ];
}

// A shape is indexed by minimum outside extent and room count. Neighbor buckets
// are checked with all eight axis swaps/reflections and a one-to-one room match.
function geometryIndex(Data) {
  const groups = new Map();
  const bucket = p => Math.floor(Math.min(p.width, p.depth) / tolerance);
  const key = (count, i) => count + ':' + i;
  return {
    add(plan) {
      const id = key(plan.rooms.length, bucket(plan));
      const list = groups.get(id) ?? [];
      list.push(Data.mirrorShapes(plan));
      groups.set(id, list);
    },
    has(plan) {
      const i = bucket(plan), count = plan.rooms.length;
      const shape = Data.mirrorShapes(plan)[0];
      return [i - 1, i, i + 1].some(j =>
        (groups.get(key(count, j)) ?? []).some(variants => Data.near(shape, variants, tolerance)));
    },
  };
}

// Whole programs and contiguous area bands are reserved before any fit or label.
const holdouts = [
  {bed: 2, bath: 2, utility: true, low: 104, high: 122, first: 106.47, kind: 'unseen-program'},
  {bed: 3, bath: 3, utility: false, low: 133, high: 155, first: 139.29, kind: 'unseen-program'},
  {bed: 5, bath: 2, utility: true, low: 166, high: 191, first: 174.38, kind: 'unseen-program'},
  {bed: 2, bath: 1, utility: false, low: 81, high: 89, first: 82.24, kind: 'unseen-area-band'},
  {bed: 3, bath: 2, utility: false, low: 123, high: 134, first: 125.81, kind: 'unseen-area-band'},
  {bed: 4, bath: 3, utility: true, low: 164, high: 178, first: 168.73, kind: 'unseen-area-band'},
];
const trainingSizes = [
  [1, 1, false, 49, 78], [1, 1, true, 57, 91], [2, 1, false, 59, 106], [2, 1, true, 75, 115],
  [2, 2, false, 90, 140], [3, 1, false, 91, 148], [3, 1, true, 103, 154],
  [3, 2, false, 102, 154], [3, 2, true, 115, 162], [3, 3, true, 135, 174],
  [4, 1, false, 111, 175], [4, 2, false, 124, 185], [4, 2, true, 142, 195],
  [4, 3, false, 151, 192], [4, 3, true, 151, 202], [5, 1, false, 135, 200],
  [5, 2, false, 151, 206], [5, 3, true, 172, 218],
];
const program = ({bed, bath, utility}) => [bed, bath, utility].join('/');
const reserved = brief => holdouts.some(h => program(h) === program(brief) &&
  (h.kind === 'unseen-program' || brief.area >= h.low && brief.area <= h.high));
const two = n => Number(n.toFixed(2));

function cohorts(R, pilot4) {
  const old = [];
  for (const file of ['research/pilot3/results/cpu-002/attempts.json.gz', 'research/pilot4/results/cpu-001/fresh-cases.json.gz']) {
    old.push(...JSON.parse(gunzipSync(fs.readFileSync(path.join(pilot4, file)))).map(row => row.brief ?? row));
  }
  const previous = require('../pilot5/results/cases.json');
  old.push(...Object.values(previous).flat().map(x => x.brief));
  old.push(...['train', 'validation', 'test'].flatMap(split => R.Data.briefs(split)));
  const key = brief => R.Decoder.normalizeBrief(brief).key;
  const used = new Set(old.map(key));
  function accept(brief) {
    const id = key(brief);
    if (used.has(id)) return false;
    used.add(id);
    return true;
  }
  const test = holdouts.flatMap(({bed, bath, utility, first, kind}, group) =>
    [0, .87, 2.14, 3.26].map((offset, i) => {
      const area = two(first + offset), root = Math.sqrt(area);
      const [w, d] = [two(root * [1, 1.13, .96, 1.29][i]), two(root * [1, 1.14, 1.29, .99][i])];
      const brief = {bed, bath, utility, area, ...i ? {width: i === 3 ? d : w, depth: i === 3 ? w : d, allowRotation: i === 3} : {}};
      assert(reserved(brief) && accept(brief));
      return {id: 'H' + (group * 4 + i + 1), kind, brief, seed: 642187 + group * 1913 + i * 389};
    }));
  const impossible = [
    {bed: 3, bath: 2, utility: false, area: 128.77, width: 7, depth: 8},
    {bed: 4, bath: 3, utility: true, area: 173.16, width: 8, depth: 7, allowRotation: true},
  ].map((brief, i) => {
    assert(accept(brief));
    return {id: 'N' + (i + 1), kind: 'impossible', brief, seed: 29039 + i};
  });
  const validation = [], train = [], rng = R.Model.random(621943);
  for (const [bed, bath, utility, lo, hi] of trainingSizes) {
    for (let i = 0, kept = 0; kept < 25 && i < 100; i++) {
      const area = two(lo + rng() * (hi - lo)), root = Math.sqrt(area);
      const w = two(root * (.90 + .43 * rng())), d = two(root * (1.12 + .22 * rng()));
      const brief = {bed, bath, utility, area, ...i % 5 ? {width: w, depth: d, allowRotation: i % 4 === 0} : {}};
      if (reserved(brief) || !accept(brief)) continue;
      const split = kept++ < 4 ? validation : train;
      split.push({brief, seed: Math.floor(rng() * 2 ** 32)});
    }
  }
  assert.equal(train.length, 378);
  assert.equal(validation.length, 72);
  return {train, validation, test, impossible, historicBriefKeys: new Set(old.map(key)).size, usedKeys:used};
}

function attributes(spec, R) {
  const spatial = R.Quality.spatial(spec);
  const glazing = spec.walls.filter(w => w.name === 'window-glass');
  const occupied = spec.p.rooms.filter(r => ['living', 'bed', 'kitchen'].includes(r.t));
  const areaRatio = room => glazing.filter(w => {
    const x = w.x + w.w / 2, y = w.y + w.d / 2;
    return x >= room.x - .08 && y >= room.y - .08 &&
      x <= room.x + room.w + .08 && y <= room.y + room.d + .08;
  }).reduce((m, w) => m + Math.max(w.w, w.d) * w.h, 0) / room.area;
  const sun = occupied.map(areaRatio);
  assert(sun.every(Number.isFinite), 'Invalid contextual glazing metric');
  const {routes, ...flags} = spatial;
  return {...flags, occupied: occupied.length, glazed: sun.filter(n => n > 0).length,
    sufficientGlazing: sun.filter(n => n >= .12).length, averageGlazingRatio: mean(sun)};
}

module.exports = {stages, classes, draws, tolerance, digest, mean, write, runtime, features,
  geometryIndex, cohorts, attributes, program, holdouts, reserved};
