'use strict';

// Fixed catalogue seeds, not learned output. Bump the prefix when geometry rules
// change; linked visualization assets must refer to the exact geometry version.
const IRGECatalogue = (() => {
  const geometry = typeof module !== 'undefined' && module.exports
    ? require('./engine.js') : { generate, audit };
  const seeds = [
    [75, 1, 1, false], [80, 1, 1, true], [85, 2, 1, false], [90, 2, 1, true],
    [95, 2, 2, false], [100, 2, 2, true], [105, 3, 1, false], [110, 3, 1, true],
    [110, 3, 2, false], [120, 3, 2, false], [120, 3, 2, true], [125, 3, 2, true],
    [125, 4, 1, false], [130, 4, 2, false], [140, 4, 2, true], [150, 3, 2, true],
    [150, 4, 2, false], [150, 4, 2, true], [160, 4, 3, true], [170, 4, 3, false],
    [175, 5, 2, false], [180, 4, 2, true], [180, 5, 2, true], [190, 5, 3, false],
    [200, 4, 3, true], [200, 5, 3, true], [210, 4, 2, false], [220, 5, 3, true],
    [235, 5, 2, true], [240, 5, 3, true],
  ];
  const entries = seeds.flatMap(([area, bed, bath, utility]) => [0, 1, 2].map(variant => {
    const brief = Object.freeze({ area, bed, bath, utility });
    const id = `irge-p${bath>1?2:1}-${area}-${bed}-${bath}-${utility ? 'y' : 'n'}-${variant + 1}`;
    return Object.freeze({ id, brief, variant });
  }));
  const catalogue = new Map(entries.map(e => [e.id, e]));
  const cached = new Map();

  function getPlan(entry) {
    if (cached.has(entry.id)) return cached.get(entry.id);
    const p = geometry.generate(entry.brief, entry.variant);
    const rooms = Object.freeze(p.rooms.map(r => Object.freeze(r)));
    const openings = Object.freeze(p.openings.map(o => Object.freeze({ ...o, rooms: Object.freeze(o.rooms) })));
    if (geometry.audit(p).length) throw Error('Invalid catalogue geometry: ' + entry.id);
    const result = Object.freeze({ ...entry, plan: Object.freeze({ ...p, rooms, openings }),
      source: 'procedural', visualization: null });
    cached.set(entry.id, result);
    return result;
  }

  const byId = id => catalogue.has(id) ? getPlan(catalogue.get(id)) : null;

  function readNumber(query, field, min, max, integer = false) {
    const raw = query[field];
    if (raw === undefined || raw === null || raw === '') return null;
    const n = typeof raw === 'number' || typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    if (!Number.isFinite(n) || n < min || n > max || integer && !Number.isInteger(n)) {
      throw RangeError(`Invalid catalogue filter: ${field}`);
    }
    return n;
  }

  function search(query = {}) {
    const area = readNumber(query, 'area', 45, 240), bed = readNumber(query, 'bed', 1, 5, true),
      bath = readNumber(query, 'bath', 1, 3, true), width = readNumber(query, 'width', 1, 100),
      depth = readNumber(query, 'depth', 1, 100), limit = readNumber(query, 'limit', 1, 12, true) ?? 6;
    const utility = query.utility == null || query.utility === '' ? null : query.utility;
    if (utility !== null && typeof utility !== 'boolean') throw RangeError('Invalid catalogue filter: utility');
    const compared = [];
    for (const row of entries) {
      const b = row.brief;
      if (width !== null || depth !== null) {
        const p = getPlan(row).plan;
        if ((width !== null && p.width > width + 1e-7) || (depth !== null && p.depth > depth + 1e-7)) continue;
      }
      const delta = { area: area === null ? 0 : b.area - area, bed: bed === null ? 0 : b.bed - bed,
        bath: bath === null ? 0 : b.bath - bath, utility: utility !== null && utility !== b.utility };
      const distance = Math.abs(delta.bed) * 3 + Math.abs(delta.bath) * 2 + Number(delta.utility);
      compared.push({ row, delta, distance });
    }
    // First respect room requirements, then minimize the difference in area. Do
    // not let several footprint variants of one brief fill the entire shortlist.
    const compare = (a, b) => a.distance - b.distance || Math.abs(a.delta.area) - Math.abs(b.delta.area) ||
      a.row.variant - b.row.variant || a.row.brief.area - b.row.brief.area || a.row.id.localeCompare(b.row.id);
    const exact = compared.filter(r => r.distance === 0).sort(compare);
    function select(pool) {
      const seen = new Set(), primary = [], overflow = [];
      for (const ranked of pool) {
        const key = ranked.row.id.replace(/-\d+$/, '');
        if (seen.has(key)) overflow.push(ranked);
        else { seen.add(key); primary.push(ranked); }
      }
      return primary.concat(overflow).slice(0, limit).sort(compare).map(r => ({ ...getPlan(r.row), delta: r.delta }));
    }
    return { matches: select(exact), nearby: exact.length ? [] : select(compared.sort(compare)),
      total: exact.length, catalogueSize: entries.length };
  }

  return Object.freeze({ search, byId, all:()=>entries.map(getPlan), size: entries.length });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = IRGECatalogue;
