'use strict';

const assert = require('node:assert/strict');
const Engine = require('../../engine.js');
const Match = require('../../match-cache.js');
const House = require('../../house-spec.cjs');

const kinds = ['living', 'kitchen', 'bed', 'bath', 'utility'];
const tokens = [...kinds, '/'];
const familyNames = ['straight', 'cross'];
const stages = ['family', 'room', 'aspect', 'hall', 'spine', 'front', 'guest', 'split', 'span', 'entrance', 'door'];
const groups = ['left', 'right', 'rear', 'front', 'whole'];
const ranges = {
  aspect: [-.64, .64], hall: [1.18, 1.82], spine: [1.26, 1.55],
  front: [.33, .69], guest: [1.76, 2.24], split: [.20, .80],
  span: [.03, 1.02], entrance: [.15, .85], door: [.15, .85],
};
const roles = [...kinds, 'vestibule', 'spine', 'entrance'];
const bins = 24;
const allBins = Array.from({ length: bins }, (_, i) => i);
const sum = values => values.reduce((a, b) => a + b, 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const mid = o => (o.from + o.to) / 2;
const EPS = 1e-8;

const roomStyle = {
  living: ['Гостиная', '#dcc3a0'], kitchen: ['Кухня', '#c7c9ad'], bed: ['Спальня', '#e0d5c3'],
  bath: ['Санузел', '#c7d2cc'], utility: ['Котельная', '#d2c5b7'], hall: ['Коридор', '#e4dfd5'],
};
const minDepth = { living: 3.05, kitchen: 2.45, bed: 2.59, bath: 1.48, utility: 1.57 };
const minWidth = { living: 3.25, kitchen: 2.55, bed: 2.75, bath: 1.48, utility: 1.57 };

function normalize(raw) {
  return Match.normalize(raw, { allowRotation: raw.allowRotation });
}

const crossEligible = b => b.bath === 2 && !b.utility && b.bed >= 2 && b.bed <= 4;
const roomCounts = b => [1, 1, b.bed, b.bath, Number(b.utility)];

// Runs the same action grammar for teacher forcing and free sampling.
function walk(intent, take) {
  const b = intent.brief;
  const full = roomCounts(b);
  const values = {};
  const sequence = [];
  const bands = { left: [], right: [], rear: [], front: [] };
  let family, previous = -1, priorValue = 0;
  const event = (stage, key, allowed, state = {}) => {
    const info = { stage, key, allowed, family, previous, priorValue,
      group: 'whole', remaining: full, total: sum(full), ...state };
    const { index, value } = take(info, { sequence, bands, values });
    assert(allowed.includes(index), `Illegal action for ${key}`);
    if (ranges[stage]) {
      assert(Number.isFinite(value), `Missing predicted value for ${key}`);
      const [low, high] = ranges[stage];
      priorValue = (value - low) / (high - low) * 2 - 1;
      values[key] = value;
    }
    return index;
  };
  const chooseNumber = (stage, key = stage, state) => event(stage, key, allBins, state);
  family = familyNames[event('family', 'family', crossEligible(b) ? [0, 1] : [0])];
  const remaining = family === 'straight' ? [...full] : [0, 0, b.bed, 1, 0];
  let group = family === 'straight' ? 'left' : 'rear';
  while (sum(remaining)) {
    const allowed = remaining.flatMap((count, i) => count ? [i] : []);
    if (group === 'left') {
      if (sum(remaining) === 1) allowed.length = 0;
      if (bands.left.length) allowed.push(5);
    }
    const index = event('room', `room:${sequence.length}`, allowed,
      { group, remaining: [...remaining], position: bands[group].length });
    previous = index;
    sequence.push(tokens[index]);
    if (tokens[index] === '/') {
      group = 'right';
    } else {
      remaining[index]--;
      bands[group].push(tokens[index]);
    }
  }
  previous = -1;
  chooseNumber('aspect');
  chooseNumber('hall');
  if (family === 'cross') {
    chooseNumber('spine');
    chooseNumber('front');
    chooseNumber('guest');
    bands.front = ['vestibule', 'living', 'bath', 'kitchen'];
  }
  chooseNumber('split');
  const sizes = family === 'cross' ? ['rear'] : ['left', 'right'];
  for (const band of sizes) {
    bands[band].forEach((role, position) =>
      chooseNumber('span', `span:${band}:${position}`, { group: band, role, position, bandCount: bands[band].length }));
  }
  chooseNumber('entrance', 'entrance', { role: 'entrance' });
  for (const band of [...sizes, ...(family === 'cross' ? ['front'] : [])]) {
    bands[band].forEach((role, position) => chooseNumber('door', `door:${band}:${position}`, {
      group: band, role, position, bandCount: bands[band].length,
      span: values[`span:${band}:${position}`] ?? 0,
    }));
  }
  return { family, sequence, bands, values };
}

const by = (rooms, coordinate) => rooms.slice().sort((a, b) => a[coordinate] - b[coordinate]);

function extract(plan) {
  const cross = Engine.isCross(plan);
  const rooms = plan.rooms;
  const entrance = plan.openings[0];
  const interior = room => plan.openings.find(o => o.kind === 'interior' && o.rooms[0] === rooms.indexOf(room));
  const values = { aspect: Math.log(plan.width / Math.sqrt(plan.area)), hall: plan.xr - plan.lW };
  const boards = {};
  let program;
  if (cross) {
    const [vest, spine] = rooms.filter(r => r.t === 'hall');
    const living = rooms.find(r => r.t === 'living');
    const kitchen = rooms.find(r => r.t === 'kitchen');
    const guest = rooms.find(r => r.t === 'bath' && r.y === 0);
    boards.rear = by(rooms.filter(r => r.y > spine.y && ['bed', 'bath'].includes(r.t)), 'x');
    boards.front = [vest, living, guest, kitchen];
    program = boards.rear.map(r => r.t);
    Object.assign(values, {
      spine: spine.d, front: vest.d / (plan.depth - spine.d), guest: guest.w,
      split: living.w / (plan.width - vest.w - guest.w),
    });
  } else {
    boards.left = by(rooms.filter(r => r.t !== 'hall' && Math.abs(r.x) < EPS), 'y');
    boards.right = by(rooms.filter(r => r.t !== 'hall' && Math.abs(r.x) >= EPS), 'y');
    program = [...boards.left.map(r => r.t), '/', ...boards.right.map(r => r.t)];
    values.split = plan.lW / (plan.width - values.hall);
  }
  values.entrance = (mid(entrance) - plan.lW) / values.hall;
  for (const [group, items] of Object.entries(boards)) {
    items.forEach((r, i) => {
      const o = interior(r);
      if (group !== 'front') {
        values[`span:${group}:${i}`] = group === 'rear' ? r.w / plan.width : r.d / plan.depth;
      }
      const wall = cross ? Engine.crossBorder(r, rooms[o.rooms[1]]) : { from: r.y, to: r.y + r.d };
      values[`door:${group}:${i}`] = (mid(o) - wall.from) / (wall.to - wall.from);
    });
  }
  return { family: cross ? 'cross' : 'straight', program, values };
}

function valueBin(stage, value) {
  const [low, high] = ranges[stage];
  return clamp(Math.floor(bins * (value - low) / (high - low)), 0, bins - 1);
}

function binValue(stage, index, fraction = .5) {
  const [low, high] = ranges[stage];
  return low + (index + fraction) / bins * (high - low);
}

function trace(intent, plan, push) {
  const target = extract(plan);
  walk(intent, event => {
    let index, value;
    if (event.stage === 'family') index = familyNames.indexOf(target.family);
    else if (event.stage === 'room') index = tokens.indexOf(target.program[Number(event.key.split(':')[1])]);
    else {
      const raw = target.values[event.key];
      assert(Number.isFinite(raw), `Training action is missing: ${event.key}`);
      index = valueBin(event.stage, raw);
      value = binValue(event.stage, index);
    }
    push(event, index);
    return { index, value };
  });
}

// Project metric spans onto a bounded simplex. Order and targets come from
// the sampled actions. The projection supplies the shared metric boundaries.
function allocate(total, targets, minimum, fast = false) {
  if (sum(minimum) > total + EPS) return null;
  let lower = -total, upper = total;
  for (let i = 0; i < 42; i++) {
    const shift = (lower + upper) / 2;
    let test = 0;
    if (fast) {
      for (let j = 0; j < targets.length; j++) test += Math.max(minimum[j], targets[j] + shift);
    } else {
      test = sum(targets.map((x, j) => Math.max(minimum[j], x + shift)));
    }
    if (test < total) lower = shift;
    else upper = shift;
  }
  const values = targets.map((x, i) => Math.max(minimum[i], x + (lower + upper) / 2));
  const last = values.findIndex((x, i) => x - minimum[i] > 1e-7);
  values[last < 0 ? values.length - 1 : last] += total - sum(values);
  return values;
}

function fit(intent, draft, cap, fast) {
  const A = intent.brief.area;
  const { bands, values: v } = draft;
  const cross = draft.family === 'cross';
  const hall = cross ? Math.max(1.42, v.hall) : v.hall;
  const spine = cross ? v.spine : 0;
  const guest = cross ? Math.max(1.80, v.guest) : 0;
  const frontMin = cross ? 3.05 : 0, rearMin = cross ? 2.90 : 0;
  const depthMin = cross ? frontMin + spine + rearMin :
    Math.max(...['left', 'right'].map(key => sum(bands[key].map(t => minDepth[t]))));
  const sideWidth = key => Math.max(...bands[key].map(t => minWidth[t]));
  const rearMinimum = t => t === 'bath' ? 2.44 : minWidth.bed;
  const widthMin = cross ?
    Math.max(minWidth.living + hall + guest + minWidth.kitchen, sum(bands.rear.map(rearMinimum))) :
    sideWidth('left') + hall + sideWidth('right');
  const lo = Math.max(widthMin, A / (cap.depth ?? 100));
  const hi = Math.min(cap.width ?? 100, A / depthMin);
  if (lo > hi) return null;
  const proposedW = Math.sqrt(A) * Math.exp(v.aspect);
  const W = clamp(proposedW, lo, hi), D = A / W;
  const available = W - hall - guest;
  const lMin = cross ? minWidth.living : sideWidth('left');
  const rMin = cross ? minWidth.kitchen : sideWidth('right');
  const lW = clamp(v.split * available, lMin, Math.max(lMin, available - rMin));
  const xr = lW + hall;
  const rooms = [], openings = [], count = {};
  const add = (t, x, y, w, d, name) => {
    count[t] = (count[t] ?? 0) + 1;
    const [label, color] = roomStyle[t];
    rooms.push({ t, n: name ?? (t === 'bed' ? `${label} ${count[t]}` : label), color, x, y, w, d, area: w * d });
    return rooms.length - 1;
  };
  const gate = (kind, wall, width, frac, roomIds) => {
    const span = wall.to - wall.from;
    const margin = .12 + width / 2;
    const center = clamp(wall.from + span * frac, wall.from + margin, wall.to - margin);
    openings.push({ kind, axis: wall.axis, fixed: wall.fixed, from: center - width / 2,
      to: center + width / 2, height: kind === 'entrance' ? 2.12 : 2.06, rooms: roomIds });
  };
  const entry = i => gate('entrance', { axis: 'x', fixed: 0, from: lW, to: xr }, .96, v.entrance, [i]);
  const bandSpans = (key, span, f) =>
    allocate(span, bands[key].map((_, i) => v[`span:${key}:${i}`] * span), bands[key].map(f), fast);

  if (cross) {
    const front = clamp(v.front * (D - spine), frontMin, D - spine - rearMin);
    const vest = add('hall', lW, 0, hall, front, 'Прихожая');
    const sp = add('hall', 0, front, W, spine, 'Распределительный холл');
    entry(vest);
    const frontIds = [vest, add('living', 0, 0, lW, front),
      add('bath', xr, 0, guest, front, 'Гостевой санузел'), add('kitchen', xr + guest, 0, W - xr - guest, front)];
    const interior = (i, j, width, key) =>
      gate('interior', Engine.crossBorder(rooms[i], rooms[j]), width, v[key], [i, j]);
    frontIds.forEach((i, n) => interior(i, [sp, vest, vest, sp][n], [1.02, .89, .82, .89][n], `door:front:${n}`));
    let x = 0;
    const widths = bandSpans('rear', W, rearMinimum);
    if (!widths) return null;
    bands.rear.forEach((t, n) => {
      const i = add(t, x, front + spine, widths[n], D - front - spine, t === 'bath' ? 'Семейный санузел' : undefined);
      x += widths[n];
      interior(i, sp, t === 'bath' ? .85 : .90, `door:rear:${n}`);
    });
  } else {
    const corridor = add('hall', lW, 0, hall, D);
    entry(corridor);
    for (const key of ['left', 'right']) {
      let y = 0;
      const depths = bandSpans(key, D, t => minDepth[t]);
      if (!depths) return null;
      bands[key].forEach((t, n) => {
        const left = key === 'left';
        const i = add(t, left ? 0 : xr, y, left ? lW : W - xr, depths[n]);
        gate('interior', { axis: 'y', fixed: left ? lW : xr, from: y, to: y + depths[n] },
          .90, v[`door:${key}:${n}`], [i, corridor]);
        y += depths[n];
      });
    }
  }
  const p = {
    schema: 'shanyraq.concept/1', source: 'research-generative-pilot-2',
    ...(cross && { layout: 'cross-hall' }), area: A, width: W, depth: D, height: 2.72, lW, xr, rooms, openings,
  };
  return { p, widthCorrectionMeters: Math.abs(W - proposedW), correctedSplitMeters: Math.abs(lW - v.split * available) };
}

function compilePlan(intent, draft, { materialize = true } = {}) {
  const orientations = intent.allowRotation ? [false, true] : [false];
  let rejection = 'metric-fit';
  for (const rotation of orientations) {
    const result = fit(intent, draft, Match.bounds(intent, rotation), !materialize);
    if (!result) continue;
    if (!Engine.bathZoning(result.p).ok) {
      rejection = 'bath-zoning';
      continue;
    }
    const p = Engine.labelBathZones(result.p);
    if (!Match.review(p) || !Match.exactRequirements(p, intent, 0)) {
      rejection = 'geometry-or-requirements';
      continue;
    }
    return { ...result, p, ...(materialize && { spec: House.fromPlan(p) }), rotation };
  }
  return { rejection };
}

module.exports = { kinds, tokens, familyNames, stages, groups, roles, bins, ranges, sum, clamp, roomCounts, crossEligible,
  minDepth, minWidth, normalize, walk, extract, trace, valueBin, binValue, compilePlan };
