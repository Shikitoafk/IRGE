'use strict';
// Local proof. Never uses private customer data or publishes catalog records.
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
const {DatabaseSync}=require('node:sqlite'),crypto=require('node:crypto');
const work=path.resolve(process.env.IRGE_FACTORY_DIR||'./factory-out');
const engineDir=path.resolve(process.env.IRGE_SOURCE||path.join(__dirname,'engine'));
const E=require(path.join(engineDir,'engine.js')),P=require(path.join(engineDir,'panorama-plan.js')), F=require(path.join(engineDir,'fixtures.js'));
const defs=[{area:96,bed:2,bath:2,utility:false},{area:118,bed:3,bath:2,utility:false},{area:160,bed:4,bath:2,utility:false}];
fs.mkdirSync(work,{recursive:true});const db=new DatabaseSync(path.join(work,'factory.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS jobs(
 id TEXT PRIMARY KEY, area REAL NOT NULL, bedrooms INTEGER NOT NULL, bathrooms INTEGER NOT NULL, width REAL NOT NULL, depth REAL NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','running','built','failed')),
 spec TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, lease_until INTEGER, created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL, output TEXT, error TEXT);
CREATE INDEX IF NOT EXISTS jobs_compat ON jobs(state,bedrooms,bathrooms,area);`);
function putSpec(brief){
 const p=E.generateCross(brief,0);
 if(!p||E.audit(p).length)throw Error('Geometry rejected');
 const nodes=P.build(p);
 if(!nodes||nodes.nodes.some(n=>!n.reachable))throw Error('Some rooms are unreachable');
 const hash=crypto.createHash('sha256').update(P.canonical(p)).digest('hex');
 const spec={schema:'irge.house-spec/1',unit:'m',levelCount:1,conceptOnly:true,source:'irge-engine',brief,hash,p,nodes,
  walls:E.mesh(p,false),roof:E.mesh(p,true).filter(b=>b.name.includes('roof')),fixtures:F.roomFixtures(p),entry:F.exteriorDetail(p),
  style:'warm-neutral',provenance:{customerData:false,assets:['oak-surface-cc0','orchard-light-cc0','irge-parametric-fixtures-v1']}};
 const id='house-'+hash.slice(0,12),now=Date.now();
 db.prepare(`INSERT OR IGNORE INTO jobs(id,area,bedrooms,bathrooms,width,depth,state,spec,created_at,updated_at)
 VALUES(?,?,?,?,?,?,'queued',?,?,?)`).run(id,p.area,brief.bed,brief.bath,p.width,p.depth,JSON.stringify(spec),now,now);
 return id;
}
function list(){return db.prepare('SELECT id,area,bedrooms,bathrooms,width,depth,state,attempts,output,error FROM jobs ORDER BY area').all();}
function search({area,bed,bath,maxWidth=100,maxDepth=100,tolerance=5}){
 if(![area,bed,bath,maxWidth,maxDepth,tolerance].every(Number.isFinite)||tolerance<0||tolerance>30||area<45||area>240||maxWidth<1||maxDepth<1||!Number.isInteger(bed)||!Number.isInteger(bath))throw Error('Invalid search parameters');
 return db.prepare(`SELECT id,area,bedrooms,bathrooms,width,depth,output FROM jobs WHERE state='built' AND bedrooms=? AND bathrooms=? 
 AND width<=? AND depth<=? AND area BETWEEN ? AND ? ORDER BY ABS(area-?) LIMIT 3`).all(bed,bath,maxWidth,maxDepth,area-tolerance,area+tolerance,area);
}
function claim(){
 db.exec('BEGIN IMMEDIATE');
 try{
  const now=Date.now();
  db.prepare("UPDATE jobs SET state=CASE WHEN attempts<2 THEN 'queued' ELSE 'failed' END, error='Worker lease expired',updated_at=? WHERE state='running' AND lease_until<?").run(now,now);
  const job=db.prepare("SELECT id,spec FROM jobs WHERE state='queued' AND attempts<2 ORDER BY created_at,id LIMIT 1").get();
  if(job)db.prepare("UPDATE jobs SET state='running',attempts=attempts+1,lease_until=?,updated_at=? WHERE id=?").run(now+15*60*1000,now,job.id);
  db.exec('COMMIT');return job;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function workOne(){
 const j=claim();if(!j)return null;
 const dir=path.join(work,j.id);fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'house-spec.json');fs.writeFileSync(file,j.spec);
 const starter=Date.now();
 let error=null,bytes=null;
 try{
  // IRGE_FACTORY_ENGINE=pbr: lightmapped PBR exporter (export_pbr.py, same three API files, no albedo.png).
  const pbr=process.env.IRGE_FACTORY_ENGINE==='pbr';
  cp.execFileSync(process.env.IRGE_BLENDER||'blender',['-b','-t','4','--python-exit-code','1','-P',path.join(__dirname,pbr?'export_pbr.py':'export.py'),'--','project'],{
   timeout:Number(process.env.IRGE_FACTORY_TIMEOUT_MIN||13)*60*1000,stdio:['ignore',fs.openSync(path.join(dir,'blender.log'),'w'),'ignore'],
   env:{...process.env,BLENDER_USER_CONFIG:path.join(work,'config'),IRGE_SPEC:file,IRGE_OUT:dir,
       IRGE_ATLAS:process.env.IRGE_FACTORY_ATLAS||(pbr?'2048':'640'),IRGE_BAKE_SAMPLES:process.env.IRGE_FACTORY_SAMPLES||(pbr?'1024':'6')}
  });
  const result=['baked.glb','roof.glb','illumination.png',...(pbr?[]:['albedo.png'])].map(n=>[n,fs.statSync(path.join(dir,n)).size]);
  for(const [name,size] of result){if(size<256)throw Error('Incomplete render '+name);}
  bytes={assetFiles:result.map(([name,size])=>({name,size})),manifest:'house-spec.json',renderMs:Date.now()-starter,renderQuality:pbr?'photoreal-pbr':'proof-low',engineeringReview:false,publish:false};
  db.prepare("UPDATE jobs SET state='built',updated_at=?,lease_until=NULL,error=NULL,output=? WHERE id=?").run(Date.now(),JSON.stringify(bytes),j.id);
 }catch(e){
  error=String(e.message).split('\n')[0].slice(0,350);
  db.prepare("UPDATE jobs SET state=CASE WHEN attempts<2 THEN 'queued' ELSE 'failed' END,updated_at=?,lease_until=NULL,error=? WHERE id=?").run(Date.now(),error,j.id);
 }
 return {id:j.id,render:bytes,error};
}
const [cmd='list',arg]=process.argv.slice(2);
let result;
if(cmd==='seed')result=defs.map(putSpec);
else if(cmd==='list')result=list();
else if(cmd==='enqueue')result=putSpec(JSON.parse(arg));
else if(cmd==='search')result=search(JSON.parse(arg));
else if(cmd==='work'){const n=Math.max(1,Math.min(3,Number(arg)||1));result=Array.from({length:n},()=>workOne()).filter(Boolean);}
else throw Error('Use seed, list, enqueue JSON, search JSON or work 1–3');
console.log(JSON.stringify(result,null,2));db.close();
