'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const [origin, library, output] = process.argv.slice(2);
const { chromium } = require(library);

// These responses test the existing client contract in isolation. No jobs reach the server.
const jobId = '8df22cb9-e942-4a16-ad2a-40a9596f0506';
const jobs = ['ready', 'failed', 'modeling', 'exporting', 'queued'].map((stage, index) => ({
  jobId: index === 1 ? jobId : String(index), stage, canRetry: index === 1
}));
const paused = { health: { blender: false, capture: true }, state: 'preparing',
  ready: 1, total: 5, blocked: 1, notification: 'none', jobs };
const recovering = { ...paused, health: { blender: true, capture: true }, blocked: 0,
  jobs: jobs.map(job => job.jobId === jobId ? { ...job, stage: 'queued', canRetry: false } : job) };

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    await fs.mkdir(output,{recursive:true});
    const page = await browser.newPage({ viewport: { width:1440, height:900 }, reducedMotion:'reduce' });
    const check = page.locator('#premiumGeneration');
    let polls = 0, retried = false;
    await page.route('**/api/premium-offer', route => {
      if (++polls === 1) return route.fulfill({ status: 503 });
      return route.fulfill({ json: { offer: { premium: retried ? recovering : paused } } });
    });
    await page.route('**/api/house-jobs/'+jobId+'/retry', route => {
      assert.equal(route.request().method(),'POST');
      retried = true;
      return route.fulfill({ json: { job: { id:jobId, status:'queued' } } });
    });
    await page.goto(new URL('/?lang=en',origin).href);
    await page.locator('#welcome:modal').waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(status => {
      window.IRGEOfferGallery.loading({ area:72, bed:2, bath:1 });
      window.IRGEPremium.track({ requestId:'browser-fixture', premium:{ ...status, token:'A'.repeat(43) } });
    },paused);
    await check.getByText(/Preparation is paused/).waitFor();
    await check.getByText('Option 3 · Building the model').waitFor();
    await page.getByText(/1 of 5 homes ready · 1 needs attention/).waitFor();
    await page.screenshot({path:path.join(output,'01-worker-paused-fixture.png')});
    await check.getByRole('button',{name:'Check status'}).waitFor();
    await page.screenshot({path:path.join(output,'02-connection-interrupted-fixture.png')});
    await check.getByRole('button',{name:'Check status'}).click();
    await check.getByText(/Preparation is paused/).waitFor();
    await check.getByRole('button',{name:'Retry',exact:true}).click();
    await check.getByText('Option 2 · Queued').waitFor();
    assert(retried);
    assert.equal(await page.locator('#offerProgressBar').evaluate(el=>el.value),1);
    assert.equal(await page.locator('#offerGallery').isVisible(),false);
    await page.screenshot({path:path.join(output,'03-job-requeued-fixture.png')});
    console.log('PASS controlled English status, actual count rendering, interrupted polling, Check status and successful Retry');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
