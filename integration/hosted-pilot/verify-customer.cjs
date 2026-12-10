'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const timeout = {timeout: 60000};
const pilot = '/api/pilot/';
const endpoint = (response,url) => new URL(response.url()).pathname===url;

function zipFile(bytes,name) {
  let offset=0;
  while (bytes.readUInt32LE(offset)===0x04034b50) {
    const size=bytes.readUInt32LE(offset+18);
    const nameSize=bytes.readUInt16LE(offset+26);
    const body=offset+30+nameSize+bytes.readUInt16LE(offset+28);
    if (bytes.toString('utf8',offset+30,offset+30+nameSize)===name) return bytes.toString('utf8',body,body+size);
    offset=body+size;
  }
  throw Error('Export is missing '+name);
}

async function signIn(page,url,code) {
  await page.goto(url);
  await page.locator('#pilotAccess:modal #pilotInviteForm:visible').waitFor(timeout);
  assert.match(await page.locator('#pilotAccessTitle').innerText(),/Access your IRGE pilot/);
  await page.locator('#pilotInviteForm input').fill(code);
  const signed = page.waitForResponse(res=>endpoint(res,pilot+'invitation'),timeout);
  await page.locator('#pilotInviteSubmit').click();
  assert.equal((await signed).status(),201);
  assert((await page.context().cookies()).some(cookie=>cookie.httpOnly && cookie.sameSite==='Strict' &&
    (url.startsWith('http:')||cookie.secure)));
}

