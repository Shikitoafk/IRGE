'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {packagePilot5} = require('../pilot5/package.cjs');

function main(base, pilot4, out) {
  assert(base && pilot4 && out, 'Usage: package.cjs <extracted e57eda8> <Pilot 4 checkout> <fresh output>');
  const root = path.resolve(__dirname, '../..');
  const research = path.join(root, 'research/pilot6');
  const weights = path.join(research, 'checkpoints/gru-quality.json');
  const sha = createHash('sha256').update(fs.readFileSync(weights)).digest('hex');
  const source = 'd2865074566a351ee25ff8a437c0dae1ce85b043';
  assert.equal(sha, '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4');

  packagePilot5(base, pilot4, out);
  const backend = path.join(out, 'release/backend');
  const dir = path.join(backend, 'research/pilot6');
  fs.mkdirSync(dir, {recursive: true});
  for (const name of ['protocol.cjs', 'infer.cjs']) fs.copyFileSync(path.join(research, name), path.join(dir, name));
  fs.copyFileSync(weights, path.join(dir, 'gru-quality.json'));
  fs.copyFileSync(path.join(__dirname, 'worker.cjs'), path.join(backend, 'learned/pilot6.cjs'));

  const file = path.join(out, 'server.cjs');
  let server = fs.readFileSync(file, 'utf8');
  const before = "const learned=learn?require('./release/backend/learned/adapter.cjs'):null;";
  assert.equal(server.split(before).length, 2);
  const adapterSelection = `const model=learn?(process.env.IRGE_LEARNED_MODEL||'pilot5'):null;
if(model&&!['pilot5','pilot6'].includes(model))throw Error('IRGE_LEARNED_MODEL must be pilot5 or pilot6');
const baseAdapter=learn?require('./release/backend/learned/adapter.cjs'):null;
const pilot6File=model==='pilot6'?require.resolve('./release/backend/learned/pilot6.cjs'):null;
const config=pilot6File?require(pilot6File):null;
const learned=pilot6File?baseAdapter.createAdapter({
  filename:pilot6File,expectedCheckpointSha256:config.checkpointSha256,timeoutMs:config.workerTimeoutMs,
}):baseAdapter;`;
  server = server.replace(before, adapterSelection);
  const offerStorage = "path.join(data, learn ? 'offers-pilot5.sqlite' : 'offers.sqlite')";
  assert.equal(server.split(offerStorage).length, 2);
  server = server.replace(offerStorage, "path.join(data, model ? 'offers-'+model+'.sqlite' : 'offers.sqlite')");
  server = server.replace('Pilot 5 requires a local loopback server', 'Learned planning requires a local loopback server');
  fs.writeFileSync(file, server);
  const metadata = path.join(out, 'RELEASE.json');
  const release = JSON.parse(fs.readFileSync(metadata,'utf8'));
  release.pilot6 = {mode:'local-opt-in', source, checkpointSha256:sha, rollback:'pilot5'};
  fs.writeFileSync(metadata, JSON.stringify(release,null,2)+'\n');
}

if (require.main === module) main(...process.argv.slice(2));
module.exports = {packagePilot6: main};
