'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const house = require('./house-spec.cjs');
const references = require('./house-asset-references.json');
const referenceDigests = new Map(Object.values(references).map(entry => [entry.hash, entry.files]));

const bundleSchema = 'irge.house-assets/1';
const files = Object.freeze({
  'baked.glb': 'model/gltf-binary',
  'roof.glb': 'model/gltf-binary',
  'illumination.png': 'image/png'
});
const manifestName = 'house-assets.json';
const specName = 'house-spec.json';
const readJSON = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));

function readArtifact(dir, name) {
  const data = fs.readFileSync(path.join(dir, name));
  const valid = name.endsWith('.glb')
    ? data.length >= 20 && data.toString('ascii', 0, 4) === 'glTF' &&
      data.readUInt32LE(4) === 2 && data.readUInt32LE(8) === data.length
    : data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (!valid) throw new Error('Invalid house asset: ' + name);
  return data;
}

function createManifest(dir, spec) {
  house.validate(spec);
  return {
    schema: bundleSchema,
    houseSpecSchema: house.schema,
    geometryVersion: house.geometryVersion,
    geometryHash: spec.hash,
    specSha256: house.sha256(fs.readFileSync(path.join(dir, specName))),
    files: Object.fromEntries(Object.keys(files).map(name => [name, house.sha256(readArtifact(dir, name))]))
  };
}

function readBundle(dir, hash, legacyDigests) {
  try {
    const specBytes = fs.readFileSync(path.join(dir, specName));
    const spec = house.validate(JSON.parse(specBytes));
    if (spec.hash !== hash) return null;

    let digests = legacyDigests;
    if (!digests) {
      const manifest = readJSON(path.join(dir, manifestName));
      if (manifest.schema !== bundleSchema || manifest.houseSpecSchema !== house.schema ||
          manifest.geometryVersion !== house.geometryVersion || manifest.geometryHash !== hash ||
          manifest.specSha256 !== house.sha256(specBytes)) return null;
      digests = manifest.files;
    }
    const assets = {};
    for (const name of Object.keys(files)) {
      const digest = digests?.[name];
      if (!house.hashPattern.test(digest ?? '')) return null;
      const bytes = readArtifact(dir, name);
      if (house.sha256(bytes) !== digest) return null;
      assets[name] = { bytes, sha256: digest, url: '/api/house-assets/' + hash + '/' + name };
    }
    return { spec, assets };
  } catch {
    // Bundles are optional. Treat partial, stale and unreadable outputs as misses.
    return null;
  }
}

function createAssetStore(root) {
  const directory = root ? path.resolve(root) : null;
  function find(hash) {
    if (!directory || !house.hashPattern.test(hash)) return null;
    const approved = referenceDigests.get(hash);
    const reference = approved && readBundle(path.join(directory, 'house-' + hash.slice(0, 12)), hash, approved);
    return reference || readBundle(path.join(directory, 'house-' + hash), hash);
  }
  function resolve(spec) {
    const bundle = find(spec.hash);
    if (!bundle || !isDeepStrictEqual(bundle.spec, spec)) return null;
    const publicAsset = name => {
      const { url, sha256, bytes } = bundle.assets[name];
      return { url, sha256, byteLength: bytes.length };
    };
    return {
      schema: bundleSchema,
      model: publicAsset('baked.glb'),
      roof: publicAsset('roof.glb'),
      illumination: publicAsset('illumination.png')
    };
  }
  function catalogue(intent) {
    const { area, bed, bath, utility } = intent.brief;
    const known = references[area];
    if (!directory || !known || bath !== 2 || utility) return [];
    const bundle = find(known.hash);
    if (!bundle || bundle.spec.brief.area !== area || bundle.spec.brief.bed !== bed) return [];
    return [{ id: 'house-' + known.hash, source: 'procedural', plan: bundle.spec.p }];
  }
  return { catalogue, find, resolve };
}

module.exports = { createAssetStore, createManifest, files, manifestName, specName };
