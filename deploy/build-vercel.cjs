'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { prepare } = require('./prepare-frontend.cjs');

const config = require('../vercel.json');
const origin = new URL(config.rewrites.find(route => route.source === '/api/plans/match').destination).origin;
const frozen = '87304ccfe31e599b21ed7fe450e45cae627de535';
const approvedFiles = ['baked.glb', 'roof.glb', 'illumination.png'];
const isHash = value => /^[a-f0-9]{64}$/.test(value);

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + url);
  return response;
}

async function main() {
  const dist = prepare(path.resolve('dist'));
  const manifestUrl = 'https://raw.githubusercontent.com/Shikitoafk/IRGE/' + frozen + '/house-asset-references.json';
  const manifest = await (await get(manifestUrl)).json();

  for (const area of ['96', '118', '160']) {
    const reference = manifest[area];
    if (!isHash(reference?.hash)) throw new Error('Reference geometry hash missing for ' + area + ' m²');
    const assetPath = '/api/house-assets/' + reference.hash;
    const folder = path.join(dist, assetPath.slice(1));
    await fs.mkdir(folder, { recursive: true });
    for (const file of approvedFiles) {
      const response = await get(origin + assetPath + '/' + file);
      const content = Buffer.from(await response.arrayBuffer());
      const digest = createHash('sha256').update(content).digest('hex');
      if (digest !== reference.files?.[file]) throw new Error('Unexpected bytes for ' + area + ' m² ' + file);
      await fs.writeFile(path.join(folder, file), content);
    }
    console.log('Published three verified ' + area + ' m² files from ' + reference.hash);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
