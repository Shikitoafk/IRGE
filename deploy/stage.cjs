'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { prepare, siteFiles } = require('./prepare-frontend.cjs');

const frozen = '87304ccfe31e599b21ed7fe450e45cae627de535';
const [backendDirectory, dataDirectory, portArgument = '18787'] = process.argv.slice(2);
const port = Number(portArgument);
if (!backendDirectory || !dataDirectory || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Usage: node deploy/stage.cjs <frozen backend checkout> <staging data directory> [port]');
}

const backendRoot = path.resolve(backendDirectory);
const source = execFileSync('git', ['-C', backendRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (source !== frozen) throw new Error('Expected frozen Backend & AI commit ' + frozen);
execFileSync('git', ['-C', backendRoot, 'diff', '--quiet', frozen, '--']);

const dataRoot = path.resolve(dataDirectory);
const assetRoot = path.join(dataRoot, 'assets');
if (!fs.statSync(assetRoot, { throwIfNoEntry: false })?.isDirectory()) {
  throw new Error('Copy the unpacked factory examples directory to ' + assetRoot);
}
const siteRoot = prepare(path.join(dataRoot, 'site'));
const database = path.join(dataRoot, 'offers.sqlite');
const { createServer } = require(path.join(backendRoot, 'server.cjs'));
const { createAssetStore } = require(path.join(backendRoot, 'house-assets.cjs'));
const references = require(path.join(backendRoot, 'house-asset-references.json'));
const assetStore = createAssetStore(assetRoot);
const available = Object.values(references).filter(({ hash }) => assetStore.find(hash)).length;
console.log('Verified ' + available + '/' + Object.keys(references).length + ' pre-generated asset bundles');
const backend = createServer(database, { houseAssetsDir: assetRoot });
const publicFiles = new Set(siteFiles);
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff': 'font/woff', '.bin': 'application/octet-stream'
};

const stage = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    res.writeHead(400).end();
    return;
  }

  res.setHeader('x-irge-staging-generation', 'prebuilt-only');
  if (pathname === '/api/plans/match' || pathname === '/api/houses/resolve' ||
      pathname.startsWith('/api/house-assets/')) {
    backend.emit('request', req, res);
    return;
  }

  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!publicFiles.has(file) || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  const filename = path.join(siteRoot, file);
  try {
    const { size } = await fs.promises.stat(filename);
    res.writeHead(200, {
      'content-type': mime[path.extname(file)],
      'content-length': size,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    if (req.method === 'HEAD') res.end();
    else await pipeline(fs.createReadStream(filename), res);
  } catch (error) {
    if (!res.headersSent && !res.destroyed) res.writeHead(error.code === 'ENOENT' ? 404 : 503).end();
    else res.destroy();
  }
});

stage.on('close', () => backend.emit('close'));
process.once('SIGINT', () => stage.close());
process.once('SIGTERM', () => stage.close());
stage.listen(port, '127.0.0.1', () => {
  console.log('IRGE staging at http://127.0.0.1:' + port + ' · SQLite at ' + database);
});
