'use strict';

const assert = require('node:assert/strict');
const House = require('../../house-spec.cjs');
const Match = require('../../match-cache.js');
const { geometryKey } = require('../dataset.cjs');
const G = require('./grammar.cjs');
const D = require('./data.cjs');
const M = require('./model.cjs');

const budget = 24;
const shortlistSize = 5;
const EPS = 1e-6;
const clamp = G.clamp;
const areaOf = box => (box[2] - box[0]) * (box[3] - box[1]);
const overlap = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > EPS &&
  Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > EPS;
const rect = ({ x, y, w, d }) => [x, y, x + w, y + d];

function fixtureGroup(name) {
  if (name.startsWith('bath-')) return /vanity|basin|tap/.test(name) ? 'vanity' : 'tub';
  return name.split('-')[0];
}

function fixtureBoxes(spec) {
  const groups = new Map();
  for (const fixture of spec.fixtures) {
    const b = rect(fixture);
    const [x, y] = [fixture.x + fixture.w / 2, fixture.y + fixture.d / 2];
    const room = spec.p.rooms.findIndex(r => x >= r.x - EPS && x <= r.x + r.w + EPS &&
      y >= r.y - EPS && y <= r.y + r.d + EPS);
    const key = `${room}/${fixtureGroup(fixture.name)}`;
    const previous = groups.get(key);
    groups.set(key, previous ? {
      room, bounds: [Math.min(b[0], previous.bounds[0]), Math.min(b[1], previous.bounds[1]),
        Math.max(b[2], previous.bounds[2]), Math.max(b[3], previous.bounds[3])],
    } : { room, bounds: b });
  }
  return [...groups.values()];
}

function doorKeepout(door) {
  const [a, b, f] = [door.from - .05, door.to + .05, door.fixed];
  return door.axis === 'x' ? [a, f - .65, b, f + .65] : [f - .65, a, f + .65, b];
}

function fixtureMetrics(spec) {
  const obstacles = fixtureBoxes(spec);
  const doorConflicts = spec.p.openings.flatMap((door, i) =>
    obstacles.some(f => overlap(f.bounds, doorKeepout(door))) ? [i] : []);
  const fixtureCollisions = obstacles.reduce((count, a, i) =>
    count + obstacles.slice(i + 1).filter(b => overlap(a.bounds, b.bounds)).length, 0);
  return { obstacles, fixtureCollisions, doorConflicts };
}

function reachRoom(spec, roomIndex, obstacles, pitch = .13) {
  const r = spec.p.rooms[roomIndex];
  const walls = rect(r);
  const fittings = obstacles.filter(o => overlap(o.bounds, walls)).map(x => x.bounds);
  const portals = spec.p.openings.filter(o => o.rooms.includes(roomIndex));
  const eye = spec.nodes.nodes[roomIndex].eye;
  // 0.50 m square envelope; .08 m wall allowance covers inner/outer faces.
  const radius = .25, inset = radius + .08;
  const cols = Math.floor((r.w - 2 * inset) / pitch) + 1, rows = Math.floor((r.d - 2 * inset) / pitch) + 1;
  if (cols < 1 || rows < 1) return false;
  const cells = new Uint8Array(cols * rows);
  const queue = cells.length <= 65536 ? new Uint16Array(cells.length) : new Uint32Array(cells.length);
  let tail = 0;
  const visit = k => {
    if (cells[k]) return;
    cells[k] = 1;
    queue[tail++] = k;
  };
  const xAt = i => r.x + inset + i * pitch, yAt = j => r.y + inset + j * pitch;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = xAt(i), y = yAt(j), k = j * cols + i;
    if (fittings.some(o => overlap(o, [x - radius, y - radius, x + radius, y + radius]))) {
      cells[k] = 1;
      continue;
    }
    if (portals.some(o => {
      const [along, across] = o.axis === 'x' ? [x, y] : [y, x];
      return along >= o.from + radius - EPS && along <= o.to - radius + EPS &&
        Math.abs(across - o.fixed) <= inset + pitch + EPS;
    })) visit(k);
  }
  for (let head = 0; head < tail; head++) {
    const k = queue[head], i = k % cols, j = Math.floor(k / cols);
    if (Math.abs(xAt(i) - eye[0]) <= .20 && Math.abs(yAt(j) - eye[1]) <= .20) return true;
    if (i > 0) visit(k - 1);
    if (i + 1 < cols) visit(k + 1);
    if (j > 0) visit(k - cols);
    if (j + 1 < rows) visit(k + cols);
  }
  return false;
}

