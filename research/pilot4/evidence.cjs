'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const House=require('../../house-spec.cjs');
const C=require('../pilot3/decoder.cjs');
const G=require('../generative/grammar.cjs');
const I=require('../pilot3/inference.cjs');
const Q=require('./quality.cjs');
const V=require('./variant.cjs');

const root=process.argv[2]??path.join(__dirname,'results','cpu-001');
const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const write=(name,body)=>fs.writeFileSync(path.join(root,name),body);
const json=(name,value)=>write(name,JSON.stringify(value,null,2)+'\n');
const spec=House.validate(read('demo/house-spec.json'));
const quality=read('demo/quality.json');
const draft=read('demo/model-actions.json');
const supplied=C.normalizeBrief(read('demo/brief.json'));
assert.deepEqual(G.compilePlan(supplied,draft).spec,spec);
assert(C.checked({spec}).clear);
assert.equal(quality.selected.hash,spec.hash);
assert.deepEqual(Q.spatial(spec),quality.selected.quality);
const metrics=read('metrics.json');
assert(metrics.efficiency.sameOutputs);
const failures=read('previous-55.json');
assert.equal(failures.length,55);
assert(failures.every(f=>f.fallback));
assert.equal(failures.filter(f=>f.robustOriginal).length,11);
const alternatives=read('experimental-topologies.json');
for(const a of alternatives){
  assert.deepEqual(V.validate(a.result,a.brief,House.validate(a.parent)),a.validation);
  assert.throws(()=>House.validate(a.result));
}
const fresh=JSON.parse(gunzipSync(fs.readFileSync(path.join(root,'fresh-cases.json.gz'))));
const supplemented=fresh.map(row=>{
  const output=row.better.length?[...row.better]:row.rules;
  return {brief:row.brief,n:output.length,source:row.better.length?'quality-selected-learned':'quality-selected-procedural-fallback'};
});
const paired=fresh.filter(r=>r.better.length===5&&r.rules.length===5);
const meanScore=plans=>plans.reduce((n,p)=>n+p.quality.score,0)/plans.length;
json('coverage-and-paired-quality.json',{
  freshBriefs:fresh.length,comparableBriefs:paired.length,
  qualitySelectedLearnedMean:meanScore(paired.flatMap(r=>r.better)),
  qualitySelectedProceduralMean:meanScore(paired.flatMap(r=>r.rules)),
  proceduralFallbackBriefs:supplemented.filter(r=>r.source.endsWith('fallback')).length,
  fullOffersWithFallback:supplemented.filter(r=>r.n===5).length,
  cases:supplemented,
});

const {spec:bedSpec,placement}=read('bedroom-example.json');
House.validate(bedSpec);
const bedroom=bedSpec.p.rooms[placement.index];
const styles={bed:'#396d72',wardrobe:'#ae7158',nightstand:'#b39c6e'};
const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 490" font-family="Arial,sans-serif"><rect width="800" height="490" fill="#fbfaf5"/><text x="34" y="53" font-size="25" fill="#283631">Joint bedroom placement</text>`+
  ['deterministic','learned'].map((method,i)=>{
    const result=placement[method];
    const scale=Math.min(323/bedroom.w,315/bedroom.d);
    const items=result.items.map(({box,asset})=>`<rect x="${box[0]-bedroom.x}" y="${box[1]-bedroom.y}" width="${box[2]-box[0]}" height="${box[3]-box[1]}" fill="${styles[asset]}"/>`).join('');
    return `<g transform="translate(${35+i*390} 100)"><text font-size="17">${method==='learned'?'Learned ordering + route check':'Deterministic ordering + route check'}</text><g transform="translate(0 27) scale(${scale})"><rect width="${bedroom.w}" height="${bedroom.d}" fill="#eee7d9" stroke="#374540" stroke-width=".04"/>${items}</g><text y="${45+bedroom.d*scale}" font-size="13">Route score ${result.judgment.score.toFixed(2)}</text></g>`;
  }).join('')+'<text x="35" y="470" font-size="13" fill="#283631">Green bed · terracotta wardrobe · ochre nightstand</text></svg>\n';
write('bedroom-comparison.svg',svg);

const manifest=path.join(root,'demo/asset-manifest.json');
if(fs.existsSync(manifest)){
  const actual=read('demo/asset-manifest.json');
  assert.equal(actual.geometryHash,spec.hash);
  assert.equal(actual.specSha256,House.sha256(fs.readFileSync(path.join(root,'demo/house-spec.json'))));
  const native=read('demo/native-evidence.json'),browser=read('demo/browser-evidence.json');
  const html=fs.readFileSync(path.join(root,'demo/offline-demo.html'),'utf8');
  const embedded=Buffer.from(html.match(/id="asset-base">data:model\/gltf-binary;base64,([^<]+)/u)[1],'base64');
  assert.deepEqual(JSON.parse(html.match(/id="house-data">([^<]+)/u)[1]),spec);
  assert.equal(House.sha256(embedded),native.presentedGlbSha256);
  assert.equal(House.sha256(embedded.subarray(20+embedded.readUInt32LE(12))),native.geometrySha256);
  assert.equal(browser.hash,spec.hash);
  assert(browser.cutaway&&browser.planMode&&browser.offline&&browser.externalRequests===0);
}
console.log('Verified prior failures, novelty prototypes, paired coverage, exact learned HouseSpec, Factory and offline evidence.');
