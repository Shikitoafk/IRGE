'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const House = require('../../house-spec.cjs');

// Present the stock Factory's native-material draft through the frozen
// viewer's existing glTF surface marker. Geometry and BIN chunks stay exact.
function nativeMaterialDraft(bytes, inspect) {
  const slice = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const json = inspect(slice(bytes));
  assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
  const originalTail = bytes.subarray(20 + bytes.readUInt32LE(12));
  assert(originalTail.length > 8 && originalTail.toString('ascii', 4, 7) === 'BIN', 'Expected an embedded BIN chunk');
  for (const scene of json.scenes) for (const i of scene.nodes) {
    const node = json.nodes[i];
    node.extras = { ...node.extras, irgeSurface: 'gltf' };
  }
  const source = Buffer.from(JSON.stringify(json));
  const body = Buffer.alloc(Math.ceil(source.length / 4) * 4, 0x20);
  source.copy(body);
  const header = Buffer.from(bytes.subarray(0, 20));
  header.writeUInt32LE(header.length + body.length + originalTail.length, 8);
  header.writeUInt32LE(body.length, 12);
  const result = Buffer.concat([header, body, originalTail]);
  inspect(slice(result));
  assert(result.subarray(20 + body.length).equals(originalTail));
  return result;
}

async function packNative(viewer, factoryJob, scratch, output) {
  const { inspectGLB } = require(path.resolve(viewer, 'contract.cjs'));
  const { pack } = require(path.resolve(viewer, 'package-viewer.cjs'));
  const specBytes = fs.readFileSync(path.join(factoryJob, 'house-spec.json'));
  const spec = House.validate(JSON.parse(specBytes));
  const draft = fs.readFileSync(path.join(factoryJob, 'draft.glb'));
  const presentation = nativeMaterialDraft(draft, inspectGLB);
  fs.mkdirSync(scratch);
  fs.writeFileSync(path.join(scratch, 'house-spec.json'), specBytes, { flag: 'wx' });
  fs.writeFileSync(path.join(scratch, 'baked.glb'), presentation, { flag: 'wx' });
  for (const name of ['roof.glb', 'illumination.png']) fs.copyFileSync(path.join(factoryJob, name), path.join(scratch, name));
  const offlineHtmlBytes = await pack('factory', scratch, output);
  return { hash: spec.hash, source: 'stock Factory IRGE_DRAFT=1', geometryBinPreserved: true,
    geometrySha256: House.sha256(draft.subarray(20 + draft.readUInt32LE(12))),
    draftSha256: House.sha256(draft), presentedGlbSha256: House.sha256(presentation), offlineHtmlBytes };
}

if (require.main === module) {
  packNative(...process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
