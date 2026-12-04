'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { DatabaseSync, backup } = require('node:sqlite');
const { packagePilot6 } = require('../pilot6/package.cjs');

const source = path.resolve(__dirname, '../..');
const base = '7d4af266d9d9f0f7e05a136e0b3249b08a1f0994';
const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + source.replaceAll('\\', '/'), ...args],
  { cwd: source, encoding: 'utf8' }).trim();

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function replaceOnce(content, before, after) {
  assert.equal(content.split(before).length, 2, 'Unexpected release source near ' + before);
  return content.replace(before, after);
}

function installMontage(output, graphics) {
  const dir = path.join(output, 'integration', 'competition-final');
  copy(path.join(__dirname, 'montage.cjs'), path.join(dir, 'montage.cjs'));
  const renderer = fs.readFileSync(path.join(graphics, 'photomontage.py'), 'utf8').replaceAll('\r\n', '\n');
  const cpuRenderer = renderer.includes('IRGE_MONTAGE_FORCE_CPU') ? renderer : replaceOnce(renderer,
    "    for kind in ('OPTIX', 'CUDA'):", "    for kind in (() if os.environ.get('IRGE_MONTAGE_FORCE_CPU') == '1' else ('OPTIX', 'CUDA')):");
  fs.writeFileSync(path.join(dir, 'photomontage.py'), cpuRenderer);
  const site = path.join(output, 'release', 'site');
  copy(path.join(graphics, 'site-montage-hq.js'), path.join(site, 'site-montage-hq.js'));
  const filename = path.join(output, 'server.cjs');
  let server = fs.readFileSync(filename, 'utf8');
  server = replaceOnce(server, 'const previews = createPreviews(process.env.IRGE_PREVIEW_DIR, hash => {',
    'function detailedBundle(hash) {');
  server = replaceOnce(server, '});\nconst generation = createGeneration', [
    '}',
    'const previews = createPreviews(process.env.IRGE_PREVIEW_DIR, detailedBundle);',
    "const montage = require('./integration/competition-final/montage.cjs').createMontage({",
    '  host, blender: process.env.IRGE_BLENDER, resolveFiles: hash => detailedBundle(hash)?.files',
    '});',
    'const generation = createGeneration'
  ].join('\n'));
  server = replaceOnce(server, '    if (previews.http(req, res, pathname)) return;',
    '    if (await montage.http(req, res, pathname)) return;\n    if (previews.http(req, res, pathname)) return;');
  server = replaceOnce(server, "'.webp': 'image/webp',", "'.webp': 'image/webp', '.jpg': 'image/jpeg',");
  server = replaceOnce(server, '    const file = [\'GET\', \'HEAD\'].includes(req.method)',
    "    if ((pathname === '/competition-offer.js' && process.env.IRGE_DEMO_OFFER !== '1') ||\n" +
    "        pathname === '/site-photo-hq.js' && !montage.enabled) {\n" +
    '      res.writeHead(200, {\'content-type\': \'text/javascript; charset=utf-8\', \'cache-control\': \'no-store\'}).end();\n' +
    "      return;\n    }\n    const file = ['GET', 'HEAD'].includes(req.method)");
  server = replaceOnce(server, '  generation.close();', '  montage.close();\n  generation.close();');
  server = replaceOnce(server, "process.once('SIGINT', () => server.close());\nprocess.once('SIGTERM', () => server.close());",
    "function shutdown() { montage.close(); server.close(); }\n" +
    "process.once('SIGINT', shutdown);\nprocess.once('SIGTERM', shutdown);\nprocess.once('disconnect', shutdown);");
  fs.writeFileSync(filename, server);
  return createHash('sha256').update(cpuRenderer).digest('hex');
}

function installSite(output) {
  const site = path.join(output, 'release', 'site');
  const candidates = git('diff', '--name-only', '--diff-filter=ACM', base).split('\n');
  const customerFiles = candidates.filter(file =>
    /^(?:[^/]+\.(?:js|css|woff2?|webp|jpe?g|png|avif)|(?:assets|media)\/.+|viewer\/irge.html)$/.test(file));
  for (const file of new Set([...customerFiles, 'site-photo.js', 'site-photo-hq.js'])) {
    copy(path.join(source, file), path.join(site, file));
  }
  const hidden = new Set(['catalogue-engine.js', 'hybrid-catalogue.js', 'match-cache.js', 'unique-offer.js', 'catalogue-ui.js']);
  let html = fs.readFileSync(path.join(source, 'index.html'), 'utf8');
  html = replaceOnce(html, '<html lang="ru">', '<html lang="ru" data-plan-server="enabled" data-asset-variants="enabled">');
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (tag, file) => hidden.has(file) ? '' : tag);
  html = replaceOnce(html, '<script src="assistant.js"></script>',
    '<script src="competition-offer.js"></script><script src="assistant.js"></script>');
  html = replaceOnce(html, '<script src="site-photo.js"></script>',
    '<script src="site-montage-hq.js"></script><script src="site-photo-hq.js"></script><script src="site-photo.js"></script>');
  fs.writeFileSync(path.join(site, 'index.html'), html);
}

