'use strict';

const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const os=require('node:os');
const {pipeline}=require('node:stream/promises');

const root=__dirname;
const port=Number(process.argv[2]??18789);
if(!Number.isInteger(port)||port<0||port>65535) throw Error('Use a valid loopback port');
const {createServer}=require('./backend/server.cjs');
const {createAssetStore}=require('./backend/house-assets.cjs');
const manifestList=require('./graphics-manifests.json');
const pbr=path.join(root,'assets','pbr');
const reference=path.join(root,'assets','reference');
const modernStore=createAssetStore(pbr),classicStore=createAssetStore(reference);
const selected=fs.mkdtempSync(path.join(os.tmpdir(),'irge-pbr-assets-'));

for(const {area,manifest} of manifestList) {
  const hash=manifest.geometryHash, full='house-'+hash, short='house-'+hash.slice(0,12);
  const candidate=modernStore.find(hash);
  const verified=candidate&&Object.entries(manifest.files).every(([file,sum])=>candidate.assets[file]?.sha256===sum);
  if(!classicStore.find(hash)) throw Error(`Missing verified reference bundle for ${area} m²`);
  const chosen=verified?full:short;
  fs.symlinkSync(path.join(verified?pbr:reference,chosen),path.join(selected,chosen),process.platform==='win32'?'junction':'dir');
  console.log(`${area} m² · ${verified?'PBR':'verified reference'} · ${hash}`);
}

const database=path.join(root,'offers.sqlite');
const engines={default:createServer(database,{houseAssetsDir:selected}),reference:createServer(database,{houseAssetsDir:reference})};
const site=path.join(root,'site');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.png':'image/png','.webp':'image/webp','.woff':'font/woff','.mp4':'video/mp4','.bin':'application/octet-stream','.txt':'text/plain'};
const app=http.createServer(async(req,res)=>{
  try {
    const {pathname}=new URL(req.url,'http://127.0.0.1');
    if(pathname.startsWith('/api/')) {
      const fallback=req.headers['x-irge-assets']==='reference'&&pathname!=='/api/plans/match';
      res.setHeader('vary','X-IRGE-Assets');
      engines[fallback?'reference':'default'].emit('request',req,res);
      return;
    }
    const file=path.resolve(site,'.'+decodeURIComponent(pathname==='/'?'/index.html':pathname));
    const type=types[path.extname(file)];
    if(!file.startsWith(site+path.sep)||!type||!['GET','HEAD'].includes(req.method)) {res.writeHead(404).end();return;}
    const stat=await fs.promises.stat(file);
    if(!stat.isFile()){res.writeHead(404).end();return;}
    let start=0,end=stat.size-1,code=200;
    const headers={'content-type':type,'x-content-type-options':'nosniff','cache-control':'no-store','accept-ranges':'bytes'};
    const range=String(req.headers.range??'').match(/^bytes=(\d+)-(\d*)$/);
    if(range) {
      start=Number(range[1]);end=range[2]?Math.min(end,Number(range[2])):end;
      if(start>end){res.writeHead(416,{'content-range':`bytes */${stat.size}`}).end();return;}
      code=206;headers['content-range']=`bytes ${start}-${end}/${stat.size}`;
    }
    headers['content-length']=range?end-start+1:stat.size;
    res.writeHead(code,headers);
    if(req.method==='HEAD'||!stat.size) res.end();else await pipeline(fs.createReadStream(file,{start,end}),res);
  } catch(error) {
    if(!res.headersSent)res.writeHead(error.code==='ENOENT'?404:400).end();else res.destroy();
  }
});

app.on('close',()=>{
  for(const engine of Object.values(engines))engine.emit('close');
  for(const file of fs.readdirSync(selected)) fs.unlinkSync(path.join(selected,file));
  fs.rmdirSync(selected);
});
process.once('SIGINT',()=>app.close());
process.once('SIGTERM',()=>app.close());
app.listen(port,'127.0.0.1',()=>console.log(`IRGE demo · http://127.0.0.1:${app.address().port}`));
