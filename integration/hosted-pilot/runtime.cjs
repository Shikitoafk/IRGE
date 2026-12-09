'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const baseline = '7e4a9d374b0b7e4f5e782c0c6d645a4377bb9579';
const checkpoint = '1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4';
const exporter = '5f136af5e67d8b87b908c8322749736942663dcd';
const renderer = 'customer-pbr-v1';
const hardware = Object.freeze({ baseline, exporter, renderer, blender: '4.3.2', capture: 'webgl2', samples: 256, atlas: 2048 });
const scene = { model:'baked.glb', roof:'roof.glb', illumination:'illumination.png' };
const previews = { exterior:'poster-exterior.webp', interior:'poster-interior.webp' };
const types = { 'baked.glb':'model/gltf-binary', 'roof.glb':'model/gltf-binary', 'illumination.png':'image/png',
  'poster-exterior.webp':'image/webp', 'poster-interior.webp':'image/webp' };
const metadata = ['house-spec.json','house-assets.json','house-preview.json','build-report.json'];
const viewerDigests = {
  'irge.html':'fa125e1efcd7646f8fbeed2c18fddfa3b680794d84f39e2fc905a58b891e8ab9',
  'irge-host.js':'7adbecc89b3ad667681511160c0e1257da9d6a22f0464f88ac79058764a232df'
};
const limits = new Map([...Object.entries(types).map(([name,type]) => [name,type === 'image/webp' ? 512*1024 : 64*1024*1024]),
  ...metadata.map(name => [name,128*1024])]);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const parse = file => JSON.parse(fs.readFileSync(file,'utf8'));

function versionedViewer(directory) {
  return Object.fromEntries(Object.entries(viewerDigests).map(([name,digest]) => {
    const bytes = fs.readFileSync(path.join(directory,name));
    assert.equal(sha(bytes),digest,'Unexpected viewer companion: '+name);
    return [name,bytes];
  }));
}

function pinned(root, verify) {
  root = path.resolve(root);
  const info = parse(path.join(root,'RELEASE.json'));
  assert.equal(info.source,baseline,'Expected the CORE competition release');
  assert.equal(info.exporter,exporter);
  assert.equal(info.pilot6.checkpointSha256,checkpoint);
  const sums = new Map(fs.readFileSync(path.join(root,'SHA256SUMS'),'utf8').trimEnd().split(/\r?\n/).map(line => {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    assert(match);
    return [match[2],match[1]];
  }));
  const digest = verify ? sha(fs.readFileSync(path.join(root,'SHA256SUMS'))) : null;
  if (verify) assert.equal(digest,verify,'CORE manifest SHA-256 differs');
  for (const name of sums.keys()) {
    assert(!path.isAbsolute(name) && !name.includes(':') && !name.split(/[\\/]/).includes('..'));
    if (verify) assert.equal(sha(fs.readFileSync(path.join(root,name))),sums.get(name),'Baseline file changed: '+name);
  }
  const weights = 'release/backend/research/pilot6/gru-quality.json';
  assert.equal(sha(fs.readFileSync(path.join(root,weights))),checkpoint);
  return root;
}

function makePlanner(root) {
  const source = file => path.join(root,'release/backend',file);
  const match = require(source('match-cache.js'));
  const resolver = require(source('unique-offer.js'));
  const house = require(source('house-spec.cjs'));
  const seeds = require(source('catalogue-engine.js')).all();
  const hybrids = require(source('hybrid-catalogue.js')).filter(match.review);
  const { createAssetStore } = require(source('house-assets.cjs'));
  const curated = createAssetStore(path.join(root,'release/assets/pbr'));
  const { createAdapter } = require(source('learned/adapter.cjs'));
  const filename = source('learned/pilot6.cjs');
  const adapter = createAdapter({filename,expectedCheckpointSha256:checkpoint,timeoutMs:6000});
  const plans = [...seeds.map(({id,plan}) => ({id,source:'procedural',plan})),
    ...hybrids.map(plan => ({id:plan.catalogueId,source:'hybrid',plan}))];
  const archive = { get:()=>[],nearby:()=>[],put:()=>false,catalogue(intent) {
    return [...curated.catalogue(intent),...plans.filter(({id,plan}) =>
      !(intent.brief.bath > 1 && id.startsWith('irge-p1-')) && match.exactRequirements(plan,intent,intent.tolerance))
      .sort((a,b) => Math.abs(a.plan.area-intent.brief.area)-Math.abs(b.plan.area-intent.brief.area) || a.id.localeCompare(b.id)).slice(0,70)];
  }};
  function normalize(body) {
    const fields = (obj,allowed) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
      Object.keys(obj).every(key => allowed.includes(key));
    assert(fields(body,['requestId','brief','options']) && fields(body.brief,['area','bed','bath','utility']) &&
      fields(body.options ?? {},['width','depth','allowRotation']) && resolver.validId(body.requestId));
    assert.equal(typeof body.brief.utility,'boolean');
    const intent = match.normalize(body.brief,body.options);
    return { requestId:body.requestId, brief:intent.brief, options:{width:intent.maxWidth ?? undefined,
      depth:intent.maxDepth ?? undefined,allowRotation:intent.allowRotation}, intent };
  }
  function plan({brief,options,requestId,intent},history) {
    const offers = {get:()=>null,put:()=>false,history:()=>history};
    const found = resolver.resolve(brief,{...options,requestId,archive,offers,learned:adapter,storage:null});
    const hashes = new Set();
    return found.rows.flatMap(row => {
      const tolerance = row.source === 'initial' ? intent.tolerance : 0;
      if (!match.review(row.plan) || !match.exactRequirements(row.plan,intent,tolerance)) return [];
      let spec;
      try { spec = house.fromPlan(row.plan); } catch { return []; }
      if (hashes.has(spec.hash)) return [];
      hashes.add(spec.hash);
      return [{...row, spec}];
    });
  }
  return { normalize,plan, validate:house.validate, geometryVersion:house.geometryVersion };
}

