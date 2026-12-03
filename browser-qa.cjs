'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const [file, output, variant = 'after'] = process.argv.slice(2);
const executablePath = process.env.IRGE_CHROME || chromium.executablePath('chrome');
const hash = '1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406';
const views = [
  ['Гостиная', 'living'], ['Кухня', 'kitchen'], ['Спальня 1', 'bedroom'],
  ['Семейный санузел', 'bathroom'],
];

async function inspect(browser, width) {
  const page = await browser.newPage({viewport:{width,height:820}, offline:true, hasTouch:width===390});
  const external = [];
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('request', req => { if (/^https?:/.test(req.url())) external.push(req.url()); });
  const start = performance.now();
  await page.goto(pathToFileURL(path.resolve(file)).href, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__irgeView?.().ready, null, {timeout:25000});
  const readyMs = Math.round(performance.now()-start);
  const state = () => page.evaluate(() => window.__irgeView());
  const screen = page.locator('#screen');
  const shot = async name => {
    if (width===1280) {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await screen.screenshot({path:path.join(output, `${name}-${variant}.jpg`),type:'jpeg',quality:93});
    }
  };
  assert.equal((await state()).source, hash);
  assert(await page.evaluate(() => document.documentElement.scrollWidth===innerWidth));
  await shot('exterior');
  for (const [name, label] of views) {
    await page.locator('#map').getByRole('button',{name,exact:true}).click();
    assert.equal(await page.locator('#place').textContent(),name);
    await shot(label);
  }
  await page.getByRole('button',{name:'Облёт',exact:true}).click();
  assert((await state()).roofVisible);
  await page.getByRole('button',{name:'Снять крышу'}).click();
  assert(!(await state()).roofVisible);
  await shot('cutaway');
  await page.getByRole('button',{name:'Сверху',exact:true}).click();
  assert.equal((await state()).mode,'plan');
  assert(!(await state()).roofVisible);
  await page.locator('#reset').click();
  assert.equal((await state()).room,-1);
  if (width===1280) {
    await screen.focus();
    const testKey = async (key, axis, sign) => {
      await page.locator('#reset').click();
      const before = (await state()).position[axis];
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([axis,sign,before])=>
          (window.__irgeView().position[axis]-before)*sign>.19,[axis,sign,before],{timeout:3500});
      } finally {await page.keyboard.up(key);}
      assert(((await state()).position[axis]-before)*sign>.19, `${key} movement`);
    };
    await testKey('w',1,1);
    await testKey('s',1,-1);
    await testKey('a',0,-1);
    await testKey('d',0,1);
    await page.locator('#reset').click();
    await page.locator('#go').click();
    await page.waitForFunction(() => window.__irgeView().room===2, null, {timeout:22000});
    await page.locator('#reset').click();
    const before = (await state()).yaw;
    await screen.dragTo(screen,{sourcePosition:{x:360,y:255},targetPosition:{x:420,y:255}});
    assert(Math.abs((await state()).yaw-before)>.15,'drag look');
    if(variant==='after') {
      const hold=async (key,condition,arg)=>{
        await page.keyboard.down(key);
        try {await page.waitForFunction(condition,arg,{timeout:16000});}
        finally {await page.keyboard.up(key);}
      };
      await page.locator('#reset').click();
      const offset=(await state()).position[0]-.98;
      await hold('a',x=>window.__irgeView().position[0]<x,offset);
      await page.keyboard.down('Shift');
      try {await hold('w',()=>window.__irgeView().position[1]>-.52);}
      finally {await page.keyboard.up('Shift');}
      await hold('w',n=>window.__irgeView().frames>=n,(await state()).frames+14);
      assert((await state()).position[1]>-.80&&(await state()).position[1]<-.13,'Exterior collision with boost');
      await page.locator('#reset').click();
      await page.keyboard.down('Shift');
      try {await hold('w',()=>window.__irgeView().room===0);}
      finally {await page.keyboard.up('Shift');}
      assert.equal((await state()).room,0,'WASD can cross the entrance');
      await page.locator('#map').getByRole('button',{name:'Гостиная',exact:true}).click();
      // Approach the sofa perpendicular to its face. A diagonal approach can legitimately slide around a table corner.
      const view=await screen.boundingBox();
      const startX=view.x+view.width*.62,startY=view.y+view.height*.51;
      const delta=(-Math.PI/2-(await state()).yaw)/.0034;
      await page.mouse.move(startX,startY);
      await page.mouse.down();
      await page.mouse.move(startX-delta,startY,{steps:8});
      await page.mouse.up();
      assert(Math.abs((await state()).yaw+Math.PI/2)<.035,'Look directly toward the sofa');
      await hold('w',()=>window.__irgeView().position[0]<1.43);
      await hold('w',n=>window.__irgeView().frames>=n,(await state()).frames+24);
      const [x,y]=(await state()).position;
      assert(x>1.24&&x<1.37&&Math.abs(y-3.41)<.09,`Sofa collision at ${x.toFixed(3)}, ${y.toFixed(3)}`);
      const context=await screen.evaluate(canvas=>{
        const extension=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
        if(!extension) return false;
        canvas.addEventListener('webglcontextlost',()=>{
          window.__irgeTestObservedLoss=!window.__irgeView().ready;
          setTimeout(()=>extension.restoreContext(),240);
        },{once:true});
        extension.loseContext();
        return true;
      });
      assert(context,'Context loss simulation available');
      await page.waitForFunction(()=>window.__irgeTestObservedLoss);
      await page.waitForFunction(()=>window.__irgeView().ready);
      assert.equal((await state()).source,hash);
    }
  } else if (variant==='after') {
    const button=await page.getByRole('button',{name:'Вперёд',exact:true}).boundingBox();
    const session=await page.context().newCDPSession(page);
    const before=(await state()).position[1];
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:button.x+20,y:button.y+20}]});
    await page.waitForTimeout(520);
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert((await state()).position[1]>before+.16,'Mobile touch movement');
  }
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({variant,width,readyMs,firstFrameMs:(await state()).firstFrameMs,networkRequests:external.length,pageErrors:errors.length}));
  await page.close();
}

(async () => {
  fs.mkdirSync(output,{recursive:true});
  // IRGE_QA_GPU=1 runs the same checks on the hardware GPU: the lightmapped PBR bundle is too heavy for
  // SwiftShader to finish the timed guide walk; the legacy bundle still runs on SwiftShader by default.
  const gpu = process.env.IRGE_QA_GPU==='1'
    ? ['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'] : ['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
  const browser = await chromium.launch({executablePath,args:[...gpu,'--disable-background-networking']});
  try {
    for (const width of [1280,390]) await inspect(browser,width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });
