'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { DatabaseSync, backup } = require('node:sqlite');

const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
async function digest(file) {
  const sha = createHash('sha256');
  for await (const chunk of createReadStream(file)) sha.update(chunk);
  return sha.digest('hex');
}
const payload = ['baked.glb','roof.glb','illumination.png','house-spec.json','house-assets.json','build-report.json'];

async function copyFiles(source, target, names) {
  await fs.mkdir(target, { recursive:true });
  for (const name of names) await fs.copyFile(path.join(source, name), path.join(target, name));
}

async function main() {
  const [dataArg, outputArg] = process.argv.slice(2);
  assert(dataArg && outputArg, 'Usage: node snapshot-five.cjs <isolated synthetic data> <new snapshot folder>');
  const data = path.resolve(dataArg);
  const output = path.resolve(outputArg);
  const offer = await json(path.join(data,'evidence','original-offer.json'));
  const fresh = await json(path.join(data,'evidence','fresh-results.json'));
  assert.equal(offer.rows.length, 5);
  assert.equal(fresh.assets.length, 5);
  const offers = new DatabaseSync(path.join(data,'offers','offers-pilot6.sqlite'), { readOnly:true });
  const factory = new DatabaseSync(path.join(data,'factory','factory.sqlite'), { readOnly:true });
  try {
    offers.exec('PRAGMA busy_timeout=5000');
    factory.exec('PRAGMA busy_timeout=5000');
    assert.equal(offers.prepare('SELECT COUNT(*) AS n FROM offers').get().n, 1, 'The snapshot is for exactly one synthetic offer');
    assert.equal(factory.prepare('SELECT COUNT(*) AS n FROM jobs').get().n, 5);
    const saved = JSON.parse(offers.prepare('SELECT response FROM offers WHERE key=?').get(offer.offerKey).response);
    await fs.mkdir(output);
    await fs.mkdir(path.join(output,'offers'));
    await fs.mkdir(path.join(output,'factory'));
    await backup(offers, path.join(output,'offers','offers-pilot6.sqlite'));
    await backup(factory, path.join(output,'factory','factory.sqlite'));
    const readJob = factory.prepare('SELECT jobs.*, customer_renders.public_id FROM jobs JOIN customer_renders ON customer_renders.job_id=jobs.id WHERE jobs.id=?');
    const releaseEvidence = [];
    for (const [i, row] of offer.rows.entries()) {
      const hash = row.spec.hash;
      assert.equal(saved.rows[i].id, row.id);
      assert.deepEqual(saved.rows[i].generation, row.generation);
      const job = readJob.get('house-' + hash);
      assert.equal(job.public_id, row.jobId);
      assert.equal(job.state, 'built');
      assert.deepEqual(JSON.parse(job.spec), row.spec);
      const { artifactId } = JSON.parse(job.output);
      assert.match(artifactId, /^[a-f0-9-]{36}$/);
      const artifact = ['factory','bundles',artifactId,'house-' + hash];
      const rendered = path.join(data, ...artifact);
      const report = await json(path.join(rendered,'build-report.json'));
      assert.equal(report.hash, hash);
      assert.equal(report.device, 'OPTIX');
      assert.equal(report.samples, 256);
      assert.equal(report.atlas, 2048);
      assert.equal(report.textureProfile, 'full');
      assert(report.materials > 0 && report.lightmapMean > 0 && report.doors > 0 && report.windows > 0);
      assert(report.furnishedRooms.some(room => room.type === 'living'));
      const assets = fresh.assets[i];
      assert.equal(assets.geometryHash, hash);
      await copyFiles(rendered, path.join(output,...artifact), payload);
      for (const [role, name] of [['model','baked.glb'],['roof','roof.glb'],['illumination','illumination.png']]) {
        assert.equal(await digest(path.join(output,...artifact,name)), assets.files[role].sha256);
      }
      const previews = ['previews',hash,assets.assetVersion];
      await copyFiles(path.join(data,...previews), path.join(output,...previews),
        ['house-preview.json','poster-exterior.webp','poster-interior.webp']);
      for (const role of ['exterior','interior']) {
        assert.equal(await digest(path.join(output,...previews,'poster-' + role + '.webp')), assets.files[role].sha256);
      }
      releaseEvidence.push({ jobId:job.public_id, hash, attempts:job.attempts, ...report });
    }
    await copyFiles(path.join(data,'evidence'), path.join(output,'evidence'),
      ['original-offer.json','fresh-results.json','live-progress.json','01-five-plans.png']);
    await fs.writeFile(path.join(output,'evidence','render-quality.json'), JSON.stringify(releaseEvidence,null,2) + '\n');
    await fs.writeFile(path.join(output,'README.txt'),
      'IRGE Pilot 6 | synthetic 72 m² saved-offer snapshot\n' +
      'This snapshot contains one test offer and its five verified detailed houses.\n' +
      'Keep offers/, factory/, and previews/ together. Use the verified Pilot 6 software archive separately.\n' +
      'For evidence and local commands, see integration/pilot6-five/README.md.\n');
    console.log('PASS snapshot of five OptiX/256/full houses, original offers and ten matching WebPs');
  } finally {
    factory.close();
    offers.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
