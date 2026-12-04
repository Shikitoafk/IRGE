'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {run} = require('../pilot6/verify-product.cjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function main(){
 const [releaseArg, outArg] = process.argv.slice(2);
 assert(releaseArg && outArg, 'Usage: verify-fallback.cjs <Pilot 6 software> <scratch and evidence directory>');
 const release = path.resolve(releaseArg);
 const out = path.resolve(outArg);
 await fs.mkdir(out,{recursive:true});
 const q = { requestId:'p6-q72-fallback-independent',
   brief:{area:72,bed:2,bath:1,utility:true},options:{width:20,depth:20,allowRotation:false} };
 const scratch = await fs.mkdtemp(path.join(out,'fallback-'));
 await fs.cp(path.join(release,'release'),path.join(scratch,'release'),{recursive:true});
 await fs.copyFile(path.join(release,'server.cjs'),path.join(scratch,'server.cjs'));
 const relative = 'release/backend/research/pilot6/gru-quality.json';
 const checkpoint = await fs.readFile(path.join(release,relative));
 const frozen = '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4';
 assert.equal(hash(checkpoint),frozen);
 await fs.appendFile(path.join(scratch,relative),'\n');
 const state = path.join(scratch,'offers');
 const fallback = await run(scratch,state,'pilot6',(_,post)=>post('/api/plans/match',q));
 const replay = await run(scratch,state,'pilot6',(_,post)=>post('/api/plans/match',q));
 const normal = await run(release,state,null,(_,post)=>post('/api/plans/match',q));
 const pilot5 = await run(release,state,'pilot5',(_,post)=>post('/api/plans/match',q));
 assert.equal(fallback.rows.length,5);
 assert(fallback.rows.every(row=>row.generation?.kind==='procedural'));
 assert.deepEqual(fallback.rows,replay.rows);
 assert.equal(replay.reused,true);
 assert.equal(normal.reused,false);
 assert(normal.rows.every(row=>!row.generation));
 assert.equal(pilot5.reused,false);
 assert(pilot5.rows.some(row=>row.generation?.checkpoint?.startsWith('pilot-4')), 'Expected a learned row from the frozen Pilot 5 checkpoint');
 const packageMatch = require(path.join(release,'release/backend/match-cache.js'));
 const goal = packageMatch.normalize(q.brief,q.options);
 assert(fallback.rows.every(row=>packageMatch.exactRequirements(row.plan,goal,0)));
 const impossible = await run(release,path.join(scratch,'impossible'),'pilot6',(_,post)=>
   post('/api/plans/match',{...q,options:{width:3,depth:3}}));
 assert.deepEqual(impossible.rows,[]);
 const denied=spawnSync(process.execPath,['server.cjs'],{cwd:release,encoding:'utf8',windowsHide:true,timeout:5000,
   env:{...process.env,HOST:'0.0.0.0',IRGE_LEARNED:'1',IRGE_LEARNED_MODEL:'pilot6',IRGE_DATA_DIR:path.join(scratch,'denied')}});
 assert.equal(denied.status,1);
 assert.match(denied.stderr,/requires a local loopback server/);
 await assert.rejects(fs.stat(path.join(scratch,'denied')),{code:'ENOENT'});
 assert.equal(hash(await fs.readFile(path.join(release,relative))),frozen);
 await fs.writeFile(path.join(out,'fallback-evidence.json'),JSON.stringify({
   exactProceduralFallback:fallback.rows.length,persistedFallback:true,isolatedPlannerModes:true,impossiblePlotMatches:0,
   nonLoopbackRefusedBeforeData:true,frozenCheckpointSha256:frozen
 },null,2)+'\n');
 console.log('PASS exact fallback with invalid copy, persistent fallback, scoped modes, incompatible plot and local-only guard');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
