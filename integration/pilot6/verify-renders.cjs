'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {verify}=require('../verify-customer-assets.cjs');

async function main(release,previews,out,...triples){
  assert(release&&previews&&out&&triples.length>=3&&triples.length%3===0,
    'Usage: verify-renders.cjs <package> <preview root> <report> (<label> <render directory> <source HouseSpec>)+');
  const {createPreviews,bundleVersion}=require(path.resolve(release,'release/backend/house-previews.cjs'));
  const outputs={};
  for(let i=0;i<triples.length;i+=3){
    const [label,directory,source]=triples.slice(i,i+3);
    assert(!outputs[label],'Render label repeated');
    const {spec,report,files}=await verify(directory,source);
    assert.equal(report.samples,256,'Expected the full competition bake');
    assert.equal(report.atlas,2048);
    const names=['baked.glb','roof.glb','illumination.png'];
    const version=bundleVersion(spec.hash,names.map(name=>files[name].sha256));
    const metadata=await fs.readFile(path.join(directory,'house-assets.json'),'utf8');
    const manifest=JSON.parse(metadata);
    assert.equal(manifest.geometryHash,spec.hash);
    assert.equal(manifest.profile,'pbr');
    const specBytes=await fs.readFile(path.join(directory,'house-spec.json'));
    const {sha256}=require(path.resolve(release,'release/backend/house-spec.cjs'));
    assert.equal(manifest.specSha256,sha256(specBytes));
    for(const name of names)assert.equal(manifest.files[name],files[name].sha256);
    const verified=createPreviews(previews,hash=>hash===spec.hash?{generated:true,
      files:Object.fromEntries(names.map(name=>[name,{digest:files[name].sha256}]))}:null).describe(spec.hash);
    assert.equal(verified.assetVersion,version);
    assert.equal(verified.status,'ready','Expected both checked gallery images');
    const previewFile=path.join(previews,spec.hash,version,'house-preview.json');
    const preview=JSON.parse(await fs.readFile(previewFile,'utf8'));
    outputs[label]={geometryHash:spec.hash,assetVersion:version,area:spec.brief.area,specSha256:manifest.specSha256,report,files,
      previewFiles:preview.images};
  }
  await fs.writeFile(out,JSON.stringify(outputs,null,2)+'\n');
}

if(require.main===module)main(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
