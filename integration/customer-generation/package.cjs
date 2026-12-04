'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const graphics = '2249a380b828dc6e5401482748d8ad4c8bb73e4d';
const backend = '87304ccfe31e599b21ed7fe450e45cae627de535';

function edit(filename, changes) {
  let source = fs.readFileSync(filename, 'utf8').replaceAll('\r\n', '\n');
  for (const [old, replacement] of changes) {
    const i = source.indexOf(old);
    assert(i >= 0 && source.indexOf(old, i + old.length) < 0, 'Unexpected inherited source in ' + filename + ' near ' + old);
    source = source.slice(0, i) + replacement + source.slice(i + old.length);
  }
  fs.writeFileSync(filename, source);
}

function install(root) {
  const runtime = path.join(root, 'release', 'backend');
  for (const filename of ['factory-queue.cjs', 'generation.cjs', 'generation-worker.cjs', 'house-previews.cjs']) {
    fs.copyFileSync(path.join(__dirname, filename), path.join(runtime, filename));
  }
  const frozen = path.join(runtime, 'server.cjs');
  const frozenSource = fs.readFileSync(frozen, 'utf8');
  const learned = frozenSource.includes('learnedAssetsDir');
  const opts = learned ? 'learned=null,learnedAssetsDir' : 'houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR';
  edit(frozen, [
    ['function houseResponse(raw, offers, store){', 'function houseResponse(raw, offers, store, generation){'],
    [opts + '}={})', opts + ',generation}={})'],
    ["if(asset)return [200,{status:'asset',...selection,asset}];",
      "if(asset)return [200,{status:'asset',...selection,asset,...generation?.previewBinding(houseSpec.hash,asset)}];"],
    [" const profile=house.factoryProfile(houseSpec);", " if(generation)return [200,{...selection,...generation.resolve(houseSpec)}];\n const profile=house.factoryProfile(houseSpec);"],
    [learned ? 'raw=>matchResponse(raw,archive,offers,offer.resolve,learned)' : 'raw=>matchResponse(raw,archive,offers)',
      `raw=>{
    const result=matchResponse(raw,archive,offers${learned ? ',offer.resolve,learned' : ''});
    if(result[0]===200&&generation&&process.env.IRGE_AUTO_GENERATE_OFFERS==='1'){
     return [200,{...result[1],houseJobs:generation.prepareOffer(result[1],houseAssets)}];
    }
    return result;
   }`],
    ['raw=>houseResponse(raw,offers,houseAssets)', 'raw=>houseResponse(raw,offers,houseAssets,generation)']
  ]);

  const hosted = path.join(root, 'server.cjs');
  const previous = fs.readFileSync(hosted, 'utf8');
  const learnedWrapper = previous.includes('const learnedEnabled=');
  edit(hosted, [
    ["const database = path.join(data, 'offers.sqlite');", `const database = path.join(data, 'offers.sqlite');
const { createGeneration } = require('./release/backend/generation.cjs');
const { createPreviews } = require('./release/backend/house-previews.cjs');
const factoryDirectory = process.env.IRGE_FACTORY_DIR;
if (process.env.IRGE_AUTO_GENERATE_OFFERS === '1' &&
    (!['127.0.0.1', '::1', 'localhost'].includes(host) || process.env.RAILWAY_ENVIRONMENT_ID)) {
  throw Error('Automatic whole-offer generation currently requires a local loopback server');
}
const previews = createPreviews(process.env.IRGE_PREVIEW_DIR, hash => {
  const bundle = approved.default.get(hash);
  if (!bundle) {
    const files = generation.files(hash);
    return files && { files, generated: true };
  }
  if (bundle.root === variants.pbr && bundle.complete()) return { files: bundle.files, generated: false };
  return undefined;
});
const generation = createGeneration(factoryDirectory && path.resolve(factoryDirectory), previews);`],
    [learnedWrapper ? 'houseAssetsDir: preferred, learned }' : 'houseAssetsDir: preferred }',
      learnedWrapper ? 'houseAssetsDir: preferred, learned, generation }' : 'houseAssetsDir: preferred, generation }'],
    [learnedWrapper ? 'learnedAssetsDir: learnedEnabled ? learnedRoot : undefined }' : 'houseAssetsDir: variants.reference }',
      learnedWrapper ? 'learnedAssetsDir: learnedEnabled ? learnedRoot : undefined, generation }' : 'houseAssetsDir: variants.reference, generation }'],
    ["res.setHeader('x-irge-generation', 'offline');", "res.setHeader('x-irge-generation', generation.availability());"],
    ["generation: 'offline'", 'generation: generation.availability()'],
    ["    if (pathname === '/api/plans/match' || pathname === '/api/houses/resolve') {", `    if (previews.http(req, res, pathname)) return;
    const job = /^\\/api\\/house-jobs\\/([^/]+)(\\/retry)?$/.exec(pathname);
    if (job) {
      generation.http(req, res, job[1], Boolean(job[2]));
      return;
    }
    if (pathname === '/api/plans/match' || pathname === '/api/houses/resolve') {`],
    ["      if (!bundle?.complete()) {", `      const file = bundle?.complete() ? bundle.files[asset[2]] : generation.file(asset[1], asset[2]);
      if (!file) {`],
    ['await sendFile(req, res, bundle.files[asset[2]]);', 'await sendFile(req, res, file);'],
    ["server.on('close', () => {", "server.on('close', () => {\n  generation.close();"],
    ["' PBR bundles · generation offline · SQLite ' + database", "' PBR bundles · worker ' + generation.availability() + ' · SQLite ' + database"]
  ]);
  if (fs.existsSync(path.join(root, 'smoke.cjs'))) {
    const smoke = path.join(root, 'smoke.cjs');
    edit(smoke, [
      ["assert.equal(result.status, 'generation_unsupported');", "assert.equal(result.status, 'generation_unavailable');\n      assert.equal(result.reason, 'worker_offline');"],
      ["assert.equal(pending.status, 'generation_required');", "assert.equal(pending.status, 'generation_unavailable');\n  assert.equal(pending.reason, 'worker_offline');"]
    ]);
  }
  fs.writeFileSync(path.join(root, 'generation-worker.cjs'), "'use strict';\nrequire('./release/backend/generation-worker.cjs').main().catch(error => { console.error(error.message); process.exitCode = 1; });\n");
}

