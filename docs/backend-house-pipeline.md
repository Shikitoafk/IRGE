# IRGE HouseSpec and asset integration

## Run the local integration

Use the Backend & AI branch based on the studio demo commit `afbc5f5`. The Node server uses the existing 91-plan SQLite catalogue and the same rule-based matching and offer replay. The studio branch documents Node.js 24. Node.js 22.22.3 with built-in SQLite was used for verification.

Unpack `IRGE - Фабрика трёх домов.zip` into a local folder. Point `IRGE_HOUSE_ASSETS_DIR` at its `examples` directory, then run `node server.cjs` from this repository. The local API is served on `http://127.0.0.1:8080`. Blender is required only for a fresh build. Use Blender 4.3 on `PATH` for the archived exporter. The integration was tested with Blender 4.3.2. Blender 5.3 rejected the archived exporter's `NISHITA` sky setting.

The archived 96, 118 and 160 m² concepts can appear as regular initial candidates when their verified bundles are available and the brief requests the exact example area and room counts. Normal area and plot matching, the up-to-five limit and the up-to-three initial limit apply. Existing saved offers retain their selected geometry. Asset availability is evaluated at selection time, including for a replayed offer.

## Frontend API

1. Call the existing `POST /api/plans/match` with the brief and optional plot dimensions. A row's `plan` remains the source for 2D, the existing basic 3D view and engineer export. Keep the response's opaque `key` and the selected `rows[].id` together. An `unavailable` result has no selectable rows.
2. Call `POST /api/houses/resolve` on the same origin with `Content-Type: application/json`. Send only the offer key and selected row ID. A browser-only offer has no corresponding server selection.

```json
{
  "offerKey": "<match response key>",
  "planId": "<selected row id>"
}
```

Every successful response includes `status`, `planId`, `geometryHash`, `geometryVersion` and `houseSpec`. The geometry hash equals `houseSpec.hash`. On each selection, associate the response with both the active offer key and row ID so an older response cannot update a newer selection.

| HTTP 200 status | Additional fields | Frontend behavior |
| --- | --- | --- |
| `asset` | `asset` has `schema: "irge.house-assets/1"` and `model`, `roof`, `illumination` descriptors. Each descriptor has `url`, `sha256` and integer `byteLength`. | Open the detailed view with this HouseSpec and these three URLs. Keep the current plan visible if an asset request fails. |
| `generation_required` | `generationRequest: { "profile": "cross-hall-baked-v1", "geometryHash": "<hash>" }` | Keep the selected plan and basic 3D view. The response is a prepared request. An operator or worker submits it separately. |
| `generation_unsupported` | `reason: "unsupported_factory_layout"` | Keep the selected plan and basic 3D view. The current exporter lacks a renderer for this layout. |

The resolve route accepts POST only. Errors are JSON with an `error` string. An unknown or incompatible selection returns 404. An invalid body returns 422, a body larger than 4096 bytes returns 413, and a content type other than JSON returns 415. A method mismatch returns 405. A temporary server failure returns 503.

Asset URLs have the form `/api/house-assets/<full-sha256>/<file>`. GET serves the verified bytes and HEAD serves their headers. The model and roof use `model/gltf-binary`. Lighting uses `image/png`. A missing, partial or inconsistent bundle returns 404 for every member. Keep the same plan if a previously available bundle disappears.

Plot fit uses the selected plan's width and depth. If the brief permits rotation and both plot limits are supplied, the matcher can accept the swapped dimensions. The HouseSpec and its GLBs retain their original local coordinates. Apply site orientation in the placement view.

## 3D Engine contract

The one shared format is [`irge.house-spec/1`](../house-spec.schema.json), matching the archived factory examples. The Backend [validation code](../house-spec.cjs) checks the existing plan audit and door connectivity, then recomputes derived fields. A JSON Schema check verifies wire shape. The Backend validation also verifies equality with the selected plan and its derived data.

| Field | Meaning |
| --- | --- |
| `schema`, `unit`, `levelCount`, `conceptOnly`, `source` | `irge.house-spec/1`, metres, one storey, concept geometry, `irge-engine`. |
| `brief` | Exact selected plan area in m², bedroom and bathroom counts, utility-room presence. The selected plan can be within the original request's area tolerance. |
| `hash` | Lowercase SHA-256 of the selected plan's canonical bytes. Width, depth, rooms and door connections are bound to this identity. |
| `p` | Original `shanyraq.concept/1` plan. Axes are +x right, +y into the plot and +z up. `rooms` lists metric rectangles. `openings.rooms` references zero-based positions in that array. For axis `x`, `fixed` is y and `from/to` span x. For axis `y`, `fixed` is x and `from/to` span y. |
| `nodes` | Room graph with a zero-based `start`, room nodes and doorway links. Eyes are metric `[x,y,z]` positions. Angles are radians, with yaw zero toward +y and positive toward +x. |
| `walls`, `roof`, `fixtures`, `entry` | Metric boxes with `name,x,y,z,w,d,h,color`. Position is the minimum corner. `walls` includes wall, floor, foundation and window geometry. |
| `style`, `provenance` | Renderer preset and synthetic-input provenance markers. |

