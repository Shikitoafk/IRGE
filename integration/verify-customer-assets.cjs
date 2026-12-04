'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {inspectGLB,sha256,verifySpec}=require('../viewer/source/contract.cjs');

const requiredPieces={living:'sofa',bed:'bed',kitchen:'worktop',bath:'toilet'};

async function verify(directory,input) {
  const read=name=>fs.readFile(path.join(directory,name));
  const json=async name=>JSON.parse(await read(name));
  const spec=await json('house-spec.json');
  if(input) assert.deepEqual(spec,JSON.parse(await fs.readFile(input)),'Factory must preserve the complete submitted HouseSpec');
  await verifySpec(spec,spec.hash);
  const report=await json('build-report.json');
  assert.equal(report.hash,spec.hash);
  assert.equal(report.customer,true);
  assert.equal(report.textureProfile,'full');
  assert(report.atlas>=2048&&report.lightmapMean>0&&report.lightmapScale>0);
  assert.equal(report.doors,spec.p.openings.length);
  assert.equal(report.windows,spec.walls.filter(box=>box.name==='window-glass').length);
  for(const [index,room] of spec.p.rooms.entries()) {
    const piece=requiredPieces[room.t];
    if(piece) assert(report.furnishedRooms.some(item=>item.index===index&&item.type===room.t&&item.piece===piece),
      room.n+' needs its primary furnishing');
  }
  const files={};
  for(const name of ['baked.glb','roof.glb','illumination.png']) {
    const bytes=await read(name);
    files[name]={bytes:bytes.length,sha256:await sha256(bytes)};
    if(name.endsWith('.glb')) {
      const glb=inspectGLB(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
      const root=glb.scenes[glb.scene??0].nodes.map(index=>glb.nodes[index]);
      const baked=root.filter(node=>node.extras?.irgeSurface==='lightmap');
      assert(baked.length,'Expected baked lighting in '+name);
      assert(baked.every(node=>node.extras.irgeLightmapScale>0&&glb.meshes[node.mesh].primitives.every(p=>
        Number.isInteger(p.attributes.TEXCOORD_1))),'Missing lightmap coordinates or exposure in '+name);
      assert(glb.images.every(image=>image.bufferView!==undefined),'External texture found in '+name);
      assert(glb.materials.some(mat=>mat.normalTexture),'Expected PBR normal maps in '+name);
      if(name==='baked.glb') {
        assert(root.some(node=>node.extras?.irgeRole==='sky'),'Missing environment map');
        assert(root.some(node=>node.extras?.irgeRole==='site'),'Missing exterior geometry');
        assert.equal(root.filter(node=>node.extras?.irgeCollider===true).length,report.colliders);
      }
    } else {
      assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');
      assert.equal(bytes.readUInt32BE(16),report.atlas);
      assert.equal(bytes.readUInt32BE(20),report.atlas);
    }
  }
  console.log(JSON.stringify({geometryHash:spec.hash,area:spec.brief.area,colliders:report.colliders,
    furnishedRooms:report.furnishedRooms,samples:report.samples,bakeMs:report.bakeMs,totalMs:report.totalMs,files}));
  return {spec,report,files};
}

if(require.main===module) {
  const [directory,input]=process.argv.slice(2);
  assert(directory,'Usage: node integration/verify-customer-assets.cjs <render directory> [original HouseSpec]');
  verify(directory,input).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={verify};
