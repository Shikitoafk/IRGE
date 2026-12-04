# IRGE Pilot 6 product candidate

The isolated local candidate adds optional inference with the accepted Pilot 6 GRU to a fresh extraction of competition release `e57eda8`. The production planner remains the release default. The existing optional Pilot 5 checkpoint is the comparison and rollback setting. Pilot 6 receives only the normalized brief. The private catalog still fills up to three compatible slots first. The worker samples new arrangements from the accepted GRU and passes them through the shared HouseSpec and clearance validators. Unfilled slots can be filled by the same deterministic procedural planner with procedural provenance. Impossible designs and repeat geometry are skipped.

Each learned row records the checkpoint digest, seed, trial, decoding policy and exact canonical geometry hash. Saved offers use separate SQLite files for the procedural, Pilot 5 and Pilot 6 settings. The Factory and both preview descriptors continue to use only the canonical geometry and asset hashes. The candidate rejects learned activation on non-loopback or hosted configurations before opening offer data.

## Reproduce locally

Start from the [accepted competition archive](../pilot5/README.md#run-the-candidate-locally), SHA-256 `037ad808511396abdf701e26ea79f324fc99a1d385de068a33d03b0f273f5f77`. Use the published Pilot 4 checkout at `a16051af78a0887ce94c573db7841c003e0e5294`.

```powershell
node integration/pilot6/package.cjs '<extracted e57eda8>' '<Pilot 4 checkout>' dist/IRGE-Pilot6
Set-Location dist/IRGE-Pilot6
$env:IRGE_LEARNED='1'
$env:IRGE_LEARNED_MODEL='pilot6'
$env:IRGE_CPU_CAPTURE='1'
node start-local.cjs '<Blender 4.3.2 executable>' '<short clean local data path>'
```

For rollback, set `IRGE_LEARNED_MODEL=pilot5` and restart. Setting `IRGE_LEARNED=0` selects the procedural default. The launcher uses the existing automatic Factory queue, full 2048 px atlas, full textures and 256 samples. Schedule Blender with Graphics Lab. For a questionnaire-only run, start `node server.cjs` with the same planner flags and a clean `IRGE_DATA_DIR`; the app will show plans while the renderer is offline.

## Questionnaire and acceptance

Chrome entered a fresh written questionnaire for a 72 m² house with two bedrooms, one bath and utility. The real route presented five distinct learned plans. The plans were outside the 18 cm near-copy boundary of 12,330 Pilot 6 geometries and 850 earlier reference geometries. All five bound to the original saved row and exact geometry. The app downloaded zero scene bytes while browsing plans. The same saved request reopened unchanged after restart, while the same request ID in Pilot 5 gave five frozen learned plans and the default gave procedural output.

A separate isolated queue test checked the five worker inputs against the five original geometry hashes and confirmed same-job reuse. These were queue-contract checks without a renderer. On a 118 m² brief the catalog supplied three compatible rows before two learned rows. A 3 × 3 m plot returned zero. The verifier reproduced deterministic fallback after a child failure or timeout, and verified fallback through the real API using a separately copied candidate with a wrong checkpoint digest. The final candidate ZIP passed a repeat from a fresh extraction. The original competition smoke test passed the three catalog PBR/reference cases and verified 121,158,448 served bytes.

One earlier archive run returned procedurally labeled plans. The same request replayed with the pinned model when the machine was less busy. The candidate now gives its CPU-only Pilot 6 child up to six seconds while retaining the three-second Pilot 5 limit. The final ZIP SHA-256 is `d7b507ef73769cc5929d670577ab2a6c0fc6bb7e55a2a078974b147c0d08bbb4`.

[Five plans in Chrome](product-results/questionnaire/five-learned-plans.png) · [Exact offer evidence](product-results/questionnaire/product.json) · [Questionnaire house 1](product-results/questionnaire/house-1/house-spec.json)

## Expanded model evaluation

Two further independent training seeds, 31817 and 73139, used the same frozen training and validation corpus and hyperparameters. All three 20,904-parameter models were evaluated on a second test cohort of **96 new briefs**, sixteen per withheld program or area band. Exact brief keys were disjoint from previous tests, training and validation. The same 18 cm geometry screen, 24-draw budget and quality shortlist were applied to all arms. No checkpoint was chosen on this cohort. Three separate impossible controls stayed empty for every arm.

| Model | Briefs with five | Raw valid / 2,304 | Quality index | Flagged habitable rooms | Generation p90 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frozen Pilot 5, native | 95/96 | constrained | 83.10 | 14.87% | 131 ms |
| Frozen Pilot 5, same decoder | 93/96 | 1,289 | 83.66 | 14.63% | 8.7 ms |
| Procedural | 96/96 | 2,304 | 85.80 | 2.09% | 56 ms |
| Accepted GRU, seed 19427 | 96/96 | 2,008 | 86.64 | 1.13% | 65 ms |
| GRU, seed 31817 | 96/96 | 2,011 | 86.59 | 1.29% | 65 ms |
| GRU, seed 73139 | 96/96 | 1,962 | 86.65 | 1.09% | 64 ms |

The paired quality gain over native Pilot 5 was **3.33–3.43 points** over 95 complete briefs. The gain over procedural was **0.79–0.86** over 96. The estimated proportion improvement relative to procedural has intervals spanning zero for each seed. Glazing and layout-family diversity are still limiting. Native Pilot 5 selected 27 cross-hall plans of 479. The new models selected 10–16 of 480, and procedural selected 9 of 480. The benchmark measures synthetic quality proxies and isolated inference time, excluding the common shortlist and rendering.

[Expanded independently seeded evaluation](product-results/expanded/expanded-metrics.json) · [Held-out briefs](product-results/expanded/expanded-holdout.json) · [Case outcomes](product-results/expanded/expanded-cases.json)

To reproduce the expanded results after building the [research corpus](README.md#reproduce), train the two new weights on CPU and run the same evaluator.

```powershell
python research/pilot6/train.py dist/pilot6/data/actions.json.gz dist/pilot6/seed-31817 --arms gru-quality --seed 31817
python research/pilot6/train.py dist/pilot6/data/actions.json.gz dist/pilot6/seed-73139 --arms gru-quality --seed 73139
node --max-old-space-size=1000 research/pilot6/evaluate-expanded.cjs dist/IRGE-Pilot6 '<Pilot 4 checkout>' dist/pilot6/data dist/pilot6/expanded research/pilot6/checkpoints/gru-quality.json dist/pilot6/seed-31817/gru-quality.json dist/pilot6/seed-73139/gru-quality.json
node integration/pilot6/verify-product.cjs dist/IRGE-Pilot6 dist/pilot6/data dist/pilot6/fresh-product-evidence
```

## Matched architecture comparison

The 168.73 m² reference uses the existing exact Pilot 6 example with four bedrooms, three baths and utility. The frozen Pilot 5 comparison uses the same brief and seed, with the same quality shortlist. Both have 11 of 11 connected room portals and zero habitable-room proportion flags. The Pilot 6 footprint is wider and shallower. Circulation covers **12.70%** of its floor area versus **13.70%** in the frozen design. The frozen layout puts the nearest bedroom door farther from entry and the living and kitchen doors closer together. The overall proxy scores are effectively tied at **87.36** and **87.33** on this one pair.

[Same brief, side-by-side floor plans](product-results/matched-layouts/matched-plans.svg) · [Exact model decisions and spatial checks](product-results/matched-layouts/comparison.json)

## Full-quality 3D

3D Engine coordinated access to the RTX 3050 with Graphics Lab. The 168.73 m² H21 render used Blender 4.3.2, the packaged `5f136af` exporter, OPTIX and the 256-sample 2048 px lightmap with full textures. The bake took 52.5 seconds and the exporter took 104.3 seconds in total. The three PBR files and both gallery images retained the original geometry binding. The furnished scene passed 11 viewpoints, 121 routes and 18 furniture approaches. Chromium walked through the scene, showed the kitchen, bedroom and bath, entered flight mode and hid the roof with zero HTTP requests.

[H21 exterior](product-results/renders/pilot6-h21/poster-exterior.webp) · [H21 living room](product-results/renders/pilot6-h21/poster-interior.webp) · [H21 furnished cutaway](product-results/renders/pilot6-h21/cutaway.png) · [Exact render digests](product-results/renders/pilot6-h21/assets.json) · [Browser evidence](product-results/renders/pilot6-h21/browser.json)

The first house from the 72 m² questionnaire ran through the stock Factory worker from the **original saved offer**. Another Blender process started after the first attempt began. 3D Engine stopped its own exporter, then resumed the same job `10810652-fcf2-46a2-a233-6c111c3426f6` after the RTX cleared. The second attempt finished at 256 samples on OPTIX. The full HouseSpec, plan selection, checkpoint provenance and all five asset and preview digests passed verification. The furnished audit passed 49 routes and nine furniture approaches. In a separate Chromium replay with the worker offline, the saved gallery downloaded only its 2D preview before selection. Opening the original row fetched the three expected 3D files and entered the living room. All five HTTP files also returned 304 with their recorded ETag.

[Questionnaire gallery after rendering](product-results/renders/questionnaire-72/cached-gallery.png) · [Walkthrough](product-results/renders/questionnaire-72/questionnaire-walkthrough.png) · [Original Factory job and five HTTP digests](product-results/renders/questionnaire-72/reopen.json)

The comparison house from frozen Pilot 5 used the same brief, seed, Blender build, OPTIX device, exporter, textures and 256-sample lightmap. Both furnished scenes passed all 121 tested room-to-room routes. The cutaways show the shorter, wider Pilot 6 layout. Its utility room shares the kitchen bank and the mid-house bathroom arrangement differs. Pilot 5 uses a deeper footprint, with utility near the entrance on the living-room side. The two buildings differ, so render times are descriptive. The architectural tradeoffs in the paired plans hold the brief constant.

| Pilot 6 GRU | Frozen Pilot 5 |
| --- | --- |
| ![Pilot 6 H21 cutaway](product-results/renders/pilot6-h21/cutaway.png) | ![Frozen Pilot 5 H21 cutaway](product-results/renders/pilot5-h21/cutaway.png) |
| [Pilot 6 living room](product-results/renders/pilot6-h21/poster-interior.webp) | [Frozen Pilot 5 living room](product-results/renders/pilot5-h21/poster-interior.webp) |
| [Pilot 6 asset digests](product-results/renders/pilot6-h21/assets.json) | [Frozen Pilot 5 asset digests](product-results/renders/pilot5-h21/assets.json) |

The second additional Pilot 6 scene is the **125.81 m² cross-hall** from a held-out request. It passed all 81 furnished routes and 13 furniture approaches, plus interactive Chromium checks at full quality. All three Pilot 6 scenes and the one Pilot 5 comparator passed independent verification of their HouseSpecs, twelve PBR files, and eight gallery images. The optional H13 CPU backup was stopped in the bake stage once the requested scenes passed, so it contributes no render result.

[Cross-hall exterior](product-results/renders/pilot6-cross-hall/poster-exterior.webp) · [Cross-hall interior](product-results/renders/pilot6-cross-hall/poster-interior.webp) · [Rendered side-by-side comparison](product-results/renders/matched-h21.jpg) · [Independent render verification](product-results/renders/verified-four-renders.json)

The final local package preserves the bytes of the accepted rendering assets, viewer, exporter, material inputs, and offline files. [File verification counts](product-results/unchanged-rendering-files.json)
