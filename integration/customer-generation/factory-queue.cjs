'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { isDeepStrictEqual } = require('node:util');

const leaseMs = 30_000;
const maxAttempts = 3;
const publicId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function openQueue(directory, now = Date.now) {
  fs.mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'factory.sqlite'));
  db.exec(`PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, area REAL NOT NULL, bedrooms INTEGER NOT NULL, bathrooms INTEGER NOT NULL,
      width REAL NOT NULL, depth REAL NOT NULL, state TEXT NOT NULL CHECK(state IN ('queued','running','built','failed')),
      spec TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, lease_until INTEGER, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL, output TEXT, error TEXT
    );
    CREATE TABLE IF NOT EXISTS customer_renders (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), public_id TEXT NOT NULL UNIQUE,
      stage TEXT NOT NULL, worker TEXT
    );
    CREATE TABLE IF NOT EXISTS customer_render_workers (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS customer_render_timings (id TEXT PRIMARY KEY, elapsed_ms INTEGER NOT NULL, completed_at INTEGER NOT NULL);`);

  const fields = 'j.*,r.public_id,r.stage,r.worker';
  const joined = 'jobs j JOIN customer_renders r ON r.job_id=j.id';
  const byId = db.prepare(`SELECT ${fields} FROM ${joined} WHERE j.id=?`);
  const byPublicId = db.prepare(`SELECT ${fields} FROM ${joined} WHERE r.public_id=?`);
  const claimable = db.prepare(`SELECT ${fields} FROM ${joined}
    WHERE j.state='queued' AND j.attempts<? ORDER BY j.created_at,j.id LIMIT 1`);
  const online = db.prepare('SELECT 1 FROM customer_render_workers WHERE expires_at>? LIMIT 1');
  const setStage = db.prepare('UPDATE customer_renders SET stage=?,worker=? WHERE job_id=?');

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = action();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function recoverExpired(time) {
    const expired = db.prepare(`SELECT j.id,j.attempts FROM ${joined}
      WHERE j.state='running' AND j.lease_until<=?`).all(time);
    for (const job of expired) {
      const state = job.attempts < maxAttempts ? 'queued' : 'failed';
      db.prepare('UPDATE jobs SET state=?,lease_until=NULL,updated_at=?,error=? WHERE id=?')
        .run(state, time, 'worker_interrupted', job.id);
      setStage.run(state, null, job.id);
    }
  }

  function selection(spec, enqueue = true) {
    return transaction(() => {
      const time = now();
      recoverExpired(time);
      const id = 'house-' + spec.hash;
      const hasWorker = Boolean(online.get(time));
      let job = byId.get(id);
      if (job && !isDeepStrictEqual(JSON.parse(job.spec), spec)) throw Error('Geometry has a conflicting HouseSpec');
      if (!job && hasWorker && enqueue) {
        const { area, bed, bath } = spec.brief;
        const existing = db.prepare('SELECT spec,state FROM jobs WHERE id=?').get(id);
        if (existing && !isDeepStrictEqual(JSON.parse(existing.spec), spec)) {
          throw Error('Factory geometry has a conflicting HouseSpec');
        }
        if (existing?.state === 'running') throw Error('Geometry is being rendered by the legacy Factory runner');
        db.prepare(`INSERT INTO jobs(id,area,bedrooms,bathrooms,width,depth,state,spec,created_at,updated_at)
          VALUES(?,?,?,?,?,?,'queued',?,?,?) ON CONFLICT(id) DO UPDATE SET state='queued',attempts=0,
          lease_until=NULL,updated_at=excluded.updated_at,output=NULL,error=NULL`)
          .run(id, area, bed, bath, spec.p.width, spec.p.depth, JSON.stringify(spec), time, time);
        db.prepare("INSERT INTO customer_renders(job_id,public_id,stage) VALUES(?,?,'queued')")
          .run(id, randomUUID());
        job = byId.get(id);
      }
      return { job, online: hasWorker };
    });
  }

  function status(id) {
    if (!publicId.test(id)) return null;
    const time = now();
    const job = byPublicId.get(id);
    if (!job) return null;
    if (job.state !== 'running' || job.lease_until > time) {
      return { job, online: Boolean(online.get(time)) };
    }
    return transaction(() => {
      const current = now();
      recoverExpired(current);
      return { job: byPublicId.get(id), online: Boolean(online.get(current)) };
    });
  }

  function retry(id) {
    if (!publicId.test(id)) return null;
    return transaction(() => {
      const time = now();
      recoverExpired(time);
      const job = byPublicId.get(id);
      if (!job) return null;
      const hasWorker = Boolean(online.get(time));
      if (job.state !== 'failed') return { job, online: hasWorker };
      if (!hasWorker || (job.attempts >= maxAttempts && job.error !== 'asset_unverified')) {
        return { job, online: hasWorker, conflict: hasWorker ? 'Retry limit reached' : 'Worker is offline' };
      }
      db.prepare("UPDATE jobs SET state='queued',attempts=?,updated_at=?,error=NULL WHERE id=?")
        .run(job.error === 'asset_unverified' ? 0 : job.attempts, time, job.id);
      setStage.run('queued', null, job.id);
      return { job: byId.get(job.id), online: hasWorker };
    });
  }

  function invalidate(job) {
    return transaction(() => {
      const ready = byId.get(job.id);
      if (ready?.state !== 'built' || ready.output !== job.output) return;
      db.prepare("UPDATE jobs SET state='failed',updated_at=?,error='asset_unverified' WHERE id=?")
        .run(now(), job.id);
      setStage.run('failed', null, job.id);
    });
  }

  function heartbeat(worker, jobId) {
    const time = now();
    return transaction(() => {
      db.prepare(`INSERT INTO customer_render_workers(id,expires_at) VALUES(?,?)
        ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at`).run(worker, time + leaseMs);
      db.prepare('DELETE FROM customer_render_workers WHERE expires_at<=?').run(time);
      if (!jobId) return true;
      return Boolean(db.prepare(`UPDATE jobs SET lease_until=? WHERE id=? AND state='running' AND lease_until>?
        AND EXISTS(SELECT 1 FROM customer_renders WHERE job_id=? AND worker=?)`)
        .run(time + leaseMs, jobId, time, jobId, worker).changes);
    });
  }

  function claim(worker) {
    return transaction(() => {
      const time = now();
      recoverExpired(time);
      const job = claimable.get(maxAttempts);
      if (!job) return null;
      db.prepare("UPDATE jobs SET state='running',attempts=attempts+1,lease_until=?,updated_at=? WHERE id=?")
        .run(time + leaseMs, time, job.id);
      setStage.run('starting', worker, job.id);
      return byId.get(job.id);
    });
  }

  function stage(id, worker, value) {
    db.prepare(`UPDATE customer_renders SET stage=? WHERE job_id=? AND worker=?
      AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND state='running' AND lease_until>?)`)
      .run(value, id, worker, id, now());
  }

  function finish(id, worker, output, error) {
    return transaction(() => {
      const time = now();
      const previous = output && byId.get(id);
      const updated = db.prepare(`UPDATE jobs SET state=?,output=?,error=?,lease_until=NULL,updated_at=?
        WHERE id=? AND state='running' AND lease_until>?
        AND EXISTS(SELECT 1 FROM customer_renders WHERE job_id=? AND worker=?)`)
        .run(output ? 'built' : 'failed', output ? JSON.stringify(output) : null, error, time, id, time, id, worker);
      if (updated.changes) {
        setStage.run(output ? 'ready' : 'failed', null, id);
        if (previous) db.prepare(`INSERT INTO customer_render_timings VALUES(?,?,?)
          ON CONFLICT(id) DO UPDATE SET elapsed_ms=excluded.elapsed_ms, completed_at=excluded.completed_at`)
          .run(id, Math.max(0, time - previous.updated_at), time);
      }
      return Boolean(updated.changes);
    });
  }

  function estimate(ids, initial) {
    const durations = db.prepare('SELECT elapsed_ms FROM customer_render_timings ORDER BY completed_at DESC LIMIT 30').all()
      .map(row => row.elapsed_ms).filter(ms => ms >= 10_000 && ms <= 3_600_000);
    const samples = durations.length >= 3 ? durations.sort((a,b) => a-b) : initial;
    const typical = samples[Math.floor(samples.length / 2)];
    const slow = samples[Math.floor((samples.length - 1) * .9 + .5)];
    const waiting = db.prepare(`SELECT public_id, state, updated_at FROM ${joined}
      WHERE state IN ('running','queued') ORDER BY state='queued',created_at,j.id`).all();
    const last = waiting.findLastIndex(job => ids.includes(job.public_id));
    if (last < 0) return { typicalMs: 0, slowMs: 0, samples: samples.length, measured: durations.length >= 3 };
    const at = now();
    const total = ms => waiting.slice(0,last + 1).reduce((sum,job) => sum + (job.state === 'running'
      ? Math.max(5000, ms - (at - job.updated_at)) : ms), 0);
    return { typicalMs: total(typical), slowMs: total(slow), samples: samples.length, measured: durations.length >= 3 };
  }

  return {
    selection, status, retry, invalidate, heartbeat, claim, stage, finish, estimate,
    isOnline: () => Boolean(online.get(now())),
    job: hash => byId.get('house-' + hash),
    offline: worker => db.prepare('DELETE FROM customer_render_workers WHERE id=?').run(worker),
    close: () => db.close()
  };
}

module.exports = { openQueue, leaseMs, maxAttempts, publicId };
