# Q72 performance and reliability

Measured December 4, 2026 on the existing Windows acceptance PC. The original Q72 offer, accepted checkpoint and full-quality renders were reused. The comparison package is CORE `6db9935` with the local performance overlay. Its Frontend, viewer, Graphics Lab site montage, and the accepted `5f136af` Classic PBR exporter are unchanged.

## Longest render

The accepted offer took 671 ms to match. All five previews were ready after 793.8 s. The outlier was `1f0bafc7`, whose Blender report recorded 289.6 s versus 106.7–147.9 s for the other four. The original Blender and SQLite evidence separates these stages:

| Stage | Outlier | Other four |
| --- | ---: | ---: |
| Scene preparation, furnishing, UV | 42.8 s | 12.0–16.1 s |
| Cycles bake | 143.55 s | 61.11–76.74 s |
| Bake completion to denoise completion | 42.5 s | 3.2–4.1 s |
| Lightmap adjustment after denoise | 2.9 s | See the profile JSON |
| Blender glTF body and roof export, including encode | 42.28 s | See the profile JSON |
| Other work after lightmap adjustment | 15.49 s | See the profile JSON |
| Blender report write to verified manifest | 1.705 s | 0.815–1.956 s |
| Verified manifest to SQLite publication | 14 ms | 6–22 ms |
| Preview capture and publication | 11.87 s | 11.26–19.32 s |

The outlier was slower before and during export. The two glTF calls were faster than the first house's 49.0 s. No historical GPU/CPU telemetry is aligned to all stages, so the evidence cannot assign a cause to the slower bake and denoise. Historical glTF logs time the whole export. They have no per-encoder timing. Future worker runs emit `IRGE_FACTORY_TIMING` with stage timestamps, verification completion, publishing time and total time per job ID.

In an isolated diagnostic capture from the longest house's existing bundle, software Chromium on the integrated viewer took 15.64 s. Scene setup to first frame took 2.25 s. Exterior and interior screenshot operations took 8.69 s and 2.86 s. The corresponding WebP encode round trips took 245 ms and 146 ms. Atomic preview publication took 8 ms. The diagnostic used a separate directory and did not replace the accepted preview bytes. Screenshot and encode timings include browser call overhead and were measured once.

## Graphics Lab encode cache

Reviewed frozen exporter `0b229cff86ffb198906a9016280ecc040b09ba6f` and its source ZIP SHA-256 `e3b2b71f86c1448f7e6bd3f679d5e20f4a5ed25f482d9633d78356747f38b4c3`. `IRGE_ENCODE_CACHE` keys the encoder result on exact pixels, Blender build string, image and color settings, format and quality. `IRGE_ENCODE_CACHE_VERIFY=1` re-encodes hits and compares all bytes. Writes are atomic. Hits with verification disabled trust the cache file and the cache directory therefore belongs in private, disposable worker storage.

Graphics Lab reported exact verification of 43 + 145 hits in two houses and same-house export A/B of 27.6 → 22.0 s at 256 samples and 34.5 → 29.2 s at 16 samples. The two five-house series used different houses and had concurrent Blender early in each run. Their 571 and 553 s wall times do not isolate the cache effect. The approximately 17 MB cache covers material textures. Lightmap encoding is separate. These are Graphics Lab's controlled measurements. Backend inspected and verified the source archive and did not start another Blender. Keep the cache off on the frozen Q72 release. A later exporter promotion should use a version-scoped cache directory and repeat exact verification before enabling fast hits.

Backend independently parsed the binary chunks of all three existing `26ac46559de7` comparisons. Every one of the 101 embedded WebP entries in the body and seven in the roof matched by name, byte length and SHA-256 across cache-off, verify and warm files. The original log for that verify run records 145 of 145 exact hits. This is independent image-byte evidence. Lightmap and whole-GLB equality were outside this comparison.

## Backend changes and local replay

- Cache verified preview bytes and metadata for at most 32 pairs. Keep the active geometry and PBR version check and compare inode, size, mtime and ctime for the manifest and both files. A changed, corrupt, missing or stale pair continues to fail closed.
- Read live and terminal job status without acquiring the SQLite write lock. An expired requested lease still follows the write recovery path, retaining the job ID and fencing the old owner. A retry checks that a previously built bundle is still valid before deciding the retry result.
- `start-replay.cjs` takes the extracted software and data directories, checks the frozen checkpoint and matching saved offer and Factory rows, then starts only the loopback API. When the software declares the same Q72 competition offer, it opens the competition view directly. The original software archive remains usable with the existing `verify-five.cjs replay` browser entry point.

