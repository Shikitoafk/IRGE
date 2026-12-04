# IRGE customer detailed 3D

This integration adds a persistent Factory worker to the Graphics RC `2249a38` runtime and the frozen Backend `87304cc`. The catalogue, saved-offer database, HouseSpec, model URLs, and three prepared PBR/reference pairs use the existing contract. The released Graphics package and Railway staging are rollback points for this local work.

## Package and run locally

Use the checksum-verified extracted `IRGE-Graphics-Final.zip`, the separately verified generalized PBR exporter, the existing licensed CC0 source directory, and Blender 4.3.2. Start the API and worker as separate processes. Use a fresh directory for this Factory queue. Avoid running the legacy `factory.cjs work` loop against that same directory. It shares the queue schema and does not implement the customer lease fencing.

```powershell
node integration/customer-generation/package.cjs <extracted-graphics-zip> <new-payload-directory>
Set-Location <new-payload-directory>
$env:IRGE_DATA_DIR='C:/path/to/offers'
$env:IRGE_FACTORY_DIR='C:/path/to/customer-factory'
$env:IRGE_AUTO_GENERATE_OFFERS='1'
node server.cjs
# In a second terminal, from the same payload
$env:IRGE_FACTORY_DIR='C:/path/to/customer-factory'
$env:IRGE_FACTORY_ROOT='C:/path/to/customer-pbr-exporter'
$env:IRGE_RENDER_ASSETS='C:/path/to/textures/cc0-sources'
$env:IRGE_BLENDER='C:/path/to/blender.exe'
node generation-worker.cjs
```

Open `http://127.0.0.1:18789`. The optional `IRGE_FACTORY_THREADS`, `IRGE_FACTORY_SAMPLES` and `IRGE_FACTORY_TIMEOUT_MS` default to four threads, 256 bake samples and 15 minutes. The worker always requests full materials, embedded WebP, furniture and a 2048 px PNG lightmap. Limits and release suitability depend on the measured hardware. Run the packaged `smoke.cjs` with the worker off to check the three existing house profiles and the offline response.

`IRGE_AUTO_GENERATE_OFFERS=1` prepares each compatible row in a normal questionnaire offer. It is restricted to loopback. The match response adds `houseJobs`, an array in offer order containing `planId`, `geometryHash`, `status` and, where applicable, `job`, `reason` or `assetProfile`. Prepared rows report `asset`. Missing rows queue only with a live worker. This prepares up to five independently bound plans while keeping the catalogue-first offer itself unchanged. An empty offer returns an empty `houseJobs` array. Open a ready row using the usual resolve call. With this setting unset, resolution queues only the selected row.

Run the five-house check against the combined Frontend package with fresh offer and Factory directories and a live local worker.

```powershell
node integration/customer-generation/verify-five.cjs http://127.0.0.1:18789 <playwright-core-dir> <chrome.exe> <evidence.json>
```

It submits a synthetic 60 m² questionnaire once, checks that five distinct jobs start from that offer, then verifies all five bundles and opens them through the browser. It records actual worker stages, exact plans, 15 asset checksums, conditional cache hits, walking, flight and reopening. A complete five-house run takes several sequential Blender renders. To resume after an interrupted test, restart the API and Blender worker on the same data directories and loopback port, then rerun the command with `--resume`. This replays the same recorded offer into Chromium.

For the existing loopback learned overlay, build it in its own folder with its own data and apply `require('./integration/customer-generation/package.cjs').install('/path/to/disposable-overlay-package')` from this checkout. This exercises procedural and learned selected rows through the same resolver and renderer. The learner remains local and opt-in. The worker never trains a model.

## Selection and job API

Send the actual `offerKey` and `planId` previously returned by `POST /api/plans/match`. The frozen resolver derives `irge.house-spec/1` from the selected row. That exact plan remains the 2D and selected version throughout generation.

```http
POST /api/houses/resolve
Content-Type: application/json

{"offerKey":"<existing offer key>","planId":"<selected row id>"}
```

HTTP 200 includes `planId`, `geometryHash`, `geometryVersion`, `houseSpec` and these status-specific fields.

| Status | Additional fields |
| --- | --- |
| `asset` | Existing `irge.house-assets/1` `asset` envelope. A generated detailed bundle additionally has `assetProfile: "pbr"`. Generated houses have one full-quality profile. |
| `generation_queued` or `generation_running` | `job`. Repeated resolves reuse the same exact job while a worker is available. |
| `generation_failed` | `job`, with a safe error code and `canRetry`. |
| `generation_unavailable` | `reason: "worker_offline"`. A previously queued or running job may be included. The API creates no job without a fresh worker heartbeat. |

`GET /api/house-jobs/<job-id>` returns HTTP 200 with `{ "job": { ... } }` and `Cache-Control: no-store`. The job ID is an opaque UUIDv4. The response includes the full `geometryHash`, `status`, `stage`, `attempt`, `workerOnline`, `canRetry`, `pollAfterMs`, and `error` on failure. A queued example follows.

```json
{
  "job": {
    "id": "7fead0eb-e476-4019-bf0b-f20a3e2e361e",
    "geometryHash": "1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406",
    "status": "queued",
    "stage": "queued",
    "attempt": 0,
    "workerOnline": true,
    "canRetry": false,
    "pollAfterMs": 2000
  }
}
```

Job states are `queued`, `running`, `ready`, and `failed`. Stages are `queued`, `starting`, `modeling`, `furnishing`, `baking`, `exporting`, `verifying`, `ready`, and `failed`. Blender emits the middle four stage keys when entering those stages. The API does not infer a percentage from time. When `ready`, resolve the original offer and plan again before opening the viewer. The job endpoint supplies availability and progress. The asset resolution supplies the verified download descriptors.

