'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createEditor, EditError, fields, requireEdit, presets } = require('./edit.cjs');
const { openStore } = require('./store.cjs');
const { preparePreview, renderPreview } = require('./preview.cjs');
const { createArchitect, factoryRequest } = require('./architect.cjs');

const assets = Object.fromEntries([
  ['/', 'index.html', 'text/html'],
  ['/editor.js', 'editor.js', 'text/javascript'],
  ['/editor.css', 'editor.css', 'text/css'],
  ['/architecture-command.schema.json', 'command.schema.json', 'application/schema+json'],
  ['/assets/ui/inter.woff', '../../assets/ui/inter.woff', 'font/woff'],
].map(([route,file,type]) => [route,{type,file:path.resolve(__dirname,file)}]));
const hash = '[0-9a-f]{64}';
const projectRoute = /^\/api\/architecture\/projects\/([0-9a-f-]{36})(?:\/(edit|restore|proposals|confirm|factory-request))?$/;
const previewRoute = new RegExp('^/architecture/([0-9a-f-]{36})/('+hash+')/('+hash+')\\.html$');
const budgetClient = path.resolve(__dirname,'../../budget.js');
const STALE = new Set(['stale_revision','stale_proposal']);
const urlFor = (id, preview) => `/architecture/${id}/${preview.revisionId}/${preview.assetVersion}.html`;
function bytes(res,status,data,type,additional={}) {
  res.writeHead(status,{
    'Content-Type':type.startsWith('font/')?type:type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; frame-src 'self'; frame-ancestors 'self'; form-action 'self'; base-uri 'none'",
    ...additional,
  });
  res.end(data);
}
const json = (res,status,data) => bytes(res,status,JSON.stringify(data),'application/json');
async function body(req) {
  requireEdit(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''),'bad_parameters','Отправьте JSON-параметры.');
  let length=0;
  const chunks=[];
  for await(const chunk of req){
    length+=chunk.length;
    requireEdit(length<=262144,'request_limit','Слишком большой запрос.');
    chunks.push(chunk);
  }
  try {return JSON.parse(Buffer.concat(chunks));}
  catch {throw new EditError('bad_json','Данные запроса не являются корректным JSON.');}
}
function createServer(store, {provider}={}) {
  const architect=createArchitect(store,provider);
  const cache=new Map();
  function entry(revision) {
    if(cache.has(revision.id)) return cache.get(revision.id);
    const value=preparePreview(revision);
    cache.set(revision.id,value);
    if(cache.size>8) cache.delete(cache.keys().next().value);
    return value;
  }
  function project(id) {
    const snapshot=store.read(id), payload=entry(snapshot.revision).descriptor;
    return {...snapshot,preview:{...payload,url:urlFor(id,payload)}};
  }
  const server=http.createServer(async(req,res)=>{
    try {
      const origin=`http://127.0.0.1:${server.address().port}`;
      requireEdit(req.headers.host===new URL(origin).host && (!req.headers.origin||req.headers.origin===origin),
        'wrong_origin','Редактор доступен только с локального адреса.');
      const url=new URL(req.url,origin);
      if(req.method==='GET'&&Object.hasOwn(assets,url.pathname)){
        const asset=assets[url.pathname];
        return bytes(res,200,fs.readFileSync(asset.file),asset.type);
      }
      if(req.method==='GET'&&url.pathname==='/budget.js') return bytes(res,200,fs.readFileSync(budgetClient),'text/javascript');
      if(url.pathname==='/api/architecture/projects'){
        if(req.method==='GET') return json(res,200,{projects:store.list(),presets,architect:{examples:architect.examples}});
        if(req.method==='POST'){
          const input=await body(req);
          requireEdit(fields(input,['name','houseSpec','rates'])||fields(input,['name','houseSpec','rates','generation']),
            'bad_parameters','Укажите название, исходный HouseSpec и тарифы.');
          return json(res,201,project(store.create(input.name,input.houseSpec,input.rates,input.generation)));
        }
      }
      const match=url.pathname.match(projectRoute);
      if(match){
        const [,id,operation]=match;
        if(req.method==='GET'&&!operation) return json(res,200,project(id));
        if(req.method==='POST'&&operation){
          const input=await body(req);
          const parameter={edit:'command',restore:'targetRevision',proposals:'text',confirm:'proposalId','factory-request':'exporterRevision'}[operation];
          requireEdit(fields(input,['baseRevision',parameter]) &&
            typeof input.baseRevision==='string' && /^[0-9a-f]{64}$/.test(input.baseRevision),
          'bad_parameters','Укажите текущую версию и параметры операции.');
          if(operation==='proposals') return json(res,200,await architect.propose(id,input.baseRevision,input.text));
          if(operation==='confirm'){
            requireEdit(typeof input.proposalId==='string'&&/^[0-9a-f-]{36}$/.test(input.proposalId),
              'bad_parameters','Укажите идентификатор предложения.');
            store.confirm(id,input.baseRevision,input.proposalId);
            return json(res,200,project(id));
          }
          if(operation==='factory-request'){
            const revision=store.current(id,input.baseRevision);
            requireEdit(revision.parent!==null,'unchanged_project','Сохраните изменение перед подготовкой нового задания.');
            return json(res,200,factoryRequest(revision,input.exporterRevision));
          }
          if(operation==='edit') store.edit(id,input.baseRevision,input.command);
          else {
            requireEdit(typeof input.targetRevision==='string'&&/^[0-9a-f]{64}$/.test(input.targetRevision),
              'bad_parameters','Укажите версию проекта для восстановления.');
            store.restore(id,input.baseRevision,input.targetRevision);
          }
          return json(res,200,project(id));
        }
      }
      const scene=url.pathname.match(previewRoute);
      if(req.method==='GET'&&scene){
        const [,projectId,revisionId,version]=scene;
        store.read(projectId);
        const revision=store.getRevision(projectId,revisionId), payload=entry(revision);
        requireEdit(payload.descriptor.assetVersion===version,'revision_not_found','Этот 3D-комплект не соответствует версии.');
        payload.html??=renderPreview(revision,payload).catch(error=>{delete payload.html;throw error;});
        const download=url.searchParams.has('download')?{'Content-Disposition':`attachment; filename="IRGE-${revisionId.slice(0,12)}.html"`}:{};
        return bytes(res,200,await payload.html,'text/html',download);
      }
      return json(res,404,{code:'not_found',message:'Страница не найдена.'});
    } catch(error){
      if(error instanceof EditError){
        const status=STALE.has(error.code)?409:error.code==='wrong_origin'?403:error.code.endsWith('not_found')?404:422;
        return json(res,status,{code:error.code,message:error.message,details:error.details});
      }
      console.error(error);
      return json(res,500,{code:'internal_error',message:'Редактор не смог выполнить запрос.'});
    }
  });
  return server;
}
if(require.main===module){
  const [backend,filename,...seedFiles]=process.argv.slice(2);
  if(!backend||!filename) throw Error('node integration/architecture/server.cjs <packaged-backend-folder> <workspace.sqlite> [house-spec.json ...]');
  const dir=path.resolve(backend);
  const editor=createEditor(require(path.join(dir,'house-spec.cjs')));
  const store=openStore(path.resolve(filename),editor);
  if(!store.list().length){
    seedFiles.forEach((file,i)=>{
      const input=JSON.parse(fs.readFileSync(file,'utf8'));
      const spec=input.houseSpec??input;
      store.create(`Дом ${i+1} · ${spec.brief.area} м²`,spec,{},input.generation);
    });
  }
  const port=Number(process.env.IRGE_ARCH_PORT??19165);
  const server=createServer(store);
  server.listen(port,'127.0.0.1',()=>console.log(`IRGE Architecture · http://127.0.0.1:${server.address().port}`));
  server.once('close',()=>store.close());
}
module.exports={createServer};
