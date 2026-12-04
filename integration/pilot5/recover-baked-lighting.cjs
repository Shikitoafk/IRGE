'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {geometryFingerprint}=require('./quality-bake.cjs');

const [releaseArg,workArg,interruptedArg]=process.argv.slice(2);
assert(releaseArg&&workArg&&interruptedArg,
  'Usage: recover-baked-lighting.cjs <packaged Pilot 5> <quality bake folder> <interrupted bake folder>');
const [release,work,interrupted]=[releaseArg,workArg,interruptedArg].map(item=>path.resolve(item));
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
const write=(dir,file,value)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(value,null,2)+'\n');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const {validate}=require(path.join(release,'release/backend/house-spec.cjs'));
const {createManifest}=require(path.join(release,'release/backend/house-assets.cjs'));
const recorded=read(work,'quality-bake.json');
assert.equal(recorded.reports.length,1,'The comparison must still be missing its high-sample export');
const control=recorded.reports[0];
assert.equal(control.samples,4);
const low=path.join(work,control.directory??'4');
const recovered=path.join(work,'256-recovered');
assert(!fs.existsSync(recovered),'Use a fresh recovery output');

const raw=fs.readFileSync(path.join(low,'house-spec.json'));
assert(fs.readFileSync(path.join(interrupted,'house-spec.json')).equals(raw));
assert.equal(hash(raw),recorded.specSha256);
const spec=validate(JSON.parse(raw));
assert.equal(spec.hash,recorded.geometryHash);
assert.deepEqual(createManifest(low,spec).files,control.files);

const log=fs.readFileSync(path.join(interrupted,'blender.log'),'utf8');
const lines=log.split(/\r?\n/);
assert(lines.some(line=>line.endsWith('baking 2048 256 '+control.device)));
const elapsed=lines.find(line=>/ baked in \d+ ms$/.test(line));
assert(elapsed,'A completed Blender bake is required');
assert(lines.some(line=>line.endsWith(' denoised')));
assert(lines.includes('IRGE_STAGE exporting'));
const exposure=lines.map(line=>/ lightmap scale (\d+(?:\.\d+)?) exposure gain (\d+(?:\.\d+)?)$/.exec(line)).find(Boolean);
assert(exposure,'Exact lightmap scale must be in the exporter log');
const build=read(low,'build-report.json');
const gain=2**build.lighting.exposureStops;
const scale=Number(exposure[1])*gain;
assert.equal(Number(gain.toFixed(3)),Number(exposure[2]));
assert(Number.isFinite(scale)&&scale>0);
const png=fs.readFileSync(path.join(interrupted,'illumination.png'));
assert.equal(png.readUInt32BE(16),2048);
assert.equal(png.readUInt32BE(20),2048);
assert.notEqual(hash(png),control.files['illumination.png']);

function withLightmap(bytes){
  assert.equal(bytes.toString('ascii',0,4),'glTF');
  const end=20+bytes.readUInt32LE(12);
  const scene=JSON.parse(bytes.subarray(20,end).toString('utf8'));
  const changed=scene.nodes.filter(node=>node.extras?.irgeSurface==='lightmap');
  assert(changed.length);
  for(const node of changed){
    assert(Math.abs(node.extras.irgeLightmapScale-build.lightmapScale)<1e-5);
    node.extras.irgeLightmapScale=scale;
  }
  const json=JSON.stringify(scene);
  const jsonBytes=Buffer.from(json);
  const padded=Buffer.alloc(Math.ceil(jsonBytes.length/4)*4,0x20);
  jsonBytes.copy(padded);
  const header=Buffer.from(bytes.subarray(0,20));
  const tail=bytes.subarray(end);
  header.writeUInt32LE(header.length+padded.length+tail.length,8);
  header.writeUInt32LE(padded.length,12);
  return Buffer.concat([header,padded,tail]);
}

fs.mkdirSync(recovered);
fs.writeFileSync(path.join(recovered,'house-spec.json'),raw);
fs.writeFileSync(path.join(recovered,'illumination.png'),png);
const geometry={};
for(const file of ['baked.glb','roof.glb']){
  const bytes=fs.readFileSync(path.join(low,file));
  assert.equal(hash(bytes),control.files[file]);
  const updated=withLightmap(bytes);
  geometry[file]=geometryFingerprint(updated);
  assert.equal(geometry[file],control.geometry[file]);
  fs.writeFileSync(path.join(recovered,file),updated);
}
const manifest={...createManifest(recovered,spec),renderer:'customer-pbr-v1',profile:'pbr'};
write(recovered,'house-assets.json',manifest);
recorded.reports.push({samples:256,directory:path.basename(recovered),device:control.device,atlas:2048,
  textureProfile:control.textureProfile,bakeMs:Number(elapsed.match(/(\d+) ms$/)[1]),
  exportRecovery:'Preserved the GPU-baked atlas; used identical control GLB geometry and updated only lightmap scale metadata.',
  lightmapScale:scale,geometry,files:manifest.files});
write(work,'quality-bake.json',recorded);
console.log('Recovered the completed 256-sample atlas with unchanged HouseSpec, mesh buffers and node transforms.');
