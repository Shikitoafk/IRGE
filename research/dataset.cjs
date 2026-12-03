'use strict';

const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const Match = require('../match-cache.js');
const House = require('../house-spec.cjs');
const Offer = require('../unique-offer.js');

const baseRevision = '87304ccfe31e599b21ed7fe450e45cae627de535';
const splits = ['train', 'validation', 'test'];
const EPS = 1e-6;

// These cohorts are fixed before scoring any candidates. Each brief and every
// dimensional/seed variant within its cohort stays in the same split.
const cohorts = [
  ['train', 'straight', 1, 1, false, 54],
  ['train', 'straight', 2, 1, false, 76],
  ['train', 'straight', 2, 2, false, 92],
  ['train', 'straight', 3, 1, true, 114],
  ['train', 'straight', 4, 1, false, 124],
  ['train', 'straight', 5, 2, false, 163],
  ['train', 'cross', 2, 2, false, 91],
  ['validation', 'straight', 1, 1, true, 70],
  ['validation', 'straight', 3, 2, false, 105],
  ['validation', 'cross', 4, 2, false, 145],
  ['test', 'straight', 2, 1, true, 85],
  ['test', 'straight', 3, 1, false, 100],
  ['test', 'straight', 4, 2, true, 145],
  ['test', 'cross', 3, 2, false, 110],
];

// The existing validator guarantees a door tree. Use its canonical rooted
// encoding, invariant to room indexing and siblings, even across generators.
function doorTopology(spec) {
  const visit = (i, parent) => {
    const children = spec.nodes.nodes[i].neighbors.filter(n => n.i !== parent)
      .map(n => visit(n.i, i)).sort();
    return `${spec.p.rooms[i].t}(${children.join(',')})`;
  };
  return visit(spec.nodes.start, -1);
}

function geometryKey(p) {
  const cm = value => Math.round(value * 100);
  const versions = [];
  for (const swap of [false, true]) {
    for (const flipX of [false, true]) {
      for (const flipY of [false, true]) {
        const rooms = p.rooms.map(r => {
          const x = flipX ? p.width - r.x - r.w : r.x;
          const y = flipY ? p.depth - r.y - r.d : r.y;
          const rect = swap ? [y, x, r.d, r.w] : [x, y, r.w, r.d];
          return [r.t, ...rect.map(cm)].join(',');
        });
        versions.push(rooms.sort().join('|'));
      }
    }
  }
  return House.sha256(versions.sort()[0]);
}

function verifySplits(rows) {
  const keys = {
    cohort: row => row.cohort,
    brief: row => JSON.stringify(row.requirements),
    plan: row => row.houseSpec.hash,
    topology: row => row.doorTopology,
    geometry: row => row.geometryKey,
  };
  for (const [name, key] of Object.entries(keys)) {
    const owner = new Map();
    for (const row of rows) {
      const id = key(row);
      assert(!owner.has(id) || owner.get(id) === row.split, `Split overlap: ${name} ${id}`);
      owner.set(id, row.split);
    }
  }
  assert(splits.every(split => rows.some(row => row.split === split)), 'All splits must be populated');
}

