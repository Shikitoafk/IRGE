'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, createHmac, randomBytes } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const resumeForMs = 30 * 24 * 60 * 60 * 1000;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
// Five measured OptiX 256/2048 durations and the median software capture time from Q72.
const initialRenderMs = [106707, 110087, 110726, 147907, 289568];
const initialCaptureMs = 11866;
const digest = token => createHash('sha256').update(token).digest('hex');

function liveMarker(filepath, launchId) {
  if (!filepath || !launchId) return false;
  try {
    if (fs.statSync(filepath).size > 4096) return false;
    const { expiresAt, launchId: id } = JSON.parse(fs.readFileSync(filepath,'utf8'));
    const now = Date.now();
    return id === launchId && Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= now + 30_000;
  } catch { return false; }
}

function readiness(mode, workers, generation) {
  const blender = mode === 'live' && generation.availability() === 'online' &&
    liveMarker(workers.blender, workers.launchId);
  const capture = mode === 'live' && liveMarker(workers.capture, workers.launchId);
  return { mode, blender, capture, canSubmit: blender && capture };
}

function progress(entries, health, estimate) {
  const jobs = entries.map(({ planId, geometryHash, status, job, preview, assetVersion, reason }) => {
    let step;
    if (status === 'asset') step = preview?.status === 'ready' && assetVersion && preview.assetVersion === assetVersion
      ? 'ready' : preview?.status === 'pending' && health.capture ? 'capturing' : 'preview_unavailable';
    else if (status === 'generation_failed' || status === 'generation_unsupported') step = 'failed';
    else if (!health.blender || !job?.workerOnline) step = 'worker_unavailable';
    else step = job?.stage || 'queued';
    return { planId, geometryHash, assetVersion: assetVersion ?? null, stage: step,
      jobId: job?.id, canRetry: Boolean(health.canSubmit && job?.canRetry), error: job?.error ?? reason };
  });
  const ready = jobs.filter(job => job.stage === 'ready').length;
  const blocked = jobs.filter(job => ['failed','worker_unavailable','preview_unavailable'].includes(job.stage)).length;
  const total = jobs.length;
  const state = total > 0 && ready === total ? 'ready' : blocked ? (ready || blocked < total ? 'partial' : 'unavailable') : 'pending';
  const active = jobs.filter(job => job.stage !== 'ready' && job.stage !== 'capturing').map(job => job.jobId).filter(Boolean);
  const render = state === 'pending' && health.canSubmit && estimate(active, initialRenderMs);
  const eta = render ? { typicalSeconds: Math.ceil((render.typicalMs + initialCaptureMs) / 1000),
    slowSeconds: Math.ceil((render.slowMs + initialCaptureMs * (total - ready)) / 1000),
    source: render.measured ? 'recent-renders-and-q72-capture' : 'measured-q72', samples: render.samples } : null;
  return { ready, total, blocked, state, eta, jobs, health };
}

