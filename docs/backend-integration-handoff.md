# IRGE Backend & AI integration handoff

## Frozen implementation

The [shared development branch](https://github.com/Shikitoafk/IRGE/tree/codex/irge-backend-ai-integration) points to [`87304ccfe31e599b21ed7fe450e45cae627de535`](https://github.com/Shikitoafk/IRGE/commit/87304ccfe31e599b21ed7fe450e45cae627de535). Use the frozen commit for integration and reproducible tests. This guide and its captured examples are on a separate documentation branch. The source branch and production `main` retain their separate histories.

The [HouseSpec JSON Schema](https://github.com/Shikitoafk/IRGE/blob/87304ccfe31e599b21ed7fe450e45cae627de535/house-spec.schema.json) is the shared `irge.house-spec/1` contract. The [implementation guide](backend-house-pipeline.md) documents coordinates, door and room indices, the hash input, and the exact factory queue and registration commands.

## Local setup and deployment requirements

| Requirement | How to use it |
| --- | --- |
| Node.js with `node:sqlite` | Use Node.js 24, as documented by the repository. This handoff was tested with Node.js 22.22.3 and built-in SQLite. The server and integration test run without installing npm dependencies. |
| Writable server SQLite location | `node server.cjs` creates `irge-cache.sqlite` beside the server and binds to `127.0.0.1:8080`. An embedded Node service can pass an explicit database filename to `createServer`. Persist that database when offers must survive restarts. |
| Original House Factory archive | Unpack `IRGE - Фабрика трёх домов.zip`. Its SHA-256 is `d9378ff471a604024c9750922e5683fac53fb8f55b12003afcb1d53e9cfc824d`. The archive contains the original `factory.cjs`, `export.py`, engine support modules, and the three reference bundles under `examples/`. Use the original archive supplied with the handoff. |
| Reference asset directory | Point `IRGE_HOUSE_ASSETS_DIR` at the unpacked `examples/` directory, or a serving directory containing copies of its three `house-<12-character-prefix>` folders. Each folder needs `house-spec.json`, `baked.glb`, `roof.glb`, and `illumination.png`. Keep their original names and bytes. [Reference SHA-256 values](../house-asset-references.json) |
| Fresh factory rendering | Put Blender 4.3 on `PATH`. Blender 4.3.2 was verified. Use `IRGE_FACTORY_ROOT` for the unpacked archive and `IRGE_FACTORY_DIR` for a separate writable output and queue directory. The worker also writes `albedo.png` as a build check. The delivery bundle serves the model, roof and illumination atlas. |
| Serving a fresh build | The worker runs as a separate process. Use `house-factory.cjs enqueue-spec` and `register` as documented in the [implementation guide](backend-house-pipeline.md). Registered output goes in `house-<full-hash>` with a checksummed `house-assets.json` manifest. If the work and serving directories differ, copy the completed bundle to the serving directory and copy its manifest last. |

### Local Node versus public Vercel

On December 3, 2026, read-only GET requests to the public Vercel hostname returned **200** for `/` and **404** for both `/api/plans/match` and `/api/houses/resolve`. The public site is the existing browser flow. The captured fixtures and tested SQLite, asset and factory workflow use the **local Node server**. The active public hostname and GitHub `main` were left in place. [Public IRGE site](https://irgekz.vercel.app/)

For local integration, serve Frontend from the Node origin or use a development proxy for `/api/plans/match`, `/api/houses/resolve` and `/api/house-assets/*`. Resolve relative asset URLs through that same backend. A coordinated deployment needs an approved Node service, durable storage for SQLite and bundles, same-origin API routing, and a separate Blender worker if it accepts rendering jobs. No deployment of this branch is assumed by the integration instructions.

## Frontend request and response examples

Send JSON to `POST /api/plans/match`. Select from the returned `rows` and pass the response's `key` and the selected row's `id` to `POST /api/houses/resolve`. Treat the offer key as opaque. Use the same origin for both requests.

```http
POST /api/plans/match HTTP/1.1
Content-Type: application/json

{"brief":{"area":118,"bed":3,"bath":2,"utility":false},"options":{"width":14,"depth":14},"requestId":"house-pipeline-118-base"}
```

The [complete 118 m² match response](backend-api-examples/match-offer-118.json) produces this exact selection request in the fixture session.

```http
POST /api/houses/resolve HTTP/1.1
Content-Type: application/json

{"offerKey":"[2,118,3,2,false,14,14,false]|house-pipeline-118-base","planId":"house-1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406"}
```

The linked JSON files contain the exact request and full response, including the complete HouseSpec where applicable. The `request` and `response` wrappers describe the exchange. The value of `response.body` is the JSON sent by the server.

| Exchange | Expected behavior | Complete example |
| --- | --- | --- |
| Match `200 offer` | Show the returned selectable plans. Keep the active offer key and row ID together. | [118 m²](backend-api-examples/match-offer-118.json) |
| Match `200 unavailable` | Preserve the brief and show the unavailable state. No row can be resolved. | [3 × 3 m plot](backend-api-examples/match-unavailable.json) |
| Resolve `200 asset` | Load the returned shell, roof and illumination URL for this HouseSpec. Check that the response still belongs to the active offer and row before updating the viewer. | [96 m²](backend-api-examples/resolve-asset-96.json), [118 m²](backend-api-examples/resolve-asset-118.json), [160 m²](backend-api-examples/resolve-asset-160.json) |
| Resolve `200 generation_required` | Keep the selected plan and basic view. Hand the full response to the factory operator when a new build is wanted. The response includes `generationRequest.profile: "cross-hall-baked-v1"` and `generationRequest.geometryHash`. | [Tight 96 m² match](backend-api-examples/match-tight-96.json), [generation request](backend-api-examples/resolve-generation-required.json) |
| Resolve `200 generation_unsupported` | Keep the selected plan and basic view. `reason` is `"unsupported_factory_layout"`. | [Straight-hall selection](backend-api-examples/resolve-generation-unsupported.json) |
| Asset `200 GET` or `HEAD` | GET transfers the GLB or PNG. HEAD carries its headers and an empty body. The fixtures give the byte length and SHA-256 for binary GETs. | [Asset exchanges](backend-api-examples/asset-http.json) |
| Asset `404` or `405` | Keep the selected plan and basic view. Both responses have an empty body. A 405 advertises `Allow: GET, HEAD`. | [Asset exchanges](backend-api-examples/asset-http.json) |

Match and resolve errors use `{"error":"…"}`. Every applicable route, request and exact response is included in the [HTTP error fixtures](backend-api-examples/errors.json). The 503 examples were captured by inducing errors in a disposable local database. These fixtures have no dependency on a public outage.

| HTTP | Match error body | Resolve error body |
| --- | --- | --- |
| 404 | — | `{"error":"Plan not found in this offer"}` |
| 405 | `{"error":"POST only"}` | `{"error":"POST only"}` |
| 413 | `{"error":"Request too large"}` | `{"error":"Request too large"}` |
| 415 | `{"error":"Use application/json"}` | `{"error":"Use application/json"}` |
| 422 | `{"error":"Invalid plan request"}` | `{"error":"Invalid house selection"}` |
| 503 | `{"error":"Plan service temporarily unavailable"}` | `{"error":"Plan service temporarily unavailable"}` |

## Reproduce from a clean checkout

Clone the branch into a new directory and check out the frozen commit. Replace the final argument with the **unpacked** factory path. The test copies the fixture assets into a disposable directory, creates fresh SQLite databases, and starts its own server on a free loopback port.

```sh
git clone --branch codex/irge-backend-ai-integration --single-branch https://github.com/Shikitoafk/IRGE.git irge-backend
cd irge-backend
git checkout --detach 87304ccfe31e599b21ed7fe450e45cae627de535
node test-house-pipeline.cjs "/path/to/unpacked-factory"
```

Use `node test-house-pipeline.cjs "/path/to/unpacked-factory" --blender` with Blender 4.3 on `PATH` to verify fresh generation, registration and reuse. The normal command exercises HTTP, ready assets, missing and swapped assets, rotated and impossible plots, restart replay, and idempotent submission to the archived factory's SQLite queue.

All three reference requests use `bath: 2`, `utility: false`, `width: 14` and `depth: 14`. Create the offer first, then use the returned key and the row indicated by `house-` plus the full hash. The three baked assets must pass SHA-256 verification against the reference manifest.

| Area | Bedrooms | Fixture directory | Expected geometry SHA-256 |
| --- | --- | --- | --- |
| 96 m² | 2 | `house-a4f0bbd48f16` | `a4f0bbd48f16d1ac294b64f91fb02a5b813280c952f78dc1415e1ca3c49e028b` |
| 118 m² | 3 | `house-1441ca686a85` | `1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406` |
| 160 m² | 4 | `house-f37d6196a4b6` | `f37d6196a4b629cdfe67f1b57b6822eb08743b3f0767465144fb0e75745f95a5` |

The December 3 clean clone passed the full `--blender` run on Windows with Node.js 22.22.3 and Blender 4.3.2. All nine downloads for the three references were verified. The 118 m² reference was excluded from a 10.5 × 12 m plot without rotation and included with rotation. A 3 × 3 m plot returned no offer. A missing and a swapped roof were rejected, and restart preserved the offer. The factory built and served a distinct 96 m² plan under hash `407a9178e8dbe819b14b8b19e8ed66ccbd57884623b7618a989af5b1c4d939cb` in 5,491 ms with a 320-pixel atlas and 2 samples. A damaged generated asset was withheld and returned to the queue.

## Integration ownership

- **Frontend** owns selection wiring and the basic view while detailed assets are unavailable.
- **3D Engine** owns viewer loading, scale and orientation, the separately loaded roof, the illumination atlas, and browser walkthrough verification. Straight-hall and hybrid renders still require exporter support.
- **Backend & AI** supports integration against the frozen contract and fixes verified backend bugs.
