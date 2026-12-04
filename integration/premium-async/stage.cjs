'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

function patch(file, changes) {
  let code = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  for (const [match, change] of changes) {
    assert.equal(code.split(match).length,2,'Unexpected source in ' + file + ' near ' + match.slice(0,80));
    code = code.replace(match, () => change);
  }
  fs.writeFileSync(file,code);
}

function main(sourceArg, outputArg, targetStyle, viewerArg) {
  assert(sourceArg && outputArg, 'Usage: node stage.cjs <extracted 73d432a software> <new local directory>');
  const source = path.resolve(sourceArg), output = path.resolve(outputArg);
  const release = JSON.parse(fs.readFileSync(path.join(source,'RELEASE.json')));
  assert.equal(release.source,'73d432a56f50e40e09c916fe608f54581876eb9e');
  const inventory = readChecksums(source);
  for (const [name, expected] of inventory) assert.equal(hashFile(source,name),expected,'Unexpected bundled file: '+name);
  execFileSync(process.execPath,[path.join(__dirname,'../pilot6-five/stage-performance.cjs'),source,output],{stdio:'inherit'});
  const backend = path.join(output,'release/backend'), site = path.join(output,'release/site');
  fs.copyFileSync(path.join(__dirname,'offers.cjs'),path.join(backend,'premium-offers.cjs'));
  fs.copyFileSync(path.join(__dirname,'browser.js'),path.join(site,'premium-generation.js'));
  patch(path.join(output,'server.cjs'),[
    ["const host = process.env.HOST ?? '127.0.0.1';",`const host = process.env.HOST ?? '127.0.0.1';
const mode = process.env.IRGE_PREMIUM_MODE || 'demo';
if (!['demo','live'].includes(mode) || !['127.0.0.1','::1','localhost'].includes(host) || process.env.RAILWAY_ENVIRONMENT_ID) {
  throw Error('Premium asynchronous mode currently requires a local loopback server');
}
if (mode === 'live' && !process.env.IRGE_LAUNCH_ID) throw Error('Use the local launcher for live generation');`],
    ['const generation = createGeneration(factoryDirectory && path.resolve(factoryDirectory), previews);',
      'let premium;\nconst generation = createGeneration(factoryDirectory && path.resolve(factoryDirectory), previews, () => premium?.health().canSubmit === true);'],
    ['{ houseAssetsDir: preferred, generation, learned }','{ houseAssetsDir: preferred, generation, learned, premiumOffers: () => premium }'],
    ['const server = http.createServer(async (req, res) => {',`const { createOffers } = require('./release/backend/premium-offers.cjs');
const match = require('./release/backend/match-cache.js');
const { validId } = require('./release/backend/unique-offer.js');
premium = createOffers({ mode, database, demoRequest: ${JSON.stringify(release.demo.requestId)}, generation,
  outbox: process.env.IRGE_DEVELOPMENT_OUTBOX === '1',
  workers: { launchId: process.env.IRGE_LAUNCH_ID,
    blender: factoryDirectory && path.join(factoryDirectory,'blender-worker.json'),
    capture: process.env.IRGE_PREVIEW_DIR && path.join(process.env.IRGE_PREVIEW_DIR,'capture-worker.json') },
  prepared: { resolve: spec => detailedBundle(spec.hash)?.generated === false },
  matchKey: request => validId(request?.requestId) && match.normalize(request.brief, request.options).key + '|' + request.requestId
});

const server = http.createServer(async (req, res) => {`],
    ["    res.setHeader('x-irge-generation', generation.availability());",`    const available = premium.health().canSubmit ? 'online' : 'offline';
    res.setHeader('x-irge-generation', available);
    if (await premium.http(req,res,pathname)) return;`],
    ['pbr: upgraded, generation: generation.availability()', 'pbr: upgraded, generation: available'],
    ["  ' · ' + upgraded + ' PBR bundles · worker ' + generation.availability() + ' · SQLite ' + database));",
      "  ' · ' + upgraded + ' PBR bundles · generation ' + (premium.health().canSubmit ? 'ready' : 'unavailable') + ' · SQLite ' + database));"],
    ['  generation.close();','  premium.close();\n  generation.close();'],
    ['function shutdown() { montage.close(); server.close(); }',`let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  montage.close();
  server.close();
}`],
    ["pathname === '/competition-offer.js' && process.env.IRGE_DEMO_OFFER !== '1'", "pathname === '/competition-offer.js' && mode !== 'demo'"]
  ]);
  patch(path.join(backend,'server.cjs'),[
    ['{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR,generation,learned=null}={}',
      '{houseAssetsDir=process.env.IRGE_HOUSE_ASSETS_DIR,generation,learned=null,premiumOffers}={}'],
    ['    const result=matchResponse(raw,archive,offers,offer.resolve,learned);',`    const premium = premiumOffers?.();
    const rejected = premium?.admit(raw);
    if (rejected) return rejected;
    const result=matchResponse(raw,archive,offers,offer.resolve,learned);`],
    ['     return [200,{...result[1],houseJobs:generation.prepareOffer(result[1],houseAssets)}];',
      '     const prepared = {...result[1],houseJobs:generation.prepareOffer(result[1],houseAssets)};\n     return [200,premium ? premium.attach(raw,prepared) : prepared];']
  ]);
  patch(path.join(output,'start-local.cjs'),[
    ["const { spawn } = require('node:child_process');","const { spawn } = require('node:child_process');\nconst { randomUUID } = require('node:crypto');"],
    ['    ...process.env,','    ...process.env, IRGE_PREMIUM_MODE: demo ? \'demo\' : \'live\', IRGE_LAUNCH_ID: randomUUID(), IRGE_CPU_CAPTURE: \'1\','],
    ["stdio: file === 'server.cjs' ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit'","stdio: ['inherit', 'inherit', 'inherit', 'ipc']"],
    ['    child.on(\'exit\', code => stop(code ?? 1));',`    child.on('exit', code => {
      if (child === children[0]) stop(code ?? 1);
      else if (!stopping) console.error('Generation worker exited. New requests are paused; saved offers remain available.');
    });`],
    ["  console.log('IRGE · ' + url);",`  if (demo) console.log('IRGE demo · ' + url + '?competition=rehearsal');
  else void waitForWorkers(url);`],
    ["  if (demo) console.log('Competition rehearsal · ' + url + '?competition=rehearsal');\n",''],
    ['try { main(); }',`async function waitForWorkers(url) {
  for (let remaining = 30; remaining > 0; remaining--) {
    try {
      const response = await fetch(url + 'api/generation-health', { signal: AbortSignal.timeout(800) });
      if (response.ok && (await response.json()).canSubmit) { console.log('IRGE ready · ' + url); return; }
    } catch { /* The API and workers start concurrently. */ }
    await new Promise(resolve => setTimeout(resolve,1000));
  }
  console.error('Generation did not become ready. Open the local page for saved offers and diagnostics.');
}

try { main(); }`]
  ]);
  patch(path.join(output,'integration/capture-house-previews.cjs'),[
    ['async function watch(factory,output,capture){','async function watch(factory,output,capture,connected){'],
    [" process.once('SIGINT',stop);process.once('SIGTERM',stop);"," process.once('SIGINT',stop);process.once('SIGTERM',stop);process.once('disconnect',stop);"],
    ['  if(fetching||stopping)return;','  if(!connected())stopping=true;\n  if(fetching||stopping)return;'],
    ['   await fs.rename(tmp,file);',`   for(let attempt=0;;attempt++){
    try{await fs.rename(tmp,file);break;}
    catch(error){if(!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt===5)throw error;await delay(40);}
   }`],
    ['   await writeMarker(heartbeat,{expiresAt:Date.now()+25000});','   await writeMarker(heartbeat,{launchId:process.env.IRGE_LAUNCH_ID,expiresAt:Date.now()+25000});'],
    ['  if(watching)await watch(directories[0],output,capture);',`  if(watching){
   if(process.env.IRGE_LAUNCH_ID){
    const probe=await browser.newPage();
    try{assert(await probe.evaluate(()=>Boolean(document.createElement('canvas').getContext('webgl2'))),'Capture worker requires WebGL2');}
    finally{await probe.close();}
   }
   await watch(directories[0],output,capture,()=>browser.isConnected());
  }`]
  ]);
  if (targetStyle === 'contemporary') installContemporaryBrowser(output, viewerArg);
  else {
    assert(!targetStyle, 'Unknown visual package');
    installBrowser(site);
  }
  const guide = fs.readFileSync(path.join(__dirname,'README.md'),'utf8').replace('../pilot6-five/PERFORMANCE.md',
    'https://github.com/Shikitoafk/IRGE/blob/0ac5ebf591fdb406fff7c0b35fe2083cdd8f8a41/integration/pilot6-five/PERFORMANCE.md');
  fs.writeFileSync(path.join(output,'PREMIUM_ASYNC.md'),guide);
  const metadataFile = path.join(output,'RELEASE.json');
  const metadata = JSON.parse(fs.readFileSync(metadataFile,'utf8'));
  fs.writeFileSync(metadataFile,JSON.stringify({...metadata,premiumAsync:'local-only'},null,2)+'\n');
  const files = fs.readdirSync(output,{recursive:true,withFileTypes:true}).filter(item => item.isFile())
    .map(item => path.relative(output,path.join(item.parentPath,item.name)).replaceAll('\\','/'))
    .filter(name => name !== 'SHA256SUMS');
  const sums = files.sort().map(name => `${hashFile(output,name)}  ${name}`);
  fs.writeFileSync(path.join(output,'SHA256SUMS'),sums.join('\n')+'\n');
}

