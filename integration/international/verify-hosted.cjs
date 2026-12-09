'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createHash } = require('node:crypto');

const [backend,baseline,pair,fixture,out] = process.argv.slice(2).map(arg=>path.resolve(arg));
assert(backend && baseline && pair && fixture && out && !fs.existsSync(out), 'Pass a CORE backend checkout, baseline package, paired viewer, synthetic pilot snapshot and new output directory.');
const source=path.resolve(__dirname,'../..');
const api=path.join(backend,'integration','hosted-pilot');
const {createPilot}=require(path.join(api,'server.cjs'));
const {openStore}=require(path.join(api,'store.cjs'));
const {customerWeb}=require(path.join(api,'customer-web.cjs'));
const {chromium}=require(path.join(baseline,'viewer/source/node_modules/playwright-core'));
const digest='d1ac29edbae8af4f40093b3e09f26f0c626558d58c8f3f735e8b2e113ad441f9';
const origin='http://127.0.0.1:'+(process.env.IRGE_TEST_PORT || '19167');
const timeout={timeout:60000};

fs.mkdirSync(out,{recursive:false});
const data=path.join(out,'private-qa');
fs.mkdirSync(data);
fs.copyFileSync(path.join(fixture,'pilot.sqlite'),path.join(data,'pilot.sqlite'),fs.constants.COPYFILE_EXCL);
fs.cpSync(path.join(fixture,'objects'),path.join(data,'objects'),{recursive:true,errorOnExist:true,force:false});

