'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),match=require('./match-cache.js'),seeds=require('./catalogue-engine.js'),hybrids=require('./hybrid-catalogue.js'),offer=require('./unique-offer.js');
const house=require('./house-spec.cjs'),{createAssetStore,files:houseFiles}=require('./house-assets.cjs');
function matchResponse(raw, archive, offers, resolve=offer.resolve){
 let brief, opts;
 try{
  const {brief:{area,bed,bath,utility},options={},requestId}=JSON.parse(raw);
  if(typeof utility!=='boolean'||requestId!=null&&!offer.validId(requestId))throw TypeError('invalid request');
  if(!options||typeof options!=='object'||Array.isArray(options))throw TypeError('invalid options');
  brief={area,bed,bath,utility};
  opts={width:options.width,depth:options.depth,allowRotation:options.allowRotation,requestId,archive,offers,storage:null};
  match.normalize(brief,opts);
 }catch{return [422,{error:'Invalid plan request'}];}
 try{return [200,resolve(brief,opts)];}
 catch{return [503,{error:'Plan service temporarily unavailable'}];}
}
function houseResponse(raw, offers, store){
 let offerKey,planId;
 try{
  ({offerKey,planId}=JSON.parse(raw));
  if(typeof offerKey!=='string'||!offerKey||offerKey.length>512||
     typeof planId!=='string'||!planId||planId.length>200)throw TypeError('Invalid selection');
 }catch{return [422,{error:'Invalid house selection'}];}
 const row=offers.get(offerKey)?.rows?.find(r=>r.id===planId);
 if(!row)return [404,{error:'Plan not found in this offer'}];
 const houseSpec=house.fromPlan(row.plan);
 const selection={planId,geometryHash:houseSpec.hash,geometryVersion:house.geometryVersion,houseSpec};
 const asset=store.resolve(houseSpec);
 if(asset)return [200,{status:'asset',...selection,asset}];
 const profile=house.factoryProfile(houseSpec);
 return profile
  ? [200,{status:'generation_required',...selection,generationRequest:{profile,geometryHash:houseSpec.hash}}]
  : [200,{status:'generation_unsupported',...selection,reason:'unsupported_factory_layout'}];
}

async function postJSON(req,res,json,respond){
 if(req.method!=='POST'){json(res,405,{error:'POST only'});return;}
 if(!String(req.headers['content-type']||'').startsWith('application/json')){json(res,415,{error:'Use application/json'});return;}
 let size=0;const chunks=[];
 try{
  for await(const chunk of req){size+=chunk.length;if(size<=4096)chunks.push(chunk);}
  if(size>4096){json(res,413,{error:'Request too large'});return;}
  json(res,...respond(Buffer.concat(chunks).toString('utf8')));
 }catch{if(!res.destroyed&&!res.headersSent)json(res,503,{error:'Plan service temporarily unavailable'});}
}