function installContemporaryBrowser(output, viewerArg) {
  const source = path.resolve(__dirname,'../..');
  const site = path.join(output,'release/site');
  const viewer = path.resolve(viewerArg);
  const expectedViewer = '5bac4b9496a79720c813b4ee9639e6ebbf575cf30f8efe5281bc4e26ec5d6a09';
  assert.equal(hashFile(path.dirname(viewer),path.basename(viewer)),expectedViewer,'Unexpected themed viewer SHA-256');
  for (const name of ['index.html','app.js','assistant.js','offer-gallery.js','architecture.css','architecture-motion.js']) {
    fs.copyFileSync(path.join(source,name),path.join(site,name));
  }
  fs.cpSync(path.join(source,'assets/ui'),path.join(site,'assets/ui'),{recursive:true});
  const captureViewer = path.join(output,'release','viewer-capture.html');
  fs.copyFileSync(path.join(site,'viewer/irge.html'),captureViewer);
  fs.copyFileSync(viewer,path.join(site,'viewer/irge.html'));
  patch(path.join(output,'integration/capture-house-previews.cjs'),[
    ["await fs.readFile(path.join(site,'viewer',file))",
     "await fs.readFile(file==='irge.html'?path.join(site,'..','viewer-capture.html'):path.join(site,'viewer',file))"]
  ]);
  fs.copyFileSync(path.join(source,'DESIGN.md'),path.join(output,'DESIGN.md'));
  fs.copyFileSync(path.join(source,'integration/competition-final/README.md'),path.join(output,'README.md'));
  fs.copyFileSync(path.join(source,'integration/competition-final/offline-index.html'),path.join(output,'offline/index.html'));
  fs.copyFileSync(path.join(source,'integration/premium-async/RESULTS.md'),path.join(output,'LIVE-85-RESULTS.md'));
  fs.copyFileSync(path.join(source,'integration/competition-final/verify-contemporary.cjs'),path.join(output,'integration/competition-final/verify-contemporary.cjs'));
  const blocked = /<script src="(?:catalogue-engine\.js|hybrid-catalogue\.js|match-cache\.js|unique-offer\.js|catalogue-ui\.js)"><\/script>/g;
  const html = path.join(site,'index.html');
  fs.writeFileSync(html,fs.readFileSync(html,'utf8').replace(blocked,''));
  patch(html,[
    ['<html lang="ru">','<html lang="ru" data-plan-server="enabled" data-asset-variants="enabled">'],
    ['</head>','<meta name="referrer" content="no-referrer"></head>'],
    ['<script src="assistant.js"></script>','<script src="competition-offer.js"></script><script src="premium-generation.js"></script><script src="assistant.js"></script>'],
    ['<script src="site-photo.js"></script>','<script src="site-montage-hq.js"></script><script src="site-photo-hq.js"></script><script src="site-photo.js"></script>']
  ]);
  const metadataFile = path.join(output,'RELEASE.json');
  const metadata = JSON.parse(fs.readFileSync(metadataFile,'utf8'));
  const revision = execFileSync('git',['-c','safe.directory='+source.replaceAll('\\','/'),'-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  fs.writeFileSync(metadataFile,JSON.stringify({
    ...metadata,
    source:revision,
    premiumFrontend:'f9cf5f0b154abcd0e634daca62bc5dfa770b888b',
    premiumAsyncSource:'538099de93d02205fe17c17157e0f5bbcd4853b4',
    hostedViewerSource:'7cb9b781e53ffa46600abe6fa0b5ae562eeff5f1',
    viewerSha256:expectedViewer
  },null,2)+'\n');
}

