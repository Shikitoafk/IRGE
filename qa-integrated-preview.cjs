'use strict';

const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const [backendDirectory, assetsDirectory, port = '8088'] = process.argv.slice(2);
if(!backendDirectory||!assetsDirectory){
 throw Error('Usage: node qa-integrated-preview.cjs <Backend & AI checkout> <factory examples directory> [port]');
}

const {createServer}=require(path.resolve(backendDirectory,'server.cjs'));
const backend=createServer(':memory:',{houseAssetsDir:path.resolve(assetsDirectory)});
const types={
 '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
 '.css':'text/css; charset=utf-8','.webp':'image/webp','.mp4':'video/mp4',
 '.woff':'font/woff','.bin':'application/octet-stream'
};

const preview=http.createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://localhost');
 if(pathname.startsWith('/api/')){
  backend.emit('request',req,res);
  return;
 }
 const index=pathname==='/';
 const filename=path.resolve(__dirname,index?'index.html':'.'+pathname);
 const relative=path.relative(__dirname,filename);
 const type=types[path.extname(filename)];
 if(relative.startsWith('..')||path.isAbsolute(relative)||!type||!['GET','HEAD'].includes(req.method)){
  res.writeHead(404).end();
  return;
 }
 try{
  let body=await fs.readFile(filename);
  if(index)body=Buffer.from(body.toString('utf8').replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled">'));
  res.writeHead(200,{'content-type':type,'content-length':body.length,'cache-control':'no-store'});
  res.end(req.method==='HEAD'?undefined:body);
 }catch{
  res.writeHead(404).end();
 }
});

preview.listen(Number(port),'127.0.0.1',()=>console.log(`IRGE integrated QA: http://127.0.0.1:${port}`));
