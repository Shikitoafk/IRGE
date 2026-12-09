# IRGE V1 invite-only customer pilot

The pilot is an isolated entry point built against CORE `7e4a9d374b0b7e4f5e782c0c6d645a4377bb9579`. It keeps the competition's planner, its private curated catalog lookup, Pilot 6 checkpoint, HouseSpec, Classic PBR exporter, verified viewer and deterministic fallback. It opens a dedicated SQLite database and private asset tree. The competition website keeps its established entry point and release.

## Launch

Requirements are Node.js 22.22.3 or later with built-in SQLite, the extracted CORE software on a read-only path, and a separate durable directory owned by the pilot service. Verify the parent ZIP SHA-256 `d9cb3c85123f55d108fac045a53ffee97736890c6d82b9fab45223a9aaaf1999`. Each process checks the exact file-list digest and all its declared files, including the weights. Never point the pilot at a competition offer or production data directory.

```powershell
$env:IRGE_PILOT_BASELINE = '<extracted CORE release>'
$env:IRGE_PILOT_BASELINE_MANIFEST = 'd1ac29edbae8af4f40093b3e09f26f0c626558d58c8f3f735e8b2e113ad441f9'
$env:IRGE_PILOT_DATA = '<new isolated pilot directory>'
$env:IRGE_PILOT_ORIGIN = 'http://127.0.0.1:18796'
$env:IRGE_PILOT_VIEWER = '<separate versioned viewer directory>'
$env:NODE_PATH = Join-Path $env:IRGE_PILOT_BASELINE 'viewer/source/node_modules'
node viewer/source/package-viewer.cjs hosted-pair - $env:IRGE_PILOT_VIEWER
node integration/hosted-pilot/server.cjs
```

Build the paired adapter and iframe from Engine `fc93c1b6454760c697358306801121a9a4cc07e5`, included in this branch. The pilot checks both SHA-256 values at startup. Expected HTML SHA-256 is `fa125e1efcd7646f8fbeed2c18fddfa3b680794d84f39e2fc905a58b891e8ab9` and adapter SHA-256 is `7adbecc89b3ad667681511160c0e1257da9d6a22f0464f88ac79058764a232df`. Keep the pair alongside the frozen package. Copy an already verified pair to Linux, or build there using `npm ci --prefix viewer/source` without the Windows dependency path. If a checkout changes JavaScript line endings, check out the adapter with LF before building.

The operator runs `node integration/hosted-pilot/admin.cjs invite 2` from an authorized shell against that private directory. The command emits a one-use, 24-hour invite and a customer ID. Share the code through an approved private channel. Enter it at `/`. The new browser session lasts seven days. `reinvite <customer ID>` creates a new invitation for the same saved projects. `revoke-sessions <customer ID>` closes outstanding sessions and unused invite codes. The cookie has HttpOnly and SameSite=Strict. HTTPS adds Secure and the `__Host-` prefix. Mutations require the exact Origin. Credentials are stored by SHA-256 digest.

**Worker on a separate machine.** Install Blender 4.3.2 with supported NVIDIA drivers for OptiX, Chrome with software WebGL2, and Node. Set `IRGE_PILOT_BASELINE`, `IRGE_PILOT_BASELINE_MANIFEST`, `IRGE_PILOT_ORIGIN`, `IRGE_BLENDER` to the full binary path, and `IRGE_PILOT_WORK` to a short private scratch path. Use `admin.cjs worker` on the operator side to issue a token. Inject it as `IRGE_PILOT_WORKER_TOKEN` through the approved secrets mechanism, then run `node integration/hosted-pilot/worker.cjs`. `admin.cjs revoke-worker <ID>` removes its credential and fences any active attempt. The worker has outbound HTTPS only; it opens no service port. Jobs contain the canonical HouseSpec and attempt identifiers, with no customer account, address, brief free text, land photo, email, or delivery credential. Raw photographs are outside the pilot interface.

Use one worker credential and process for launch sizing. Fresh requests require a recent heartbeat. The supplied worker checks Blender's real version and runs a Chromium WebGL2 probe first. Each worker has one active claim. Every claim has a separate 45-second lease renewed every eight seconds. Expiry requeues the same job, with a cap of three attempts. A registered worker must be trusted to render the canonical inputs. The control plane still verifies the complete HouseSpec, manifest, bytes, expected quality, and preview version, and fences expired attempts before publication. Uploads are first written under an attempt-specific private directory. An atomic rename publishes the folder before its SQLite pointer becomes visible. A lost success acknowledgment can be retried on the same lease and returns the same version.

The international customer entry defaults to English, imperial units and USD. Use a pilot origin separate from the competition demo. The questionnaire sends canonical metric data to the private Pilot API. The same owner session restores saved offers and confirmed scenes. The concept ZIP includes the verified HouseSpec, asset version and exact file digests. The pilot has no in-app payment or email workflow.

## Frontend and Engine contract

All API paths are same-origin. Lengths use bytes, dimensions use metres, timestamps use Unix milliseconds and geometry/asset hashes use SHA-256. Error bodies are `{ "error": "<code>" }`. All customer routes use the session cookie. Worker routes use the separate `Authorization: Bearer …` token. Worker updates, upload, failure and completion also require `X-IRGE-Lease`.

