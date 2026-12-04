'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const [graphicsArg,backendArg,outputArg,exporterArg,previewsArg,offlineArg]=process.argv.slice(2);
assert(graphicsArg&&backendArg&&outputArg&&exporterArg,
  'Usage: node integration/package-customer-rc.cjs <extracted Graphics RC> <customer Backend checkout> <new output directory> <PBR exporter checkout> [prepared previews] [offline fallback]');
const source=path.resolve(graphicsArg),output=path.resolve(outputArg);
const baseline=JSON.parse(fs.readFileSync(path.join(source,'RELEASE.json'),'utf8'));
const graphics='2249a380b828dc6e5401482748d8ad4c8bb73e4d';
assert.equal(baseline.source,graphics);
assert.equal(baseline.backend,'87304ccfe31e599b21ed7fe450e45cae627de535');
assert(!fs.existsSync(output),'Use a new dedicated output directory');
const exporter=path.resolve(exporterArg);
const exporterRevision='5f136af5e67d8b87b908c8322749736942663dcd';
const exporterFiles=['export_pbr.py','furnish.py','library.py'];
const exporterGit=(...args)=>execFileSync('git',['-c','safe.directory='+exporter.replaceAll('\\','/'),'-C',exporter,...args],{encoding:'utf8'}).trim();
assert.equal(exporterGit('rev-parse','HEAD'),exporterRevision);
exporterGit('diff','--exit-code',exporterRevision,'--',...exporterFiles);

const packager=path.resolve(backendArg,'integration/customer-generation/package.cjs');
const {install}=require(packager);
const backend=path.resolve(backendArg);
const backendGit=(...args)=>execFileSync('git',['-c','safe.directory='+backend.replaceAll('\\','/'),'-C',backend,...args],{encoding:'utf8'}).trim();
const previewBackend=backendGit('rev-parse','HEAD');
backendGit('merge-base','--is-ancestor','4f35c3388e0108ab85d1cd52e5ee4e5b315752a0','HEAD');
backendGit('diff','--exit-code','HEAD','--','integration/customer-generation');
fs.mkdirSync(output,{recursive:true});
for(const entry of ['release','server.cjs','smoke.cjs','Dockerfile','railway.toml','.dockerignore']){
  fs.cpSync(path.join(source,entry),path.join(output,entry),{recursive:true});
}
fs.mkdirSync(path.join(output,'exporter'));
for(const file of exporterFiles) fs.copyFileSync(path.join(exporter,file),path.join(output,'exporter',file));
fs.copyFileSync(path.join(__dirname,'start-local.cjs'),path.join(output,'start-local.cjs'));

const site=path.join(output,'release/site');
const frontend=path.resolve(__dirname,'..');
for(const name of ['engine.js','panorama-plan.js','integration/capture-house-previews.cjs','viewer/source/contract.cjs',
  'viewer/source/site-montage.js','viewer/source/build-site-montage.cjs','viewer/source/package.json','viewer/source/package-lock.json']){
  const file=path.join(output,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.copyFileSync(path.join(frontend,name),file);
}
for(const name of ['playwright-core','three','esbuild','@esbuild']){
  const dependency=path.join('viewer/source/node_modules',name);
  fs.cpSync(path.join(frontend,dependency),path.join(output,dependency),{recursive:true});
}
const previews=path.join(output,'prepared-previews');
fs.mkdirSync(previews);
if(previewsArg){
  for(const {manifest} of JSON.parse(fs.readFileSync(path.join(output,'release/graphics-manifests.json'),'utf8'))){
    const hash=manifest.geometryHash;
    fs.cpSync(path.join(previewsArg,hash),path.join(previews,hash),{recursive:true,errorOnExist:true,force:false});
  }
}
if(offlineArg){
  assert(fs.statSync(path.join(offlineArg,'index.html')).isFile(),'Use the extracted competition fallback');
  fs.cpSync(path.resolve(offlineArg),path.join(output,'offline'),{recursive:true});
}
for(const name of ['app.js','assistant.js','onboarding.js','onboarding.css','budget.js','budget-ui.js','offer-gallery.js','site-photo.js']) {
  fs.copyFileSync(path.join(frontend,name),path.join(site,name));
}
execFileSync(process.execPath,[path.join(frontend,'viewer/source/build-site-montage.cjs'),path.join(site,'viewer/site-montage.js')],{stdio:'inherit'});
const html=fs.readFileSync(path.join(frontend,'index.html'),'utf8');
assert(html.includes('<html lang="ru">'));
const hidden=new Set(['catalogue-engine.js','hybrid-catalogue.js','match-cache.js','unique-offer.js','catalogue-ui.js']);
const host=html.replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled" data-asset-variants="enabled">')
  .replace(/<script src="([^"]+)"><\/script>/g,(tag,src)=>hidden.has(src)?'':tag);
fs.writeFileSync(path.join(site,'index.html'),host);
install(output);
const smoke=path.join(output,'smoke.cjs');
const oldNotice="  assert.match(index, /Генерация новых 3D-моделей временно недоступна/);";
const smokeSource=fs.readFileSync(smoke,'utf8');
assert(smokeSource.includes(oldNotice),'Unexpected Graphics RC smoke source');
fs.writeFileSync(smoke,smokeSource.replace(oldNotice,"  assert.match(index, /Попробовать демо/);"));
const readme=path.join(__dirname,'UNIFIED_COMPETITION.md');
if(fs.existsSync(readme)) fs.copyFileSync(readme,path.join(output,'README.md'));
fs.copyFileSync(path.join(__dirname,'SITE_PHOTOMONTAGE.md'),path.join(output,'SITE_PHOTOMONTAGE.md'));
const sourceRevision=execFileSync('git',['-c','safe.directory='+frontend.replaceAll('\\','/'),'-C',frontend,'rev-parse','HEAD'],
  {encoding:'utf8'}).trim();
const metadata={...baseline,source:sourceRevision,graphicsBaseline:graphics,customerGeneration:'customer-pbr-v1',exporter:exporterRevision,
  galleryBaseline:'d0913a1cb965bf8fba1948472dbe00c857fc5efc',photomontage:'3c534944617f69a27441f772cce44bb4c188d72d',previewBackend,
  offlineFallback:Boolean(offlineArg)};
fs.writeFileSync(path.join(output,'RELEASE.json'),JSON.stringify(metadata,null,2)+'\n');
console.log(output);
