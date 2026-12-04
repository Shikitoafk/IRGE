# Pilot 6 · fresh five-house local acceptance

This verification uses the frozen Pilot 6 product source `7d4af266`, the local Pilot 6 archive with SHA-256 `d7b507ef73769cc5929d670577ab2a6c0fc6bb7e55a2a078974b147c0d08bbb4`, and the archive's PBR exporter `5f136af`. Pilot 6 checkpoint SHA-256 is `1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4`. The competition release `e57eda8` remains the fallback. The scripts use one synthetic offer and do not change the planning or Factory contract.

## Fresh run

1. Fully extract the frozen archive. Install Node 22.22.3, Chrome with WebGL2, and Blender 4.3.2. Keep the software and writable data in short, separate local paths on Windows. The archive includes the pinned render textures.
2. Confirm exclusive use of the RTX and absence of another Blender process. Create no other render worker. Start the single supervisor from the extracted software directory.

```powershell
$env:PORT='18891'
$env:IRGE_LEARNED='1'
$env:IRGE_LEARNED_MODEL='pilot6'
$env:IRGE_CPU_CAPTURE='1'
$env:IRGE_FACTORY_THREADS='4'
$env:IRGE_FACTORY_SAMPLES='256'
node start-local.cjs 'C:/IRGE/Blender/blender.exe' 'C:/IRGE/q72-data'
```

3. Once `/healthz` reports generation online, run both commands from the source checkout. The first uses the normal browser questionnaire with no forced request ID. The second polls only the five returned jobs and checks every asset by SHA-256. It expects and checks HTTP 304 on revalidation.

```powershell
node integration/pilot6-five/verify-five.cjs submit http://127.0.0.1:18891 C:/IRGE/Software C:/IRGE/q72-data/evidence
node integration/pilot6-five/verify-five.cjs watch http://127.0.0.1:18891 C:/IRGE/Software C:/IRGE/q72-data/evidence
```

The expected brief is 72 m², two bedrooms, one bath, utility room, and a 20 × 20 m envelope without rotation. This test requires five distinct Pilot 6 results. The general product can return fewer if its validators cannot find five compatible plans.

If a run is interrupted, keep the original data. Check the five IDs in `evidence/original-offer.json` and resume the same worker and watcher. Use explicit retry for a failed job only through the applicable local API contract. Do not submit a new questionnaire against the original fixture.

## Snapshot and offline-worker replay

Stop the dedicated supervisor after the five models and both image roles per model are ready. Allow the last worker heartbeat to expire. The snapshot includes the saved offer, Factory database and selected five published directories plus ten previews. It excludes test process state, unrelated catalog preview data and Blender scratch files.

```powershell
node integration/pilot6-five/snapshot-five.cjs C:/IRGE/q72-data C:/IRGE/q72-snapshot
```

Launch only the API with the snapshot directories. A saved project remains accessible even while Blender is offline.

```powershell
$env:HOST='127.0.0.1'
$env:PORT='18892'
$env:IRGE_LEARNED='1'
$env:IRGE_LEARNED_MODEL='pilot6'
$env:IRGE_AUTO_GENERATE_OFFERS='1'
$env:IRGE_DATA_DIR='C:/IRGE/q72-snapshot/offers'
$env:IRGE_FACTORY_DIR='C:/IRGE/q72-snapshot/factory'
$env:IRGE_PREVIEW_DIR='C:/IRGE/q72-snapshot/previews'
node server.cjs
```

From the source checkout, verify cached data and reopen all five through Chromium. The replay uses the original synthetic request ID.

```powershell
node integration/pilot6-five/verify-five.cjs replay http://127.0.0.1:18892 C:/IRGE/Software C:/IRGE/q72-snapshot/evidence
```

`verify-fallback.cjs` runs separately in disposable storage. It verifies the original checkpoint before and after damaging its isolated copy. It tests exact procedural fallback, mode-separated SQLite replay, an impossible plot and refusal to bind learned planning outside loopback.

## Hosted staging

The public Railway staging health endpoint returned worker offline on December 4. The Trial limits of 1 GB RAM and a 0.5 GB volume do not cover the tested worker: a local OPTIX job already reached 2,442,514,432 bytes of peak process working set. Hosted compute was not started. A hosted worker would need separately approved sustained compute and durable assets/queue storage. The tested software bundle runs learned planning only on loopback. [Railway plan limits](https://docs.railway.com/pricing/plans) · [Staging health](https://irge-rc-production.up.railway.app/healthz)

## December 4 acceptance

The browser submitted the normal questionnaire at 18:08 Asia/Qyzylorda. The original request was `1dcf173c-ac59-44ec-ab11-85184fab5547`, and its learned seed was `689029072`. The initial request took 671 ms and returned five newly generated plan geometries, all distinct from the earlier Q72 offer. Blender 4.3.2 published all five on the first attempt. The fifth complete preview pair was observed at 793.793 s. The exact 25 file digests and HTTP 304 responses were verified at 794.238 s. Models, roofs, lightmaps and previews total 148,433,575 bytes. Each model reported 45 materials and a 2048 px lightmap. Export times ranged from 106.707 to 289.568 seconds on the local RTX 3050.

| Geometry hash prefix | Original Factory job | Pilot 6 trial |
| --- | --- | ---: |
| `a9084736` | `c7935e07-4d46-4ed4-aa6b-aa368eaa23e6` | 23 |
| `1f0bafc7` | `2f97297d-5a89-4016-9650-9161dd71872b` | 3 |
| `2c38a8ad` | `320f025c-bb80-4131-85ff-823bd320f069` | 22 |
| `29394fb5` | `ecb8f4e2-0853-4eaa-962f-07475298b4d8` | 20 |
| `43fe69c8` | `23241107-e965-406d-b0e3-053f8b59331f` | 7 |

After restarting the API with Blender stopped, the cached match took 351 ms and the cached API checks took 777 ms. Chromium 158 opened all five exact models in fresh pages. It fetched zero scene bytes while displaying the two image modes. The selected models opened in 5.244–10.928 s on software WebGL. Each reached its own living room and switched to flight and cutaway without a page error. These are local desktop measurements. Physical phone verification is pending.

The original runtime's denser collision test found one blocked sample on the guided bedroom-to-hall path of `29394fb5`. 3D Engine independently checked the same five immutable bundles with its `aa720b2` segment clearance fix and reported 245/245 routes and 36 furniture approach checks passing. The fix belongs to the integrated viewer. It does not require a different HouseSpec, PBR bundle or gallery image.

The local data archive `IRGE-Pilot6-Q72-Data.zip` is 130,582,788 bytes and has SHA-256 `482c5f890f991d71025aea09877a45582e09d493708b56a60d0031365b59a58a`. It contains a synthetic SQLite snapshot and its five PBR and preview pairs. After clean extraction to a new directory, the `cache` verifier downloaded and checked all 25 files through the API with Blender offline. Pair the data archive with the separately verified Pilot 6 software archive.