function hashFile(directory,name) {
  return createHash('sha256').update(fs.readFileSync(path.join(directory,name))).digest('hex');
}

function readChecksums(directory) {
  const manifest = path.join(directory,'SHA256SUMS');
  return new Map(fs.readFileSync(manifest,'utf8').trimEnd().split(/\r?\n/).map(line => {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    assert(match,'Invalid bundled checksum line');
    const [,expected,name] = match;
    assert(!path.isAbsolute(name) && !name.includes(':') && !name.split(/[\\/]/).includes('..'),'Invalid bundled checksum path');
    return [name,expected];
  }));
}

function installBrowser(site) {
  patch(path.join(site,'index.html'),[
    ['</head>','<meta name="referrer" content="no-referrer"></head>'],
    ['<script src="assistant.js"></script>','<script src="premium-generation.js"></script>\n<script src="assistant.js"></script>']
  ]);
  patch(path.join(site,'assistant.js'),[
    [" document.body.dataset.competition=String(competitionMode);",` document.body.dataset.competition=String(competitionMode);
 if(demo&&!rehearsal){
  for(const id of ['guidedBrief','writtenBrief','offerEdit','resetProject']){
   const control=e(id);
   control.hidden=true;control.disabled=true;
  }
  const note=document.createElement('p');
  note.className='competition-note';
  note.textContent='Демонстрационный режим. Доступны только заранее подготовленные проекты.';
  const link=document.createElement('a');
  link.href='?competition=rehearsal';link.textContent='Открыть демо-анкету';
  e('guidedBrief').parentElement.append(note,link);
 }`],
    ["  if(rehearsal&&['area','bed','bath','utility','width','depth','allowRotation'].every(key=>brief[key]===demo[key])){\n   brief.requestId=demo.requestId;\n  }",`  if(demo){
   if(!rehearsal||!['area','bed','bath','utility','width','depth','allowRotation'].every(key=>brief[key]===demo[key])){
    if(!home.open)openIntake();
    e('intakeLimitsError').textContent='Для этой анкеты в демонстрации нет подготовленных домов. Проверьте параметры примера.';
    return;
   }
   brief.requestId=demo.requestId;
  }`],
    ["   fetch('/api/plans/match',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({brief:{area:q.area,bed:q.bed,bath:q.bath,utility:q.utility},options:settings,requestId:q.requestId})})",
      '   IRGEPremium.match(q,settings)'],
    ["     if(!r.ok)throw Error('match service unavailable');",`     if(!r.ok){
      const message = (await r.json().catch(()=>null))?.error;
      if (message==='demo_read_only'){matchFailure('Демонстрация открывает только подготовленные дома. Запустите IRGE с Blender для новой анкеты.');return;}
      if (message==='generation_workers_unavailable'){matchFailure('Генерация временно недоступна. Анкета сохранена.',()=>showResult(announce,animate,preferred));return;}
      throw Error('match service unavailable');
     }`],
    ['     finish(match);','     finish(match);\n     IRGEPremium.track(match);'],
    ["  document.addEventListener('DOMContentLoaded',()=>{\n   if(prepared&&openBrief(demo,false,true,true))return;\n   if(rehearsal){showEntry();openIntake(true);return;}",`  document.addEventListener('DOMContentLoaded',async()=>{
   const restored = await IRGEPremium.reopen();
   if(restored && openBrief(restored,false,true,true))return;
   if(prepared&&openBrief(demo,false,true,true))return;
   if(rehearsal){showEntry();openIntake(true);return;}
   if(demo){showEntry();return;}`]
  ]);
  patch(path.join(site,'app.js'),[
    ["  controls.exterior.textContent=inExplorer?'Снаружи':canExplore?'Открыть 3D':'Технический 3D';","  controls.exterior.textContent=inExplorer?'Снаружи':'Открыть 3D';"],
    ["state==='checking'?'Открыть 3D':'Открыть техническую 3D-модель'","'Открыть 3D'"],
    ["  const blocked=inExplorer&&selectedView!=='plan'&&technicalStates.has(state)&&\n   (Boolean(offerKey)||state==='failed'&&assetVariants)&&!technicalAccepted;",
      "  const blocked=selectedView!=='plan'&&!live;"],
    ['  technicalView.hidden=!blocked;','  technicalView.hidden=true;'],
    ["  fallback.hidden=blocked||!['walk','fly'].includes(selectedView)||!technicalStates.has(state);","  fallback.hidden=true;"],
    ["   technical:'Доступна техническая модель.',","   technical:'Детальная модель недоступна для этой планировки.',"],
    [" fallback.onclick=technicalNavigation;"," fallback.remove();\n technicalView.remove();"]
  ]);
  patch(path.join(site,'offer-gallery.js'),[
    ['  progress.hidden=false;progress.max=nodes.size;progress.value=ready;',
      "  if(window.IRGEPremium.usesProgress(offer)){document.dispatchEvent(new Event('irge:offer-image'));return;}\n  progress.hidden=false;progress.max=nodes.size;progress.value=ready;"],
    ["  title.textContent='Готовим ваши дома';browse.hidden=false;","  title.textContent='Готовим ваши дома';browse.hidden=window.IRGEPremium.usesProgress(offer);"],
    [' return {loading,error,present,close,pair,mode:()=>page.dataset.preview};',' return {loading,error,present,close,pair,openReady:()=>openGallery(false),mode:()=>page.dataset.preview};']
  ]);
  fs.appendFileSync(path.join(site,'onboarding.css'), '\n' +
    '#resultViewer[data-scene-blocked=true] #view{visibility:hidden}\n' +
    '#premiumGeneration{display:grid;gap:.65rem;margin-top:1.25rem}\n' +
    '#premiumGeneration [hidden]{display:none}\n' +
    '#premiumGeneration form{display:grid;gap:.65rem;max-width:30rem}\n');
}

try { main(...process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
