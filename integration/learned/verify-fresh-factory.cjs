'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {setTimeout:delay} = require('node:timers/promises');

const description = 'Нас четверо, 151,47 м², 4 спальни, 2 санузла, без котельной. 13,80 × 12,66 м, поворот разрешён.';
const request = {
  brief: {area:151.47,bed:4,bath:2,utility:false},
  options: {width:13.8,depth:12.66,allowRotation:true},
  requestId: 'p0-learned-factory-20261204-0',
};
const expectedHash = 'bc088b6dec7f42fa4e777979fdf4d73bf5b21caf625ad627d3edfddfed8d93f4';

async function waitForFactory(origin, initial, post, selection) {
  assert(['generation_queued','generation_running'].includes(initial.status),
    'Start a fresh preview with the shared Factory worker online');
  const id = initial.job?.id;
  assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(initial.job.geometryHash,expectedHash);
  const repeated = await post('/api/houses/resolve',selection);
  assert.equal(repeated.status,200);
  const repeatedSelection = await repeated.json();
  assert.equal(repeatedSelection.job?.id,id,'Re-resolving an active selection must reuse its Factory job');
  const observed = [];
  const deadline = Date.now()+12*60*1000;
  for (let job=initial.job; Date.now()<deadline;) {
    assert.equal(job.id,id);
    assert.equal(job.geometryHash,expectedHash);
    const state = [job.status,job.stage];
    if (state.join()!==observed.at(-1)?.join()) observed.push(state);
    if (job.status==='failed') throw Error('The shared Factory job failed at '+job.stage);
    if (job.status==='ready') {
      const selected = await post('/api/houses/resolve',selection);
      assert.equal(selected.status,200);
      const resolved = await selected.json();
      assert.equal(resolved.status,'asset');
      assert.equal(resolved.assetProfile,'pbr');
      assert.equal(resolved.geometryHash,expectedHash);
      assert.deepEqual(resolved.houseSpec,initial.houseSpec);
      assert.deepEqual(resolved.generation,initial.generation);
      return {resolved,proof:{id,observed}};
    }
    assert(['queued','running'].includes(job.status));
    assert(Number.isInteger(job.pollAfterMs));
    await delay(Math.max(250,Math.min(5000,job.pollAfterMs)));
    const response = await fetch(new URL('/api/house-jobs/'+id,origin),{signal:AbortSignal.timeout(10000)});
    assert.equal(response.status,200);
    ({job} = await response.json());
  }
  throw Error('The shared Factory job did not become ready in 12 minutes');
}

