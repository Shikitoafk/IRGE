'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const [graphicsArg,backendArg,outputArg,frontendArg]=process.argv.slice(2);
assert(graphicsArg&&backendArg&&outputArg,
  'Usage: node integration/package-customer-rc.cjs <extracted Graphics RC> <customer Backend checkout> <new output directory> [Frontend checkout]');
const source=path.resolve(graphicsArg),output=path.resolve(outputArg);
const baseline=JSON.parse(fs.readFileSync(path.join(source,'RELEASE.json'),'utf8'));
const graphics='2249a380b828dc6e5401482748d8ad4c8bb73e4d';
assert.equal(baseline.source,graphics);
assert.equal(baseline.backend,'87304ccfe31e599b21ed7fe450e45cae627de535');
assert(!fs.existsSync(output),'Use a new dedicated output directory');

const packager=path.resolve(backendArg,'integration/customer-generation/package.cjs');
const {install}=require(packager);
fs.mkdirSync(output,{recursive:true});
for(const entry of ['release','server.cjs','smoke.cjs','Dockerfile','railway.toml','.dockerignore']){
  fs.cpSync(path.join(source,entry),path.join(output,entry),{recursive:true});
}

const site=path.join(output,'release/site');
const frontend=frontendArg?path.resolve(frontendArg):path.resolve(__dirname,'..');
for(const name of ['app.js','onboarding.css']) {
  fs.copyFileSync(path.join(frontend,name),path.join(site,name));
}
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
const readme=path.join(__dirname,'CUSTOMER_GENERATION.md');
if(fs.existsSync(readme)) fs.copyFileSync(readme,path.join(output,'README.md'));
const metadata={...baseline,graphicsBaseline:graphics,customerGeneration:'customer-pbr-v1'};
fs.writeFileSync(path.join(output,'RELEASE.json'),JSON.stringify(metadata,null,2)+'\n');
console.log(output);
