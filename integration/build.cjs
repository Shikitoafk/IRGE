'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {pack}=require('../viewer/source/package-viewer.cjs');
const manifests=require('./graphics-manifests.json');

const root=path.join(__dirname,'..');
const [backendArg,graphicsArg,referenceArg]=process.argv.slice(2);
const output=path.join(root,'dist');
const demo=path.join(output,'IRGE-PBR-Demo');
const frozen='87304ccfe31e599b21ed7fe450e45cae627de535';
const formats=new Set(['.html','.js','.css','.webp','.mp4','.woff']);
const runGit=(dir,...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();

async function main() {
  if(!backendArg||!graphicsArg||!referenceArg) throw Error('Usage: node integration/build.cjs <backend> <PBR assets> <reference examples>');
  const [backend,graphics,reference]=[backendArg,graphicsArg,referenceArg].map(dir=>path.resolve(dir));
  assert.equal(runGit(backend,'rev-parse','HEAD'),frozen);
  runGit(backend,'diff','--exit-code',frozen,'--');
  const {createAssetStore}=require(path.join(backend,'house-assets.cjs'));
  const pbrStore=createAssetStore(graphics),refStore=createAssetStore(reference);
  const website=path.join(demo,'site');
  const offline=path.join(output,'offline');
  await fs.mkdir(website,{recursive:true});
  await fs.mkdir(offline,{recursive:true});
  for(const entry of await fs.readdir(root,{withFileTypes:true})) {
    if(!entry.isFile()||!formats.has(path.extname(entry.name))||entry.name.startsWith('IRGE - ')) continue;
    await fs.copyFile(path.join(root,entry.name),path.join(website,entry.name));
  }
  for(const dir of ['panoramas','viewer']) {
    await fs.mkdir(path.join(website,dir),{recursive:true});
    for(const file of await fs.readdir(path.join(root,dir),{withFileTypes:true})) {
      if(file.isFile()) await fs.copyFile(path.join(root,dir,file.name),path.join(website,dir,file.name));
    }
  }
  await fs.copyFile(path.join(root,'typography-license.txt'),path.join(website,'typography-license.txt'));
  const index=path.join(website,'index.html');
  const html=await fs.readFile(index,'utf8');
  assert(html.includes('<html lang="ru">'));
  await fs.writeFile(index,html.replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled" data-asset-variants="enabled">'));
  const backendOut=path.join(demo,'backend');
  await fs.mkdir(backendOut,{recursive:true});
  for(const file of runGit(backend,'ls-files').split(/\r?\n/)) {
    if(!file.includes('/')&&/\.(?:cjs|js|json)$/.test(file)&&!/^test/.test(file)) await fs.copyFile(path.join(backend,file),path.join(backendOut,file));
  }
  for(const {area,manifest} of manifests) {
    const hash=manifest.geometryHash;
    const full='house-'+hash,short='house-'+hash.slice(0,12);
    const modern=pbrStore.find(hash),classic=refStore.find(hash);
    assert(modern&&classic,`Assets available for ${area} m²`);
    assert.deepEqual(modern.spec,classic.spec);
    const published=JSON.parse(await fs.readFile(path.join(graphics,full,'house-assets.json'),'utf8'));
    assert.deepEqual(published,manifest,`Expected graphics revision for ${area} m²`);
    const modernDir=path.join(demo,'assets','pbr',full);
    await fs.cp(path.join(graphics,full),modernDir,{recursive:true});
    await fs.cp(path.join(reference,short),path.join(demo,'assets','reference',short),{recursive:true});
    await pack('factory',modernDir,path.join(offline,`IRGE-${area}-PBR.html`));
    await pack('factory',path.join(reference,short),path.join(offline,`IRGE-${area}-Reference.html`));
  }
  await fs.copyFile(path.join(root,'viewer','irge-118.html'),path.join(offline,'IRGE-118-Laboratory.html'));
  await fs.copyFile(path.join(__dirname,'serve.cjs'),path.join(demo,'serve.cjs'));
  await fs.copyFile(path.join(__dirname,'graphics-manifests.json'),path.join(demo,'graphics-manifests.json'));
  await fs.copyFile(path.join(__dirname,'ASSET-SOURCES.md'),path.join(demo,'ASSET-SOURCES.md'));
  await fs.copyFile(path.join(__dirname,'DEMO.md'),path.join(demo,'README.md'));
  await fs.copyFile(path.join(__dirname,'Start IRGE.cmd'),path.join(demo,'Start IRGE.cmd'));
  console.log(demo);
}

main().catch(error=>{console.error(error);process.exitCode=1;});
