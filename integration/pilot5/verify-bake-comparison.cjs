'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');

const [renderArg,captureArg,outputArg]=process.argv.slice(2);
assert(renderArg&&captureArg&&outputArg,
  'Usage: verify-bake-comparison.cjs <quality bake folder> <preview capture folder> <evidence folder>');
const [render,capture,output]=[renderArg,captureArg,outputArg].map(value=>path.resolve(value));
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
const bake=read(render,'quality-bake.json'),previews=read(capture,'capture-timings.json');
assert.equal(bake.reports.length,2);
assert.equal(previews.houses.length,2);
assert.deepEqual(bake.reports.map(report=>report.samples),[4,256]);
assert.equal(bake.reports[0].device,bake.reports[1].device);
assert.deepEqual(bake.reports[0].geometry,bake.reports[1].geometry);
assert.notEqual(bake.reports[0].files['illumination.png'],bake.reports[1].files['illumination.png']);
assert(previews.houses.every(house=>house.geometryHash===bake.geometryHash));
assert.notEqual(previews.houses[0].assetVersion,previews.houses[1].assetVersion);

const descriptors={model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};
const pose=(view)=>({camera:view.camera,room:view.room,mode:view.mode});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
fs.mkdirSync(output,{recursive:true});
for(const [i,house] of previews.houses.entries()){
  const report=bake.reports[i];
  for(const [role,file] of Object.entries(descriptors))assert.equal(house.sources[role],report.files[file]);
  report.assetVersion=house.assetVersion;
  report.previewFiles={};
  for(const role of ['exterior','interior']){
    assert.deepEqual(pose(house[role]),pose(previews.houses[0][role]));
    const image=house.images[role];
    assert.equal(image.width,1200);
    assert.equal(image.height,750);
    const source=path.join(capture,house.geometryHash,house.assetVersion,image.file);
    const bytes=fs.readFileSync(source);
    assert.equal(bytes.length,image.byteLength);
    assert.equal(hash(bytes),image.sha256);
    const filename=role+'-'+report.samples+'.webp';
    fs.writeFileSync(path.join(output,filename),bytes);
    report.previewFiles[role]={file:filename,sha256:image.sha256};
  }
}
const cameras=Object.fromEntries(['interior','exterior'].map(role=>[role,pose(previews.houses[0][role])]));
fs.writeFileSync(path.join(output,'comparison.json'),JSON.stringify({...bake,cameras},null,2)+'\n');
console.log('Verified matching geometry and camera poses, and all four exact-version previews.');
