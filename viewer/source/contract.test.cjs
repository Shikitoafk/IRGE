'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const Contract = require('./contract.cjs');
const Engine = require('../../engine.js');
const Plan = require('../../panorama-plan.js');
const Fixtures = require('../../fixtures.js');

const sha = data => createHash('sha256').update(data).digest('hex');
const offerId = '10000000-0000-4000-8000-000000000001';
const jobId = '20000000-0000-4000-8000-000000000001';
const names = {model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};

async function fixture(privateAssets=false) {
  const p=Engine.generate({area:72,bed:2,bath:1,utility:true},0,18);
  const hash=await Plan.hash(p);
  const houseSpec={schema:Contract.SPEC_SCHEMA,unit:'m',levelCount:1,hash,p,walls:Engine.mesh(p),fixtures:Fixtures.roomFixtures(p)};
  const payload=Object.fromEntries(Object.entries(names).map(([role,name])=>[role,Buffer.from('test bundle '+name)]));
  const version=sha(JSON.stringify(['irge.pbr-bundle/1',hash,...Object.values(payload).map(sha)]));
  const prefix=privateAssets?'/api/pilot/offers/'+offerId+'/jobs/'+jobId+'/assets/'+version:'/api/house-assets/'+hash;
  const byUrl=new Map();
  const asset={schema:Contract.ASSET_SCHEMA};
  for(const [role,name] of Object.entries(names)){
    const url=prefix+'/'+name, bytes=payload[role];
    asset[role]={url,sha256:sha(bytes),byteLength:bytes.length};
    byUrl.set(url,bytes);
  }
  const selection={status:'asset',geometryHash:hash,geometryVersion:Plan.version,houseSpec,asset,assetVersion:version,
    ...(privateAssets&&{offerId,jobId})};
  const requests=[];
  const fetchFile=async (url,options)=>{
    requests.push(url);
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.redirect,'error');
    return new Response(byUrl.get(url));
  };
  return {selection,version,hash,requests,byUrl,read:(input,expected)=>Contract.readSelection(input,hash,undefined,fetchFile,undefined,expected)};
}

test('detailed bundle binds all three digests and preserves the unversioned fallback', async()=>{
  const {selection,version,hash,read,requests,byUrl}=await fixture();
  assert.equal((await read(selection,version)).assetVersion,version);
  assert.equal(requests.length,3);
  await assert.rejects(read({...selection,assetVersion:'1'.repeat(64)},version),/asset version mismatch/);
  await assert.rejects(read(selection,'2'.repeat(64)),/asset version mismatch/);
  await assert.rejects(read({...selection,assetVersion:undefined},version),/asset version mismatch/);
  assert.equal(requests.length,3);
  const {assetVersion,...legacy}=selection;
  const fallback=await read(legacy);
  assert.equal(fallback.house.hash,hash);
  assert(!Object.hasOwn(fallback,'assetVersion'));
  assert.equal(requests.length,6);
  byUrl.set(selection.asset.roof.url,Buffer.alloc(selection.asset.roof.byteLength,1));
  await assert.rejects(read(selection,version),/Asset digest mismatch: roof/);
});

test('owner-only paths must match the exact offer, job, version and file role before downloading', async()=>{
  const {selection,version,read,requests}=await fixture(true);
  assert.equal((await read(selection,version)).assetVersion,version);
  assert.deepEqual(requests,Object.keys(names).map(role=>selection.asset[role].url));
  const badPaths=[
    selection.asset.roof.url.replace(offerId,'10000000-0000-4000-8000-000000000002'),
    selection.asset.roof.url.replace(jobId,'20000000-0000-4000-8000-000000000002'),
    selection.asset.roof.url.replace(version,'3'.repeat(64)),
    selection.asset.model.url,
    '/api/house-assets/'+selection.geometryHash+'/roof.glb',
    'https://example.org'+selection.asset.roof.url,
    selection.asset.roof.url+'?different=1',
  ];
  for(const url of badPaths){
    const altered={...selection,asset:{...selection.asset,roof:{...selection.asset.roof,url}}};
    await assert.rejects(read(altered,version),/Invalid 3D asset descriptor/);
  }
  await assert.rejects(read({...selection,offerId:undefined},version),/Invalid private scene identity/);
  await assert.rejects(read(selection),/Invalid private scene identity/);
  assert.equal(requests.length,3);
});
