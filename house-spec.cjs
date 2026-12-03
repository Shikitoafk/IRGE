'use strict';

const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const engine = require('./engine.js');
const match = require('./match-cache.js');
const fixtures = require('./fixtures.js');
const panorama = require('./panorama-plan.js');

const schema = 'irge.house-spec/1';
const hashPattern = /^[a-f0-9]{64}$/;
const sha256 = data => createHash('sha256').update(data).digest('hex');

function fromPlan(p) {
  if (!match.review(p)) throw new RangeError('Invalid IRGE plan geometry');
  const nodes = panorama.build(p);
  if (!nodes || nodes.nodes.some(node => !node.reachable)) {
    throw new RangeError('Some rooms are unreachable');
  }
  const count = type => p.rooms.filter(room => room.t === type).length;
  return {
    schema, unit: 'm', levelCount: 1, conceptOnly: true, source: 'irge-engine',
    brief: { area: p.area, bed: count('bed'), bath: count('bath'), utility: count('utility') > 0 },
    hash: sha256(panorama.canonical(p)), p, nodes,
    walls: engine.mesh(p, false),
    roof: engine.mesh(p, true).filter(box => box.name.includes('roof')),
    fixtures: fixtures.roomFixtures(p), entry: fixtures.exteriorDetail(p),
    style: 'warm-neutral',
    provenance: { customerData: false, assets: ['oak-surface-cc0', 'orchard-light-cc0', 'irge-parametric-fixtures-v1'] }
  };
}

function validate(spec) {
  if (spec?.schema !== schema || !hashPattern.test(spec.hash ?? '') ||
      !isDeepStrictEqual(spec, fromPlan(spec.p))) {
    throw new RangeError('Invalid or inconsistent HouseSpec');
  }
  return spec;
}

function factoryProfile(spec) {
  return engine.isCross(spec.p) &&
    spec.p.rooms.some(room => room.t === 'hall' && room.n === 'Распределительный холл') &&
    spec.p.rooms.some(room => room.t === 'bath' && room.n === 'Семейный санузел')
    ? 'cross-hall-baked-v1' : null;
}

module.exports = { schema, geometryVersion: panorama.version, hashPattern, sha256, fromPlan, validate, factoryProfile };
