'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const House = require('../../house-spec.cjs');
const Assets = require('../../house-assets.cjs');

async function packageProof(viewer, factory, folder) {
  const store = Assets.createAssetStore(factory);
  const database = new DatabaseSync(path.join(factory, 'factory.sqlite'), { readOnly: true });
  const { pack } = require(path.resolve(viewer, 'package-viewer.cjs'));
  const evidence = [];
  try {
    for (const i of [1, 2, 3]) {
      const target = path.join(folder, `factory-${i}`);
      const targetSpec = path.join(target, 'house-spec.json');
      const spec = House.validate(JSON.parse(fs.readFileSync(targetSpec, 'utf8')));
      const id = `house-${spec.hash}`;
      const job = database.prepare('SELECT state, attempts, output FROM jobs WHERE id=?').get(id);
      assert.equal(job?.state, 'built');
      const working = path.join(factory, id);
      const bundle = store.resolve(spec);
      assert(bundle, `Unregistered or invalid bundle for ${id}`);
      fs.copyFileSync(path.join(working, Assets.specName), targetSpec);
      fs.copyFileSync(path.join(working, Assets.manifestName), path.join(target, 'asset-manifest.json'));
      const entry = { id, hash: spec.hash, brief: spec.brief, attempts: job.attempts, ...JSON.parse(job.output),
        assetVerified: true };
      if (i === 1) {
        const length = await pack('factory', working, path.join(target, 'offline-demo.html'));
        entry.offlineHtmlBytes = length;
      }
      evidence.push(entry);
    }
  } finally {
    database.close();
  }
  fs.writeFileSync(path.join(folder, 'factory-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence, null, 2));
}

if (require.main === module) {
  packageProof(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
}