async function installDemo(output, demo, montage, examplePhoto) {
  const target = path.join(output, 'competition-demo');
  const read = name => JSON.parse(fs.readFileSync(path.join(demo, 'evidence', name), 'utf8'));
  const { request, rows } = read('original-offer.json');
  assert.equal(request.brief.area, 72);
  assert.equal(rows.length, 5);
  assert.equal(new Set(rows.map(row => row.spec.hash)).size, 5);
  for (const file of ['factory/factory.sqlite', 'offers/offers-pilot6.sqlite']) {
    const to = path.join(target, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const database = new DatabaseSync(path.join(demo, file), { readOnly: true });
    try { await backup(database, to); } finally { database.close(); }
  }
  for (const dir of ['factory/bundles', 'previews']) {
    fs.cpSync(path.join(demo, dir), path.join(target, dir), { recursive: true, force: false, errorOnExist: true });
  }
  const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const montageInputs = JSON.parse(fs.readFileSync(path.join(montage, 'verified-inputs.json'), 'utf8'));
  const {geometryHash, assetVersion, photoSha256, files} = montageInputs;
  assert(rows.some(row => row.spec.hash === geometryHash));
  assert(fs.existsSync(path.join(target, 'previews', geometryHash, assetVersion, 'house-preview.json')));
  assert.equal(hash(examplePhoto), photoSha256, 'HQ montage must use the licensed demo photograph');
  const bundles = path.join(target, 'factory', 'bundles');
  const matched = fs.readdirSync(bundles).map(id => path.join(bundles, id, 'house-' + geometryHash)).filter(fs.existsSync);
  assert.equal(matched.length, 1, 'HQ montage requires one exact cached bundle');
  for (const name of ['house-spec.json', 'baked.glb', 'roof.glb', 'illumination.png']) {
    assert.equal(hash(path.join(matched[0], name)), files[name].sha256, 'HQ montage input mismatch for ' + name);
  }
  const illustration = 'demo-assets/q72-land.jpg';
  const composite = path.join(montage, 'q72-stubble', 'q72-stubble-after.jpg');
  const report = JSON.parse(fs.readFileSync(path.join(path.dirname(composite), 'montage.json'), 'utf8'));
  assert.equal(report.geometryHash, geometryHash);
  assert.equal(report.assets['baked.glb'], files['baked.glb'].sha256);
  assert.equal(report.assets['roof.glb'], files['roof.glb'].sha256);
  copy(composite, path.join(output, 'release/site', illustration));
  const brief = { ...request.brief, ...request.options, family: 3, rate: 300000, requestId: request.requestId };
  const placement = { geometryHash, assetVersion, illustration, sha256: hash(composite) };
  fs.writeFileSync(path.join(output, 'release/site/competition-offer.js'),
    'window.IRGECompetitionBrief=Object.freeze(' + JSON.stringify(brief) + ');\n' +
    'window.IRGECompetitionMontage=Object.freeze(' + JSON.stringify(placement) + ');\n');
  return { requestId: request.requestId, geometryHashes: rows.map(row => row.spec.hash), placement };
}

async function main(args) {
  assert.equal(args.length, 9,
    'Usage: package.cjs <extracted e57eda8> <Pilot 4 checkout> <HQ Graphics checkout> <new release directory> <verified demo snapshot> <verified hosted viewer> <verified Q72 offline viewer> <licensed plot photo> <verified HQ demo directory>');
  const [accepted, pilot4, graphics, target, demo, hostedViewer, offlineViewer, examplePhoto, montage] =
    args.map(file => path.resolve(file));
  packagePilot6(accepted, pilot4, target);
  installSite(target);
  copy(path.join(source, 'integration/capture-house-previews.cjs'), path.join(target, 'integration/capture-house-previews.cjs'));
  copy(hostedViewer, path.join(target, 'release/site/viewer/irge.html'));
  copy(path.join(__dirname, 'start-local.cjs'), path.join(target, 'start-local.cjs'));
  const rendererSha256 = installMontage(target, graphics);
  const rehearsal = await installDemo(target, demo, montage, examplePhoto);
  copy(offlineViewer, path.join(target, 'offline/houses/IRGE-Pilot6-72-PBR.html'));
  const offlineIndex = path.join(target, 'offline/index.html');
  const menu = fs.readFileSync(offlineIndex, 'utf8');
  fs.writeFileSync(offlineIndex, replaceOnce(menu, '<h2>Интерактивные дома</h2>',
    '<h2>Интерактивные дома</h2>\n<p><a href="./houses/IRGE-Pilot6-72-PBR.html">Pilot 6 · дом 72 м²</a></p>'));
  copy(examplePhoto, path.join(target, 'demo-photo/stubble-field.jpg'));
  copy(path.join(__dirname, 'README.md'), path.join(target, 'README.md'));
  copy(path.join(__dirname, 'verify.cjs'), path.join(target, 'integration/competition-final/verify.cjs'));
  copy(path.join(__dirname, 'verify-onboarding.cjs'), path.join(target, 'integration/competition-final/verify-onboarding.cjs'));
  const releasePath = path.join(target, 'RELEASE.json');
  const release = JSON.parse(fs.readFileSync(releasePath, 'utf8'));
  release.competitionFallback = release.source;
  release.source = git('rev-parse', 'HEAD');
  release.planning = 'Pilot 6 in local launcher, with deterministic fallback';
  release.pilot6.mode = 'local-default';
  release.viewerSha256 = createHash('sha256').update(fs.readFileSync(hostedViewer)).digest('hex');
  release.demo = rehearsal;
  release.hqMontage = { schema: 'irge.site-montage/2', rendererSha256, device: 'CPU or dedicated demo GPU', longSide: 2400, samples: 128 };
  fs.writeFileSync(releasePath, JSON.stringify(release, null, 2) + '\n');
}

main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
