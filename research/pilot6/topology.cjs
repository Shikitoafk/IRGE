'use strict';

const path = require('node:path');

function serviceVariant(parent, brief, sharedWall, validate) {
  const service = ['kitchen', 'utility'].map(type => parent.p.rooms.findIndex(r => r.t === type));
  if (service.some(i => i < 0) || parent.p.openings.some(o => service.every(i => o.rooms.includes(i)))) return null;
  const wall = sharedWall(...service.map(i => parent.p.rooms[i]));
  if (!wall || wall.to - wall.from < 1.35) return null;
  for (const fraction of [.5, .3, .7]) {
    const width = .9, padding = .12 + width / 2;
    const middle = wall.from + padding + fraction * (wall.to - wall.from - 2 * padding);
    const geometry = structuredClone(parent.p);
    geometry.openings.push({kind: 'interior', axis: wall.axis, fixed: wall.fixed, from: middle - width / 2,
      to: middle + width / 2, height: 2.12, rooms: service});
    const result = {schema: 'irge.research.room-graph/1', kind: 'kitchen-utility-service-loop',
      parentHouseSpecHash: parent.hash, geometry, footprint: [[0, 0], [geometry.width, 0],
        [geometry.width, geometry.depth], [0, geometry.depth]],
      provenance: 'deterministic research transformation of an exact learned parent'};
    try {
      return {result, validation: validate(result, brief, parent)};
    } catch (error) {
      if (error.code !== 'ERR_ASSERTION') throw error;
    }
  }
  return null;
}

function probe(R, pilot4, parents, shortlist) {
  const {lVariant, openVariant, validate} = require(path.resolve(pilot4, 'research/pilot4/variant.cjs'));
  const {crossBorder} = require(path.join(R.root, 'engine.js'));
  const service = (spec, brief) => serviceVariant(spec, brief, crossBorder, validate);
  return [lVariant, openVariant, service].map(transform => {
    const passing = parents.flatMap(({spec, generation, brief}) => {
      const derived = transform(spec, brief);
      return derived ? [{generation, brief, graph: derived.result, checks: derived.validation}] : [];
    });
    return {transform: transform.name, parentsExamined: parents.length, passing: passing.length,
      shortlistParents: shortlist.size, passingInShortlist: passing.filter(r => shortlist.has(r.generation.geometryHash)).length,
      example: passing[0]};
  });
}

module.exports = {probe};
