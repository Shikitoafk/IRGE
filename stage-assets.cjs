'use strict';
// Stage export_pbr.py bundles as backend house-asset directories (irge.house-assets/1) with manifests.
// Usage: node stage-assets.cjs <IRGE-backend dir> <asset root> <bundle dir>...
// Each bundle dir holds house-spec.json, baked.glb, roof.glb, illumination.png. The output is
// <asset root>/house-<full hash>/ plus house-assets.json from the backend's own createManifest, so the
// served digests are exactly what the API will verify. Reference bundles (house-<12 hex>) are not touched.
const fs = require('node:fs');
const path = require('node:path');

const [backend, root, ...bundles] = process.argv.slice(2);
if (!backend || !root || !bundles.length) throw Error('Usage: node stage-assets.cjs <backend> <asset root> <bundle>...');
const { createManifest, files, manifestName, specName } = require(path.resolve(backend, 'house-assets.cjs'));

const staged = bundles.map(bundle => {
  const spec = JSON.parse(fs.readFileSync(path.join(bundle, specName), 'utf8'));
  const dir = path.join(root, 'house-' + spec.hash);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of [specName, ...Object.keys(files)]) fs.copyFileSync(path.join(bundle, name), path.join(dir, name));
  const manifest = createManifest(dir, spec);
  fs.writeFileSync(path.join(dir, manifestName), JSON.stringify(manifest, null, 2) + '\n');
  return { area: spec.brief?.area ?? spec.p.area, dir, manifest,
    bytes: Object.fromEntries(Object.keys(files).map(name => [name, fs.statSync(path.join(dir, name)).size])) };
});
console.log(JSON.stringify(staged, null, 2));