function buildDataset() {
  const rows = [];
  const seen = new Map();
  const generation = Object.fromEntries(splits.map(split => [split, {
    attempts: 0, generatorRejected: 0, validationRejected: 0, duplicates: 0, accepted: 0,
  }]));

  for (const [split, family, bed, bath, utility, start] of cohorts) {
    const cohort = [family, bed, bath, utility].join('/');
    const stats = generation[split];
    for (let i = 0; i < 12; i++) {
      // The half-square-metre offset keeps the cross and straight briefs distinct.
      const area = start + 2 * i + (family === 'cross' ? 0.5 : 0);
      const requirements = { area, bed, bath, utility, maxWidth: 18, maxDepth: 18, allowRotation: false };
      const intent = Match.normalize(requirements, { width: requirements.maxWidth, depth: requirements.maxDepth });
      const bounds = Match.bounds(intent);
      for (const variant of (family === 'cross' ? [4, 4] : [0, 2])) {
        const seed = stats.attempts * 31 + 7;
        stats.attempts++;
        let plan;
        try {
          plan = family === 'cross' ? Engine.generateCross(intent.brief, seed, bounds) :
            Engine.generate(intent.brief, variant, seed, bounds);
        } catch (error) {
          if (!['Cross layout does not fit',
            'В этих габаритах не удалось развести гостевой и семейный санузлы. Увеличьте площадь или измените габариты.',
            'Для просторных комнат увеличьте площадь или сократите их количество.']
            .includes(error.message)) throw error;
          stats.generatorRejected++;
          continue;
        }

        if (Engine.isCross(plan) !== (family === 'cross') || !Match.review(plan) ||
            !Match.exactRequirements(plan, intent, 0)) {
          stats.validationRejected++;
          continue;
        }
        const houseSpec = House.fromPlan(plan);
        House.validate(houseSpec);
        const geometry = geometryKey(plan);
        if (seen.has(geometry)) {
          assert.equal(seen.get(geometry), split, 'Geometry crosses the split boundary');
          stats.duplicates++;
          continue;
        }
        seen.set(geometry, split);
        stats.accepted++;
        rows.push({
          schema: 'irge.research.design/1', split, cohort, requirements,
          source: { baseRevision, family, variant, seed, customerData: false },
          geometryKey: geometry, doorTopology: doorTopology(houseSpec), houseSpec,
          validation: {
            geometry: true, exactRequirements: true,
            reachableRooms: houseSpec.nodes.nodes.length, factoryProfile: House.factoryProfile(houseSpec),
          },
        });
      }
    }
  }
  verifySplits(rows);
  return { rows, generation };
}

function planBaselines(testRows) {
  const requests = [...new Map(testRows.map(row => [JSON.stringify(row.requirements), row.requirements])).values()];
  requests.push(
    { area: 120, bed: 3, bath: 2, utility: false, maxWidth: 3, maxDepth: 4, negativeControl: true },
    { area: 140, bed: 4, bath: 2, utility: true, maxWidth: 5, maxDepth: 5, negativeControl: true },
  );
  return Object.fromEntries([['procedural', true], ['privateCatalogueHybrid', false],
    ['privateCatalogueEmpty', false]].map(([name, forceGenerate]) => {
    const records = requests.map((request, i) => {
      const options = { width: request.maxWidth, depth: request.maxDepth, storage: null, forceGenerate, initialOnly: true,
        requestId: `research-${String(i).padStart(3, '0')}`,
        offers: { get: () => undefined, history: () => [], put: () => false } };
      if (name === 'privateCatalogueEmpty') options.archive = { get: () => [], catalogue: () => [], nearby: () => [] };
      const start = performance.now();
      const { origin, rows, plans } = forceGenerate ? Match.resolve(request, options) : Offer.resolve(request, options);
      const milliseconds = performance.now() - start;
      const intent = Match.normalize(request, options);
      const validRows = rows.filter(row => Match.review(row.plan));
      const specs = validRows.map(row => House.fromPlan(row.plan));
      return {
        request, origin, milliseconds, candidates: plans.length, geometricallyValid: specs.length,
        existing: forceGenerate ? 0 : rows.filter(row => row.source === 'initial').length,
        generated: forceGenerate ? plans.length : rows.filter(row => row.source === 'new').length,
        meetsRequirements: validRows.filter(row => Match.exactRequirements(row.plan, intent,
          row.source === 'initial' ? intent.tolerance : 0)).length,
        allRoomsConnected: specs.filter(spec => spec.nodes.nodes.every(n => n.reachable)).length,
        bathZoningPass: specs.filter(spec => Engine.bathZoning(spec.p).ok).length,
        uniquePlanGeometries: new Set(specs.map(spec => geometryKey(spec.p))).size,
        indistinctPairsByOfferRule: plans.reduce((count, plan, index) =>
          count + plans.slice(0, index).filter(other => !Offer.unlike(plan, other)).length, 0),
        uniqueDoorTopologies: new Set(specs.map(doorTopology)).size,
      };
    });
    return [name, records];
  }));
}

module.exports = { baseRevision, splits, EPS, buildDataset, verifySplits, doorTopology, geometryKey, planBaselines };
