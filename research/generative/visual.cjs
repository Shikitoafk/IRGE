'use strict';

const color = { living: '#e8bd86', kitchen: '#d4dcb1', bed: '#bed6d8', bath: '#b8c3d4', hall: '#eee6d8', utility: '#dbbbac' };
const labels = { living: 'Living', kitchen: 'Kitchen', bed: 'Bedroom', bath: 'Bath', hall: 'Hall', utility: 'Utility' };
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const f = n => Number(n.toFixed(4));

function panel(spec, x, title, maxDepth) {
  const p = spec.p;
  const scale = 23;
  const box = (r, style) => `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.d)}" ${style}/>`;
  const rooms = p.rooms.map(r => {
    const cx = f(r.x + r.w / 2), cy = f(r.y + r.d / 2);
    return box(r, `fill="${color[r.t]}" stroke="#384340" stroke-width=".08"`) +
      `<text x="${cx}" y="${cy}" font-size=".37" text-anchor="middle">${labels[r.t]}</text>` +
      `<text x="${cx}" y="${f(cy + .42)}" font-size=".30" fill="#4f5d57" text-anchor="middle">${r.w.toFixed(1)} × ${r.d.toFixed(1)} m</text>`;
  }).join('');
  const openings = p.openings.map(o => {
    const [x1, y1, x2, y2] = o.axis === 'x' ? [o.from, o.fixed, o.to, o.fixed] : [o.fixed, o.from, o.fixed, o.to];
    return `<path d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)}" stroke="#fbfaf5" stroke-width=".14"/>`;
  }).join('');
  const glass = spec.walls.filter(w => w.name === 'window-glass')
    .map(r => box(r, 'fill="#397d92" stroke="#397d92" stroke-width=".10"')).join('');
  const scaled = `<g transform="translate(0 48) scale(${scale})">${rooms}${openings}${glass}</g>`;
  const footer = `${p.area.toFixed(1)} m² · ${p.width.toFixed(2)} × ${p.depth.toFixed(2)} m · ${p.layout ? 'Cross-hall' : 'Straight-hall'}`;
  return `<g transform="translate(${x} 115)"><text y="13" font-size="16" font-weight="600">${escape(title)}</text>` +
    `<text y="33" font-size="12" fill="#4f5d57">${footer}</text>${scaled}` +
    `<path d="M0 ${maxDepth * scale + 76} h46 m0 -4 v8 m-46 -8 v8" stroke="#384340"/>` +
    `<text x="55" y="${maxDepth * scale + 80}" font-size="12">2 m</text></g>`;
}

function compare(model, baseline) {
  const maxDepth = Math.max(model.p.depth, baseline?.p.depth ?? 0);
  const panelSpan = Math.max(270, 23 * Math.max(model.p.width, baseline?.p.width ?? 0) + 52);
  const width = panelSpan * (baseline ? 2 : 1) + 32;
  const h = Math.ceil(maxDepth * 23 + 222);
  const brief = model.brief;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" role="img" aria-label="Floor plan comparison">` +
    `<rect width="${width}" height="${h}" fill="#fbfaf5"/><g fill="#25332c" font-family="Segoe UI,Arial,sans-serif">` +
    `<text x="26" y="42" font-size="26" font-weight="600">IRGE generated floor plan</text>` +
    `<text x="26" y="67" font-size="14">${brief.bed} bedrooms · ${brief.bath} bathrooms${brief.utility ? ' · utility room' : ''}</text>` +
    `<path d="M26 92 H${width - 26}" stroke="#bbc6bc"/>` +
    panel(model, 26, 'Learned proposal', maxDepth) +
    (baseline ? panel(baseline, 26 + panelSpan, 'Procedural baseline', maxDepth) : '') +
    '</g></svg>\n';
}

module.exports = { compare };