const assets=new Set(['index.html','app.js','assistant.js','brief.js','engine.js','engineer-pack.js','onboarding.js','onboarding.css','tour.js','panorama-plan.js','panorama-assets.js','panorama-view.js','tour-route.js','fixtures.js','site-photo.js','catalogue-ui.js','budget.js','budget-ui.js','shanyraq-display.woff','irge-flow-tour.mp4','irge-flow-tour.webp','irge-render-120-example.webp']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff':'font/woff','.mp4':'video/mp4','.webp':'image/webp'};
function createServer(filename=path.join(__dirname,'irge-cache.sqlite'),{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR}={}){
 const houseAssets=createAssetStore(houseAssetsDir);
 const db=new DatabaseSync(filename);
 db.exec(`CREATE TABLE IF NOT EXISTS plan_groups (
  intent TEXT PRIMARY KEY, area REAL NOT NULL, bed INTEGER NOT NULL, bath INTEGER NOT NULL, utility INTEGER NOT NULL, plans TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS plan_match ON plan_groups(bed,bath,utility,area);
 CREATE TABLE IF NOT EXISTS plan_inventory (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, area REAL NOT NULL, bed INTEGER NOT NULL, bath INTEGER NOT NULL, utility INTEGER NOT NULL,
  width REAL NOT NULL, depth REAL NOT NULL, geometry TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS plan_seed_match ON plan_inventory(bed,bath,utility,source,area);
 CREATE TABLE IF NOT EXISTS offers (key TEXT PRIMARY KEY, response TEXT NOT NULL);`);
 const putPlan=db.prepare('INSERT OR IGNORE INTO plan_inventory(id,source,area,bed,bath,utility,width,depth,geometry) VALUES(?,?,?,?,?,?,?,?,?)');
 const putGroup=db.prepare('INSERT OR IGNORE INTO plan_groups(intent,area,bed,bath,utility,plans) VALUES(?,?,?,?,?,?)');
 const getGroup=db.prepare('SELECT plans FROM plan_groups WHERE intent=?');
 const findGroups=db.prepare('SELECT intent,plans FROM plan_groups WHERE bed=? AND bath=? AND utility=? AND area BETWEEN ? AND ? ORDER BY ABS(area-?) LIMIT 40');
 const findSeeds=db.prepare("SELECT id,source,geometry FROM plan_inventory WHERE bed=? AND bath=? AND utility=? AND area BETWEEN ? AND ? AND width<=COALESCE(?,100) AND depth<=COALESCE(?,100) AND source!='generated' ORDER BY ABS(area-?),id LIMIT 70");
 const write=(id,src,b,p)=>putPlan.run(id,src,b.area,b.bed,b.bath,Number(b.utility),p.width,p.depth,JSON.stringify(p));
 db.exec('BEGIN');
 for(const r of seeds.all())write(r.id,'procedural',r.brief,r.plan);
 for(const p of hybrids)if(match.review(p))write(p.catalogueId,'hybrid',{area:p.area,bed:p.rooms.filter(r=>r.t==='bed').length,bath:p.rooms.filter(r=>r.t==='bath').length,utility:p.rooms.some(r=>r.t==='utility')},p);
 db.exec('COMMIT');
 const archive={
  get(key){const r=getGroup.get(key);return r?JSON.parse(r.plans):[];},
  nearby(i){const b=i.brief;return findGroups.all(b.bed,b.bath,Number(b.utility),b.area-i.tolerance,b.area+i.tolerance,b.area).map(r=>[r.intent,JSON.parse(r.plans)]);},
  catalogue(i){
   const b=i.brief,cap=i.allowRotation?Math.max(i.maxWidth,i.maxDepth):null;
   const initial=findSeeds.all(b.bed,b.bath,Number(b.utility),b.area-i.tolerance,b.area+i.tolerance,cap??i.maxWidth,cap??i.maxDepth,b.area)
    .filter(r=>!(b.bath>1&&r.id.startsWith('irge-p1-')))
    .map(r=>({id:r.id,source:r.source,plan:JSON.parse(r.geometry)}));
   return [...houseAssets.catalogue(i),...initial];
  },
  put(i,plans){
   const b=i.brief;db.exec('BEGIN');
   try{
    putGroup.run(i.key,b.area,b.bed,b.bath,Number(b.utility),JSON.stringify(plans));
    for(const p of plans)write('generated:'+i.key+':'+p.variant,'generated',b,p);
    db.exec('COMMIT');return true;
   }catch(err){db.exec('ROLLBACK');throw err;}
  }
 };
 const readOffer=db.prepare('SELECT response FROM offers WHERE key=?');
 const writeOffer=db.prepare('INSERT OR IGNORE INTO offers(key,response) VALUES(?,?)');
 const past=db.prepare('SELECT geometry FROM plan_inventory WHERE bed=? AND bath=? AND utility=? AND area BETWEEN ? AND ?');
 const offers={
  get(key){const rec=readOffer.get(key);return rec?JSON.parse(rec.response):null;},
  history(i){const b=i.brief,d=Math.max(10,b.area*.1);return past.all(b.bed,b.bath,Number(b.utility),b.area-d,b.area+d).map(r=>JSON.parse(r.geometry));},
  put(key,result,i){
   db.exec('BEGIN');
   try{
    writeOffer.run(key,JSON.stringify(result));
    for(const r of result.rows.filter(r=>r.source==='new'))write('generated:'+key+':'+r.id,'generated',i.brief,r.plan);
    db.exec('COMMIT');return true;
   }catch(err){db.exec('ROLLBACK');throw err;}
  }
 };
 const json=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));};
 const server=http.createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/api/plans/match'){
   await postJSON(req,res,json,raw=>matchResponse(raw,archive,offers));return;
  }
  if(pathname==='/api/houses/resolve'){
   await postJSON(req,res,json,raw=>houseResponse(raw,offers,houseAssets));return;
  }
  const download=/^\/api\/house-assets\/([a-f0-9]{64})\/([^/]+)$/.exec(pathname);
  if(download&&Object.hasOwn(houseFiles,download[2])){
   if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{allow:'GET, HEAD'}).end();return;}
   const [,hash,name]=download;
   const asset=houseAssets.find(hash)?.assets[name];
   if(!asset){res.writeHead(404).end();return;}
   res.writeHead(200,{'content-type':houseFiles[name],'content-length':asset.bytes.length,
    'cache-control':'no-store','x-content-type-options':'nosniff'});
   res.end(req.method==='HEAD'?undefined:asset.bytes);return;
  }
  const file=pathname==='/'?'index.html':pathname.slice(1);
  if(!['GET','HEAD'].includes(req.method)||!assets.has(file)){res.writeHead(404).end();return;}
  const full=path.join(__dirname,file),type=mime[path.extname(file)];
  try{
   const stat=fs.statSync(full),bytes=stat.size;
   if(file==='index.html'){
    const body=fs.readFileSync(full,'utf8').replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled">').replace(/<script src="(?:catalogue-engine|hybrid-catalogue|match-cache|unique-offer)\.js"><\/script>/g,'');
    res.writeHead(200,{'content-type':type,'content-length':Buffer.byteLength(body),'cache-control':'no-store'});res.end(req.method==='HEAD'?undefined:body);return;
   }
   const opts={};let code=200,headers={'content-type':type,'content-length':bytes,'accept-ranges':'bytes','x-content-type-options':'nosniff'};
   const matchRange=String(req.headers.range||'').match(/^bytes=(\d+)-(\d*)$/);
   if(matchRange){
    const a=+matchRange[1],b=matchRange[2]?Math.min(+matchRange[2],bytes-1):bytes-1;
    if(a>b){res.writeHead(416,{'content-range':'bytes */'+bytes}).end();return;}
    opts.start=a;opts.end=b;code=206;headers['content-length']=b-a+1;headers['content-range']='bytes '+a+'-'+b+'/'+bytes;
   }
   res.writeHead(code,headers);if(req.method==='HEAD')res.end();else fs.createReadStream(full,opts).pipe(res);
  }catch{res.writeHead(404).end();}
 });
 server.on('close',()=>db.close());return server;
}
if(require.main===module)createServer().listen(8080,'127.0.0.1',()=>console.log('IRGE: http://127.0.0.1:8080'));
module.exports={createServer,matchResponse};