function createOffers({ mode, database, demoRequest, generation, workers, prepared, matchKey, outbox }) {
  const db = new DatabaseSync(database);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS premium_config (id INTEGER PRIMARY KEY CHECK(id=1), secret TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS premium_offers (offer_key TEXT PRIMARY KEY, token_digest TEXT UNIQUE NOT NULL, request_json TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS premium_consent (offer_key TEXT PRIMARY KEY, email TEXT NOT NULL, consent_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS premium_outbox (offer_key TEXT PRIMARY KEY, email TEXT NOT NULL, reopen_path TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  db.prepare('INSERT OR IGNORE INTO premium_config VALUES(1,?)').run(randomBytes(32).toString('hex'));
  const secret = Buffer.from(db.prepare('SELECT secret FROM premium_config WHERE id=1').get().secret,'hex');
  const readOffer = db.prepare('SELECT response FROM offers WHERE key=?');
  const readPremium = db.prepare('SELECT * FROM premium_offers WHERE offer_key=?');
  const readToken = db.prepare('SELECT * FROM premium_offers WHERE token_digest=? AND created_at>?');
  const readConsent = db.prepare('SELECT email FROM premium_consent WHERE offer_key=?');
  const readOutbox = db.prepare('SELECT 1 FROM premium_outbox WHERE offer_key=?');
  const pending = db.prepare(`SELECT p.*, c.email FROM premium_consent c JOIN premium_offers p USING(offer_key)
    LEFT JOIN premium_outbox o USING(offer_key) WHERE o.offer_key IS NULL AND p.created_at>? ORDER BY c.consent_at`);
  const tokenFor = key => createHmac('sha256',secret).update(key).digest('base64url');
  const health = () => readiness(mode, workers, generation);
  const publicState = entries => progress(entries, health(), generation.estimate);
  const notification = key => readOutbox.get(key) ? 'queued_in_development_outbox' : readConsent.get(key) ? 'subscribed' : 'none';

  function admit(raw) {
    let request, key;
    try { request = JSON.parse(raw); key = matchKey(request); } catch { return [422,{ error:'Invalid plan request' }]; }
    if (!key) return [422,{ error:'Invalid plan request' }];
    if (mode === 'demo') return request.requestId === demoRequest && readOffer.get(key) ? null :
      [409,{ error:'demo_read_only', health:health() }];
    if (!readOffer.get(key) && !health().canSubmit) return [503,{ error:'generation_workers_unavailable', health:health() }];
    return null;
  }

  function attach(raw, offer) {
    if (mode !== 'live' || !offer.rows.length) return offer;
    const token = tokenFor(offer.key);
    const { brief, options, requestId } = JSON.parse(raw);
    db.prepare('INSERT OR IGNORE INTO premium_offers VALUES(?,?,?,?)')
      .run(offer.key,digest(token),JSON.stringify({brief,options,requestId}),Date.now());
    if (readPremium.get(offer.key).created_at <= Date.now() - resumeForMs) return offer;
    return { ...offer, premium: { token, exists: true, outbox: Boolean(outbox), notification: notification(offer.key),
      ...publicState(offer.houseJobs) } };
  }

  function lookup(record) {
    const saved = readOffer.get(record.offer_key);
    if (!saved) return null;
    const offer = JSON.parse(saved.response);
    const houseJobs = generation.prepareOffer(offer, prepared);
    return { ...offer, reused:true, houseJobs, plans:offer.rows.map(row => row.plan),
      premium:{ exists:true, outbox:Boolean(outbox), notification:notification(offer.key), ...publicState(houseJobs) } };
  }

  function enqueue(record, offer = lookup(record)) {
    if (!offer || offer.premium.state !== 'ready' || !readConsent.get(record.offer_key)) return false;
    db.prepare('INSERT OR IGNORE INTO premium_outbox VALUES(?,?,?,?)').run(record.offer_key,
      readConsent.get(record.offer_key).email, '/#resume=' + tokenFor(record.offer_key), Date.now());
    return true;
  }

  async function http(req, res, pathname) {
    const respond = (status, body) => {
      res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer'});
      res.end(JSON.stringify(body));
    };
    if (pathname === '/api/generation-health' && req.method === 'GET') {
      respond(200, health()); return true;
    }
    const subscribe = pathname === '/api/premium-offer/notification';
    if (!subscribe && pathname !== '/api/premium-offer') return false;
    if (mode !== 'live') { respond(404,{error:'offer_not_found'}); return true; }
    if (req.method !== (subscribe ? 'POST' : 'GET')) { respond(405,{error:'method_not_allowed'}); return true; }
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /,'');
    const record = tokenPattern.test(token) && readToken.get(digest(token),Date.now() - resumeForMs);
    if (!record) { respond(404,{error:'offer_not_found'}); return true; }
    if (!subscribe) {
      const offer = lookup(record);
      respond(offer ? 200 : 404, offer ? {request:JSON.parse(record.request_json),offer} : {error:'offer_not_found'});
      return true;
    }
    if (!outbox) { respond(503,{error:'notifications_disabled'}); return true; }
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
      respond(415,{error:'use_json'}); return true;
    }
    let raw = '', size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= 4096) raw += chunk.toString('utf8');
    }
    if (size > 4096) { respond(413,{error:'request_too_large'}); return true; }
    let email;
    try {
      const body = JSON.parse(raw);
      email = body.email?.trim();
      if (body.consent !== true || !email || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw Error();
    } catch { respond(422,{error:'email_and_explicit_consent_required'}); return true; }
    db.prepare('INSERT OR IGNORE INTO premium_consent VALUES(?,?,?)').run(record.offer_key,email,Date.now());
    if (readConsent.get(record.offer_key).email !== email) { respond(409,{error:'offer_already_subscribed'}); return true; }
    enqueue(record);
    respond(202,{ notification:notification(record.offer_key), delivery:'development_outbox_only' });
    return true;
  }

  const timer = mode === 'live' && outbox ? setInterval(() => {
    for (const record of pending.all(Date.now() - resumeForMs)) {
      try { enqueue(record); } catch (error) { console.error('Premium outbox:',error.message); }
    }
  },5000).unref() : null;

  return { http, admit, attach, health, close() { if (timer) clearInterval(timer); db.close(); } };
}

module.exports = { createOffers, liveMarker, readiness, progress };
