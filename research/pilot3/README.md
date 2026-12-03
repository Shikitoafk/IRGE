# IRGE Generative Model Pilot 3

The constrained decoder kept the Pilot 2 checkpoint and produced a valid, clearance-checked HouseSpec on all **864 emitted draws** across 36 new synthetic briefs. The 16 tight two-bathroom briefs each received five distinct plans. The stock House Factory built three novel generated houses. The 155.66 m² build has a verified interactive offline viewer.

## Competition demo

Download [the offline HTML](results/cpu-002/factory-1/offline-demo.html) and open it in Chrome or Edge. The scene begins outside. Use WASD to walk, click “В гостиную” for the guided entrance route, and use the room map to visit the kitchen, bedroom or bathroom. “Облёт” opens the exterior orbit. “Снять крышу” shows the cutaway, and “Сверху” opens plan mode.

| Factory output | 2D view | Exact structured input | Asset evidence |
| --- | --- | --- | --- |
| 155.66 m², 4 beds, 2 baths | [Plan](results/cpu-002/factory-1/plan.svg) | [HouseSpec](results/cpu-002/factory-1/house-spec.json) | [Manifest](results/cpu-002/factory-1/asset-manifest.json) · [Dollhouse](results/cpu-002/factory-1/interactive-dollhouse.jpg) |
| 162.02 m², 4 beds, 2 baths | [Plan](results/cpu-002/factory-2/plan.svg) | [HouseSpec](results/cpu-002/factory-2/house-spec.json) | [Manifest](results/cpu-002/factory-2/asset-manifest.json) |
| 122.02 m², 3 beds, 2 baths | [Plan](results/cpu-002/factory-3/plan.svg) | [HouseSpec](results/cpu-002/factory-3/house-spec.json) | [Manifest](results/cpu-002/factory-3/asset-manifest.json) |

The three outputs use fresh model-emitted actions and differ geometrically from all Pilot 2 examples and the matched stock-procedural attempts at the 18 cm novelty threshold. The first two also use a rear room order absent from the matched procedural attempts. Their [Factory evidence](results/cpu-002/factory-evidence.json) records the stock queue results and verifies the exported GLB, roof and lighting digests. The [browser verification](results/cpu-002/factory-1/browser-evidence.json) checks the full HouseSpec hash, WASD motion, the guided exterior-to-living route, three room controls, orbit, roof removal and plan mode. The offline test generated zero HTTP(S) requests and zero browser errors.