`POST /api/house-jobs/<job-id>/retry` takes no body. It returns HTTP 200 and the same job ID when a failed job is queued again, or the existing job when it is already active or ready. An offline worker or exhausted retry limit returns HTTP 409 with `error` and `job`. Missing or malformed IDs return HTTP 404. The usual selection HTTP errors remain as documented for the frozen Backend. Supported failure codes are `render_failed`, `render_timeout`, `worker_interrupted`, and `asset_unverified`.

## Exact gallery previews

Set `IRGE_PREVIEW_DIR` to the dedicated capture output directory when launching the local API. Without that setting the API returns the original wire format. The Factory worker still publishes independently of the preview capture process. Use the Frontend capture tool against the exact detailed PBR files, with the same writable preview directory and the same read-only view of the Factory queue. Keep the preview root separate from the public static root. Land and customer photos never enter this capture process.

`houseJobs[].preview` and `job.preview` can carry `irge.house-preview/1`. `geometryHash` identifies the selected plan. `assetVersion` is the SHA-256 of UTF-8 `JSON.stringify(['irge.pbr-bundle/1', geometryHash, modelSha256, roofSha256, illuminationSha256])`. The asset download response includes that version when the resolved files match the active default PBR profile. The prepared reference profile does not use the default PBR preview version.

`ready` contains distinct `images.exterior` and `images.interior` WebPs. Each has `url`, `sha256`, `byteLength`, `width`, `height`, and `mimeType`. `pending` and `unavailable` omit `images`. An active Blender job can report `pending` before the asset version is known. A ready 3D model can have a pending preview while an independent capture worker is active. The original job envelope is available for polling even if Blender is offline. Use the preview status to track capture, and `job.workerOnline` to track Blender.

Write both images and a manifest into a temporary directory, then publish it as `<geometryHash>/<assetVersion>/` under the preview root. Use `poster-exterior.webp`, `poster-interior.webp`, and `house-preview.json`. The manifest uses the same schema and `ready` state, with `file` in each image descriptor in place of `url`. Keep each static WebP at or below 512 KiB and 1,600 pixels per dimension. The API accepts both images together only after verifying dimensions, type, hashes and the current PBR asset version. It serves only the current exact image from `GET` or `HEAD /api/house-previews/<geometryHash>/<assetVersion>/<imageSha256>.webp`, with private revalidation and a SHA-256 ETag. Bad or stale pairs return 404 and the detailed viewer stays usable.

While a capture is active, the watcher may atomically publish `<geometryHash>/<assetVersion>.pending.json` with `geometryHash`, `assetVersion`, and `expiresAt` in epoch milliseconds. A root `capture-worker.json` with an `expiresAt` lease covers discovery of newly published generated assets. Leases expire after at most 30 seconds. An exact `<assetVersion>.failed.json` with its `geometryHash` and `assetVersion` takes precedence over the leases. A verified image pair takes precedence over either marker. Prepared bundles need their own committed pairs or an explicit version lease.

Run `node integration/customer-generation/verify-house-previews.cjs <packaged-release> <synthetic-qa-root>` with a copied five-house dataset. The QA root contains `offers`, `factory`, and `previews` directories. The test verifies ten real images and version bindings, then exercises the lifecycle and a damaged pair against a disposable copy of the preview directory.

## Storage and hosting

Offers remain in `IRGE_DATA_DIR/offers.sqlite`. The existing Factory `jobs` table lives at `IRGE_FACTORY_DIR/factory.sqlite`. The customer runner adds separate progress metadata and heartbeat tables. It claims a geometry job transactionally, renews a 30-second lease, and fences off a worker that loses its lease. An expired job can be recovered up to the attempt limit. Same-geometry requests deduplicate across sessions. A completed asset stays available when the worker goes offline.

Blender builds in a short private `IRGE_FACTORY_DIR/work/r-*` directory. Use a short Factory root on Windows. After verification, the worker discards intermediate EXR files and the temporary sky image, and moves the bundle to `IRGE_FACTORY_DIR/bundles/<artifact-id>/house-<full-hash>`. It publishes a pointer only after Blender succeeds, the copied HouseSpec and worker render hash match, and all three assets pass validation. The manifest uses `irge.house-assets/1` with added renderer metadata. New artifacts are checked with the existing resolver and carry digest ETags. A damaged bundle is withheld and can be rebuilt on the next resolution with a worker available. Keep the Factory root private and persistent. Published assets are accessible through the existing same-origin asset URLs.

Local verification requires a real Blender process and the agreed exporter revision. A hosted service needs an approved Linux Blender worker plus the API and worker on the same host or an appropriate shared durable filesystem for SQLite and assets. Keep shared SQLite on a filesystem whose locking works across those processes. Start with one active Blender process and an operator-limited private pilot. Budget about 30–45 MB per completed house plus room for active render files and existing data. The current 500 MB staging volume is too small for an open-ended catalog. Set an explicit capacity and uncached-job budget for the host, track remaining space, and retain assets referenced by saved projects. The current Railway plan and deployment remain pinned until a compatible worker host and budget are approved. Disable customer generation if no worker is available. Keep learning disabled on public staging.

On December 4 the existing Railway Trial volume was 500 MB with about 35.6 MB used. Railway documents a 1 GB memory cap and shared CPU for the Trial. A local full-detail Blender process reached a 1,916 MiB peak working set. The verified configuration therefore stays on the local PC. Treat 4 GiB RAM and at least 1 GB of writable storage as a starting point for one measured, limited pilot, with enough headroom for the five published bundles and scratch. Confirm the actual resources and latency on any future Linux host before activation. [Railway Trial limits](https://docs.railway.com/pricing/free-trial) · [Volume limits](https://docs.railway.com/volumes/reference)