Median of three alternating local runs, 2,500 preview status lookups per run, warmed OS cache: 2,335 ms before and 364 ms after. The baseline did 7,500 payload reads per run and warm cache reuse did zero. This is an in-process preview benchmark. In a separate test a current job status read completed in 0.41 ms under a held SQLite write transaction. A tampered image was rejected even when its original mtime was restored. Expired job reclamation and stale owner fencing passed. A corrupt published model returned a truthful offline conflict and the same job could be requeued immediately with a live worker lease.

On the staged CORE package at `6db9935`, Chromium at 1440 and 390 px verified all 15 PBR and ten WebP response digests, same-version walkthrough, comparison, workspace confirmation and ordinary site PNG. The matching precomputed Graphics Lab montage was shown. This Backend run used no live Cycles montage or Blender worker. The existing Universal PBR artifact `0a1c0156` passed the Factory asset validator and its structural PBR check, then yielded both version-bound previews through the integrated viewer in software Chromium. The included ten-case clearance suite independently passed against the coordinated navigation fix.
The redesigned Frontend candidate `5d4f72dd48633f15dcb163d0f864f2302b66cd64` also passed at 1440 and 390 px with the separate Q72 data ZIP. Its one-command replay started the API only. The verifier checked 15 scene and ten preview digests and opened the original selected plan through walk, confirmed workspace and site PNG. Physical devices remain outside this desktop-browser run.

```powershell
node integration/pilot6-five/profile-factory.cjs <raw-Q72-data> <profile.json>
node integration/pilot6-five/stage-performance.cjs <extracted-software> <new-local-software>
node integration/pilot6-five/benchmark-cache.cjs <extracted-software> <new-local-software> <extracted-Q72-data> <metrics.json>
node integration/pilot6-five/compare-glb-webp.cjs <cache-off-bundle> <verify-bundle> <warm-bundle>
node integration/pilot6-five/verify-retry.cjs <new-local-software> <extracted-Q72-data>
node integration/pilot6-five/start-replay.cjs <new-local-software> <extracted-Q72-data>
```

## Hosted readiness and cost

Existing Railway staging `/healthz` returned HTTP 200 with Blender offline. Railway Trial documents 1 GB RAM, up to 2 vCPU and a 0.5 GB volume. The accepted Q72 worker was already measured at about 2.44 GB peak working set in an earlier job, and Graphics Lab saw 3.6–3.7 GB working set on its candidate. A Q72 offer uses 148.4 MB for the five bundles and previews before database, base assets, scratch and backups. Three such offers alone use about 445 MB. On the Trial a stable long-running renderer is unsuitable. No hosted work or purchases were made. [Railway plan resources](https://docs.railway.com/pricing/plans) · [Railway volume limitations](https://docs.railway.com/volumes/reference)

For an approved pilot, the smallest deployment change is one Linux GPU host with the API, one Blender worker and the preview capture process on one local disk. Keep SQLite WAL on that host, and back up the SQLite database and manifests together. Provision 8 GB system RAM and at least 10 GB writable disk as initial headroom. Benchmark exact Linux builds, memory, scratch usage and interrupted publish before customer use. For a separate GPU worker later, retain one queue owner and a leased pull API with checksummed result publication to private object storage. Share asset bytes by version through HTTPS or signed URLs. A local SQLite file is not a cross-provider queue. Keep public Pilot 6 activation behind a separate approved rollout.

Indicative costs using documented Secure Cloud rates of $0.50/h for RTX 3090 and $0.89/h for RTX 4090. At 15–20 billed minutes including setup, budget about $0.13–$0.30 per completed five-house offer, or $13–$30 per 100 offers. Those are usage estimates based on the local test and a setup allowance. Linux performance and GPU pricing may differ. Idle-on costs, API hosting, retries and volume charges are separate. Holding 100 Q72-sized offers uses about 14.84 GB, about $0.22/month at R2's listed $0.015/GB-month before included usage and request charges. Proxying one full bundle set per offer through Railway at $0.05/GB would add about $0.74 per 100 views. Browser playback can download one model on demand instead. [Runpod rate guide](https://www.runpod.io/articles/guides/ai-server-cost) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [Railway resource pricing](https://docs.railway.com/pricing/plans)