async function run() {
  const db=openStore(data);
  let fixtures;
  try {
    // The runner accepts the published synthetic API acceptance snapshot only.
    const ready=db.db.prepare(`SELECT o.id,o.customer,COUNT(*) AS variants FROM offers o JOIN variants v ON o.id=v.offer
      JOIN jobs j ON j.id=v.job WHERE j.state='built' GROUP BY o.id HAVING variants=5 ORDER BY o.created`).all();
    assert(ready.length>=2,'Expected two completed synthetic offers');
    assert.notEqual(ready[0].customer,ready[1].customer,'Expected two distinct synthetic owners');
    for(const {id} of ready.slice(0,2))db.db.prepare('DELETE FROM offer_selections WHERE offer=?').run(id);
    fixtures=ready.slice(0,2).map((row,index)=>({...row,code:db.addInvite(undefined,row.customer).code,width:index?390:1440,lang:index?'ru':'en'}));
  } finally {db.close();}
  const server=createPilot({root:baseline,data,publicOrigin:origin,manifestDigest:digest,viewerRoot:pair,customerSite:customerWeb(source,baseline)});
  server.listen(Number(new URL(origin).port),'127.0.0.1');
  await once(server,'listening');
  const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const proof=[];
  try {
    for(const {id,code,width,lang} of fixtures){
      const context=await browser.newContext({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce',acceptDownloads:true});
      try{
        const page=await context.newPage(),find=name=>page.locator('#'+name);
        const errors=[],requests=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('request',request=>requests.push(request.url()));
        const snap=name=>page.screenshot({path:path.join(out,`${width}-${name}.png`),...timeout});
        await page.goto(origin+'/?lang='+lang);
        await page.locator('#pilotAccess:modal #pilotInviteForm:visible').waitFor(timeout);
        await snap('invitation');
        assert.equal(await find('workspace').isVisible(),false);
        await find('pilotInviteForm').locator('input').fill(code);
        const authenticated=page.waitForResponse(response=>response.url().endsWith('/api/pilot/invitation'),timeout);
        await find('pilotInviteSubmit').click();
        const invitation=await authenticated;
        assert.equal(invitation.status(),201,await invitation.text());
        await page.locator('#welcome:modal').waitFor(timeout);
        assert((await context.cookies()).some(cookie=>cookie.httpOnly && cookie.sameSite==='Strict'));
        await snap('consultation');
        await page.keyboard.press('Escape');
        await find('savedProjectsOpen').click();
        await page.locator('#pilotSavedList button').first().waitFor(timeout);
        await snap('saved');
        const detailResponse=await page.request.get(origin+'/api/pilot/offers/'+id);
        assert(detailResponse.ok());
        const detail=await detailResponse.json();
        assert.equal(detail.ready,5);
        // Navigate by the exact owned link; the visible saved list is also checked above.
        await page.goto(origin+'/?lang='+lang+'&offer='+id);
        await find('offerGallery').waitFor(timeout);
        await page.waitForFunction(()=>[...document.querySelectorAll('.offer-photo')].filter(img=>!img.hidden&&img.naturalWidth).length===5,null,timeout);
        await snap('exteriors');
        await page.locator('#offerViewModes [data-preview=interior]').click();
        await page.waitForFunction(()=>[...document.querySelectorAll('.offer-photo')].filter(img=>!img.hidden&&img.naturalWidth&&/^(Interior|Интерьер)/.test(img.alt)).length===5,null,timeout);
        await snap('interiors');
        for(const row of detail.rows){
          for(const image of Object.values(row.preview.images)){
            assert(requests.includes(origin+image.url));
            const response=await page.request.get(origin+image.url);
            assert(response.ok());
            assert.equal(createHash('sha256').update(await response.body()).digest('hex'),image.sha256);
          }
        }
        assert(!requests.some(url=>url.endsWith('.glb')));
        await find('offerCompare').click();
        await page.locator('#compareDialog:modal').waitFor(timeout);
        await snap('compare');
        await page.keyboard.press('Escape');
        const row=detail.rows[1], card=page.locator('[data-offer-index="1"]');
        await card.locator('.offer-explore').click();
        await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
        const inspect=()=>page.locator('#liveHouse').contentFrame().locator('body').evaluate(()=>window.__irgeView());
        const view=await inspect();
        assert.equal(view.source,row.geometryHash);assert.equal(view.assetVersion,row.assetVersion);
        await find('toWalk').click();
        await page.waitForFunction(()=>document.getElementById('liveHouse')?.contentWindow?.__irgeView?.().mode==='walk',null,timeout);
        await snap('walkthrough');
        await find('closeScene').click();
        assert.equal(await find('workspace').isVisible(),false);
        const confirmed=page.waitForResponse(r=>r.url().endsWith(`/offers/${id}/selection`),timeout);
        await card.locator('.offer-approve').click();
        assert.deepEqual(await (await confirmed).json(),{jobId:row.jobId,geometryHash:row.geometryHash,assetVersion:row.assetVersion});
        await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
        await snap('workspace');
        const lotConfigured=await page.locator('html').getAttribute('data-hosted-lot')==='true';
        if(lotConfigured){
          await find('siteOpen').click();
          await find('siteFile').setInputFiles(path.join(baseline,'demo-photo/stubble-field.jpg'));
          const montage=page.locator('#siteDialog[data-montage-state=ready]');
          await montage.waitFor(timeout);
          assert.equal(await montage.getAttribute('data-geometry-hash'),row.geometryHash);
          assert.equal(await montage.getAttribute('data-asset-version'),row.assetVersion);
          const png=page.waitForEvent('download',timeout);
          await find('siteSave').click();assert((await png).suggestedFilename().endsWith('.png'));
          await snap('lot');
        }else assert.equal(await find('siteOpen').isVisible(),false);
        await page.reload();
        await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
        assert.equal((await inspect()).assetVersion,row.assetVersion);
        assert(requests.every(url=>!new URL(url).pathname.startsWith('/api/houses/')&&!new URL(url).pathname.startsWith('/api/plans/')&&!new URL(url).pathname.startsWith('/api/site-montage')));
        assert.deepEqual(errors,[]);
        proof.push({width,lang,verifiedPreviews:10,savedSelection:true,reopened:true,lotPng:lotConfigured,geometryHash:row.geometryHash,assetVersion:row.assetVersion});
      } finally {await context.close();}
    }
    fs.writeFileSync(path.join(out,'frontend-evidence.json'),JSON.stringify(proof,null,2)+'\n');
    console.log('PASS private English and Russian browser journeys, exact verified scenes and durable selection');
  } finally {await browser.close();server.close();}
}

run().catch(error=>{console.error(error);process.exitCode=1;});
