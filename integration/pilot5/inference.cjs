'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const House = require('../house-spec.cjs');
const Match = require('../match-cache.js');
const {fixtureMetrics} = require('../research/generative/evaluation.cjs');
const C = require('../research/pilot3/decoder.cjs');
const {random,propose} = require('../research/generative/model.cjs');
const G = require('../research/generative/grammar.cjs');
const {roomFixtures} = require('../fixtures.js');

const checkpointSha256 = '4de1eb471efeaf38b8406d9381edac2cf0ff65e5bb1b9d8ed8d9bc7a091e19df';
const workerTimeoutMs = 3000;
const attempts = 24;

function assessDraft(intent,draft) {
  const result=G.compilePlan(intent,draft,{materialize:false});
  if(!result.p) return {...result,clear:false,houseSpecValid:false};
  const checked=C.checked({...result,spec:{p:result.p,fixtures:roomFixtures(result.p)}});
  delete checked.spec;
  return checked;
}

function loadCheckpoint() {
  const bytes = fs.readFileSync(path.join(__dirname,'../research/pilot3/weights.json'));
  assert.equal(House.sha256(bytes), checkpointSha256, 'Expected frozen floor-plan weights');
  return JSON.parse(bytes);
}

function infer({brief,seed,policy='pilot5'}, checkpoint=loadCheckpoint()) {
  const intent = C.normalizeBrief(brief);
  assert(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, 'Expected a 32-bit unsigned seed');
  assert(['pilot4','pilot5'].includes(policy),'Unknown inference policy');
  const assess=draft=>assessDraft(intent,draft);
  const direct=policy==='pilot5'&&intent.brief.bath===3&&intent.brief.utility;
  const decoder = direct?null:C.createDecoder(intent,checkpoint,{assessDraft:assess});
  const diagnostics = {attempts,rawValid:0,rawClear:0,repaired:0};
  const rng = random(seed);
  const candidates = [];
  for (let trial=0;trial<attempts;trial++) {
    let draft,result;
    if (direct) {
      draft = propose(intent,checkpoint,rng);
      result = assess(draft);
      diagnostics.rawValid+=Number(result.houseSpecValid);
      diagnostics.rawClear+=Number(result.clear);
      if (result.houseSpecValid&&!result.clear) {
        const repair=C.doorRepair(intent,draft,result,assess,6);
        ({draft,result}=repair);
        diagnostics.repaired+=Number(result.clear);
      }
      if(!result.clear)continue;
    } else {
      ({draft,result}=decoder.decode(rng));
      if(!result.clear)break;
      diagnostics.rawValid++;
      diagnostics.rawClear++;
    }
    const spec = House.validate(House.fromPlan(result.p));
    const fixtures = fixtureMetrics(spec);
    assert(!fixtures.fixtureCollisions && !fixtures.doorConflicts.length);
    assert(Match.exactRequirements(spec.p,intent,0));
    if(candidates.some(v=>v.houseSpec.hash===spec.hash)) continue;
    candidates.push({houseSpec:spec, actions:draft, generation:{
      kind:'learned',checkpointSha256, checkpoint:'pilot-4-a16051a', seed, trial, geometryHash:spec.hash,
      decoding:direct?'sample-validate-repair':'constrained', geometry:'deterministic',rehearsal:false,
    }});
  }
  return {status:candidates.length?'generated':'infeasible-or-budget',candidates,
    diagnostics:{...diagnostics,...decoder?.diagnostics}};
}

if (require.main===module) {
  try {
    const request=JSON.parse(fs.readFileSync(process.argv[2]??0,'utf8'));
    process.stdout.write(JSON.stringify(infer(request))+'\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode=1;
  }
}

module.exports={infer,assessDraft,loadCheckpoint,checkpointSha256,workerTimeoutMs,attempts};
