'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const Contract = require('./contract.cjs');
const Engine = require('../../engine.js');
const Plan = require('../../panorama-plan.js');
const Fixtures = require('../../fixtures.js');

const sha = data => createHash('sha256').update(data).digest('hex');

test('Detailed version binds all three digests before requests and maintains the unversioned fallback', async()=>{
  const p=Engine.generate({area:72,bed:2,bath:1,utility:true},0,18);
  const hash=await Plan.hash(p);
  const houseSpec={schema:Contract.SPEC_SCHEMA,unit:'m',levelCount:1,hash,p,walls:Engine.mesh(p),fixtures:Fixtures.roomFixtures(p)};
  const names={model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};
  const byUrl=new Map();
  const asset={schema:Contract.ASSET_SCHEMA};
  for(const [role,name] of Object.entries(names)){
    const url='/api/house-assets/'+hash+'/'+name, bytes=Buffer.from('test bundle '+name);
    asset[role]={url,sha256:sha(bytes),byteLength:bytes.length};
    byUrl.set(url,bytes);
  }
  const version=sha(JSON.stringify(['irge.pbr-bundle/1',hash,...Object.keys(names).map(role=>asset[role].sha256)]));
  const selection={status:'asset',geometryHash:hash,geometryVersion:Plan.version,houseSpec,asset,assetVersion:version};
  let requested=0;
  const fetchFile=async url=>{requested++;return new Response(byUrl.get(url));};
  const read=(input,expected)=>Contract.readSelection(input,hash,undefined,fetchFile,undefined,expected);
  assert.equal((await read(selection,version)).assetVersion,version);
  assert.equal(requested,3);
  await assert.rejects(read({...selection,assetVersion:'1'.repeat(64)},version),/asset version mismatch/);
  await assert.rejects(read(selection,'2'.repeat(64)),/asset version mismatch/);
  await assert.rejects(read({...selection,assetVersion:undefined},version),/asset version mismatch/);
  assert.equal(requested,3);
  const {assetVersion,...legacy}=selection;
  assert.equal((await read(legacy)).house.hash,hash);
  assert.equal(requested,6);
  byUrl.set(asset.roof.url,Buffer.alloc(asset.roof.byteLength,1));
  await assert.rejects(read(selection,version),/Asset digest mismatch: roof/);
});