async function main(originArg, releaseArg, playwrightArg, chrome, outputArg, mode) {
  const origin = new URL(originArg);
  assert(['127.0.0.1','[::1]','localhost'].includes(origin.hostname), 'Use the isolated local preview');
  const backend = path.join(path.resolve(releaseArg),'release/backend');
  const output = path.resolve(outputArg);
  const {chromium} = require(path.resolve(playwrightArg));
  const House = require(path.join(backend,'house-spec.cjs'));
  const Match = require(path.join(backend,'match-cache.js'));
  const {infer,checkpointSha256,demoHash} = require(path.join(backend,'learned/inference.cjs'));
  const {fixtureMetrics} = require(path.join(backend,'research/generative/evaluation.cjs'));
  const {likeGeometry} = require(path.join(backend,'learned/dedupe.cjs'));
  const post = (target,body) => fetch(new URL(target,origin),{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
  });

  const health = await (await fetch(new URL('/healthz',origin))).json();
  assert.equal(health.learnedPlanning,true);
  assert.equal(health.learnedRehearsal,false);
  assert.equal(health.pbr,3);
  await fs.mkdir(output,{recursive:true});

  const browser = await chromium.launch({executablePath:chrome,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport:{width:1024,height:720},reducedMotion:'reduce'});
    const errors = [];
    const outside = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>{
      if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== origin.origin) outside.push(req.url());
    });
    let intake;
    await page.route('**/api/plans/match',route=>{
      intake=route.request().postDataJSON();
      return route.continue({postData:JSON.stringify({...intake,requestId:request.requestId})});
    });
    const on = pathname => page.waitForResponse(r=>new URL(r.url()).pathname===pathname &&
      r.request().method()==='POST',{timeout:35000});
    await page.goto(origin.href);
    await page.locator('#writtenBrief').click();
    await page.locator('#houseDescription').fill(description);
    await page.locator('#describeForm button[type=submit]').click();
    const [offerResponse,firstResolve] = await Promise.all([
      on('/api/plans/match'),on('/api/houses/resolve'),page.locator('#projectIntake button[type=submit]').click(),
    ]);
    assert.equal(offerResponse.status(),200);
    assert.deepEqual(intake.brief,request.brief);
    assert.deepEqual(intake.options,request.options);
    const offer = await offerResponse.json();
    assert.equal(offer.rows.length,5);
    assert(offer.initialCount<=3 && offer.initialCount>0);
    const intent = Match.normalize(request.brief,request.options);
    for (const [i,row] of offer.rows.entries()) {
      assert(Match.exactRequirements(row.plan,intent,row.source==='initial'?intent.tolerance:0));
      assert(!offer.rows.slice(0,i).some(prior=>likeGeometry(prior.plan,row.plan)));
    }
    const index = offer.rows.findIndex(row=>row.generation?.geometryHash===expectedHash);
    assert(index>=0,'The exact fresh proposal must appear in the catalog-first offer');
    const row = offer.rows[index];
    const selection = {offerKey:offer.key,planId:row.id};
    const [selectedResponse] = index===0?[firstResolve]:await Promise.all([
      on('/api/houses/resolve'),page.locator(`#variants [data-v="${index}"]`).click(),
    ]);
    assert.equal(selectedResponse.status(),200);
    assert.deepEqual(selectedResponse.request().postDataJSON(),selection);
    const resolved = await selectedResponse.json();
    const spec = House.validate(resolved.houseSpec);
    assert.equal(resolved.planId,row.id);
    assert.equal(resolved.geometryHash,expectedHash);
    assert.equal(spec.hash,expectedHash);
    assert.notEqual(spec.hash,demoHash);
    assert.deepEqual(spec.p,row.plan);
    assert.deepEqual(resolved.generation,row.generation);
    assert.equal(resolved.generation.kind,'learned');
    assert.equal(resolved.generation.rehearsal,false);
    assert.equal(resolved.generation.checkpointSha256,checkpointSha256);
    assert.equal(House.factoryProfile(spec),'cross-hall-baked-v1');
    const fixture = fixtureMetrics(spec);
    assert.equal(fixture.fixtureCollisions,0);
    assert.deepEqual(fixture.doorConflicts,[]);
    const verification = infer({brief:{...request.brief,...request.options},seed:resolved.generation.seed})
      .candidates.find(candidate=>candidate.generation.trial===resolved.generation.trial);
    assert.deepEqual(verification.houseSpec,spec);

    const replayResponse = await post('/api/plans/match',request);
    const replay = await replayResponse.json();
    assert.equal(replayResponse.status,200);
    assert.equal(replay.reused,true);
    assert.equal(replay.key,offer.key);
    assert.deepEqual(replay.rows,offer.rows);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[]);
    const specBytes = JSON.stringify(spec,null,2)+'\n';
    const evidence = {
      description,request,selection,geometryHash:spec.hash,specSha256:House.sha256(specBytes),
      factoryProfile:House.factoryProfile(spec),generation:resolved.generation,
      status:resolved.status,job:resolved.job,catalogCount:offer.initialCount,offerCount:offer.rows.length,
      fixtures:{collisions:fixture.fixtureCollisions,doorConflicts:fixture.doorConflicts.length},
      browser:browser.version(),reused:replay.reused,
    };
    if (mode==='--wait-for-factory') {
      await page.locator('#workspaceExplore').click();
      const finished = await waitForFactory(origin,resolved,post,selection);
      evidence.factoryJob = finished.proof;
      evidence.status = finished.resolved.status;
      evidence.assetProfile = finished.resolved.assetProfile;
      await verifyScene(finished.resolved.asset,true,true);
    } else if (resolved.asset) {
      evidence.assetProfile = resolved.assetProfile;
      await verifyScene(resolved.asset,false,resolved.assetProfile==='pbr');
    }
    async function verifyScene(assets,opened,pbr) {
      evidence.assets = {};
      for (const name of ['model','roof','illumination']) {
        const descriptor = assets[name];
        const asset = new URL(descriptor.url,origin);
        assert.equal(asset.origin,origin.origin);
        assert(asset.pathname.startsWith('/api/house-assets/'+spec.hash+'/'));
        const response = await fetch(asset);
        assert.equal(response.status,200);
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.length,descriptor.byteLength);
        assert.equal(House.sha256(bytes),descriptor.sha256);
        evidence.assets[name]=descriptor;
      }
      if (!opened) await page.locator('#workspaceExplore').click();
      await page.locator('#liveHouse[data-visible=true]').waitFor({timeout:90000});
      const frame = page.frames().find(f=>new URL(f.url()).pathname==='/viewer/irge.html');
      assert(frame);
      const state = await frame.evaluate(()=>window.__irgeView());
      assert.equal(state.source,spec.hash);
      if (pbr) assert.equal(state.lightmapped,true);
      await page.locator('#toWalk').click();
      await frame.waitForFunction(()=>window.__irgeView().mode==='walk');
      await frame.locator('#reset').click();
      await frame.locator('#go').click();
      assert.equal(await frame.locator('#go').textContent(),'Остановиться');
      const living = spec.p.rooms.findIndex(room=>room.t==='living');
      await frame.waitForFunction(room=>window.__irgeView().room===room,living,{timeout:90000});
      await page.screenshot({path:path.join(output,'fresh-factory-viewer.jpg'),type:'jpeg'});
      await page.locator('#toDollhouse').click();
      await frame.waitForFunction(()=>window.__irgeView().mode==='aerial'&&!window.__irgeView().roofVisible);
      await page.screenshot({path:path.join(output,'fresh-factory-cutaway.jpg'),type:'jpeg'});
      await page.locator('#to2d').click();
      await frame.waitForFunction(()=>window.__irgeView().mode==='plan');
      evidence.viewer = {source:state.source,lightmapped:state.lightmapped,guidedLiving:true,roofCutaway:true,planView:true};
      assert.deepEqual(errors,[]);
      assert.deepEqual(outside,[]);
    }
    await fs.writeFile(path.join(output,'fresh-factory-house.json'),specBytes);
    await fs.writeFile(path.join(output,'fresh-factory-offer.json'),JSON.stringify(evidence,null,2)+'\n');
    console.log(JSON.stringify(evidence,null,2));
  } finally {await browser.close();}
}

if (require.main===module) {
  main(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
}
