'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function images(file) {
  const glb = fs.readFileSync(file);
  assert.equal(glb.toString('ascii',0,4), 'glTF');
  assert.equal(glb.readUInt32LE(16), 0x4e4f534a);
  const end = 20 + glb.readUInt32LE(12);
  const scene = JSON.parse(glb.toString('utf8',20,end));
  assert.equal(glb.readUInt32LE(end+4),0x004e4942);
  return scene.images.filter(image => image.mimeType === 'image/webp').map(image => {
    const view = scene.bufferViews[image.bufferView];
    const start = end + 8 + (view.byteOffset ?? 0);
    assert.equal(view.buffer, 0);
    assert(start + view.byteLength <= glb.length);
    return JSON.stringify([image.name, view.byteLength, createHash('sha256')
      .update(glb.subarray(start, start + view.byteLength)).digest('hex')]);
  }).sort();
}

const [off, verified, warm] = process.argv.slice(2);
assert(off && verified && warm, 'Usage: compare-glb-webp.cjs <cache off folder> <verified hit folder> <warm folder>');
for (const name of ['baked.glb', 'roof.glb']) {
  const [original, ...others] = [off, verified, warm].map(directory => images(path.join(directory, name)));
  assert(original.length > 0, name);
  for (const other of others) assert.deepEqual(other, original, name);
  console.log(name + ' · ' + original.length + ' byte-identical WebPs');
}
