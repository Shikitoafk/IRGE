'use strict';

// Fixed before evaluation. The .42 area series is disjoint from Pilot 2's
// .60/.25 series. Four tight plots per two-bath program are an explicit slice.
const programs = [
  [2, 2, true, 99.42, 8.75],
  [3, 2, false, 111.42, 9.65],
  [4, 2, false, 151.42, 11.60],
  [3, 2, true, 129.42, 9.90],
  [2, 3, false, 115.42, 9.10],
  [5, 1, false, 147.42, 10.10],
];
const cases = programs.flatMap(([bed, bath, utility, start, minWidth]) =>
  Array.from({ length: 6 }, (_, i) => {
    const area = Number((start + 2.12 * i).toFixed(2));
    const brief = { area, bed, bath, utility };
    if (i < 4) {
      const w = minWidth + .31 * i;
      const d = Number((area / w + .95).toFixed(2));
      const swap = i === 2;
      Object.assign(brief, { width: swap ? d : w, depth: swap ? w : d, allowRotation: swap });
    } else if (i === 4) {
      Object.assign(brief, { width: 15.5, depth: 14.1, allowRotation: true });
    }
    return { brief, tight: bath === 2 && i < 4, negative: false };
  }));

const impossible = [
  { area: 95, bed: 3, bath: 2, utility: false, width: 7, depth: 8 },
  { area: 138, bed: 3, bath: 2, utility: true, width: 9, depth: 12, allowRotation: true },
  { area: 153, bed: 4, bath: 2, utility: false, width: 5, depth: 33 },
  { area: 75, bed: 2, bath: 1, utility: true, width: 5, depth: 15 },
].map(brief => ({ brief, tight: false, negative: true }));

module.exports = { cases: [...cases, ...impossible] };