function sceneMetrics(spec) {
  const p = spec.p;
  const { obstacles, fixtureCollisions, doorConflicts } = fixtureMetrics(spec);
  const walkable = p.rooms.filter((_, i) => reachRoom(spec, i, obstacles)).length;
  return {
    fixtureGroups: obstacles.length, fixtureCollisions, doorObstructions: doorConflicts.length,
    rooms: p.rooms.length, roomsWithPortalRoute: walkable,
    allRoomsGraphReachable: spec.nodes.nodes.every(n => n.reachable),
    windows: spec.walls.filter(w => w.name === 'window-glass').length,
    circulationAreaFraction: G.sum(p.rooms.filter(r => r.t === 'hall').map(r => areaOf(rect(r)))) / p.area,
  };
}

function sample(brief, checkpoint, seed, method, limit = budget) {
  const intent = G.normalize(brief);
  const candidates = [], rejected = {};
  let requirementsPass = 0, geometryPass = 0, conversionPass = 0;
  const rng = M.random(seed);
  const reject = reason => rejected[reason] = (rejected[reason] ?? 0) + 1;
  const start = performance.now();
  for (let trial = 0; trial < limit; trial++) {
    let result, draft = null;
    if (method === 'procedural') {
      const p = D.procedural(intent, trial, Math.floor(rng() * 2 ** 32));
      if (!p) {
        reject('procedural-infeasible');
        continue;
      }
      result = { p };
    } else {
      draft = M.propose(intent, method === 'trained' ? checkpoint : null, rng);
      result = G.compilePlan(intent, draft);
      if (result.rejection) {
        reject(result.rejection);
        continue;
      }
    }
    if (Match.exactRequirements(result.p, intent, 0)) requirementsPass++;
    else {
      reject('requirements');
      continue;
    }
    if (Match.review(result.p)) geometryPass++;
    else {
      reject('geometry');
      continue;
    }
    const spec = result.spec ?? House.fromPlan(result.p);
    House.validate(spec);
    conversionPass++;
    const { p } = result;
    const candidate = {
      trial, spec, draft, family: p.layout === 'cross-hall' ? 'cross' : 'straight',
      geometry: geometryKey(p), topology: D.layoutKey(p), shapes: D.mirrorShapes(p),
      projection: draft ? { widthMeters: result.widthCorrectionMeters, bankSplitMeters: result.correctedSplitMeters,
        rotatedPlot: result.rotation } : null,
    };
    candidates.push(candidate);
  }
  const distinct = [];
  for (const candidate of candidates) {
    if (distinct.length === shortlistSize) break;
    if (!distinct.some(c => c.geometry === candidate.geometry || D.near(candidate.shapes[0], c.shapes))) {
      distinct.push(candidate);
    }
  }
  return { distinct, candidates, rejected, proposals: limit, requirementsPass, geometryPass, conversionPass,
    milliseconds: performance.now() - start };
}

function caseRecord(brief, result, trainingShapeIndex, procedural) {
  const exact = trainingShapeIndex.get(brief.bed + brief.bath + Number(brief.utility) + 3) ?? [];
  // A cross-hall has an additional vestibule compared with a straight-hall.
  const cross = trainingShapeIndex.get(brief.bed + brief.bath + Number(brief.utility) + 4) ?? [];
  const selected = result.distinct.map(c => {
    const possible = c.family === 'cross' ? cross : exact;
    const nearTrain = possible.some(t => t.geometry === c.geometry || D.near(c.shapes[0], t.variants));
    const scene = sceneMetrics(c.spec);
    const pairedShape = procedural.some(p => p.geometry === c.geometry || D.near(c.shapes[0], p.shapes));
    return {
      trial: c.trial, hash: c.spec.hash, family: c.family, geometry: c.geometry, topology: c.topology, projection: c.projection,
      nearTrain, pairedShape, topologyOutsidePairedRules: !procedural.some(p => p.topology === c.topology),
      scene,
    };
  });
  return {
    proposals: result.proposals, requirementsPass: result.requirementsPass, geometryPass: result.geometryPass,
    conversionPass: result.conversionPass, rejected: result.rejected, milliseconds: result.milliseconds,
    uniqueAttemptGeometries: new Set(result.candidates.map(p => p.geometry)).size,
    uniqueShortlistTopologies: new Set(selected.map(p => p.topology)).size, selected,
  };
}