| Customer operation | HTTP/API | Result |
| --- | --- | --- |
| Redeem | `POST /api/pilot/invitation` with `{"code":"<invite>"}` | `201 {"authenticated":true}` and cookie. Invalid, used or expired returns 401. |
| Availability | `GET /api/pilot/status` | `200 {"workerAvailable":true}`, or false with no recent heartbeat. |
| Create a saved offer | `POST /api/pilot/offers` with `{"requestId":"pilot-example-01","brief":{"area":85,"bed":2,"bath":1,"utility":false},"options":{"width":20,"depth":20,"allowRotation":false}}` | 201 new, 200 idempotent replay. A changed payload under the same ID returns 409. No compatible plans returns 422; offline returns 503; quota returns 429. Already processing an offer returns 409. |
| List and reopen | `GET /api/pilot/offers` and `GET /api/pilot/offers/<offerId>` | Only owned requests. Detail includes counts `ready,total,failed`, `workerAvailable`, `state`, and `rows`. |
| Confirm and export | `POST /api/pilot/offers/<offerId>/selection` with `{jobId,assetVersion}`, then `GET /api/pilot/offers/<offerId>/export` | Owner only. The exact verified version must still be ready. Offer detail includes the saved selection. |
| Choose detailed 3D | `GET /api/pilot/offers/<offerId>/jobs/<jobId>` | Exact `planId,jobId,houseSpec,geometryHash,geometryVersion,source,generation,status,stage`. Ready results add `assetVersion,asset,preview`. |
| Retry same job | `POST /api/pilot/offers/<offerId>/jobs/<jobId>/retry` with `{}` | Current offer. A repeated retry leaves the job ID unchanged. Offline returns 503. Exhausted attempts return 409. |
| Files | `GET` or `HEAD` under `/api/pilot/offers/<offerId>/jobs/<jobId>/assets/<assetVersion>/<file>` | Owner-only 200, 206, or conditional 304. Wrong owner or version returns 404. The browser cookie is required. The paired viewer fetches these same three versioned URLs and verifies every digest before rendering. |

The parent mounts `{...exact,offerId}` with the original resolver descriptors, without rewriting the URLs. The owner-only iframe loads from `/viewer/irge.html?hash=<geometryHash>&assetVersion=<assetVersion>`, recomputes bundle identity and returns the exact version in its ready message. An anonymous, cross-owner, or wrong-version iframe request is rejected. The immutable competition app still uses its own viewer and endpoints.

Offers show `pending`, `paused`, `needs_attention`, or `ready`. A ready row includes both verified previews and all three exact scene files with lengths and digests. The version is the accepted `irge.pbr-bundle/1` hash over exact geometry and ordered scene digests. Missing or corrupted bytes become `asset_unverified`. The operator should restore the exact committed files from private backup. No technical scene is substituted.

Up to three distinct, compatible catalog plans are selected first and retain catalog provenance. Missing alternatives go through Pilot 6 with the frozen checkpoint. If Pilot 6 cannot validate an option, the existing deterministic fallback can supply a compatible distinct plan and labels it procedural. Existing customer renders are reused only for the same canonical HouseSpec and the pinned appearance/renderer. Generated designs stay customer-scoped and out of the shared catalog. This pilot only supports the frozen appearance. A future editable revision must add appearance and revision identity before it can share assets.

Worker HTTP routes are `POST /api/worker/heartbeat` with the compatibility tuple in `runtime.cjs`, `POST /api/worker/lease`, `POST /api/worker/jobs/<id>/advance` with optional `stage`, `PUT …/files/<name>` with `application/octet-stream` and exact Content-Length, `POST …/complete`, and `POST …/fail` with a recognized failure code. A stale lease returns 409. The customer-facing browser never receives a worker credential or lease.

## Test and approval

```powershell
node integration/hosted-pilot/verify.cjs <CORE-software> <synthetic-Q72-data> <synthetic-85-data> <new-scratch> d1ac29edbae8af4f40093b3e09f26f0c626558d58c8f3f735e8b2e113ad441f9
```

Set `IRGE_PILOT_VIEWER` to the paired build before running the test. The local test reruns genuine planning for both synthetic fixtures, then uses their previously verified detailed files to exercise worker transport. It does not launch Blender. For the local HTTPS variant provide a test certificate/key via `IRGE_TEST_TLS_CERT` and `IRGE_TEST_TLS_KEY`, add that test certificate to Node with `NODE_EXTRA_CA_CERTS`, and set `IRGE_TEST_BROWSER=1` for desktop and mobile-size Chromium. Use a new scratch directory per run. Scratch test state contains synthetic sessions and credentials and stays outside source control.

Use `IRGE_TEST_CUSTOMER_UI=1` to exercise the integrated English client through the same real controller. That run uses previously verified render files and makes one fresh request that remains pending. It does not launch Blender.

Real release acceptance still needs an authorized single GPU slot for two independent cold questionnaires, with one deliberate interruption, exact model and preview validation, time and bytes recorded, and reopening from a second network. Use synthetic input until the data owner approves managed retention and the hosting region. Limit the first invitation group, back up the SQLite database via the SQLite backup API and preserve the corresponding immutable object folders. Test restore before customer data. Retain service and worker logs without tokens, cookies, briefs or signed object URLs. See [acceptance checklist](ACCEPTANCE.md), [hosting and cost assessment](HOSTING.md) and [local acceptance evidence](RESULTS.md).
