# IRGE Pilot 5 · Architectural Intelligence

Pilot 5 runs in a separate candidate based directly on [unified release e57eda8](https://github.com/Shikitoafk/IRGE/commit/e57eda85825d3377cd2f926287070b248f641d67). It uses the synthetic-only floor-plan checkpoint from [Pilot 4, a16051a](https://github.com/Shikitoafk/IRGE/tree/a16051af78a0887ce94c573db7841c003e0e5294/research/pilot4). The checkpoint is byte-identical. The intervention is a decoder policy for three-bathroom programs with a utility room.

## Run the candidate locally

Use Node.js 22.22.3 or 24, Blender 4.3.2, Chrome with WebGL2, and a clean Pilot 4 checkout at `a16051a`. Extract the accepted `IRGE-Unified-Competition-e57eda8.zip` to a new folder. Its SHA-256 is `037ad808511396abdf701e26ea79f324fc99a1d385de068a33d03b0f273f5f77`. The archive provides the original Factory, licensed Graphics Lab sources, preview capture, runtime and offline menu.

```powershell
node integration/pilot5/package.cjs <extracted-e57eda8> <pilot4-checkout> dist/IRGE-Pilot5
node integration/pilot5/verify-api.cjs dist/IRGE-Pilot5
node --max-old-space-size=220 research/pilot5/benchmark.cjs dist/IRGE-Pilot5 <pilot4-checkout> research/pilot5/results
```

From the packaged directory run one local Factory worker through the existing supervisor. Four samples give the same quick competition bake setting as the baseline release. Increase bake samples for a separate art quality comparison.

```powershell
$env:IRGE_LEARNED='1'
$env:IRGE_CPU='1'
$env:IRGE_CPU_CAPTURE='1'
$env:IRGE_FACTORY_THREADS='2'
$env:IRGE_FACTORY_SAMPLES='4'
node start-local.cjs '<Blender executable>' '<short local data directory>'
```

The launcher uses the original automatic Factory queue and capture watcher. It gives the local API, worker and preview capture the same Factory root. Pilot 5 uses `offers-pilot5.sqlite` and a dedicated local launcher directory. Normal startup uses `offers.sqlite` and the procedural planner. The learned flag rejects Railway and non-loopback hosts before opening data. The private catalog supplies up to three compatible distinct projects first. The model fills remaining slots, with named procedural alternatives when it cannot fill them. Unavailable or duplicate candidates are skipped. Every learned row stores checkpoint SHA-256, seed, trial, decoding policy and exact geometry hash. The selected project and both gallery images bind to the same geometry and PBR asset version.

The competition run uses the synthetic 60 m² written questionnaire with two bedrooms, one bathroom, no utility room, and 20 × 20 m limits. To verify it in Chrome with automatic previews and a local worker online, use the existing gallery acceptance with the following settings.

```powershell
$env:IRGE_PLAYWRIGHT='<absolute path to packaged viewer/source/node_modules/playwright-core>'
$env:IRGE_GALLERY_LEARNED='1'
$env:IRGE_CPU_CAPTURE='1'
node integration/verify-premium-gallery.cjs http://127.0.0.1:18789 dist/pilot5-gallery
```

The recorded five model outputs also replay without Blender or the web app. The request stores the exact normalized brief and seed. The selected trials and hashes are in the [inference replay](results/product-inference-replay.json).

```powershell
node dist/IRGE-Pilot5/release/backend/learned/inference.cjs research/pilot5/results/product-inference-request.json
```

## Product acceptance

One actual 60 m² questionnaire produced five distinct learned houses in a new local SQLite store. The Factory rendered each original HouseSpec without editing the plan. A stopped worker left the same offer and job identities in SQLite. The completed run recovered those jobs, and the same saved offer confirmed a walkthrough and selected the fifth house. A separate verifier downloaded and matched all 15 GLB and illumination file digests and ten gallery WebP digests. Every preview used the asset version of its own exact plan.

[Browser acceptance](results/product-gallery.json) · [Factory jobs and timings](results/product-factory.json) · [File verification](results/product-files.json) · [Facade gallery](results/02-exteriors.png) · [Interior gallery](results/03-interiors.png) · [Walkthrough](results/07-requested-3d.png)

The five finished jobs used CPU renders with four bake samples and a 2048 px atlas. Individual render timings describe completed attempts and exclude queue waits and interruptions. The recovered browser timeline is a replay while the remaining jobs finished. Four-sample lighting shows visible furniture mottling in some scenes. The screenshots establish the integrated pipeline and geometry binding.

3D Engine independently opened all five, verified movement, room transition, flight and roof removal, and reopened the confirmed fifth home. Its furnished-scene audit checked 30 safe viewpoints, 180 collision-checked routes and 40 furniture approaches. The first house also passed an offline walkthrough with the same embedded asset digests. [Independent navigation](results/product-navigation.json) · [Offline checks](results/product-offline.json)

```powershell
node integration/pilot5/verify-output.cjs http://127.0.0.1:18789 dist/pilot5-gallery/gallery.json dist/pilot5-file-verification.json
```

## Controlled evaluation

The 24 held-out synthetic briefs include eight three-bathroom-plus-utility programs, ordinary two-bathroom programs, and constrained plots with and without rotation. They exclude normalized briefs from Pilot 2, Pilot 3 and Pilot 4. A mirror- and rotation-aware 18 cm filter screens out near-duplicate geometries from the 850-plan Pilot 2 reference corpus. The five historical misses and two impossible plots are separate suites.

Each arm uses the same per-brief seed and at most 24 candidate slots. Pilot 4 uses feasibility-witness constrained decoding. Pilot 5 keeps that path for other programs and lets the frozen model directly sample the difficult three-bathroom program. It validates each sample and tries up to six bounded door repair probes for a valid layout with a clearance failure. The procedural arm uses the existing audited generator. All three arms use Pilot 4’s same quality shortlist and novelty filter. Latency covers candidate generation and validation, with the same warmed process for all arms. It excludes shortlist scoring, rendering and preview capture.

| Held-out result | Pilot 4 | Pilot 5 | Procedural |
| --- | ---: | ---: | ---: |
| Briefs with five | 16/24 | 24/24 | 24/24 |
| Unfilled slots before fallback | 40 | 0 | 0 |
| Selected cross-hall plans | 16/80 | 16/120 | 6/120 |
| Mean distinct room orders over all briefs | 3.33 | 5.00 | 5.00 |
| Mean quality over the 16 complete matched briefs | 85.08 | 85.08 | 85.49 |
| Proportion flags over the same 16 briefs | 23 | 23 | 8 |

All five historical misses filled five slots, with 73 valid raw drafts and 69 raw clearance passes from 120 draws. One more draft passed after bounded door repair. Across the fresh cohort Pilot 5 produced 494 valid assessed plans, 492 clearance passes before this repair and one additional clearance pass. For constrained runs these counts are validated decoder outputs, since the decoder performs feasibility checks while generating. The two impossible briefs produced no plans in every arm. On the 16 matched briefs Pilot 4 and Pilot 5 selected identical layouts and distinct orders. The improved overall diversity count reflects coverage, while the two layout families remain the same. Strong procedural retained better proportion scores. [Metrics](results/metrics.json) · [Case-level evidence](results/cases.json)

The benchmark logs privacy as bedroom-door distance from the entrance, daylight opportunity as exterior glazing in habitable rooms, accessibility as connected portals for a 0.64 m-wide square envelope, and furniture clearance against fixed plan fixtures. These are design proxies. They do not measure daylight performance, accessibility compliance, or all furnished-scene collisions. The new results support a decoder change for a finite-search bottleneck. A new training run is deferred until there are better quality supervision and a stronger target than the recovered coverage demonstrated here.

## Topology and data

The benchmark runs the existing research graph validator on new Pilot 5 parents. It produces a 102.10 m² six-corner L-shaped rear court and an 86.37 m² open living-kitchen circulation loop. Both experiments preserve their original learned HouseSpec identity as provenance. Their transformed geometry uses the separate research schema. Product plans and Factory jobs still use canonical rectangular HouseSpecs. [Topology probes](results/topology-probes.json) · [Three-bathroom example](results/plan-2.svg) · [Model weights](weights.json)

| Data source | Pilot 5 assessment |
| --- | --- |
| [Swiss Dwellings v3](https://zenodo.org/records/7788422) | The depositor lists CC BY 4.0. It supplies labeled apartment geometries and derived visibility, daylight and other measures. Keep attribution and source version. Split by building and repeated floor-plan identity, and measure transfer to detached homes separately. |
| [Modified Swiss Dwellings JSON](https://zenodo.org/records/17294451) | This record lists CC BY 4.0 and offers building-level structured layouts. It is useful for adjacency and topology validation. Group with the Swiss parent corpus when splitting. |
| [CubiCasa5K](https://github.com/CubiCasa/CubiCasa5k/blob/master/LICENSE) and [FloorPlanCAD](https://floorplancad.github.io/) | Each source lists non-commercial license terms. FloorPlanCAD also disclaims ownership of the drawings. Exclude both from product training under the currently verified terms. |
| [RPLAN](https://ustc-gcl-f.github.io/projects/DeepLayout/index.html) | The project documents its real residential corpus. Commercial training and redistribution rights were not verified. |
| [WAFFLE](https://tau-vailab.github.io/WAFFLE/) | Wikimedia-sourced floorplans span many building types. Screen each underlying file and its license before use, and keep required attribution. |

Pilot 5 used only bounded synthetic inference and the already published checkpoint. External datasets and private customer data are absent from the benchmark.
