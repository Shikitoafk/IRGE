# IRGE Pilot 6 model training

Pilot 6 trains new floor-plan weights. The quality-weighted GRU proposed five distinct validated HouseSpecs on all 24 held-out briefs with each of two inference seeds. It improved the measured room proportions and privacy proxy against frozen Pilot 5 and the procedural baseline on this cohort. The lighting and topology results are mixed. The model samples room order, footprint aspect, room spans, corridor dimensions and door locations. The existing grammar compiles these actions into geometry, and the existing validator checks requirements and fixed-fixture clearance.

The separate [local product candidate](PRODUCT.md) adds a questionnaire integration and evaluates two additional training seeds on 96 new briefs.

[Primary metrics](results/metrics.json) · [Second inference seed](results/metrics-repeat.json) · [Per-brief outcomes](results/cases.json) · [Checkpoints and training logs](checkpoints/) · [Reproduced example plans](#generated-houses)

## Training data and supervision

| Split | Synthetic briefs | Validated plans | Procedural proposals | Frozen learned proposals | Cross-hall plans |
| --- | ---: | ---: | ---: | ---: | ---: |
| Train | 378 | 10,305 | 5,978 | 4,327 | 599 |
| Validation | 72 | 2,025 | 1,153 | 872 | 147 |

The original reference corpus used 597 training, 85 validation and 168 test plans. Pilot 6 spans 18 programs with one to five bedrooms, up to three baths, optional utility, and bounded or unbounded plots. Each brief gets 18 procedural and 18 frozen-model attempts with separate deterministic random streams across briefs. The builder checks exact requirements and fixed-fixture clearance, deduplicates proposals per brief and rejects train plans within 18 cm of validation geometry after reflections and rotations. The drop counts include 46 such train plans. The corpus manifest records source mix, plots, program coverage, event counts and digests. Customer records and external plans contributed zero training examples. [Data manifest](results/data-manifest.json)

Every plan receives a design score from portal and viewpoint reach, room proportions, door locations and circulation area. The supervision also weights occupied-room proportions and exterior glazing area relative to floor area. For the quality conditions, the training example weight is `exp((merit − brief mean) / 3)` clipped to `[0.35, 3.5]`. The two training modes use the same corpus and grammar masks. They choose checkpoints by unweighted validation action NLL. Proposal generation uses the checkpoint directly. A common deterministic quality score selects at most five from the validated candidates for **every** arm.

## Architectures and learning curves

The linear re-fit uses the old model's exact 44-input feature contract, stage heads and parameter count. It uses the Pilot 6 optimizer and corpus. The MLP adds a shared stage embedding and two nonlinear layers. The GRU additionally sees prior sampled actions and can condition room spans and doors on the whole prefix. The network widths are 48, with 12-dimensional embeddings. All five runs use PyTorch CPU, AdamW with a cosine schedule, ten epochs, seed 19427 and 128-plan batches on three threads. Both corpus builds reproduced the same three digests. Two independent training runs for each arm reproduced its weight file byte-for-byte. The Node runtime reproduced PyTorch's logits within `4.2e-6` on the logged trace.

| Experimental arm | Parameters | Final validation NLL | CPU training time |
| --- | ---: | ---: | ---: |
| Re-fit linear | 9,856 | 1.292 | 7.0 s |
| MLP | 6,204 | 1.150 | 4.5 s |
| GRU | 20,904 | 1.030 | 18.2 s |
| Quality-weighted MLP | 6,204 | 1.170 | 4.2 s |
| Quality-weighted GRU | 20,904 | 1.063 | 18.8 s |

![Training and validation action loss](results/training-curves.svg)

## Held-out evaluation

The 24 briefs were reserved before generation or training. Twelve cover three **entirely excluded Pilot 6 programs** and twelve cover three contiguous area bands excluded from otherwise represented programs. All exact normalized briefs are distinct from the documented Pilot 2–5 cohorts. A shared novelty filter excludes candidates within 18 cm of 12,330 Pilot 6 training and validation geometries or 850 Pilot 2 reference geometries, including mirrored and rotated equivalents. The fixed controls are two impossible plots. Both controls produced zero HouseSpecs under all eight arms for both seeds. [Test manifest](results/holdout.json)

The native Pilot 5 arm runs its published constrained policy. The common-decoder Pilot 5 arm uses the same frozen weights with the Pilot 6 research path, which samples directly, validates, and makes up to six bounded repair probes for a valid draft with a clearance problem. This controls for decoding when attributing differences to training. The procedural arm uses the existing audited planner. All arms get 24 candidate slots per brief, share the same spatial evaluator and topology-aware shortlist, and run without catalog or fallback. Reported unfilled slots are therefore measured before fallback.

| Primary seed | Briefs with five | Raw valid / 576 | Mean quality | Flagged habitable rooms | Nearest bedroom door to entrance | Living to kitchen door distance | Inference p90 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frozen Pilot 5, native policy | 23/24 | constrained | 83.25 | 13.86% | 6.86 m | 3.27 m | 134 ms |
| Frozen Pilot 5, common decoder | 23/24 | 296 | 83.02 | 17.45% | 6.62 m | 2.81 m | 8.8 ms |
| Re-fit linear, common decoder | 23/24 | 290 | 81.59 | 25.34% | 6.55 m | 2.95 m | 9.5 ms |
| MLP | 24/24 | 414 | 85.16 | 6.83% | 6.96 m | 2.61 m | 21 ms |
| GRU | 24/24 | 494 | 85.91 | 3.24% | 6.91 m | 2.58 m | 36 ms |
| Quality-weighted MLP | 24/24 | 416 | 85.96 | 3.73% | 7.28 m | 2.45 m | 18 ms |
| **Quality-weighted GRU** | **24/24** | **495** | **86.66** | **0.70%** | **7.22 m** | **2.27 m** | **33 ms** |
| Procedural | 24/24 | 576 | 85.45 | 3.28% | 6.62 m | 2.46 m | 50 ms |

Raw validity follows the shared deterministic metric projection and precedes door repair. The weighted GRU passed fixed-fixture and door clearance on 457 raw draws and another 18 after repair. Procedural passed 516 raw draws. A single warmed Node process timed generation and validation and rotated arm order across briefs. The weighted GRU's shortlist p90 was 43 ms, measured separately. Timings on the second seed were 50 ms for the same model and 12 ms for frozen Pilot 5 with the common decoder. Measurements used the same local i5-11400H. CPU load can affect latency.

The paired quality-index gain over native Pilot 5 was **+2.74** on 23 complete briefs (exploratory 95% interval 1.52–4.45), and **+1.21** over procedural on 24 briefs (0.41–2.14). A second sampling seed on the same briefs gave +4.06 and +0.88, respectively. These intervals resample six program blocks. The second seed checks sampling sensitivity and uses the same 24 briefs. One training seed and deterministic synthetic labels limit the strength of conclusions. Some evaluation proxies are also part of supervision.

- **Ablation.** Re-fitting linear heads on the new corpus and optimizer reduced the quality index by 1.63 points versus frozen linear weights with identical decoding. The nonlinear models recovered that deficit. Within the same GRU architecture, quality weighting added 0.75 points on the primary inference seed and 0.58 on the second, while worsening validation NLL from 1.030 to 1.063. Improved likelihood and improved design scores therefore identify different checkpoints.
- **Arrangement and privacy.** The weighted GRU improved flag rates against frozen Pilot 5 on both seeds. Against procedural, the flags dropped from 3.28% to 0.70% on the primary seed and from 1.97% to 1.02% on the second. The latter difference was directionally favorable and its interval included zero. Bedroom door separation and public-room door spacing are Euclidean proxies. The living–kitchen distance improvement relative to procedural remains uncertain. All plans stayed conceptual.
- **Daylight and accessibility.** The primary mean fraction of occupied rooms with exterior glazing area at least 12% of floor area was 19.8% for the weighted GRU, 19.7% for native Pilot 5 and 17.1% for procedural. Patio orientation, obstruction and illuminance were not simulated. Paired intervals versus the learned baselines included zero. The withheld 0.64 m envelope probe was at least 99.6% in every primary arm and showed no gain over procedural. It is a fixture-based accessibility proxy.
- **Diversity.** Across all valid novel candidates, the weighted GRU produced 13.96 distinct room orders per brief, versus native Pilot 5's 11.88 and procedural's 14.13. It retained five different orders per brief in the shortlist. Only 5/120 selected plans were cross-hall, versus 8/119 for native Pilot 5 and 3/120 for procedural. The second seed yielded 3/120, 5/120 and 3/120 respectively. The existing layout families still dominate.

## Licensed data audit and topology

Archilyse's Swiss Dwellings v3 is listed as CC BY 4.0 and contains apartment geometries, repeated floor-plan IDs, doors, windows and modeled natural light. The modified JSON release by Wassim Jabi also lists CC BY 4.0 and supplies vector polygons and dual graphs derived from Swiss Dwellings. Treat the releases as one source family for future splits. Preserve attribution, cite modifications, and group by site, building and repeated plan across all derivatives. Use geometry and modeled environmental quantities without addresses or geolocation. Apartment layouts need a separately measured transfer test before using them as detached-home targets. [Swiss Dwellings v3, Standfest et al.](https://doi.org/10.5281/zenodo.7788422) · [Modified Swiss Dwellings JSON, Jabi](https://doi.org/10.5281/zenodo.17294451) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The official modified archive contains 4,572 graph files. A seeded archive sample yielded 16 distinct buildings and plan IDs, all labeled as training by the source. The 16 extracted members passed ZIP CRC checks and have individual SHA-256 records. Among 70 sampled residential units, 36 had at least one cycle. Of 533 valid room polygons, 161 fell below 90% area coverage in their minimum rotated rectangles after 4 cm simplification. The sample contains only aggregate outcomes and source member references in this repository. The full archive download timed out, so the audit used verified range reads. These estimates describe the sample. [Audit results and attribution](results/swiss-audit.json)

Separate, deterministic graph experiments used 475 valid novel parents from the weighted GRU. The existing L-shaped transformation passed for 33 parents. Opening a living–kitchen loop passed for 7. The new kitchen–utility service loop passed for 97, including 31 shortlisted parents. Each successful example retained its parent checkpoint and geometry provenance, verified polygon area and fit, and passed connected portal and fixture checks. These transformations live in a research graph schema. Every generated HouseSpec in the evaluation still uses one of the two existing rectangular grammar families. [Graph variants and validator output](results/topology.json)

## Generated houses

The six main examples are the first eligible primary-seed brief from each program, with one separately picked cross-hall example. The checkpoint reproduced the exact selected trial, action sequence and geometry hash for every example, with no manually edited geometry.

| Area and program | Floor-plan illustration |
| --- | --- |
| 82.24 m², two bedrooms and one bath | [Plan H13](results/examples/H13/plan.svg) |
| 106.47 m², two bedrooms, two baths and utility | [Plan H1](results/examples/H1/plan.svg) |
| 125.81 m², three bedrooms and two baths | [Plan H17](results/examples/H17/plan.svg) |
| 139.29 m², three bedrooms and three baths | [Plan H5](results/examples/H5/plan.svg) |
| 168.73 m², four bedrooms, three baths and utility | [Plan H21](results/examples/H21/plan.svg) |
| 174.38 m², five bedrooms, two baths and utility | [Plan H9](results/examples/H9/plan.svg) |
| 125.81 m², three bedrooms and two baths with a cross-hall | [Cross-hall plan](results/examples/cross-hall/plan.svg) |

## Reproduce

Use Node 22.22.3, Python 3.11.9, NumPy 2.4.6, PyTorch 2.12.1+cpu, and Shapely 2.1.2 for the public data audit. Use the published Pilot 4 checkout `a16051af78a0887ce94c573db7841c003e0e5294` and build the [unchanged Pilot 5 package](../pilot5/README.md#run-the-candidate-locally) from the verified `e57eda8` archive. The training and evaluation below read the package's planner and research modules without starting a web service or Blender.

```powershell
$pilot4 = '<path to Pilot 4 checkout>'
$package = 'dist/IRGE-Pilot5'
$data = 'dist/pilot6/data'
$models = 'dist/pilot6/models'
$results = 'dist/pilot6/evaluation'
node --max-old-space-size=2400 research/pilot6/build-data.cjs $package $pilot4 $data
python research/pilot6/train.py "$data/actions.json.gz" $models
node --max-old-space-size=1000 research/pilot6/evaluate.cjs $package $pilot4 $data $models $results
node --max-old-space-size=1000 research/pilot6/evaluate.cjs $package $pilot4 $data $models dist/pilot6/repeat 110941
node research/pilot6/plot-curves.cjs "$models/training.json" "$results/training-curves.svg"
node research/pilot6/verify-examples.cjs $package research/pilot6/checkpoints/gru-quality.json research/pilot6/results/examples
node research/pilot6/infer.cjs $package research/pilot6/checkpoints/gru-quality.json research/pilot6/results/examples/H21/request.json
python research/pilot6/audit-swiss.py "$results/swiss-audit.json"
```

The research branch starts at accepted Pilot 5 commit `4ece9d6`. The accepted Pilot 5 ref and `e57eda8` archive were verified. There was no production activation. Training and evaluation used CPU, coordinated through 3D Engine, leaving GPU scheduling with Graphics Lab.
