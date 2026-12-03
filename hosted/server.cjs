'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

const release = path.join(__dirname, 'release');
const site = path.join(release, 'site');
const data = path.resolve(process.env.IRGE_DATA_DIR || path.join(__dirname, 'data'));
const port = Number(process.env.PORT ?? 18789);
const host = process.env.HOST ?? '127.0.0.1';
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Expected a valid PORT');
if (process.env.RAILWAY_ENVIRONMENT_ID && process.env.RAILWAY_VOLUME_MOUNT_PATH !== data) {
  throw Error('Attach the persistent Railway volume at ' + data + ' before starting the release');
}
fs.mkdirSync(data, { recursive: true });
fs.accessSync(data, fs.constants.W_OK);

const { createServer } = require('./release/backend/server.cjs');
const { createAssetStore } = require('./release/backend/house-assets.cjs');
const manifests = require('./release/graphics-manifests.json');
const variants = Object.fromEntries(['pbr', 'reference'].map(variant => [variant, path.join(release, 'assets', variant)]));
const approved = { default: new Map(), reference: new Map() };
const preferred = fs.mkdtempSync(path.join(os.tmpdir(), 'irge-release-assets-'));
const classic = createAssetStore(variants.reference);
const modern = createAssetStore(variants.pbr);
const database = path.join(data, 'offers.sqlite');

function register(root, name, bundle) {
  const files = Object.fromEntries(Object.entries(bundle.assets).map(([file, entry]) => {
    const full = path.join(root, name, file);
    const stat = fs.statSync(full);
    return [file, { full, size: stat.size, modified: stat.mtimeMs, changed: stat.ctimeMs, digest: entry.sha256 }];
  }));
  return {
    name, root, files,
    complete() {
      return Object.values(files).every(file => {
        const stat = fs.statSync(file.full, { throwIfNoEntry: false });
        return stat?.isFile() && stat.size === file.size && stat.mtimeMs === file.modified && stat.ctimeMs === file.changed;
      });
    }
  };
}

let upgraded = 0;
for (const { area, manifest } of manifests) {
  const hash = manifest.geometryHash;
  const reference = classic.find(hash);
  if (!reference) throw Error('Missing verified reference bundle for ' + area + ' m²');
  const blue = register(variants.reference, 'house-' + hash.slice(0, 12), reference);
  const pbr = modern.find(hash);
  const verified = pbr && Object.entries(manifest.files).every(([file, sum]) => pbr.assets[file]?.sha256 === sum);
  const chosen = verified ? register(variants.pbr, 'house-' + hash, pbr) : blue;
  upgraded += Number(Boolean(verified));
  approved.reference.set(hash, blue);
  approved.default.set(hash, chosen);
  fs.symlinkSync(path.join(chosen.root, chosen.name), path.join(preferred, chosen.name),
    process.platform === 'win32' ? 'junction' : 'dir');
}
const engines = {
  default: createServer(database, { houseAssetsDir: preferred }),
  reference: createServer(database, { houseAssetsDir: variants.reference })
};
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png',
  '.webp': 'image/webp', '.woff': 'font/woff', '.mp4': 'video/mp4', '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary' };

function staticFile(url) {
  const filename = path.resolve(site, '.' + (url === '/' ? '/index.html' : url));
  const relative = path.relative(site, filename);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !mime[path.extname(filename)]) return null;
  const info = fs.statSync(filename, { throwIfNoEntry: false });
  return info?.isFile() ? { full: filename, size: info.size } : null;
}

async function sendFile(req, res, file) {
  const headers = {
    'content-type': mime[path.extname(file.full)], 'x-content-type-options': 'nosniff',
    'cache-control': 'no-store', 'accept-ranges': 'bytes'
  };
  if (file.digest) {
    headers.etag = '"sha256-' + file.digest + '"';
    headers['cache-control'] = 'private, max-age=0, must-revalidate';
    const validators = String(req.headers['if-none-match'] ?? '').split(',').map(tag => tag.trim().replace(/^W\//, ''));
    if (validators.includes(headers.etag) || validators.includes('*')) {
      res.writeHead(304, headers).end();
      return;
    }
  }
  let start = 0, end = file.size - 1, code = 200;
  const range = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range && (!req.headers['if-range'] || req.headers['if-range'] === headers.etag)) {
    start = Number(range[1]);
    end = range[2] ? Math.min(end, Number(range[2])) : end;
    if (start > end) {
      res.writeHead(416, { 'content-range': 'bytes */' + file.size }).end();
      return;
    }
    code = 206;
    headers['content-range'] = 'bytes ' + start + '-' + end + '/' + file.size;
  }
  headers['content-length'] = code === 206 ? end - start + 1 : file.size;
  res.writeHead(code, headers);
  if (req.method === 'HEAD' || !file.size) res.end();
  else await pipeline(fs.createReadStream(file.full, { start, end }), res);
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    const variant = req.headers['x-irge-assets'] === 'reference' ? 'reference' : 'default';
    res.setHeader('x-irge-generation', 'offline');
    if (pathname === '/healthz' && ['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({
        status: 'ok', backend: '87304cc', references: approved.reference.size, pbr: upgraded, generation: 'offline'
      }));
      return;
    }
    if (pathname === '/api/plans/match' || pathname === '/api/houses/resolve') {
      res.setHeader('vary', 'X-IRGE-Assets');
      engines[pathname === '/api/plans/match' ? 'default' : variant].emit('request', req, res);
      return;
    }
    const asset = /^\/api\/house-assets\/([a-f0-9]{64})\/(baked\.glb|roof\.glb|illumination\.png)$/.exec(pathname);
    if (asset) {
      res.setHeader('vary', 'X-IRGE-Assets');
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405, { allow: 'GET, HEAD' }).end();
        return;
      }
      const bundle = approved[variant].get(asset[1]);
      if (!bundle?.complete()) {
        res.writeHead(404, { 'cache-control': 'no-store' }).end();
        return;
      }
      await sendFile(req, res, bundle.files[asset[2]]);
      return;
    }
    const file = ['GET', 'HEAD'].includes(req.method) && staticFile(decodeURIComponent(pathname));
    if (!file) res.writeHead(404, { 'cache-control': 'no-store' }).end();
    else await sendFile(req, res, file);
  } catch (error) {
    if (!res.headersSent && !res.destroyed) res.writeHead(error instanceof URIError ? 400 : 503).end();
    else res.destroy();
  }
});
server.on('close', () => {
  for (const engine of Object.values(engines)) engine.emit('close');
  for (const name of fs.readdirSync(preferred)) fs.unlinkSync(path.join(preferred, name));
  fs.rmdirSync(preferred);
});
process.once('SIGINT', () => server.close());
process.once('SIGTERM', () => server.close());
server.listen(port, host, () => console.log('IRGE hosted RC · ' + host + ':' + server.address().port +
  ' · ' + upgraded + ' PBR bundles · generation offline · SQLite ' + database));
