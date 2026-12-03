'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const House = require('../house-spec.cjs');
const Match = require('../match-cache.js');
const {fixtureMetrics} = require('../research/generative/evaluation.cjs');
const C = require('../research/pilot3/decoder.cjs');
const {random} = require('../research/generative/model.cjs');
const G = require('../research/generative/grammar.cjs');
const {roomFixtures} = require('../fixtures.js');

const checkpointSha256 = '4de1eb471efeaf38b8406d9381edac2cf0ff65e5bb1b9d8ed8d9bc7a091e19df';
const demoHash = '169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8';
const demoSeed = 104773;
const demoBrief = {area:163.63,bed:4,bath:2,utility:false,width:13.64,depth:12.74,allowRotation:true};
const demoKey = C.normalizeBrief(demoBrief).key;
const workerTimeoutMs = 1800;
const rehearsalRequestId = 'irge-competition-learned-16363-v1';

function assessDraft(intent,draft) {
  const result=G.compilePlan(intent,draft,{materialize:false});
  if(!result.p) return {...result,clear:false,houseSpecValid:false};
  const checked=C.checked({...result,spec:{p:result.p,fixtures:roomFixtures(result.p)}});
  delete checked.spec;
  return checked;
}

function infer({brief,seed,exactDemo=false}) {
  const intent = C.normalizeBrief(brief);
  assert(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, 'Expected a 32-bit unsigned seed');
  if (intent.brief.bath === 3 && intent.brief.utility) {
    return {status:'unsupported-program', candidates:[]};
  }
  const bytes = fs.readFileSync(path.join(__dirname,'../research/pilot3/weights.json'));
  assert.equal(House.sha256(bytes), checkpointSha256, 'Expected frozen floor-plan weights');
  if (exactDemo) assert(intent.key === demoKey && seed === demoSeed, 'Rehearsal requires the exact brief and seed');
  const checkpoint = JSON.parse(bytes);
  const decoder = C.createDecoder(intent,checkpoint,{assessDraft:draft=>assessDraft(intent,draft)});
  const rng = random(seed);
  const candidates = [];
  for (let trial=0;trial<24;trial++) {
    const {draft,result} = decoder.decode(rng);
    if (!result.clear) break;
    const spec = House.validate(House.fromPlan(result.p));
    const fixtures = fixtureMetrics(spec);
    assert(!fixtures.fixtureCollisions && !fixtures.doorConflicts.length);
    assert(Match.exactRequirements(spec.p,intent,0));
    if(candidates.some(v=>v.houseSpec.hash===spec.hash)) continue;
    candidates.push({houseSpec:spec, actions:draft, generation:{
      kind:'learned',checkpointSha256, checkpoint:'pilot-4-a16051a', seed, trial, geometryHash:spec.hash,
      decoding:'constrained', geometry:'deterministic', rehearsal:exactDemo,
    }});
  }
  if (exactDemo) {
    const match=candidates.findIndex(c=>c.houseSpec.hash===demoHash);
    assert(match>=0, 'Frozen inference did not reproduce the approved rehearsal geometry');
    candidates.unshift(...candidates.splice(match,1));
  }
  return {status:candidates.length?'generated':'infeasible-or-budget',candidates, diagnostics:decoder.diagnostics};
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

module.exports={infer,assessDraft,demoHash,demoSeed,demoBrief,demoKey,checkpointSha256,rehearsalRequestId,workerTimeoutMs};
