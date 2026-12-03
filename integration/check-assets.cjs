'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {inspectGLB,verifySpec}=require('../viewer/source/contract.cjs');
const baseline=require('./graphics-manifests.json');

const maxFileSize=64*1024*1024;
const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const glb=bytes=>inspectGLB(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));

function structure(file,label) {
  function visit(index,inherited) {
    const node=file.nodes[index];
    const props={...inherited,...node.extras};
    const primitives=file.meshes?.[node.mesh]?.primitives;
    if(props.irgeSurface==='lightmap'&&primitives) {
      assert(Number.isFinite(props.irgeLightmapScale)&&props.irgeLightmapScale>0,
        label+' must specify a positive lightmap scale');
      assert(primitives.every(p=>Number.isInteger(p.attributes?.TEXCOORD_1)),
        label+' lightmapped geometry needs TEXCOORD_1');
      litMeshes++;
    }
    for(const child of node.children??[]) visit(child,props);
  }
  let litMeshes=0;
  for(const node of file.scenes[file.scene??0].nodes) visit(node,{});
  return {
    images:file.images?.length??0,
    litMeshes,
    colliders:file.nodes.filter(node=>node.extras?.irgeCollider===true).length,
    roles:file.nodes.map(node=>node.extras?.irgeRole).filter(Boolean),
    extensions:file.extensionsRequired??[],
  };
}

async function main() {
  const [backendArg,assetArg,referenceArg,manifestArg]=process.argv.slice(2);
  assert(backendArg&&assetArg&&referenceArg&&manifestArg,
    'Usage: node integration/check-assets.cjs <frozen backend> <candidate assets> <reference examples> <published manifests.json>');
  const {createManifest,createAssetStore}=require(path.resolve(backendArg,'house-assets.cjs'));
  const input=await readJSON(manifestArg);
  const candidates=new Map(input.map(({area,manifest})=>[area,manifest]));
  assert(input.length===baseline.length&&candidates.size===baseline.length,'Publish exactly one manifest for each verified plan');
  const originals=createAssetStore(path.resolve(referenceArg));
  for(const {area,manifest:{geometryHash}} of baseline) {
    const expected=candidates.get(area);
    const label=area+' m²';
    assert.equal(expected?.geometryHash,geometryHash,label+' must keep its original geometry hash');
    const dir=path.resolve(assetArg,'house-'+geometryHash);
    const spec=await readJSON(path.join(dir,'house-spec.json'));
    await verifySpec(spec,geometryHash);
    const original=originals.find(geometryHash);
    assert(original,label+' verified reference missing');
    assert.deepEqual(spec,original.spec,label+' full HouseSpec differs from the reference');
    assert.deepEqual(await readJSON(path.join(dir,'house-assets.json')),expected,label+' on-disk manifest differs from published manifest');
    assert.deepEqual(createManifest(dir,spec),expected,label+' asset digests differ from published manifest');

    const assets={};
    for(const name of Object.keys(expected.files)) {
      const asset=await fs.readFile(path.join(dir,name));
      assert(asset.length<=maxFileSize,label+' '+name+' exceeds the viewer download limit');
      assets[name]=asset;
    }
    const model=structure(glb(assets['baked.glb']),label+' shell');
    const roof=structure(glb(assets['roof.glb']),label+' roof');
    assert(model.litMeshes&&roof.litMeshes,label+' must include a lightmapped shell and separate roof');
    assert(model.colliders,label+' must include furniture collision metadata');
    const atlas=assets['illumination.png'];
    assert(atlas.length>=24&&atlas.toString('ascii',12,16)==='IHDR',label+' atlas must have a PNG header');
    const dimensions=[atlas.readUInt32BE(16),atlas.readUInt32BE(20)];
    assert(dimensions.every(size=>size>0),label+' atlas must have positive dimensions');
    const warnings=[];
    if(dimensions.some(size=>size>2048)) warnings.push('Atlas exceeds the tested 2048 px size');
    if(!model.roles.includes('sky')) warnings.push('No tagged sky in the shell');
    console.log(JSON.stringify({area,geometryHash,atlas:dimensions,model,roof,warnings}));
  }
}

main().catch(error=>{ console.error(error.message); process.exitCode=1; });
