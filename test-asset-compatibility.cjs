'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const {inspectGLB, verifySpec, readSelection, sha256} = require('./contract.cjs');
const {pack} = require('./package-viewer.cjs');

const hash = '1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406';
const root = path.join(__dirname, 'build');
const fixture = path.join(__dirname, 'examples', 'house-'+hash.slice(0,12));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z/DlPwAG6ALzqcHpIQAAAABJRU5ErkJggg==';
const asArrayBuffer = bytes => bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);

function encodeGLB(json,binary) {
  const data=Buffer.from(JSON.stringify(json));
  const padded=Math.ceil(data.length/4)*4;
  const output=Buffer.alloc(28+padded+binary.length,32);
  output.write('glTF',0);
  output.writeUInt32LE(2,4);
  output.writeUInt32LE(output.length,8);
  output.writeUInt32LE(padded,12);
  output.write('JSON',16);
  data.copy(output,20);
  output.writeUInt32LE(binary.length,20+padded);
  output.writeUInt32LE(0x004e4942,24+padded);
  binary.copy(output,28+padded);
  return output;
}

async function upgrade(bytes,center) {
  const {BoxGeometry}=await import('three');
  const base=inspectGLB(asArrayBuffer(bytes));
  const original=structuredClone(base);
  const start=28+bytes.readUInt32LE(12);
  const chunks=[bytes.subarray(start)];
  let offset=chunks[0].length;
  const addAccessor=(array,type,componentType,count,limits)=>{
    const data=Buffer.from(array.buffer,array.byteOffset,array.byteLength);
    const padding=(4-data.length%4)%4;
    chunks.push(data,Buffer.alloc(padding));
    const bufferView=base.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length})-1;
    offset+=data.length+padding;
    return base.accessors.push({bufferView,type,componentType,count,...limits})-1;
  };
  const box=new BoxGeometry(.62,.72,.52);
  const attributes=Object.fromEntries(Object.entries({POSITION:'position',NORMAL:'normal',TEXCOORD_0:'uv'}).map(([name,key])=>{
    const {array,count,itemSize}=box.getAttribute(key);
    const limits=key==='position'?{min:[-.31,-.36,-.26],max:[.31,.36,.26]}:{};
    return [name,addAccessor(array,'VEC'+itemSize,5126,count,limits)];
  }));
  const indices=addAccessor(box.index.array,'SCALAR',5123,box.index.count);
  base.images=[{uri:'data:image/png;base64,'+png}];
  base.textures=[{source:0}];
  base.materials=[{pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:.12,roughnessFactor:.6}}];
  const mesh=base.meshes.push({primitives:[{attributes,indices,material:0}]})-1;
  const display=base.nodes.push({mesh,extras:{irgeSurface:'gltf'},translation:[center+.84,.35,3.8]})-1;
  const collider=base.nodes.push({mesh,extras:{irgeCollider:true},translation:[center-.96,.35,3.8]})-1;
  base.scenes[base.scene].nodes.push(display,collider);
  base.buffers[0].byteLength=offset;
  const binary=Buffer.concat(chunks);
  assert.deepEqual(base.nodes.slice(0,original.nodes.length),original.nodes);
  assert.deepEqual(base.meshes.slice(0,original.meshes.length),original.meshes);
  assert.deepEqual(base.accessors.slice(0,original.accessors.length),original.accessors);
  const model=encodeGLB(base,binary);
  base.images[0].uri='https://example.invalid/required-texture.png';
  assert.throws(()=>inspectGLB(asArrayBuffer(encodeGLB(base,binary))),/Self-contained GLB required/);
  return model;
}