function contract(root) {
  const { createManifest } = require(path.join(root,'release/backend/house-assets.cjs'));
  const { bundleVersion } = require(path.join(root,'release/backend/house-previews.cjs'));
  const { validate } = require(path.join(root,'release/backend/house-spec.cjs'));
  const { inspectGLB } = require(path.join(root,'viewer/source/contract.cjs'));
  return function verify(directory,spec) {
    const at = name => path.join(directory,name);
    for (const [name,size] of limits) {
      const stat = fs.lstatSync(at(name));
      assert(stat.isFile() && stat.size > 0 && stat.size <= size,'Invalid bundle size');
    }
    assert(isDeepStrictEqual(validate(parse(at('house-spec.json'))),spec),'Expected exact selected HouseSpec');
    const expected = createManifest(directory,spec);
    const manifest = parse(at('house-assets.json'));
    for (const [key,value] of Object.entries(expected)) assert.deepEqual(manifest[key],value,'Model manifest mismatch');
    assert.equal(manifest.renderer,renderer);
    assert.equal(manifest.profile,'pbr');
    const report = parse(at('build-report.json'));
    assert.equal(report.hash,spec.hash);
    assert(report.customer && report.textureProfile === 'full' && report.atlas === hardware.atlas && report.samples === hardware.samples);
    assert(report.faces?.shell > 0 && report.faces?.cover > 0 && report.faces?.props > 0 && report.materials > 0 && report.lightmapMean > 0);
    assert.equal(report.doors,spec.p.openings.length);
    assert.equal(report.windows,spec.walls.filter(box => box.name==='window-glass').length);
    const furniture = {bed:'bed',bath:'toilet',living:'sofa',kitchen:'worktop'};
    for (const [index,room] of spec.p.rooms.entries()) {
      if (furniture[room.t]) assert(report.furnishedRooms.some(item => item.index===index && item.type===room.t && item.piece===furniture[room.t]));
    }
    for (const name of [scene.model,scene.roof]) {
      const bytes=fs.readFileSync(at(name));
      const gltf=inspectGLB(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
      assert(![...(gltf.images ?? []),...(gltf.buffers ?? [])].some(item=>item.uri&&!item.uri.startsWith('data:')));
      const roots=gltf.scenes[gltf.scene ?? 0].nodes.map(index=>gltf.nodes[index]);
      assert(roots.some(node=>node.extras?.irgeSurface==='lightmap' && gltf.meshes[node.mesh].primitives.every(primitive =>
        Number.isInteger(primitive.attributes.TEXCOORD_1))));
    }
    const png=fs.readFileSync(at(scene.illumination));
    assert(png.length>=24 && png.readUInt32BE(16)===hardware.atlas && png.readUInt32BE(20)===hardware.atlas);
    const version = bundleVersion(spec.hash,Object.values(scene).map(name => expected.files[name]));
    const preview = parse(at('house-preview.json'));
    assert(preview.schema === 'irge.house-preview/1' && preview.status === 'ready' &&
      preview.geometryHash === spec.hash && preview.assetVersion === version);
    const files = Object.fromEntries(Object.values(scene).map(name => [name,{sha256:expected.files[name],byteLength:fs.statSync(at(name)).size}]));
    const images = {};
    for (const [role,name] of Object.entries(previews)) {
      const entry = preview.images[role];
      const bytes = fs.readFileSync(at(name));
      assert(entry.file === name && entry.mimeType === 'image/webp' && entry.byteLength === bytes.length &&
        entry.sha256 === sha(bytes) && entry.width === 1200 && entry.height === 750 && bytes.length >= 24 &&
        bytes.toString('ascii',0,4) === 'RIFF' && bytes.readUInt32LE(4)+8 === bytes.length &&
        bytes.toString('ascii',8,12) === 'WEBP','Invalid version-bound preview');
      const {width,height,sha256,byteLength,mimeType} = entry;
      files[name] = {sha256,byteLength};
      images[role] = {width,height,sha256,byteLength,mimeType};
    }
    return { version, files, images };
  };
}

module.exports = { baseline, checkpoint, renderer, hardware, scene, previews, types, limits, sha, pinned, makePlanner, contract, versionedViewer };
