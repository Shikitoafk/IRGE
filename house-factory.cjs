'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { isDeepStrictEqual } = require('node:util');
const house = require('./house-spec.cjs');
const { createAssetStore, createManifest, files, manifestName, specName } = require('./house-assets.cjs');

function withQueue(factoryDir, workDir, operation) {
  const filename = path.join(workDir, 'factory.sqlite');
  if (!fs.existsSync(filename)) {
    // The existing factory owns its schema and initializes the queue.
    execFileSync(process.execPath, [path.join(factoryDir, 'factory.cjs'), 'list'], {
      cwd: factoryDir, env: { ...process.env, IRGE_FACTORY_DIR: workDir }
    });
  }
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
    const result = operation(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}

function findJob(db, id) {
  return db.prepare('SELECT spec,state,output,updated_at FROM jobs WHERE id=?').get(id);
}

function completedBundle(dir, job, spec) {
  if (job.state !== 'built') return false;
  try {
    if (!isDeepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, specName), 'utf8')), spec)) return false;
    const { assetFiles } = JSON.parse(job.output);
    return Object.keys(files).every(name => assetFiles.some(file => file.name === name &&
      file.size >= 256 && file.size === fs.statSync(path.join(dir, name)).size));
  } catch {
    return false;
  }
}

function enqueue(db, workDir, spec) {
  const id = 'house-' + spec.hash;
  const ready = createAssetStore(process.env.IRGE_HOUSE_ASSETS_DIR || workDir).resolve(spec);
  if (ready) return { id, state: 'asset' };
  const job = findJob(db, id);
  const now = Date.now();
  if (!job) {
    db.prepare(`INSERT INTO jobs(id,area,bedrooms,bathrooms,width,depth,state,spec,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'queued',?,?,?)`).run(id, spec.brief.area, spec.brief.bed, spec.brief.bath,
      spec.p.width, spec.p.depth, JSON.stringify(spec), now, now);
    return { id, state: 'queued' };
  }
  if (!isDeepStrictEqual(JSON.parse(job.spec), spec)) throw new Error('Factory geometry hash conflict');
  const dir = path.join(workDir, id);
  const manifest = path.join(dir, manifestName);
  const brokenBuild = job.state === 'built' && (!completedBundle(dir, job, spec) ||
    fs.existsSync(manifest) && !createAssetStore(workDir).resolve(spec));
  if (job.state === 'failed' || brokenBuild) {
    db.prepare("UPDATE jobs SET state='queued',attempts=0,lease_until=NULL,updated_at=?,output=NULL,error=NULL WHERE id=?")
      .run(now, id);
    if (fs.existsSync(manifest)) fs.renameSync(manifest, manifest + '.invalid');
    return { id, state: 'queued' };
  }
  return { id, state: job.state };
}

function register(db, workDir, hash) {
  const id = 'house-' + hash;
  const dir = path.join(workDir, id);
  const job = findJob(db, id);
  if (!job || job.state !== 'built') throw new Error('Factory job is not built');
  const spec = house.validate(JSON.parse(job.spec));
  if (spec.hash !== hash || !completedBundle(dir, job, spec)) throw new Error('Incomplete factory output');
  const filename = path.join(dir, manifestName);
  const manifest = { ...createManifest(dir, spec), factoryBuiltAt: job.updated_at };
  if (fs.existsSync(filename)) {
    const previous = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (previous.factoryBuiltAt === job.updated_at) {
      if (!isDeepStrictEqual(previous, manifest)) throw new Error('Factory output changed since registration; enqueue it again');
      return previous;
    }
  }
  const temp = path.join(dir, manifestName + '.' + randomUUID());
  fs.writeFileSync(temp, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  fs.renameSync(temp, filename);
  return manifest;
}

function run(command, arg) {
  if (!process.env.IRGE_FACTORY_ROOT || !process.env.IRGE_FACTORY_DIR) {
    throw new Error('Set IRGE_FACTORY_ROOT to the unpacked factory and IRGE_FACTORY_DIR to its output directory');
  }
  const factoryDir = path.resolve(process.env.IRGE_FACTORY_ROOT);
  const workDir = path.resolve(process.env.IRGE_FACTORY_DIR);
  if (command === 'enqueue-spec' && arg) {
    const input = JSON.parse(fs.readFileSync(arg, 'utf8'));
    const spec = house.validate(input.houseSpec ?? input);
    if (!house.factoryProfile(spec)) throw new Error('Layout unsupported by the existing Blender exporter');
    return withQueue(factoryDir, workDir, db => enqueue(db, workDir, spec));
  }
  if (command === 'register' && house.hashPattern.test(arg)) {
    return withQueue(factoryDir, workDir, db => register(db, workDir, arg));
  }
  throw new Error('Use enqueue-spec <JSON file> or register <64-character geometry hash>');
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(run(...process.argv.slice(2)), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
