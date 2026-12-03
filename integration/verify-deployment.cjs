'use strict';

const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {readSelection}=require('../viewer/source/contract.cjs');

const [url,modernFile,referenceFile]=process.argv.slice(2);
const roles={model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};

async function main() {
  assert(url&&modernFile&&referenceFile,
    'Usage: node integration/verify-deployment.cjs <origin> <published manifests.json> <backend/house-asset-references.json>');
  const site=new URL(url);
  const local=['127.0.0.1','localhost','[::1]'].includes(site.hostname);
  assert(site.protocol==='https:'||(local&&site.protocol==='http:'),'Deployment needs HTTPS outside loopback for SHA-256');
  const [entries,reference]=await Promise.all([modernFile,referenceFile].map(async file=>JSON.parse(await readFile(file))));
  async function request(route,options={}) {
    const res=await fetch(new URL(route,site),{...options,redirect:'error',signal:options.signal??AbortSignal.timeout(30000)});
    assert.equal(res.status,200,route);
    return res;
  }
  const post=(route,body,headers)=>request(route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  function variantHeaders(response) {
    assert(response.headers.get('vary')?.toLowerCase().split(/\s*,\s*/).includes('x-irge-assets'),
      'Preserve Vary: X-IRGE-Assets');
    assert.match(response.headers.get('cache-control')??'',/\bno-store\b/,'Geometry-bound paths serve multiple variants');
  }
  const index=await request('/');
  assert.match(await index.text(),/data-plan-server="enabled"\s+data-asset-variants="enabled"/);
  const viewer=await request('/viewer/irge.html',{method:'HEAD'});
  assert.match(viewer.headers.get('content-type')??'',/text\/html/);
  for(const {area,manifest} of entries) {
    const {geometryHash,files}=manifest;
    const brief={area,bed:{96:2,118:3,160:4}[area],bath:2,utility:false};
    const match=await post('/api/plans/match',{brief,requestId:'staging-test-'+area+'-'+Date.now()});
    const offer=await match.json();
    const planId='house-'+geometryHash;
    const row=offer.rows.find(item=>item.id===planId);
    assert(row,area+' exact plan offered');
    for(const mode of ['default','reference','default']) {
      const isReference=mode==='reference';
      const headers=isReference?{'X-IRGE-Assets':'reference'}:{};
      const response=await post('/api/houses/resolve',{offerKey:offer.key,planId},headers);
      variantHeaders(response);
      const resolved=await response.json();
      assert.deepEqual(resolved.houseSpec.p,row.plan);
      for(const [role,name] of Object.entries(roles)) {
        const expected=(isReference?reference[area].files:files)[name];
        assert.equal(resolved.asset[role].sha256,expected,name+' descriptor matches '+mode);
      }
      await readSelection(resolved,geometryHash,AbortSignal.timeout(30000),async (route,{signal})=>{
        const file=await request(route,{headers,signal});
        variantHeaders(file);
        const type=route.endsWith('.glb')?'model/gltf-binary':'image/png';
        assert.equal(file.headers.get('content-type'),type);
        return file;
      });
      console.log(area+' m² '+mode+' hashes, content types and cache headers passed');
    }
  }
}

main().catch(error=>{ console.error(error); process.exitCode=1; });
