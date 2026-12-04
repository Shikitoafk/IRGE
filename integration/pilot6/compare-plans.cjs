'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const P=require('../../research/pilot6/protocol.cjs');

const [release,pilot4,out]=process.argv.slice(2);
assert(release&&pilot4&&out,'Usage: compare-plans.cjs <package> <Pilot 4 checkout> <output>');
const R=P.runtime(release);
const evidence=path.resolve(__dirname,'../../research/pilot6/results/examples/H21');
const request=require(path.join(evidence,'request.json'));
const trained=R.House.validate(require(path.join(evidence,'house-spec.json')));
const trainedOrigin=require(path.join(evidence,'generation.json')).generation;
const frozen=R.Existing.infer(request).candidates.map(x=>({...x,spec:x.houseSpec,
  topology:R.Data.layoutKey(x.houseSpec.p),quality:P.attributes(x.houseSpec,R)}));
const picked=R.Quality.selectQuality(frozen)[0];
assert(picked&&picked.spec.hash!==trained.hash);
assert.equal(trained.hash,trainedOrigin.geometryHash);
assert.deepEqual(picked.spec.brief,trained.brief);
const quality=P.attributes(trained,R);
const figures={brief:request.brief,seed:request.seed,
  pilot6:{generation:trainedOrigin,footprint:[trained.p.width,trained.p.depth],quality},
  pilot5:{generation:picked.generation,footprint:[picked.spec.p.width,picked.spec.p.depth],quality:picked.quality}};
const visual=require(path.join(path.resolve(pilot4),'research/generative/visual.cjs'));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'matched-plans.svg'),visual.compare(trained,picked.spec)
  .replace('Procedural baseline','Frozen Pilot 5').replace('Learned proposal','Pilot 6 GRU'));
P.write(path.join(out,'comparison.json'),figures);
P.write(path.join(out,'pilot5-house-spec.json'),picked.spec);
