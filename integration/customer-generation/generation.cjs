'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { openQueue, maxAttempts, publicId } = require('./factory-queue.cjs');
const { createAssetStore, manifestName } = require('./house-assets.cjs');
const { fromPlan } = require('./house-spec.cjs');

const rendererVersion = 'customer-pbr-v1';
const offline = { status: 'generation_unavailable', reason: 'worker_offline' };

function sameFile(file) {
  const current = fs.statSync(file.full, { throwIfNoEntry: false });
  return current?.isFile() && current.size === file.size && current.mtimeMs === file.modified && current.ctimeMs === file.changed;
}

function descriptor(file, url) {
  return { url, sha256: file.digest, byteLength: file.size };
}

function createGeneration(directory, previews, canEnqueue = () => true) {
  const queue = directory ? openQueue(directory) : null;
  const validated = new Map();

  function find(hash) {
    const job = queue?.job(hash);
    if (job?.state !== 'built') return null;
    const cached = validated.get(hash);
    if (cached?.output === job.output && Object.values(cached.files).every(sameFile)) return cached;
    validated.delete(hash);
    try {
      const output = JSON.parse(job.output);
      if (!publicId.test(output.artifactId) || output.renderer !== rendererVersion) return null;
      const root = path.join(directory, 'bundles', output.artifactId);
      const name = 'house-' + hash;
      const bundle = createAssetStore(root).find(hash);
      if (!bundle || !isDeepStrictEqual(bundle.spec, JSON.parse(job.spec))) return null;
      const manifest = JSON.parse(fs.readFileSync(path.join(root, name, manifestName), 'utf8'));
      if (manifest.renderer !== rendererVersion || manifest.profile !== 'pbr') return null;
      const files = Object.fromEntries(Object.entries(bundle.assets).map(([filename, asset]) => {
        const full = path.join(root, name, filename);
        const stat = fs.statSync(full);
        if (stat.size !== asset.bytes.length) throw Error('Asset changed during verification');
        return [filename, { full, size: stat.size, modified: stat.mtimeMs, changed: stat.ctimeMs, digest: asset.sha256 }];
      }));
      const approved = { spec: bundle.spec, files, output: job.output };
      validated.set(hash, approved);
      return approved;
    } catch {
      return null;
    }
  }

  function asset(spec) {
    const bundle = find(spec.hash);
    if (!bundle || !isDeepStrictEqual(bundle.spec, spec)) return null;
    const url = '/api/house-assets/' + spec.hash + '/';
    return {
      schema: 'irge.house-assets/1',
      model: descriptor(bundle.files['baked.glb'], url + 'baked.glb'),
      roof: descriptor(bundle.files['roof.glb'], url + 'roof.glb'),
      illumination: descriptor(bundle.files['illumination.png'], url + 'illumination.png')
    };
  }

  function jobView({ job, online }, approvedPreview) {
    const status = job.state === 'built' ? 'ready' : job.state;
    const geometryHash = job.id.slice('house-'.length);
    const preview = approvedPreview || previews.describe(geometryHash, online && (status === 'queued' || status === 'running'));
    return {
      id: job.public_id,
      geometryHash,
      status,
      stage: job.stage,
      attempt: job.attempts,
      workerOnline: online,
      canRetry: status === 'failed' && online && (job.attempts < maxAttempts || job.error === 'asset_unverified'),
      pollAfterMs: 2000,
      ...(preview && { preview, assetVersion: preview.assetVersion }),
      ...(status === 'failed' && { error: job.error })
    };
  }

  function resolve(spec) {
    if (!queue) return offline;
    const enqueue = canEnqueue();
    let record = queue.selection(spec, enqueue);
    if (!record.job) return offline;
    if (record.job.state === 'built') {
      const ready = asset(spec);
      if (ready) {
        const binding = previewBinding(spec.hash, ready);
        return { status: 'asset', asset: ready, assetProfile: 'pbr', ...binding,
          ...(binding.preview && { job: jobView(record, binding.preview) }) };
      }
      queue.invalidate(record.job);
      record = enqueue ? queue.retry(record.job.public_id) : queue.status(record.job.public_id);
    }
    const job = jobView(record);
    if (!job.workerOnline && job.status !== 'failed') return { ...offline, job };
    return { status: 'generation_' + job.status, job };
  }

  function previewBinding(geometryHash, asset) {
    const assetVersion = previews.version(geometryHash, asset);
    return assetVersion ? { assetVersion, preview: previews.describe(geometryHash) } : {};
  }

  function http(req, res, id, retry) {
    const respond = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    const method = retry ? 'POST' : 'GET';
    if (req.method !== method) {
      res.setHeader('allow', method);
      respond(405, { error: method + ' only' });
      return;
    }
    if (retry) req.resume();
    let result = queue?.status(id);
    if (!result) {
      respond(404, { error: 'Job not found' });
      return;
    }
    if (result.job.state === 'built' && !find(result.job.id.slice('house-'.length))) {
      queue.invalidate(result.job);
      result = queue.status(id);
    }
    if (retry && !canEnqueue()) {
      respond(409, { error: 'Generation workers are unavailable', job: { ...jobView(result), canRetry: false } });
      return;
    }
    if (retry) result = queue.retry(id);
    const job = jobView(result);
    if (result.conflict) respond(409, { error: result.conflict, job });
    else respond(200, { job });
  }

  function prepareOffer(offer, approvedAssets) {
    return offer.rows.map(row => {
      const planId = row.id;
      let spec;
      try { spec = fromPlan(row.plan); }
      catch { return { planId, status: 'generation_unsupported', reason: 'invalid_house_spec' }; }
      const geometryHash = spec.hash;
      if (approvedAssets.resolve(spec)) return { planId, geometryHash, status: 'asset' };
      try {
        const { status, job, reason, assetProfile, preview } = resolve(spec);
        return { planId, geometryHash, status, ...(job && { job }), ...(reason && { reason }),
          ...(assetProfile && { assetProfile }), ...(preview && { preview }) };
      } catch (error) {
        console.error('Prepare offer:', error.message);
        return { planId, geometryHash, status: 'generation_unavailable', reason: 'factory_temporarily_unavailable' };
      }
    }).map(row => {
      const preview = row.preview || row.job?.preview || previews.describe(row.geometryHash);
      return preview ? { ...row, preview, assetVersion: preview.assetVersion } : row;
    });
  }

  return { resolve, previewBinding, prepareOffer, http, files: hash => find(hash)?.files, file: (hash, file) => find(hash)?.files[file],
    estimate: (ids, initial) => queue?.estimate(ids, initial),
    availability: () => queue?.isOnline() ? 'online' : 'offline', close: () => queue?.close() };
}

module.exports = { createGeneration, rendererVersion };
