'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { DatabaseSync,backup } = require('node:sqlite');
const { contract,limits,pinned,sha } = require('./runtime.cjs');

const dbName = 'pilot.sqlite';
const manifestName = 'snapshot.json';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fileMeta = file => {
  const stat = fs.lstatSync(file);
  assert(stat.isFile(),'Snapshot expects regular files');
  return {bytes:stat.size,sha256:sha(fs.readFileSync(file))};
};

function database(file,readOnly,action) {
  const db = new DatabaseSync(file,{readOnly});
  try {
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
    return action(db);
  } finally { db.close(); }
}

function inventory(databaseFile) {
  return database(databaseFile,true,db => db.prepare(
    "SELECT id,spec,bundle,finished_lease FROM jobs WHERE state='built' ORDER BY id"
  ).all());
}

function copyObjects(source,target,jobs,verify,expected) {
  const entries = {};
  for (const job of jobs) {
    assert(uuid.test(job.id) && uuid.test(job.finished_lease),'Invalid committed object ID');
    const relative = 'objects/'+job.id+'/'+job.finished_lease;
    const from = path.join(source,relative);
    const to = path.join(target,relative);
    const verified = verify(from,JSON.parse(job.spec));
    assert.deepEqual(verified,JSON.parse(job.bundle),'Saved database and bundle differ');
    fs.mkdirSync(to,{recursive:true,mode:0o700});
    for (const name of limits.keys()) {
      const key = relative+'/'+name;
      const entry = fileMeta(path.join(from,name));
      if (expected) assert.deepEqual(entry,expected[key],'File differs from the backup receipt');
      fs.copyFileSync(path.join(from,name),path.join(to,name),fs.constants.COPYFILE_EXCL);
      assert.deepEqual(fileMeta(path.join(to,name)),entry,'Copy checksum mismatch');
      entries[key] = entry;
    }
  }
  if (expected) assert.deepEqual(entries,expected,'Backup receipt has unexpected objects');
  return entries;
}

async function run(mode,source,target,root,manifestDigest) {
  assert(['backup','restore'].includes(mode) && source && target && root && manifestDigest,
    'Usage: recovery.cjs <backup|restore> <source> <new-directory>; set IRGE_PILOT_BASELINE and IRGE_PILOT_BASELINE_MANIFEST');
  source = fs.realpathSync(source);
  target = path.resolve(target);
  const targetParent = fs.realpathSync(path.dirname(target));
  target = path.join(targetParent,path.basename(target));
  const relative = path.relative(source,target);
  assert(relative.startsWith('..'+path.sep) || relative==='..' || path.isAbsolute(relative),
    'Snapshot target must be outside its source');
  assert(!fs.existsSync(target),'Snapshot target already exists');
  const verify = contract(pinned(root,manifestDigest));
  const started = performance.now();
  const stage = fs.mkdtempSync(path.join(targetParent,'.irge-copy-'));
  const dbSource = path.join(source,dbName);
  const dbStage = path.join(stage,dbName);
  try {
    let entries, jobs;
    if (mode==='backup') {
      const live = new DatabaseSync(dbSource,{readOnly:true});
      try { await backup(live,dbStage); } finally { live.close(); }
      jobs = inventory(dbStage);
      entries = copyObjects(source,stage,jobs,verify);
      const manifest = {schema:'irge.pilot-backup/1',database:fileMeta(dbStage),objects:entries};
      fs.writeFileSync(path.join(stage,manifestName),JSON.stringify(manifest)+'\n',{flag:'wx',mode:0o600});
    } else {
      const manifest = JSON.parse(fs.readFileSync(path.join(source,manifestName)));
      assert.equal(manifest.schema,'irge.pilot-backup/1');
      assert.deepEqual(fileMeta(dbSource),manifest.database,'Backup database checksum mismatch');
      fs.copyFileSync(dbSource,dbStage,fs.constants.COPYFILE_EXCL);
      assert.deepEqual(fileMeta(dbStage),manifest.database,'Restored database checksum mismatch');
      jobs = inventory(dbStage);
      entries = copyObjects(source,stage,jobs,verify,manifest.objects);
      database(dbStage,false,db => db.exec(`BEGIN IMMEDIATE;
        DELETE FROM workers;
        UPDATE jobs SET expires=0 WHERE state='running';
        COMMIT;
        PRAGMA wal_checkpoint(TRUNCATE);`));
      database(dbStage,true,()=>{});
    }
    if (process.platform!=='win32') fs.chmodSync(dbStage,0o600);
    assert(!fs.existsSync(target),'Snapshot target appeared during copying');
    fs.renameSync(stage,target);
    return {mode,bundles:jobs.length,files:Object.keys(entries).length,objectBytes:Object.values(entries).reduce((sum,item)=>sum+item.bytes,0),
      elapsedMs:Math.round(performance.now()-started)};
  } finally {
    if (path.dirname(path.resolve(stage))===targetParent && path.basename(stage).startsWith('.irge-copy-')) {
      fs.rmSync(stage,{force:true,recursive:true});
    }
  }
}

if (require.main===module) {
  const { IRGE_PILOT_BASELINE,IRGE_PILOT_BASELINE_MANIFEST } = process.env;
  const [mode,source,target] = process.argv.slice(2);
  run(mode,source,target,IRGE_PILOT_BASELINE,IRGE_PILOT_BASELINE_MANIFEST)
    .then(result=>console.log(JSON.stringify(result)))
    .catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports = {run};