function summarize(cases, method) {
  const entries = cases.map(c => c.methods[method]);
  const selected = entries.flatMap(record => record.selected);
  const report = {
    briefs: cases.length,
    proposals: G.sum(entries.map(x => x.proposals)),
    requirementsPass: G.sum(entries.map(x => x.requirementsPass)),
    geometryPass: G.sum(entries.map(x => x.geometryPass)),
    conversionPass: G.sum(entries.map(x => x.conversionPass)),
    totalSelected: selected.length,
    briefsWithAny: entries.filter(x => x.selected.length).length,
    briefsWithFive: entries.filter(x => x.selected.length === shortlistSize).length,
    meanShortlistTopologies: G.sum(entries.map(x => x.uniqueShortlistTopologies)) / entries.length,
    shortlistsWithMixedFamilies: entries.filter(x => new Set(x.selected.map(p => p.family)).size > 1).length,
    crossHallSelections: selected.filter(x => x.family === 'cross').length,
    shapeNovelToTraining: selected.filter(x => !x.nearTrain).length,
    shapeNovelToPairedRules: selected.filter(x => !x.pairedShape).length,
    topologyNovelToPairedRules: selected.filter(x => x.topologyOutsidePairedRules).length,
    plansWithFixtureCollisions: selected.filter(x => x.scene.fixtureCollisions).length,
    plansWithDoorObstruction: selected.filter(x => x.scene.doorObstructions).length,
    fixtureCollisionPairs: G.sum(selected.map(x => x.scene.fixtureCollisions)),
    fixtureDoorObstructions: G.sum(selected.map(x => x.scene.doorObstructions)),
    graphConnectedPlans: selected.filter(x => x.scene.allRoomsGraphReachable).length,
    roomsWithPortalRoute: G.sum(selected.map(x => x.scene.roomsWithPortalRoute)),
    rooms: G.sum(selected.map(x => x.scene.rooms)),
    meanCirculationAreaFraction: selected.length ? G.sum(selected.map(x => x.scene.circulationAreaFraction)) / selected.length : null,
    p90Ms: entries.map(x => x.milliseconds).sort((a, b) => a - b)[Math.ceil(entries.length * .9) - 1],
    trialsWithProjectedWidth: selected.filter(x => x.projection?.widthMeters > .005).length,
    trialsWithProjectedBankSplit: selected.filter(x => x.projection?.bankSplitMeters > .005).length,
    meanWidthProjectionMeters: selected.some(x => x.projection) ?
      G.sum(selected.map(x => x.projection?.widthMeters ?? 0)) / selected.length : null,
    rejected: entries.reduce((counts, entry) => {
      for (const [reason, n] of Object.entries(entry.rejected)) counts[reason] = (counts[reason] ?? 0) + n;
      return counts;
    }, {}),
  };
  return report;
}

function benchmark(dataset, checkpoint) {
  const index = new Map();
  for (const row of dataset.rows.train) {
    const n = row.plan.rooms.length;
    if (!index.has(n)) index.set(n, []);
    index.get(n).push({ variants: D.mirrorShapes(row.plan), geometry: row.geometry });
  }
  const tests = [
    ...D.briefs('test').map(brief => ({ brief, negativeControl: false })),
    ...D.negativeControls.map(brief => ({ brief, negativeControl: true })),
  ];
  const methods = ['procedural', 'trained', 'untrained'];
  const exampleCandidates = [];
  const details = tests.map((input, i) => {
    const seed = 52931 + i * 1831;
    const results = Object.fromEntries(methods.map(method => [method, sample(input.brief, checkpoint, seed, method)]));
    const records = Object.fromEntries(Object.entries(results).map(([method, result]) =>
      [method, caseRecord(input.brief, result, index, results.procedural.candidates)]));
    if (input.negativeControl) {
      assert(methods.every(method => results[method].distinct.length === 0), `Impossible brief returned a plan: ${i}`);
    } else {
      const same = results.trained.distinct.map((model, j) => ({
        brief: input.brief, seed, model, facts: records.trained.selected[j],
        baseline: results.procedural.distinct[0] ?? null, caseIndex: i,
      }));
      exampleCandidates.push(...same);
    }
    return { ...input, seed, methods: records };
  });
  const regular = details.filter(c => !c.negativeControl);
  const summary = Object.fromEntries(methods.map(method => [method, summarize(regular, method)]));
  return { summary, details, exampleCandidates };
}

module.exports = { budget, shortlistSize, fixtureMetrics, reachRoom, sceneMetrics, sample, benchmark };
