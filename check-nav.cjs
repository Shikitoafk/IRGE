'use strict';
// Check walkability of export_pbr.py bundles with their own exported colliders (the viewer's input):
// no furniture displaces a room's camera pose (pose() would silently move it), and the guided path from
// the street and from every other room to it is collision-free at 2 cm steps.
// Usage: node check-nav.cjs <bundle dir>...   (exit 1 on any failure)
const fs = require('node:fs');
const path = require('node:path');
const { createNavigation, entrance } = require('./navigation.cjs');

function colliders(glb) {   // same rule as viewer.js collidersIn(): unit cubes, y-up, plan y = -z
  const b = fs.readFileSync(glb);
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  return json.nodes.filter(n => n.extras?.irgeCollider).map(n => {
    const [tx, ty, tz] = n.translation, [sx, sy, sz] = n.scale;
    return ty - sy < 1.54 && ty + sy > .12 ? { x: tx - sx, y: -tz - sz, w: 2 * sx, d: 2 * sz } : null;
  }).filter(Boolean);
}

let failed = 0;
for (const dir of process.argv.slice(2)) {
  const spec = JSON.parse(fs.readFileSync(path.join(dir, 'house-spec.json'), 'utf8'));
  const boxes = colliders(path.join(dir, 'baked.glb'));
  const nav = createNavigation(spec, boxes), bare = createNavigation(spec, []);
  const rooms = spec.p.rooms.map((_, i) => i);
  const problems = [];
  const walk = (from, i, label) => {
    const way = nav.path(from, i);
    if (!way) return problems.push(`${label}: no path`);
    for (let k = 1; k < way.length; k++) {
      const [a, b] = [way[k - 1], way[k]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .02));
      for (let s = 0; s <= n; s++) {
        const x = a[0] + (b[0] - a[0]) * s / n, y = a[1] + (b[1] - a[1]) * s / n;
        if (nav.blocked(x, y)) return problems.push(`${label}: blocked at ${x.toFixed(2)},${y.toFixed(2)}`);
      }
    }
  };
  for (const i of rooms) {
    const [x, y] = nav.pose(i), [bx, by] = bare.pose(i);
    if (Math.hypot(x - bx, y - by) > 1e-6) problems.push(`room ${i} pose pushed by furniture from ${bx.toFixed(2)},${by.toFixed(2)}`);
    walk(entrance(spec.p).at(-2), i, `street -> room ${i}`);
    for (const j of rooms) if (j !== i) walk(nav.pose(j).slice(0, 2), i, `room ${j} -> room ${i}`);
  }
  failed += problems.length;
  console.log(JSON.stringify({ bundle: dir, colliders: boxes.length, rooms: rooms.length, routes: rooms.length ** 2, problems }));
}
process.exitCode = failed ? 1 : 0;