async function verifyCustomer({origin,root,data,entry,fresh,samples,makeWorkerAvailable}) {
  const { chromium } = require(path.join(root,'viewer/source/node_modules/playwright-core'));
  const browser = await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const result={ui:'en-US',existing:[]};
  try {
    for (const [i,width] of [1440,390].entries()) {
      const context=await browser.newContext({viewport:{width,height:850},hasTouch:i===1,ignoreHTTPSErrors:origin.startsWith('https:')});
      try {
        const page=await context.newPage(), errors=[], failures=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('response',response=>{
          if (response.status()>=400) failures.push({status:response.status(),path:new URL(response.url()).pathname});
        });
        const offerId=samples[i].offer.offerId;
        await signIn(page,origin+'/?offer='+offerId,entry[i]);
        const detail=(await (await page.request.get(origin+pilot+'offers/'+offerId)).json());
        assert.equal(detail.rows.length,5);
        if (detail.selection) {
          await page.locator('#workspace:visible').waitFor(timeout);
          await page.locator('#backToOffer').click();
        }
        await page.locator('#offerGallery').waitFor(timeout);
        await page.waitForFunction(()=>[...document.querySelectorAll('.offer-photo')].filter(img=>!img.hidden&&img.naturalWidth).length===5,null,timeout);
        await page.screenshot({path:path.join(data,'customer-gallery-'+width+'.png')});
        const card=page.locator('[data-offer-index="1"]');
        const row=detail.rows[1];
        const confirmed=page.waitForResponse(res=>endpoint(res,pilot+'offers/'+offerId+'/selection'),timeout);
        await card.locator('.offer-approve').click();
        assert.deepEqual(await (await confirmed).json(),{jobId:row.jobId,geometryHash:row.geometryHash,assetVersion:row.assetVersion});
        await page.locator('#workspace:visible').waitFor(timeout);
        try { await page.locator('#liveHouse[data-visible=true]').waitFor(timeout); }
        catch (cause) {
          await page.screenshot({path:path.join(data,'customer-scene-failed-'+width+'.png')});
          const status=await page.locator('#resultViewer').evaluate(el=>({
            state:el.dataset.assetState,view:el.dataset.viewMode,body:el.innerText.slice(0,500)
          }));
          throw Error(JSON.stringify({status,errors,failures}),{cause});
        }
        const frame=page.frames().find(f=>new URL(f.url()).pathname==='/viewer/irge.html');
        assert(frame);
        const scene = await frame.evaluate(()=>window.__irgeView());
        assert.equal(scene.source,row.geometryHash);
        assert.equal(scene.assetVersion,row.assetVersion);
        await page.reload();
        await page.locator('#workspace:visible').waitFor(timeout);
        await page.locator('#liveHouse[data-visible=true]').waitFor(timeout);
        const reopenedFrame=page.frames().find(f=>new URL(f.url()).pathname==='/viewer/irge.html');
        const reopened=await reopenedFrame.evaluate(()=>window.__irgeView());
        assert.equal(reopened.source,row.geometryHash);
        assert.equal(reopened.assetVersion,row.assetVersion);
        await page.locator('#workspaceProject').click();
        await page.locator('#engineerPreview').click();
        const saved=page.waitForEvent('download',timeout);
        await page.locator('#engineerPack').click();
        const download=await saved;
        const manifest=JSON.parse(zipFile(fs.readFileSync(await download.path()),'05-verified-scene.json'));
        assert.equal(manifest.geometryHash,row.geometryHash);
        assert.equal(manifest.assetVersion,row.assetVersion);
        assert.deepEqual(manifest.houseSpec,row.houseSpec);
        assert.equal(manifest.scene.model.sha256,row.asset.model.sha256);
        assert.equal(manifest.previews.interior.sha256,row.preview.images.interior.sha256);
        assert.deepEqual(errors,[]);
        result.existing.push({width,privateConfirmed:true,automatic3D:true,reopened:true,exported:true,geometryHash:manifest.geometryHash,assetVersion:manifest.assetVersion});
      } finally { await context.close(); }
    }
    if (!makeWorkerAvailable) return result;
    await makeWorkerAvailable();
    const context=await browser.newContext({ignoreHTTPSErrors:origin.startsWith('https:')});
    try {
      const page=await context.newPage();
      await signIn(page,origin+'/',fresh);
      await page.locator('#welcome:modal').waitFor(timeout);
      const answer=async text=>{
        await page.locator('#introChoices').getByRole('button',{name:text,exact:true}).click();
        await page.locator('#introNext').click();
      };
      await answer('One story');await answer('Three people');
      await page.locator('#introDetail').fill('947');await page.locator('#introNext').click();
      await answer('Two');await answer('One');await answer('Yes, include it');
      await page.locator('#intakeLimits summary').click();
      await page.locator('#intakeWidth').fill('65.62');await page.locator('#intakeDepth').fill('65.62');
      const admitted=page.waitForResponse(response=>response.request().method()==='POST'&&endpoint(response,pilot+'offers'),timeout);
      await page.locator('#projectIntake button[type=submit]').click();
      const response=await admitted;
      assert.equal(response.status(),201,await response.text());
      const request=response.request().postDataJSON();
      assert.equal(request.brief.area,Number((947*0.3048**2).toFixed(4)));
      assert.equal(request.options.width,20);
      const offer=await response.json();
      assert.equal(offer.total,5);
      assert.equal(offer.ready,0);
      assert.equal(new Set(offer.rows.map(row=>row.geometryHash)).size,5);
      assert(offer.rows.every(row=>row.houseSpec.hash===row.geometryHash));
      await page.locator('#customerOffer:visible').waitFor(timeout);
      await page.waitForURL(url=>url.searchParams.get('offer')===offer.offerId,timeout);
      await page.reload();
      await page.locator('#customerOffer:visible').waitFor(timeout);
      assert.equal(await page.locator('#offerGallery').isVisible(),false);
      const reopened=await (await page.request.get(origin+pilot+'offers/'+offer.offerId)).json();
      assert.deepEqual(reopened.rows.map(row=>row.jobId),offer.rows.map(row=>row.jobId));
      result.fresh={area:request.brief.area,canonicalWidth:20,admitted:5,restoredPending:true};
      await page.screenshot({path:path.join(data,'customer-live-preparation.png')});
    } finally { await context.close(); }
  } finally { await browser.close(); }
  return result;
}

module.exports = { verifyCustomer };