The GLBs use standard y-up glTF space. A plan-space point maps to `[x,z,-y]` in the bundled Three.js viewer. Load `baked.glb` and `roof.glb` in the same coordinate frame. The shell uses the external illumination atlas on its baked UVs. The separate roof is the cutaway toggle. Use the HouseSpec for route and collision geometry. Resolve assets by full hash and version. The Backend also compares the complete validated spec with the asset's companion spec and verifies every file's SHA-256.

The hash input is UTF-8 [ECMAScript `JSON.stringify` of this ordered array](../panorama-plan.js). Use the server-produced value or the shared implementation to avoid cross-language floating-point serialization differences.

```js
[
  "irge-pano-geometry-v1",
  p.schema ?? null, p.source ?? null, p.catalogueId ?? null, p.variant ?? null,
  p.width, p.depth, p.height,
  p.rooms.map(r => [r.t, r.n, r.x, r.y, r.w, r.d]),
  p.openings.map(o => [o.kind, o.axis, o.fixed, o.from, o.to, o.height, o.rooms])
]
```

Room and opening order, full numeric precision, optional identity fields and room names matter. Preserve them when passing a spec to the worker. Version any incompatible change to the HouseSpec or canonical bytes and coordinate it across the three workstreams.

## Existing House Factory handoff

Set `IRGE_FACTORY_ROOT` to the unpacked archive containing the original `factory.cjs` and `export.py`. Set `IRGE_FACTORY_DIR` to a writable output directory. A single local MVP directory can contain the three archived `house-<12-character-prefix>` directories and the worker's generated `house-<full-hash>` directories. Set `IRGE_HOUSE_ASSETS_DIR` to that shared directory when starting the Node server.

1. Save the complete `generation_required` JSON response or its `houseSpec` as `selection.json`. From this repository run `node house-factory.cjs enqueue-spec selection.json`. The adapter validates the selected geometry and writes the entire spec to the existing SQLite queue under `house-<full-hash>`. Repeated submissions reuse the same job. A complete verified asset returns `state: "asset"`.
2. Run `node /path/to/unpacked-factory/factory.cjs work 1` with the same `IRGE_FACTORY_DIR` and Blender 4.3 on `PATH`. The worker reads the stored HouseSpec and produces the existing outputs. Set the output directory explicitly when switching between workstreams or test runs.
3. Run `node house-factory.cjs register <full-hash>` after the factory reports a successful build. The bridge checks the built job, its saved spec, the required files and writes the checksummed `house-assets.json` manifest atomically. A manifest includes `schema`, `houseSpecSchema`, `geometryVersion`, `geometryHash`, `specSha256`, `files` and the factory build timestamp in `factoryBuiltAt`. Keep the asset root and factory queue writable only by the operator or worker. If using separate staging and serving directories, copy the verified bundle under its same full-hash name and copy the manifest last.
4. Resolve the same offer and plan again. Once the complete bundle is visible, the API returns `asset`. A damaged registered bundle can be submitted again for rebuilding.

The three historical directories use a short hash in their directory names. The backend [reference digests](../house-asset-references.json) bind each to the full canonical hash and the exact bytes of its model, roof and illumination file. New bundles use the same three filenames and a full-hash directory. The archive and new GLBs remain local dependencies.

## Verification and remaining integration

Run `node test-house-pipeline.cjs /path/to/unpacked-factory`. Add `--blender` to render a new 96 m² cross-hall plan whose narrower plot excludes the archived 96 m² house. The test uses disposable SQLite and output directories.

The December 3, 2026 run verified all three archived HouseSpecs and their nine asset downloads. It rejected a 3 × 3 m plot, checked that the archived 118 m² plan fit a 10.5 × 12 m plot only with rotation enabled, and rejected a missing or swapped roof. It replayed the same offer after server restart, and duplicate submission created one factory job. Blender 4.3.2 built the narrower 96 m² plan `407a9178e8dbe819b14b8b19e8ed66ccbd57884623b7618a989af5b1c4d939cb` in 6,934 ms at a 320-pixel atlas and 2 samples in the final run. The registered result was served under that same hash, and a subsequent damaged asset was withheld and queued for rebuilding. All 16 existing Node test scripts passed. JSON Schema validation passed for the three archived specs and 92 specs derived from current catalogue and cross-hall geometry.

The Frontend still needs to call the resolve API on selection and pass the result to the 3D viewer. The original Blender exporter expects cross-hall room names and furniture placements. A general renderer for straight-hall and hybrid selections is a 3D Engine dependency. Those selections currently receive their exact HouseSpec and retain the basic view. Production rollout and browser walkthrough QA belong to the integration with those workstreams.