async function inspectOffline(file,center) {
  const browser=await chromium.launch({executablePath:process.env.IRGE_CHROME||undefined,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']});
  const page=await browser.newPage({offline:true,viewport:{width:1280,height:780}});
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(/^https?:/.test(req.url())) requests.push(req.url());});
  try {
    await page.goto(pathToFileURL(file).href);
    await page.waitForFunction(()=>window.__irgeView?.().ready,null,{timeout:25000});
    const view=()=>page.evaluate(()=>window.__irgeView());
    const canvas=page.locator('#screen');
    assert.equal((await view()).source,hash);
    assert.equal((await view()).colliderCount,1);
    const picture=await canvas.screenshot({path:path.join(path.dirname(file),'mixed-pbr.png')});
    const pinkRegions=await page.evaluate(async data=>{
      const image=await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas=document.createElement('canvas');
      canvas.width=128;canvas.height=76;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0,128,76);
      const {data:pixels}=ctx.getImageData(0,0,128,76);
      let left=0,right=0;
      for(let i=0;i<pixels.length;i+=4) {
        const [r,g,b]=pixels.subarray(i,i+3);
        if(r>75&&b>75&&r>g*1.4&&b>g*1.4) {
          if((i/4)%128<64) left++; else right++;
        }
      }
      return {left,right};
    },picture.toString('base64'));
    assert(pinkRegions.right>35,'Native material and embedded texture are visible');
    assert(pinkRegions.left<10,'Collider is invisible');

    const hold=async (key,condition,arg)=>{
      await page.keyboard.down(key);
      try {await page.waitForFunction(condition,arg,{timeout:18000});}
      finally {await page.keyboard.up(key);}
    };
    await canvas.focus();
    await hold('a',x=>window.__irgeView().position[0]<x,center-.86);
    await hold('w',()=>window.__irgeView().position[1]>-4.52);
    await hold('w',n=>window.__irgeView().frames>=n,(await view()).frames+24);
    assert((await view()).position[1]<-4.15,'Tagged bounds stop the camera');
    await page.locator('#reset').click();
    await hold('w',()=>window.__irgeView().room===0);
    await page.locator('#map').getByRole('button',{name:'Гостиная',exact:true}).click();
    assert.equal((await view()).room,2);
    await page.locator('[data-mode-button=aerial]').click();
    assert((await view()).roofVisible);
    await page.locator('#roof').click();
    assert(!(await view()).roofVisible);
    await page.locator('[data-mode-button=plan]').click();
    assert.equal((await view()).mode,'plan');
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
  } finally {await browser.close();}
}

async function main() {
  const backend=path.resolve(process.argv[2]||'../IRGE-backend');
  const {createManifest,createAssetStore}=require(path.join(backend,'house-assets.cjs'));
  await fs.mkdir(root,{recursive:true});
  const work=await fs.mkdtemp(path.join(root,'mixed-pbr-'));
  const dir=path.join(work,'house-'+hash);
  await fs.cp(fixture,dir,{recursive:true});
  const spec=JSON.parse(await fs.readFile(path.join(dir,'house-spec.json'),'utf8'));
  await verifySpec(spec,hash);
  const door=spec.p.openings.find(o=>o.kind==='entrance');
  const center=(door.from+door.to)/2;
  const model=path.join(dir,'baked.glb');
  const original=await fs.readFile(model);
  await fs.writeFile(model,await upgrade(original,center));
  const manifest=createManifest(dir,spec);
  await fs.writeFile(path.join(dir,'house-assets.json'),JSON.stringify(manifest));
  const store=createAssetStore(work);
  const asset=store.resolve(spec);
  assert(asset,'Backend accepts the staged upgraded bundle under the original geometry hash');
  const selection={status:'asset',geometryVersion:manifest.geometryVersion,geometryHash:hash,houseSpec:spec,asset};
  await readSelection(selection,hash,undefined,async url=>new Response(await fs.readFile(path.join(dir,path.basename(url)))));
  assert.notEqual(asset.model.sha256,await sha256(original),
    'Model content changes are separate from geometry identity');
  const file=path.join(work,'irge-mixed-offline.html');
  await pack('factory',dir,file);
  await inspectOffline(file,center);
  console.log('Mixed PBR probe: same plan hash, verified manifest, embedded texture, invisible collider, WASD, rooms, cutaway and zero HTTP requests');
  console.log('Test output:',work);
}

main().catch(error=>{console.error(error);process.exitCode=1;});