function pack(sourceArg, outputArg) {
  assert(sourceArg && outputArg, 'Usage: node package.cjs <extracted Graphics or compatible learned release> <new folder>');
  const source = path.resolve(sourceArg);
  const output = path.resolve(outputArg);
  assert(!fs.existsSync(output), 'Use a new destination');
  const identity = JSON.parse(fs.readFileSync(path.join(source, 'RELEASE.json'), 'utf8'));
  assert(identity.source === graphics || identity.graphicsBaseline === graphics,
    'Use Graphics RC 2249a38 or a release explicitly built on it');
  assert.equal(identity.backend, backend, 'Use the frozen Backend 87304cc runtime');
  fs.mkdirSync(output, { recursive: true });
  for (const entry of ['release', 'server.cjs']) {
    fs.cpSync(path.join(source, entry), path.join(output, entry), { recursive: true });
  }
  for (const entry of ['smoke.cjs', 'Dockerfile', 'railway.toml', '.dockerignore']) {
    if (fs.existsSync(path.join(source, entry))) fs.copyFileSync(path.join(source, entry), path.join(output, entry));
  }
  install(output);
  fs.writeFileSync(path.join(output, 'RELEASE.json'), JSON.stringify({ ...identity, customerGeneration: 'customer-pbr-v1' }, null, 2) + '\n');
  console.log(output);
}

if (require.main === module) pack(...process.argv.slice(2));
module.exports = { install };
