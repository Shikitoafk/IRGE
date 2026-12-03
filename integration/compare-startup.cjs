'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../viewer/source/node_modules/playwright-core');

const [previousArg,currentArg]=process.argv.slice(2);
const output=path.resolve(__dirname,'../dist');
const timeout={timeout:40000};

async function profile(browser,root,area,profile,label) {
  const touch=profile==='touch';
  const page=await browser.newPage({offline:true,viewport:touch?{width:390,height:844}:{width:1280,height:800},hasTouch:touch,isMobile:touch});
  const requests=[];
  page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url());});
  try {
    await page.goto(pathToFileURL(path.join(root,'IRGE-'+area+'-PBR.html')).href);
    await page.waitForFunction(()=>window.__irgeView?.()?.ready,null,timeout);
    const exterior=await page.evaluate(()=>window.__irgeView());
    if(area===118&&!touch) await page.screenshot({path:path.join(output,'evidence',label+'-118-spawn.jpg')});
    await page.locator('#map').getByRole('button',{name:'Гостиная',exact:true}).click();
    await page.waitForFunction(previous=>window.__irgeView().frames>previous,exterior.frames,timeout);
    const interior=await page.evaluate(()=>window.__irgeView());
    assert.equal(exterior.source,interior.source);
    assert.equal(requests.length,0);
    if(area===118&&!touch) {
      await page.waitForTimeout(400);
      await page.screenshot({path:path.join(output,'evidence',label+'-118-living.jpg')});
    }
    return {hash:exterior.source,firstFrameMs:exterior.firstFrameMs,exteriorProbes:exterior.probes,
      roomProbes:interior.probes,exteriorProbeMiB:exterior.estimatedProbeMiB,materialMiB:exterior.estimatedTextureMiB};
  } finally {await page.close();}
}

async function main() {
  assert(previousArg&&currentArg,'Usage: node integration/compare-startup.cjs <unified offline files> <candidate offline files>');
  const browser=await chromium.launch({channel:process.env.IRGE_CHROME?undefined:'chrome',executablePath:process.env.IRGE_CHROME,
    args:process.platform==='win32'?['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']:[]});
  const metrics=[];
  try {
    await fs.mkdir(path.join(output,'evidence'),{recursive:true});
    for(const area of [96,118,160]) for(const layout of ['desktop','touch']) {
      const order=area===118?[['before',previousArg],['after',currentArg]]:[['after',currentArg],['before',previousArg]];
      const pair={area,layout};
      for(const [label,folder] of order) pair[label]=await profile(browser,path.resolve(folder),area,layout,label);
      assert.equal(pair.before.hash,pair.after.hash);
      assert.equal(pair.after.exteriorProbes,0);
      assert.equal(pair.after.roomProbes,1);
      assert.equal(pair.before.materialMiB,pair.after.materialMiB);
      metrics.push(pair);
      console.log(JSON.stringify(pair));
    }
    await fs.writeFile(path.join(output,'competition-startup.json'),JSON.stringify({browser:browser.version(),metrics},null,2)+'\n');
  } finally {await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
