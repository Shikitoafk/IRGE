'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('./catalogue-engine.js');
const E = require('./engine.js');
const sample = { area: 120, bed: 3, bath: 2, utility: false };

assert.equal(C.size, 90);
const ids = new Set();
let briefCount = 0;
for (const utility of [true, false]) for (let bed = 1; bed <= 5; bed++) for (let bath = 1; bath <= 3; bath++) {
  const { matches, total } = C.search({ bed, bath, utility, limit: 12 });
  assert.equal(matches.length, total, 'all presets for a room grouping should be auditable here');
  for (const m of matches) {
    ids.add(m.id);
    assert.deepEqual(E.audit(m.plan), []);
    assert.equal(m.plan.rooms.filter(r => r.t === 'bed').length, bed);
    assert.equal(m.plan.rooms.filter(r => r.t === 'bath').length, bath);
    assert.equal(m.plan.rooms.some(r => r.t === 'utility'), utility);
    assert.equal(m.visualization, null);
    assert.equal(m.source, 'procedural');
    assert.equal(C.byId(m.id).plan, m.plan, 'ID opens the exact audited geometry');
    assert(Object.isFrozen(m.plan.rooms) && Object.isFrozen(m.plan.openings));
  }
  briefCount += total;
}
assert.equal(briefCount, C.size);
assert.equal(ids.size, C.size);
assert.equal(C.byId('irge-unknown'), null);

const exact = C.search({ ...sample, limit: 3 });
assert.equal(exact.matches[0].id, 'irge-p2-120-3-2-n-1');
assert.equal(C.byId('irge-p1-120-3-2-n-1'),null,'historic asset ID cannot resolve to new geometry');
assert.deepEqual(exact.matches[0].delta, { area: 0, bed: 0, bath: 0, utility: false });
assert(exact.matches.every(x => x.brief.bed === 3 && x.brief.bath === 2 && !x.brief.utility));
assert.equal(exact.nearby.length, 0);
assert(new Set(exact.matches.map(x => x.brief.area)).size > 1, 'offers genuinely distinct briefs when available');
assert.deepEqual(C.search({ ...sample, limit: 3 }), exact, 'order is stable');

const nearby = C.search({ area: 120, bed: 1, bath: 3, utility: true });
assert.equal(nearby.matches.length, 0);
assert(nearby.nearby.length > 0);
assert(nearby.nearby.every(x => x.delta.bed !== 0 || x.delta.bath !== 0 || x.delta.utility));
const constrained = C.search({ ...sample, width: 12, depth: 11 });
assert(constrained.matches.length > 0);
assert(constrained.matches.every(x => x.plan.width <= 12 + 1e-7 && x.plan.depth <= 11 + 1e-7));
assert.deepEqual(C.search({ ...sample, width: 1, depth: 1 }), { matches: [], nearby: [], total: 0, catalogueSize: 90 });
for (const bad of [{ area: NaN }, { bed: 0 }, { bath: 2.5 }, { utility: 'false' }, { width: 'x' }]) {
  assert.throws(() => C.search(bad), RangeError);
}

const ctx = vm.createContext({});
for (const file of ['engine.js', 'catalogue-engine.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), ctx);
assert.equal(vm.runInContext('IRGECatalogue.search({area:120,bed:3,bath:2,utility:false}).matches[0].id', ctx), 'irge-p2-120-3-2-n-1');
console.log('Catalogue: 90 audited, uniquely identified plans; exact, nearby, footprint and browser loading checks passed.');
