'use strict';

// Run the Backend's own synthetic HTTPS acceptance against an isolated viewer overlay.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const [pilot, pair, release, q72, a85, out, manifest] = process.argv.slice(2);
assert(manifest, 'Usage: verify-pilot-viewer-pair.cjs <pilot source> <viewer pair> <accepted release> <Q72 data> <85 data> <new output> <release manifest SHA>');
assert(process.env.IRGE_TEST_TLS_KEY && process.env.IRGE_TEST_TLS_CERT && process.env.NODE_EXTRA_CA_CERTS,
  'Provide a local test certificate and key as required by the Backend harness.');
const output = path.resolve(out);
fs.mkdirSync(output);
const scratch = path.join(output,'local-pilot');
fs.cpSync(pilot,scratch,{recursive:true,errorOnExist:true,force:false});

function update(name, before, after) {
  const file=path.join(scratch,name), source=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
  assert.equal(source.split(before).length,2,'Expected one pilot integration point in '+name);
  fs.writeFileSync(file,source.replace(before,()=>after));
}
update('client.js',
`    const asset={schema:exact.asset.schema};
    for (const [role,name] of Object.entries({model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'})) {
      asset[role]={...exact.asset[role],url:`+'`/api/house-assets/${row.geometryHash}/${name}`'+`};
    }
    viewer=window.IRGEViewerHost.mount(get('viewer'),{...exact,asset},`,
`    viewer=window.IRGEViewerHost.mount(get('viewer'),{...exact,offerId},`);
update('server.cjs',
  String.raw`/^\/viewer\/irge\.html\?hash=[a-f0-9]{64}$/`,
  String.raw`/^\/viewer\/irge\.html\?hash=[a-f0-9]{64}(?:&assetVersion=[a-f0-9]{64})?$/`);
update('server.cjs',`path.join(root,'release/site/viewer',html?'irge.html':'irge-host.js')`,
  `path.join(process.env.IRGE_TEST_PAIR,html?'irge.html':'irge-host.js')`);
update('server.cjs',`const sceneRequest = ['GET','HEAD'].includes(method) && legacyScene.exec(route);`,
  `const sceneRequest = false; // disable the legacy path in this scratch verifier`);
update('verify.cjs',
`        const page=await ctx.newPage(), errors=[];`,
`        const page=await ctx.newPage(), errors=[], delivered=[];
        const owner=(await call(offers+'/'+samples[index].offer.offerId,{cookie:cookies[index]})).value;
        const expected=owner.rows[0];
        page.on('response',response=>{
          const url=new URL(response.url());
          if(/\\/(baked\\.glb|roof\\.glb|illumination\\.png)$/.test(url.pathname)){
            delivered.push({path:url.pathname,status:response.status()});
          }
        });`);
update('verify.cjs',
`        await page.getByRole('button',{name:'Прогулка',exact:true}).press('Enter',{timeout:60000});`,
`        assert.equal(new URL(frame.url()).searchParams.get('assetVersion'),expected.assetVersion);
        assert.equal(await frame.evaluate(()=>window.__irgeView().assetVersion),expected.assetVersion);
        assert.deepEqual(delivered.map(item=>item.path).sort(),['model','roof','illumination']
          .map(role=>expected.asset[role].url).sort());
        assert(delivered.every(item=>item.status===200));
        (proof.privateViewerPair??=[]).push({width,geometryHash:expected.geometryHash,assetVersion:expected.assetVersion,
          routes:delivered.length,allOwnerVersioned:delivered.every(item=>item.path.startsWith('/api/pilot/offers/'))});
        await page.getByRole('button',{name:'Прогулка',exact:true}).press('Enter',{timeout:60000});`);
const result=spawnSync(process.execPath,[path.join(scratch,'verify.cjs'),release,q72,a85,path.join(output,'data'),manifest],
  {stdio:'inherit',env:{...process.env,IRGE_TEST_PAIR:path.resolve(pair),IRGE_TEST_BROWSER:'1'}});
if(result.error) throw result.error;
process.exitCode=result.status??1;
