# IRGE Pilot 4 · Spatial quality

Pilot 4 continues from published Pilot 3 commit `f4d0956`. It reuses the frozen floor-plan checkpoint. A separate nine-weight bedroom model tests a narrow furniture decision. The procedural planner remains the production path. The floor-plan research uses the canonical HouseSpec. The two geometry prototypes use a separate research format.

## Interactive house

The **163.63 m², four-bedroom, two-bathroom cross-hall house** is an unedited learned draw for a fresh brief. The selected plan had a verified route to the original viewpoint in all ten rooms, no measured fixed-fixture or door-zone conflicts, and zero proportion flags under the pilot rubric. The first eligible learned draw for this brief scored 77.00 on the pilot rubric and had two proportion flags. Quality selection chose a distinct learned draw scoring 84.77. Both drawings came from the same brief and checkpoint.

[Offline walkthrough](results/cpu-001/demo/offline-demo.html) · [2D comparison](results/cpu-001/demo/plan.svg) · [HouseSpec](results/cpu-001/demo/house-spec.json) · [Sampled actions](results/cpu-001/demo/model-actions.json) · [Cutaway](results/cpu-001/demo/interactive-dollhouse.jpg)

The stock House Factory produced the GLB, roof and lightmap in 11.4 s using Blender 4.3.2 on CPU. The offline browser proof uses the native-material Factory export and retains its GLB geometry buffer byte for byte. Headless Chrome verified the complete HouseSpec hash, WASD motion, the guided entrance, kitchen, bedroom and bathroom controls, orbit, roof removal and plan mode. It reported zero network requests and zero page errors. The proof uses the Factory’s procedural furnishings and basic lighting. The joint furnishing prototype and new topology variants remain separate from this scene. The 3D Engine workstream received the CPU-only, immutable-geometry handoff with a request to coordinate with Graphics Lab. Independent graphics acceptance remains pending.

[Stock Factory asset manifest](results/cpu-001/demo/asset-manifest.json) · [Native geometry binding](results/cpu-001/demo/native-evidence.json) · [Offline interaction evidence](results/cpu-001/demo/browser-evidence.json)

## The 55 earlier route failures

The replay reproduced all **55** flagged probes from Pilot 3 using the original algorithm. All were bathrooms. Forty-four original viewpoints overlapped the expanded boundary of a fixed fixture. Seven had a valid route with a finer grid. Four more passed with explicit door-centred seeds and swept segments. The updated probe found a reachable alternative position for all 55, including the 44 with obstructed viewpoints. The proposed alternate positions are logged against each unchanged HouseSpec. They are research evidence and do not change canonical room cameras.

The probe uses a 0.50 m square envelope with wall allowance. It seeds at real doorway offsets, checks the approach from the threshold, and verifies that the relevant portals belong to one sampled connected component. It uses a 0.20 m grid supplemented with fixture boundaries, door targets and the original viewpoint. It does not account for exact door swing, plumbing, disability standards or the renderer’s complete furniture set. [Failure records and reachable coordinates](results/cpu-001/previous-55.json)

## Fresh quality benchmark

Thirty synthetic briefs were absent from Pilot 2 and Pilot 3. An 18 cm mirror- and rotation-aware geometry filter compared every selected layout with the Pilot 2 corpus and Pilot 3 shortlists. All 600 emitted learned candidates passed exact-brief, HouseSpec and fixed-fixture clearance checks and the novelty filter. Five briefs sharing a three-bathroom plus utility program exhausted the 3,500-check search limit before any family certificate. The procedural baseline completed all five.

All policies shared a 24-attempt budget. “Quality-selected” scores only validated proposals, and prefers distinct room bank orders before repeat orders. The score aggregates portal access, original viewpoint success, proportion flags, corridor floor area, door-centre separation from the entry, and public/bedroom-bath proximity. Entry distance is a proxy for privacy. Door-centre distance approximates adjacency rather than actual walking length.

| Policy | Five plans | Original viewpoints reachable | Proportion flags | Distinct room orders per brief | Mean quality score |
| --- | ---: | ---: | ---: | ---: | ---: |
| Learned, first distinct | 25/30 | 1001/1030 | 191 | 3.63 | 80.56 |
| Learned, quality-selected | 25/30 | 1028/1031 | 41 | 4.17 | 85.28 |
| Procedural, first distinct | 30/30 | 1223/1281 | 155 | 4.57 | 81.86 |
| Procedural, quality-selected | 30/30 | 1246/1277 | 25 | 4.93 | 85.43 |

