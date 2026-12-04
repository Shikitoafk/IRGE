'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const sourceRevision = '79339fbba9ad585a18468f3e2a76f2a5929a240f';
const expectedVersion = 'f23468ca980153d6857501d179ae8582794d46273492457d17c4506e6563026f';
const geometry = '1f0bafc779ea32a4212fd97f61e4fc26a4f847f7dca0e6a8583ce5c3a2c31bf2';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));

function installHero(output, study, offline, offlineDigest) {
  const releasePath = path.join(output,'RELEASE.json');
  const release = read(releasePath);
  assert(release.demo.geometryHashes.includes(geometry));
  assert.notEqual(release.demo.placement.geometryHash,geometry);
  assert(!release.demo.architectureStudy,'The study is already installed');
  const version = read(path.join(study,'version.json'));
  assert.equal(version.exporterRevision,sourceRevision);
  assert.equal(version.geometryHash,geometry);
  assert.equal(version.assetVersion,expectedVersion);

  const modelFiles = ['baked.glb','roof.glb','illumination.png'];
  const required = { ...Object.fromEntries(modelFiles.map(name => [name, version.assets[name].sha256])),
    'house-spec.json': version.specSha256, 'house-assets.json': version.houseAssetsSha256,
    'build-report.json': version.buildReportSha256 };
  for (const [name,digest] of Object.entries(required)) {
    assert.equal(sha(fs.readFileSync(path.join(study,'bundle',name))),digest,name);
  }
  assert.equal(sha(JSON.stringify(['irge.pbr-bundle/1',geometry,...modelFiles.map(name => required[name])])),
    expectedVersion,'Unexpected model version');
  const from = path.join(study,'gallery',geometry,expectedVersion);
  const manifest = read(path.join(from,'house-preview.json'));
  assert.equal(manifest.geometryHash,geometry);
  assert.equal(manifest.assetVersion,expectedVersion);
  assert.deepEqual(Object.keys(manifest.images).sort(),['exterior','interior']);
  for (const image of Object.values(manifest.images)) {
    assert.match(image.file,/^poster-(exterior|interior)\.webp$/);
    const bytes = fs.readFileSync(path.join(from,image.file));
    assert.equal(bytes.length,image.byteLength);
    assert.equal(sha(bytes),image.sha256,image.file);
  }
  assert.notEqual(manifest.images.exterior.sha256,manifest.images.interior.sha256);
  assert.equal(sha(fs.readFileSync(offline)),offlineDigest,'Unexpected offline viewer SHA-256');

  const data = path.join(output,'competition-demo');
  const bundles = path.join(data,'factory/bundles');
  const targets = fs.readdirSync(bundles).map(id => path.join(bundles,id,'house-'+geometry)).filter(fs.existsSync);
  assert.equal(targets.length,1);
  assert.deepEqual(read(path.join(targets[0],'house-spec.json')),read(path.join(study,'bundle/house-spec.json')));
  for (const name of Object.keys(required)) {
    fs.copyFileSync(path.join(study,'bundle',name),path.join(targets[0],name));
  }
  fs.cpSync(from,path.join(data,'previews',geometry,expectedVersion),{recursive:true,errorOnExist:true,force:false});
  const offlineEntry = 'houses/IRGE-Q72-Architecture-Study.html';
  fs.copyFileSync(offline,path.join(output,'offline',offlineEntry));
  const menuPath = path.join(output,'offline/index.html');
  const menu = fs.readFileSync(menuPath,'utf8');
  const marker = '<h2>Интерактивные дома</h2>';
  assert.equal(menu.split(marker).length,2);
  fs.writeFileSync(menuPath,menu.replace(marker,marker+`\n<p><a href="./${offlineEntry}">Архитектурный вариант Q72 · 72 м²</a></p>`));

  const studyInfo = { geometryHash: geometry, assetVersion: expectedVersion, exporter: sourceRevision,
    offline: 'offline/'+offlineEntry, offlineSha256: offlineDigest };
  const offer = path.join(output,'release/site/competition-offer.js');
  fs.appendFileSync(offer,'window.IRGECompetitionArchitecture=Object.freeze('+JSON.stringify(studyInfo)+');\n');
  release.demo.architectureStudy = studyInfo;
  fs.writeFileSync(releasePath,JSON.stringify(release,null,2)+'\n');
}

if (require.main === module) {
  const [output,study,offline,offlineDigest] = process.argv.slice(2);
  assert(output && study && offline && offlineDigest,'Usage: install-hero.cjs <new staged release> <study artifacts> <validated offline HTML> <offline SHA-256>');
  installHero(...[output,study,offline].map(file => path.resolve(file)),offlineDigest);
}
