'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [demoArg, backendArg, outputArg] = process.argv.slice(2);
if (!demoArg || !backendArg || !outputArg) {
  throw Error('Usage: node hosted/package-rc.cjs <built IRGE-PBR-Demo> <frozen backend checkout> <new output directory>');
}
const [demo, backend, output] = [demoArg, backendArg, outputArg].map(dir => path.resolve(dir));
const frozen = '87304ccfe31e599b21ed7fe450e45cae627de535';
const git = (...args) => execFileSync('git', ['-C', backend, ...args], { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', 'HEAD'), frozen);
git('diff', '--quiet', frozen, '--');
assert(!fs.existsSync(output), 'Use a new dedicated output directory');

const { createAssetStore } = require(path.join(backend, 'house-assets.cjs'));
const manifests = JSON.parse(fs.readFileSync(path.join(demo, 'graphics-manifests.json'), 'utf8'));
const references = require(path.join(backend, 'house-asset-references.json'));
const modern = createAssetStore(path.join(demo, 'assets', 'pbr'));
const classic = createAssetStore(path.join(demo, 'assets', 'reference'));
const assetFiles = ['baked.glb', 'illumination.png', 'roof.glb'];
assert.equal(manifests.length, 3);
for (const area of [96, 118, 160]) {
  const { hash } = references[area];
  const expected = manifests.find(entry => entry.area === area)?.manifest;
  assert.equal(expected?.geometryHash, hash);
  const upgraded = modern.find(hash), reference = classic.find(hash);
  assert(upgraded && reference, 'Missing verified bundle for ' + area + ' m²');
  assert.deepEqual(upgraded.spec, reference.spec);
  assert.deepEqual(Object.keys(expected.files).sort(), assetFiles);
  for (const name of assetFiles) {
    assert.equal(upgraded.assets[name].sha256, expected.files[name]);
  }
}

const hidden = new Set(['catalogue-engine.js', 'hybrid-catalogue.js', 'match-cache.js', 'unique-offer.js', 'catalogue-ui.js']);
const staticExtensions = new Set(['.html', '.js', '.css', '.png', '.webp', '.woff', '.mp4', '.bin', '.txt']);
const release = path.join(output, 'release');
const site = path.join(release, 'site');
for (const dir of ['', 'panoramas', 'viewer']) {
  const target = path.join(site, dir);
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(path.join(demo, 'site', dir), { withFileTypes: true })) {
    if (!entry.isFile() || hidden.has(entry.name) || !staticExtensions.has(path.extname(entry.name))) continue;
    fs.copyFileSync(path.join(demo, 'site', dir, entry.name), path.join(target, entry.name));
  }
}
const index = path.join(site, 'index.html');
const html = fs.readFileSync(index, 'utf8');
assert(html.includes('data-plan-server="enabled"') && html.includes('data-asset-variants="enabled"'));
const body = html.replace(/<script src="([^"]+)"><\/script>/g, (tag, src) => hidden.has(src) ? '' : tag);
const shell = '<div class="welcome-shell">';
assert(body.includes(shell));
const notice = '<p role="note" style="margin:0;padding:.4rem 1rem;text-align:center;background:#f2ead8;color:#252a27">' +
  'Тестовый стенд. Готовые 3D-модели доступны. Генерация новых 3D-моделей временно недоступна.</p>';
fs.writeFileSync(index, body.replace(shell, shell + notice));

fs.mkdirSync(path.join(release, 'backend'));
for (const file of git('ls-files').split(/\r?\n/)) {
  if (!file.includes('/') && /\.(js|cjs|json)$/.test(file) && !/^test/.test(file)) {
    fs.copyFileSync(path.join(backend, file), path.join(release, 'backend', file));
  }
}
for (const { area, manifest } of manifests) {
  const hash = manifest.geometryHash;
  for (const [variant, directory, extra] of [
    ['pbr', 'house-' + hash, ['house-assets.json']],
    ['reference', 'house-' + hash.slice(0, 12), []]
  ]) {
    const source = path.join(demo, 'assets', variant, directory);
    const target = path.join(release, 'assets', variant, directory);
    fs.mkdirSync(target, { recursive: true });
    for (const name of ['house-spec.json', ...assetFiles, ...extra]) {
      fs.copyFileSync(path.join(source, name), path.join(target, name));
    }
  }
  console.log('Verified and packed both ' + area + ' m² variants at ' + hash);
}
fs.writeFileSync(path.join(release, 'graphics-manifests.json'), JSON.stringify(manifests, null, 2) + '\n');
fs.copyFileSync(path.join(demo, 'ASSET-SOURCES.md'), path.join(release, 'ASSET-SOURCES.md'));
for (const file of ['server.cjs', 'smoke.cjs', 'Dockerfile', 'railway.toml', '.dockerignore']) {
  fs.copyFileSync(path.join(__dirname, file), path.join(output, file));
}
console.log('Deployment payload ready at ' + output);