In the 25 briefs where both methods completed five plans, quality-selected learned and procedural scored 85.28 and 85.10. This is a close comparison of synthetic scores with no human preference labels. The learned policy kept six cross-hall variants, compared with five under the first-distinct policy. Mean nearest bedroom-door separation from the entrance rose from 6.04 to 6.92 m, and mean living-to-kitchen door distance fell from 3.27 to 2.82 m. Guest bath distance rose from 1.87 to 2.00 m, the closest bedroom to family bath moved from 2.03 to 2.06 m and corridor area rose from 14.60% to 15.01%. All selected rooms had a connected set of portals in the new probe. Replaying the five empty learned offers with the cleared procedural results restored five alternatives on all 30 briefs.

[Full measurements](results/cpu-001/metrics.json) · [Per-brief evidence](results/cpu-001/fresh-cases.json.gz) · [Paired quality and fallback](results/cpu-001/coverage-and-paired-quality.json)

## New footprint and circulation topology

The research contract `irge.research.room-graph/1` stores a footprint polygon, room rectangles, openings and the immutable parent HouseSpec hash. A bounded transformation of a learned cross-hall plan preserved 131.63 m² and created a six-corner L-shaped footprint with a rear court. A transformation of a separate learned straight-hall plan at 106.37 m² added a 1.66 m opening between living and kitchen. This creates a public circulation loop alongside the original hallway path. Both preserve the room program and validate exact area, plot fit, geometric containment, shared opening spans, fixed-fixture clearance and connected room portals. The original HouseSpecs remain unchanged. The transformed footprints are deterministic research prototypes. A learned grammar and renderer for these shapes still require a versioned handoff and approval.

[Topology comparisons](results/cpu-001/experimental-topologies.svg) · [Research graphs and parent identities](results/cpu-001/experimental-topologies.json)

## Joint bedroom furnishings

The research pool draws complete configurations of beds, wardrobes and optional nightstands. It uses wall-relative orientations, group clearance, window avoidance for tall storage, and approach areas for the bed and storage. The deterministic method spreads its exact-check budget across different bed and wardrobe walls. A nine-coefficient regression model learned to prioritize configurations from 902 samples in 38 rooms from the Pilot 2 training split. Both methods perform up to ten exact route checks on the same candidate pool and use the same final clearance and usability test.

Both methods found a usable bed and wardrobe arrangement in **25/25 fresh bedrooms**, with the same mean score of **0.9816**, under the pilot proxy. This small synthetic cohort shows no measured benefit from learned ordering over the strong deterministic baseline. The result covers one room at a time and a narrow furniture inventory. The next useful comparison would add tighter configurations, multiple simultaneous furniture functions and independent design-quality labels.

[Furniture comparison](results/cpu-001/bedroom-comparison.svg) · [Transforms and evidence](results/cpu-001/bedroom-example.json) · [Learned furniture weights](results/cpu-001/furniture-weights.json)

## Decoder profiling and reproduction

The CPU profile identified repeated span projection, allocation and geometry serialization inside feasibility checks. The optimized path avoids constructing walls, roof meshes, navigation nodes and geometry hashes for tentative checks. It reuses the same plan validation and fixture generation, and materializes the canonical HouseSpec for emitted plans. It also avoids temporary arrays in the span-projection loop. Before/after runs used identical seeds and alternated execution order by brief. The optimized path reproduced every emitted action, exact HouseSpec and decoder counter. On those same 30 briefs, p90 fell from **370 ms to 252 ms** over 24 attempts, about **32%**. This cohort is more demanding than the 301 ms Pilot 3 cohort. Quality scoring is measured separately from decode time.

Run on Node.js 22.22.3. The full benchmark took about 20 s with 137 MiB recorded peak RSS. The worker uses CPU, a 115 s wall time limit, 144 MiB of V8 old space and no automatic retries. The earlier model weights are at [Pilot 3 checkpoint](../pilot3/weights.json). The offline Factory proof uses [the pinned 3D Engine and Factory](https://github.com/Shikitoafk/IRGE/tree/954d3b9b7cd1533d47454c24d963d392007d9e28).

```powershell
node research/pilot4/run.cjs run new-replay
node research/pilot4/variant.cjs research/pilot4/results/new-replay
node research/pilot4/evidence.cjs research/pilot4/results/new-replay
```

To rebuild the scene, follow the [isolated Pilot 3 Factory commands](../pilot3/README.md) with the new `demo/house-spec.json`, `IRGE_DRAFT=1`, and the 384-pixel CPU proof profile. Feed the resulting job directory to `research/pilot3/package-native.cjs` and run `research/pilot3/browser-proof.cjs` against the output. The local benchmark recreates the learned actions and 2D plan without running Blender.
