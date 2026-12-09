'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { sha } = require('./runtime.cjs');

const secret = () => randomBytes(32).toString('base64url');
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const stages = ['starting','modeling','furnishing','baking','exporting','verifying','capturing','uploading'];
const maxAttempts = 3;
const day = 86400000;
const workerTTL = 30000;
const leaseTTL = 45000;

function reject(status,code) {
  throw Object.assign(new Error(code),{status});
}

function openStore(directory,now=Date.now) {
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const db = new DatabaseSync(path.join(directory,'pilot.sqlite'));
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY, quota INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS invites(digest TEXT PRIMARY KEY, customer TEXT NOT NULL REFERENCES customers(id),
      expires INTEGER NOT NULL, used INTEGER);
    CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, customer TEXT NOT NULL REFERENCES customers(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS workers(id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY, customer TEXT NOT NULL REFERENCES customers(id),
      request_id TEXT NOT NULL, request TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(customer,request_id));
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, customer TEXT NOT NULL REFERENCES customers(id), geometry TEXT NOT NULL,
      spec TEXT NOT NULL, state TEXT NOT NULL, stage TEXT NOT NULL, created INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, worker TEXT, lease TEXT, expires INTEGER, error TEXT,
      bundle TEXT, finished_lease TEXT, changed INTEGER NOT NULL, UNIQUE(customer,geometry));
    CREATE TABLE IF NOT EXISTS variants(offer TEXT NOT NULL REFERENCES offers(id), position INTEGER NOT NULL,
      job TEXT NOT NULL REFERENCES jobs(id), plan TEXT NOT NULL, PRIMARY KEY(offer,position), UNIQUE(offer,job));
    CREATE TABLE IF NOT EXISTS offer_selections(offer TEXT PRIMARY KEY, job TEXT NOT NULL, version TEXT NOT NULL,
      FOREIGN KEY(offer,job) REFERENCES variants(offer,job));
    CREATE INDEX IF NOT EXISTS job_queue ON jobs(state,created,id);
    CREATE INDEX IF NOT EXISTS worker_active ON jobs(worker,state);
    CREATE INDEX IF NOT EXISTS variants_job ON variants(job);
    CREATE INDEX IF NOT EXISTS sessions_customer ON sessions(customer);`);
  const sql = q => db.prepare(q);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const jobById = sql('SELECT * FROM jobs WHERE id=?');
  const offerByOwner = sql('SELECT * FROM offers WHERE customer=? AND id=?');
  const variants = sql('SELECT jobs.*, variants.plan FROM variants JOIN jobs ON jobs.id=variants.job WHERE offer=? ORDER BY position');
  function recover() {
    sql(`UPDATE jobs SET state=CASE WHEN attempts<? THEN 'queued' ELSE 'failed' END,
      stage=CASE WHEN attempts<? THEN 'queued' ELSE 'failed' END,
      worker=NULL,lease=NULL,expires=NULL,error='worker_interrupted',changed=? WHERE state='running' AND expires<=?`)
      .run(maxAttempts,maxAttempts,now(),now());
  }
  function available() {
    return Boolean(sql('SELECT 1 FROM workers WHERE seen>? LIMIT 1').get(now()-workerTTL));
  }
  function addInvite(quota,existingCustomer) {
    if (!existingCustomer && (!Number.isSafeInteger(quota) || quota<1 || quota>20)) reject(422,'invalid_quota');
    return transaction(() => {
      const customer = existingCustomer ?? randomUUID(), code = secret(), expires = now()+day;
      if (existingCustomer) {
        if (!sql('SELECT 1 FROM customers WHERE id=?').get(customer)) reject(404,'customer_not_found');
        sql('DELETE FROM invites WHERE customer=? AND used IS NULL').run(customer);
      } else sql('INSERT INTO customers VALUES(?,?)').run(customer,quota);
      sql('INSERT INTO invites VALUES(?,?,?,NULL)').run(sha(code),customer,expires);
      return {customer,code,expires};
    });
  }
  function redeem(code) {
    if (!tokenPattern.test(code ?? '')) reject(401,'invalid_invite');
    return transaction(() => {
      const invite = sql('SELECT * FROM invites WHERE digest=? AND used IS NULL AND expires>?').get(sha(code),now());
      if (!invite) reject(401,'invalid_invite');
      const token = secret();
      sql('UPDATE invites SET used=? WHERE digest=?').run(now(),invite.digest);
      sql('INSERT INTO sessions VALUES(?,?,?)').run(sha(token),invite.customer,now()+7*day);
      return token;
    });
  }
  function session(token) {
    return tokenPattern.test(token ?? '') && sql('SELECT customer FROM sessions WHERE digest=? AND expires>?').get(sha(token),now())?.customer;
  }
  function endSession(token) {
    if (tokenPattern.test(token ?? '')) sql('DELETE FROM sessions WHERE digest=?').run(sha(token));
  }
  function addWorker() {
    const id = randomUUID(), token = secret();
    sql('INSERT INTO workers(id,digest) VALUES(?,?)').run(id,sha(token));
    return {id,token};
  }
  function worker(token) {
    return tokenPattern.test(token ?? '') && sql('SELECT id FROM workers WHERE digest=?').get(sha(token))?.id;
  }
  function heartbeat(id) {
    sql('UPDATE workers SET seen=? WHERE id=?').run(now(),id);
  }
  function ownership(customer,offer) {
    const row = offerByOwner.get(customer,offer);
    if (!row) reject(404,'offer_not_found');
    return row;
  }
  function createOffer(customer, request, planner) {
    const compact = JSON.stringify({brief:request.brief,options:request.options});
    return transaction(() => {
      const existing = sql('SELECT id,request FROM offers WHERE customer=? AND request_id=?').get(customer,request.requestId);
      if (existing) {
        if (existing.request !== compact) reject(409,'request_id_conflict');
        return {id:existing.id,reused:true};
      }
      recover();
      const count = sql('SELECT count(*) AS count FROM offers WHERE customer=?').get(customer).count;
      if (count>=sql('SELECT quota FROM customers WHERE id=?').get(customer).quota) reject(429,'offer_quota_reached');
      if (sql("SELECT 1 FROM jobs WHERE customer=? AND state IN ('queued','running') LIMIT 1").get(customer)) reject(409,'offer_in_progress');
      if (!available()) reject(503,'generation_workers_unavailable');
      const history = sql('SELECT spec FROM jobs WHERE customer=? ORDER BY created DESC LIMIT 50').all(customer).map(row => JSON.parse(row.spec).p);
      const rows = planner(request,history);
      if (!rows.length) reject(422,'no_compatible_layout');
      const id = randomUUID();
      sql('INSERT INTO offers VALUES(?,?,?,?,?)').run(id,customer,request.requestId,compact,now());
      for (const [position,{spec,...plan}] of rows.entries()) {
        const specJSON = JSON.stringify(spec);
        let row = sql('SELECT id,spec FROM jobs WHERE customer=? AND geometry=?').get(customer,spec.hash);
        if (row && row.spec!==specJSON) reject(409,'geometry_conflict');
        if (!row) {
          row = {id:randomUUID()};
          sql(`INSERT INTO jobs(id,customer,geometry,spec,state,stage,created,changed) VALUES(?,?,?,?,'queued','queued',?,?)`)
            .run(row.id,customer,spec.hash,specJSON,now(),now());
        }
        sql('INSERT INTO variants VALUES(?,?,?,?)').run(id,position,row.id,JSON.stringify(plan));
      }
      return {id,reused:false};
    });
  }
  function offer(customer,id) {
    recover();
    const record = ownership(customer,id);
    const selection = sql(`SELECT s.job AS jobId,s.version AS assetVersion,jobs.geometry AS geometryHash
      FROM offer_selections s JOIN jobs ON jobs.id=s.job WHERE s.offer=?`).get(id) ?? null;
    return {record,jobs:variants.all(id),selection};
  }
  function offerJob(customer,offerId,id) {
    ownership(customer,offerId);
    const job = variants.all(offerId).find(row => row.id===id);
    if (!job) reject(404,'job_not_found');
    return job;
  }
  function saveSelection(customer,offerId,id,version) {
    return transaction(() => {
      const job = offerJob(customer,offerId,id);
      if (job.state!=='built' || JSON.parse(job.bundle).version!==version) reject(409,'selection_unavailable');
      sql(`INSERT INTO offer_selections VALUES(?,?,?)
        ON CONFLICT(offer) DO UPDATE SET job=excluded.job,version=excluded.version`).run(offerId,id,version);
      return {jobId:id,assetVersion:version,geometryHash:job.geometry};
    });
  }
  function claim(id) {
    return transaction(() => {
      recover();
      if (!sql('SELECT 1 FROM workers WHERE id=? AND seen>?').get(id,now()-workerTTL)) reject(409,'worker_not_ready');
      if (sql("SELECT 1 FROM jobs WHERE worker=? AND state='running'").get(id)) reject(409,'worker_already_assigned');
      const job = sql("SELECT * FROM jobs WHERE state='queued' AND attempts<? ORDER BY created,id LIMIT 1").get(maxAttempts);
      if (!job) return null;
      const lease = randomUUID(), expires = now()+leaseTTL;
      sql("UPDATE jobs SET state='running',stage='starting',attempts=attempts+1,worker=?,lease=?,expires=?,error=NULL,changed=? WHERE id=?")
        .run(id,lease,expires,now(),job.id);
      return {jobId:job.id,lease,expires,houseSpec:JSON.parse(job.spec)};
    });
  }
  function active(worker,id,lease) {
    const job = jobById.get(id);
    if (!job || job.worker!==worker || job.lease!==lease || job.expires<=now() || job.state!=='running') reject(409,'lease_expired');
    return job;
  }
  function advance(worker,id,lease,stage) {
    return transaction(() => {
      const job = active(worker,id,lease);
      if (stage!==undefined && (!stages.includes(stage) || stages.indexOf(stage)<stages.indexOf(job.stage))) reject(422,'invalid_stage');
      const expires = now()+leaseTTL;
      sql('UPDATE jobs SET expires=?,stage=?,changed=? WHERE id=?').run(expires,stage ?? job.stage,now(),id);
      return {expires};
    });
  }
  function completed(worker,id,lease) {
    const job = jobById.get(id);
    return job?.state==='built' && job.finished_lease===lease && job.worker===worker ? JSON.parse(job.bundle) : null;
  }
  function finish(worker,id,lease,verifyAndPublish) {
    return transaction(() => {
      const job = active(worker,id,lease);
      const bundle = verifyAndPublish(JSON.parse(job.spec));
      sql(`UPDATE jobs SET state='built',stage='ready',error=NULL,lease=NULL,expires=NULL,bundle=?,finished_lease=?,changed=? WHERE id=?`)
        .run(JSON.stringify(bundle),lease,now(),id);
      return bundle;
    });
  }
  function fail(worker,id,lease,error) {
    return transaction(() => {
      active(worker,id,lease);
      sql("UPDATE jobs SET state='failed',stage='failed',worker=NULL,lease=NULL,expires=NULL,error=?,changed=? WHERE id=?")
        .run(error,now(),id);
    });
  }
  function retry(customer,offer,id) {
    return transaction(() => {
      recover();
      const job = offerJob(customer,offer,id);
      if (job.state!=='failed') return;
      if (job.attempts>=maxAttempts) reject(409,'retry_limit');
      if (!available()) reject(503,'generation_workers_unavailable');
      sql("UPDATE jobs SET state='queued',stage='queued',error=NULL,changed=? WHERE id=?").run(now(),id);
    });
  }
  function revokeWorker(id) {
    return transaction(() => {
      sql('DELETE FROM workers WHERE id=?').run(id);
      sql("UPDATE jobs SET expires=? WHERE worker=? AND state='running'").run(now(),id);
      recover();
    });
  }
  function revokeCustomerSessions(id) {
    transaction(() => {
      sql('DELETE FROM sessions WHERE customer=?').run(id);
      sql('DELETE FROM invites WHERE customer=? AND used IS NULL').run(id);
    });
  }
  return { db, addInvite, redeem, session, endSession, addWorker, revokeWorker, revokeCustomerSessions, worker, heartbeat, available, createOffer, offer, offerJob, saveSelection,
    claim, advance, active, completed, finish, fail, retry, currentTime:now,
    hasActiveLease:id=>Boolean(sql("SELECT 1 FROM jobs WHERE lease=? AND state='running' AND expires>?").get(id,now())),
    close:()=>db.close() };
}

module.exports = { openStore, reject, maxAttempts };
