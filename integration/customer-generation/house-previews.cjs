'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const schema = 'irge.house-preview/1';
const roles = ['exterior', 'interior'];
const assets = ['baked.glb', 'roof.glb', 'illumination.png'];
const hash = /^[a-f0-9]{64}$/;
const imageRoute = /^\/api\/house-previews\/([a-f0-9]{64})\/([a-f0-9]{64})\/([a-f0-9]{64})\.webp$/;
const maxBytes = 512 * 1024;
const maxCachedPairs = 32;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function fileInfo(filename, limit) {
  const stat = fs.lstatSync(filename, { bigint: true });
  if (!stat.isFile() || stat.size < 1n || stat.size > BigInt(limit)) throw Error('Invalid preview file');
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

function bundleVersion(geometryHash, digests) {
  if (!hash.test(geometryHash) || digests.length !== assets.length || !digests.every(digest => hash.test(digest))) return null;
  return sha256(JSON.stringify(['irge.pbr-bundle/1', geometryHash, ...digests]));
}

function readSmallFile(filename, limit) {
  const info = fs.lstatSync(filename);
  if (!info.isFile() || info.size < 1 || info.size > limit) throw Error('Invalid preview file');
  const bytes = fs.readFileSync(filename);
  if (bytes.length !== info.size) throw Error('Preview changed during verification');
  return bytes;
}

function webpSize(bytes) {
  if (bytes.length < 24 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.readUInt32LE(4) + 8 !== bytes.length || bytes.toString('ascii', 8, 12) !== 'WEBP') return null;
  let canvas;
  let image;
  let offset = 12;
  for (; offset + 8 <= bytes.length;) {
    const type = bytes.toString('ascii', offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const content = offset + 8;
    offset = content + length + (length % 2);
    if (offset > bytes.length || type === 'ANIM' || type === 'ANMF') return null;
    if (type === 'VP8X') {
      if (canvas || length !== 10 || (bytes[content] & 2)) return null;
      canvas = [bytes.readUIntLE(content + 4, 3) + 1, bytes.readUIntLE(content + 7, 3) + 1];
    } else if (type === 'VP8 ' || type === 'VP8L') {
      if (image) return null;
      if (type === 'VP8 ') {
        if (length < 10 || (bytes[content] & 1) || !bytes.subarray(content + 3, content + 6).equals(Buffer.from([0x9d, 1, 0x2a]))) return null;
        image = [bytes.readUInt16LE(content + 6) & 0x3fff, bytes.readUInt16LE(content + 8) & 0x3fff];
      } else {
        if (length < 5 || bytes[content] !== 0x2f) return null;
        const size = bytes.readUInt32LE(content + 1);
        image = [(size & 0x3fff) + 1, ((size >>> 14) & 0x3fff) + 1];
      }
    }
  }
  if (offset !== bytes.length || !image || (canvas && (image[0] !== canvas[0] || image[1] !== canvas[1]))) return null;
  return image;
}

function createPreviews(directory, pbrFiles, now = Date.now) {
  const root = directory && path.resolve(directory);
  const verifiedPairs = new Map();

  function current(geometryHash) {
    if (!root || !hash.test(geometryHash)) return null;
    const bundle = pbrFiles(geometryHash);
    if (!bundle) return null;
    const version = bundleVersion(geometryHash, assets.map(name => bundle.files[name]?.digest));
    return version ? { version, generated: bundle.generated } : null;
  }

  function version(geometryHash, selection) {
    const active = current(geometryHash);
    if (!active) return null;
    if (selection && active.version !== bundleVersion(geometryHash, ['model', 'roof', 'illumination'].map(role => selection[role]?.sha256))) return null;
    return active.version;
  }

  function marker(filename) {
    try { return JSON.parse(readSmallFile(filename, 4096)); }
    catch { return null; }
  }

  function live(value) {
    const time = now();
    return Number.isSafeInteger(value?.expiresAt) && value.expiresAt > time && value.expiresAt - time <= 30_000;
  }

  function describe(geometryHash, awaitingModel = false) {
    if (!root || !hash.test(geometryHash)) return undefined;
    return inspect(geometryHash, awaitingModel).summary;
  }

  function inspect(geometryHash, awaitingModel) {
    const active = current(geometryHash);
    const assetVersion = active?.version ?? null;
    const identity = { schema, geometryHash, assetVersion };
    if (assetVersion) {
      const house = path.join(root, geometryHash);
      const houseInfo = fs.lstatSync(house, { throwIfNoEntry: false });
      if (houseInfo && !houseInfo.isDirectory()) return { summary: { ...identity, status: 'unavailable' } };
      const pair = path.join(house, assetVersion);
      const pairInfo = fs.lstatSync(pair, { throwIfNoEntry: false });
      const manifestFile = path.join(pair, 'house-preview.json');
      const signatures = () => [fileInfo(manifestFile, 8192),
        ...roles.map(role => fileInfo(path.join(pair, `poster-${role}.webp`), maxBytes))].join('|');
      try {
        if (!pairInfo?.isDirectory()) throw Error('Missing preview directory');
        const stamp = signatures();
        const cached = verifiedPairs.get(pair);
        verifiedPairs.delete(pair);
        if (cached?.stamp === stamp) {
          verifiedPairs.set(pair, cached);
          return cached.result;
        }
        const manifest = JSON.parse(readSmallFile(manifestFile, 8192));
        if (manifest.schema !== schema || manifest.status !== 'ready' || manifest.geometryHash !== geometryHash ||
            manifest.assetVersion !== assetVersion || Object.keys(manifest.images).length !== roles.length) throw Error('Invalid preview manifest');
        const images = {};
        const files = {};
        for (const role of roles) {
          const { file, sha256: digest, byteLength, width, height, mimeType } = manifest.images[role];
          if (file !== `poster-${role}.webp` || !hash.test(digest) || mimeType !== 'image/webp' ||
              !Number.isInteger(width) || width < 1 || width > 1600 || !Number.isInteger(height) || height < 1 || height > 1600) {
            throw Error('Invalid preview descriptor');
          }
          const bytes = readSmallFile(path.join(pair, file), maxBytes);
          const size = webpSize(bytes);
          if (bytes.length !== byteLength || size?.[0] !== width || size?.[1] !== height || sha256(bytes) !== digest || files[digest]) {
            throw Error('Preview integrity check failed');
          }
          files[digest] = bytes;
          images[role] = { url: `/api/house-previews/${geometryHash}/${assetVersion}/${digest}.webp`,
            sha256: digest, byteLength, width, height, mimeType };
        }
        if (signatures() !== stamp) throw Error('Preview changed during verification');
        const result = { summary: { ...identity, status: 'ready', images }, files };
        verifiedPairs.set(pair, { stamp, result });
        if (verifiedPairs.size > maxCachedPairs) verifiedPairs.delete(verifiedPairs.keys().next().value);
        return result;
      } catch {
        verifiedPairs.delete(pair);
        if (pairInfo) return { summary: { ...identity, status: 'unavailable' } };
        const exact = value => value?.geometryHash === geometryHash && value.assetVersion === assetVersion;
        const failed = marker(path.join(house, assetVersion + '.failed.json'));
        const pending = marker(path.join(house, assetVersion + '.pending.json'));
        if (!exact(failed) && ((exact(pending) && live(pending)) ||
            (active.generated && live(marker(path.join(root, 'capture-worker.json')))))) {
          return { summary: { ...identity, status: 'pending' } };
        }
      }
    }
    return { summary: { ...identity, status: awaitingModel && !assetVersion ? 'pending' : 'unavailable' } };
  }

  function http(req, res, pathname) {
    const route = root && imageRoute.exec(pathname);
    if (!route) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' }).end();
      return true;
    }
    const [, geometryHash, assetVersion, digest] = route;
    const active = inspect(geometryHash);
    const bytes = active.summary.assetVersion === assetVersion && active.files?.[digest];
    if (!bytes) {
      res.writeHead(404, { 'cache-control': 'no-store' }).end();
      return true;
    }
    const etag = '"sha256-' + digest + '"';
    const headers = { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=0, must-revalidate', etag };
    const validators = String(req.headers['if-none-match'] ?? '').split(',').map(item => item.trim().replace(/^W\//, ''));
    if (validators.includes(etag) || validators.includes('*')) res.writeHead(304, headers).end();
    else res.writeHead(200, { ...headers, 'content-length': bytes.length }).end(req.method === 'HEAD' ? undefined : bytes);
    return true;
  }

  return { describe, version, http };
}

module.exports = { createPreviews, bundleVersion };