The scene is a concept-level proof built using portable Blender 4.3.2 and the CPU. Graphics Lab retained the GPU. The Factory’s baked preview passed the browser checks and showed visible lightmap blotching at both 384 and 1024 pixels. The competition HTML uses its stock native-material draft via the frozen viewer’s existing glTF surface setting. The draft’s geometry buffer and HouseSpec are byte-identical to that Factory export. It has simpler lighting and clean walls. The three registered manifests describe the stock baked bundles, and the native demo has its own provenance and browser evidence. [Native demo digest](results/cpu-002/factory-1/native-evidence.json) · [Baked browser proof](results/cpu-002/factory-1/stock-baked-browser-evidence.json) · [Stock Factory and viewer revision](https://github.com/Shikitoafk/IRGE/tree/954d3b9b7cd1533d47454c24d963d392007d9e28).

## Evaluation

Each method had 24 emitted attempt slots per brief. Baselines are Pilot 2’s stock procedural generator and its uniform untrained sampler. The 36 scored briefs use new area and plot combinations, including 16 tight two-bathroom plots. Four impossible controls yielded zero plans with every method. Exact normalized briefs were checked against all Pilot 2 splits. The published examples also pass the mirror- and rotation-invariant 18 cm shape comparison against the entire earlier corpus. Some room programs and both corridor grammars are shared with Pilot 2.

| Method | Raw HouseSpec | With clearance before repair | Post-repair HouseSpec / with clearance | Briefs with five distinct clear plans |
| --- | ---: | ---: | ---: | ---: |
| Stock procedural | 808/864 | 730/864 | 808 / 730 | 36/36 |
| Untrained uniform | 187/864 | 153/864 | 187 / 153 | 12/36 |
| Unmasked learned, rejection only | 467/864 | 434/864 | 467 / 434 | 34/36 |
| Same learned draws, bounded repair | 467/864 | 434/864 | 499 / 497 | 36/36 |
| Constrained learned | **864/864** | **864/864** | **864 / 864** | **36/36** |

“Raw HouseSpec” counts an emitted program after the standard metric compiler, exact-brief and geometry checks, before the separate repair pass and shortlist deduplication. A constrained draw includes feasibility checks **during** decoding. It uses the same frozen weights as the unmasked rows. The earlier **67.9%** unmasked rate came from the Pilot 2 test briefs. The matched comparison on Pilot 3 is **54.1% unmasked versus 100% constrained**. The raw clearance gate measures overlaps between fixed kitchen and bath fixture groups and intersections with each doorway’s 65 cm keep-out, with 5 cm jamb padding.

On the tight slice the unmasked learned model emitted **138/384** valid HouseSpecs and filled five clear slots for **14/16** briefs. External repair raised those figures to **149/384** and **16/16**. The constrained decoder emitted **384/384** valid and clear HouseSpecs, with five distinct results for **16/16**. The procedural baseline emitted **328/384** valid HouseSpecs and also filled five clear slots for **16/16**.

The constrained shortlists contained **138/180** room orders absent from the matched procedural attempts and averaged **4.36** orders per brief, compared with **4.56** for the procedural baseline. All 180 were geometrically novel to the paired attempts and the earlier synthetic corpus at the measured threshold. All door graphs were connected. The room-level 50 cm portal-to-viewpoint probe passed **1,485/1,540** rooms. Zero shortlisted plans had a measured fixed-fixture collision or a blocked door keep-out. The probe covers concept geometry and fixed fixture boxes. Moveable furniture, exact door swing envelopes, and regulatory accessibility require separate evaluation.

The constrained method made 88,616 topology witness checks with prefix memoization and 16,833 numerical checks. It reverted to an already validated numerical value on 147 actions. The resulting 24-slot p90 was **301 ms/brief**, compared with **27 ms** for procedural on the same run. All timing values are local observations. The repair ablation recovered 63 clear drafts, including 32 that had failed the raw HouseSpec gate. Two originally clearance-conflicted drafts remained unsafe and were excluded.

## Topology diversity

CORE independently parsed all 244 Pilot 2 HouseSpecs and reported distinct hashes, matching bedroom and bathroom counts, and area reconciliation. It counted 220 straight-hall and 24 cross-hall designs and found flat roofs and warm-neutral styling throughout. The local replay reproduced the hashes, family counts, roof type and palette.

| Learned results | Cross / all plans | Briefs with both families |
| --- | ---: | ---: |
| Pilot 2, full sweep | 24/244 | 5/50 |
| Pilot 2, seven briefs passing cross-hall plot minima | 24/35 | 5/7 |
| Pilot 3 constrained, full sweep | 10/180 | 4/36 |
| Pilot 3 constrained, six briefs passing cross-hall plot minima | 10/30 | 4/6 |
| Pilot 3, clearance-preserving shortlist policy on those same draws | 12/30 | 6/6 |

Only 10 Pilot 2 briefs allowed the cross-hall room program and seven passed the plot minima. The training corpus was also imbalanced globally at 57 cross-hall plans in 597, although the family head had 57 of 117 cross-hall plans among program-eligible examples. Pilot 3 included 12 program-eligible briefs and six passed the plot minima. On those six briefs the constrained sampler drew cross-hall **54 times in 144 attempts**. Every one passed clearance. The unmasked sampler drew cross-hall 56 times and 53 passed clearance, which points to a mix of plot eligibility, conditional family preference and shortlist order.

All six Pilot 3 eligible plots had clearance-checked draws from both families. Selecting one of each before filling the remaining slots raised mixed-family coverage from four to six briefs, retained 180 plans and all 36 complete offers, and held mean ordering diversity at 4.36. This is an offline policy ablation. It uses the same validity gate and no new samples. The next diversity work needs a richer geometry grammar for non-rectangular footprints, alternate circulation graphs, roof forms and finishes. Propose and review representation changes before adding support to HouseSpec or Factory. [Family and topology metrics](results/cpu-002/topology.json).

## What the decoder does

1. For each family or next room token, search a bounded grammar prefix tree for a feasible completion. Mask tokens without a certificate. Room counts, plot fit, bathroom zoning and fixed-fixture clearance govern the certificate. The checkpoint samples among remaining tokens. Certificates are shared across draws for the same brief.
2. Sample up to two numerical bins per action from the checkpoint. Use the same metric compiler to check each update against the current feasible completion, including the fixture and doorway audit. Retain the known feasible value if both fail. The generated arrangement and metric proposals survive within two existing HouseSpec corridor families.
3. The separate repair ablation moves doors along their existing walls first, then tries bounded blends toward a feasible sizing prior. It preserves room order. Every repaired candidate repeats the full geometry and clearance checks. The per-attempt archive keeps raw actions, pre- and post-repair validity, failure cause and repair magnitude.
4. Deduplicate the clearance-checked results. On an empty feasible mask the offline CLI returns no learned proposal. The optional adapter retrieves up to three compatible caller-supplied catalogue HouseSpecs, enables learned proposals only when opted in, and tops up with procedural candidates. The product retains its existing planner and contracts.

The result supports using constrained generation as an optional source of alternatives. Next work should reduce witness-search cost under wider brief distributions, audit the measured portal-route failures, and assess full furniture and doors on fresh cases before any integration.

## Reproduce

Node.js 22.22.3 or later runs training-free inference and the benchmark on CPU with the included [synthetic-only weights](weights.json). The bounded benchmark ran in 16.5 s. It allows 90 s total wall time, 128 MiB of V8 old-space, 3,500 witness checks per brief, two numeric samples per action and no automatic retries.

```powershell
node research/pilot3/inference.cjs generate research/pilot3/results/cpu-002/factory-1/brief.json 34735
node research/pilot3/inference.cjs hybrid research/pilot3/results/cpu-002/factory-1/brief.json 34735 --learned
node research/pilot3/benchmark.cjs run my-pilot3-replay
node research/pilot3/verify.cjs research/pilot3/results/my-pilot3-replay
node research/pilot3/topology.cjs research/pilot3/results/my-pilot3-replay
```

Use the seed in each example’s `evidence.json` to replay its plan. The CLI accepts only normalized room counts, area and optional plot dimensions and rotation. The adapter is a research entry point. It owns no catalogue database, public route or publish action.

To rebuild the actual Factory proof, set `IRGE_FACTORY_ROOT` to the pinned worker checkout and `IRGE_FACTORY_DIR` to a new scratch directory. Add Blender 4.3.2 to `PATH`. Set `IRGE_RENDER_ASSETS` and `IRGE_HOUSE_ASSETS_DIR` to that empty scratch directory so the build uses the procedural materials. Clear GPU visibility with `CUDA_VISIBLE_DEVICES=-1`. Set the atlas to 384 and samples to 2 with `IRGE_FACTORY_ATLAS` and `IRGE_FACTORY_SAMPLES`. Use a scratch copy of the result directory for packaging.

```powershell
node house-factory.cjs enqueue-spec research/pilot3/results/cpu-002/factory-1/house-spec.json
# Repeat enqueue with factory-2 and factory-3, then run the stock worker.
node "$env:IRGE_FACTORY_ROOT/factory.cjs" work 3
# Run register once for each full geometry hash from factory-evidence.json.
node house-factory.cjs register <geometry-hash>
node research/pilot3/package-proof.cjs <viewer-dir> <factory-dir> <result-copy-dir>
node research/pilot3/browser-proof.cjs <viewer-dir> <chrome.exe> <offline-demo.html> <house-spec.json> <output-dir>
```

To reproduce the competition HTML, build the first house in a second scratch Factory directory with `IRGE_DRAFT=1`, atlas 1024 and samples 6. Then run `node research/pilot3/package-native.cjs <viewer-dir> <factory-job-dir> <new-scratch-dir> <output-html>` and rerun the browser proof. The remaining two baked outputs retain the lower proof setting.

[Aggregate metrics](results/cpu-002/metrics.json) · [Raw attempts and repairs](results/cpu-002/attempts.json.gz) · [Stock Factory jobs](results/cpu-002/factory-evidence.json)

## Publication scope

This work uses owner-authorized IRGE synthetic examples and the Pilot 2 model trained on synthetic geometry. The public research branch contains the minimum supporting research code, this checkpoint, synthetic evaluations, selected conceptual HouseSpecs, procedural-media evidence, and the viewer’s existing bundled license notices. Earlier research archives and the private memory repository stay outside its Git ancestry.
