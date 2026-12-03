# IRGE 3D viewer integration

The viewer workstream is on `codex/irge-3d-viewer` in this isolated checkout. It targets frozen backend commit `87304ccfe31e599b21ed7fe450e45cae627de535` and the published [`irge.house-spec/1` JSON Schema](https://github.com/Shikitoafk/IRGE/blob/87304ccfe31e599b21ed7fe450e45cae627de535/house-spec.schema.json). The [handoff guide](https://github.com/Shikitoafk/IRGE/blob/427ca5d9c253f2997b2aebca4d7c5c28d6daa4f1/docs/backend-integration-handoff.md) and [captured API examples](https://github.com/Shikitoafk/IRGE/tree/427ca5d9c253f2997b2aebca4d7c5c28d6daa4f1/docs/backend-api-examples) document the same backend. Use the local Node service for match, resolve, and asset requests while Vercel API routes are unavailable.

## Selected result to viewer

1. Match with `POST /api/plans/match`. Preserve the offer key and selected row ID. The selected row's `plan` remains the source for 2D, technical 3D, and engineer export.
2. Resolve the selected row using `POST /api/houses/resolve` with `{ offerKey, planId }`. Cancel superseded requests or disregard responses after the selection changes.
3. For `status: "asset"`, verify `planId` and `geometryHash` against the active selection. Pass the complete resolve response to the viewer. Keep the technical result visible for the other resolve statuses, HTTP failures, and renderer failures.

Serve `build/viewer/irge.html` and `viewer-host.js` as `/viewer/irge.html` and `/viewer/irge-host.js` on the same HTTPS or localhost origin that serves the API. Include the host script only in the enabled results experience. The host manages the iframe handshake, readiness, mode changes, failure, and teardown. The existing static frontend can keep the single-file 118 m² reference for its explicit demo.

```js
const live = IRGEViewerHost.mount(stage, resolved, {
  expectedHash: await IRGEPanoramaPlan.hash(selectedRow.plan),
  initialMode: 'exterior',
  onStatus(state, frame) {
    if (frame) {
      frame.id = 'liveHouse';
      frame.dataset.visible = String(state === 'ready');
    }
    // The parent chooses when to show the technical fallback and the 2D view.
  },
});

live.mode('dollhouse'); // 'exterior' | 'dollhouse' | 'walk' | 'plan'
live.destroy();        // on plan change or when leaving results
```

The child checks parent window identity, same origin, `irge-pano-geometry-v1`, the exact `irge.house-spec/1` hash, and that all wall bounds derive from the selected plan. It fetches the three published URLs in parallel and checks length and SHA-256 before decoding. An iframe that never becomes ready or reports a failed state is removed by the host. A lost WebGL context can recover locally within five seconds before the host falls back.

The current frontend integration checkout wires the selection lifecycle to the dynamic adapter. The local browser suite serves that checkout and stages the current 3D Engine build at its viewer URLs. The static 118 m² demo uses `irge-118.html` at its existing path and shares the same parent mode and status interface. The stable pitch is independent of both paths.

## Graphics handoff

The accepted package is the existing `irge.house-assets/1` bundle. The worker supplies `house-spec.json`, `baked.glb`, `roof.glb`, and `illumination.png`. The backend publishes the verified three asset URLs. GLBs are self-contained glTF 2.0. Use metres and the existing `[x,z,-y]` plan-to-glTF transform. Keep roof and ceiling in `roof.glb` so the same mesh renders in the cutaway. Keep the atlas sRGB on `TEXCOORD_0` in the baked mesh. The viewer performs no IFC or asset generation.

Furniture and material changes can use the existing baked path unchanged. For a future mixed PBR export, the viewer supports these optional glTF node extras, independent of the backend JSON contracts. Preview an actual graphics bundle together before relying on them for the pitch.

| Blender custom property exported to a glTF node | Viewer behavior |
| --- | --- |
| `irgeSurface: "gltf"` | Keeps the native glTF materials of the node and its children. Other meshes keep the baked atlas. Native materials use the viewer's daylight and any packaged sky. |
| `irgeCollider: true` | Hides the tagged mesh or group and adds its horizontal bounds to navigation when it intersects walking height. Supply conservative metre-scale boxes for blocking props, without covering doorways. The HouseSpec wall and fixed-fixture collisions still apply. Any valid tagged collider set supersedes the historical sofa and bed collision estimates. |
| `irgeRole: "site"` or `irgeRole: "glass"` | Suppresses the corresponding viewer-generated fallback site or glazing if the model includes it. |

Bundled glTF geometry and images can use the stock Three.js loader. An upgrade requiring external texture URLs, Draco, meshopt, or BasisU is outside the current offline viewer build. Coordinate a version or loader change before producing such a release artifact. Do not change the canonical plan, architectural boxes or openings to fit furniture. Use a separate graphics branch and re-register byte digests after exporting. The backend currently prefers a verified historical example over a full-hash build for the same geometry. Use a staging asset root without the historical directory when testing a replacement under that hash, or coordinate priority with Backend & AI.

## Build and verify

Use Node 22.22.3 or later with SQLite support, and a recent Chrome or Edge with WebGL2. `npm ci` installs the locked Three.js, esbuild, and Playwright test library. Set `IRGE_CHROME` to the installed Chrome or Chromium executable for the tests. Browsing the offline HTML needs no Node, Blender, or network.

```sh
node package-viewer.cjs hosted - build/viewer/irge.html
node package-viewer.cjs html "/path/to/IRGE - 3D лаборатория.html" build/viewer/irge-118.html
node package-viewer.cjs factory examples/house-a4f0bbd48f16 build/viewer/irge-96.html
node package-viewer.cjs factory examples/house-f37d6196a4b6 build/viewer/irge-160.html
node test-viewer.cjs
node browser-qa.cjs "/path/to/IRGE - 3D лаборатория.html" evidence before
node browser-qa.cjs build/viewer/irge-118.html evidence after
node browser-integration.cjs ../IRGE ../IRGE-backend "/path/to/IRGE - 3D лаборатория.html"
```

The browser integration test serves the real frontend checkout and real backend API through a local staging server and uses a fresh SQLite database for each run. It stages the packaged viewer without writing into the frontend or backend checkouts. Use `IRGE_API_EXAMPLES` to point to `docs/backend-api-examples` in the documentation checkout for comparisons to the published reference responses. For the full fresh-build test, put Blender 4.3 on `PATH`, set `IRGE_FACTORY_ROOT` to the unpacked original archive, and add `--blender` to the browser integration command. The test runs the original worker and backend registration in an isolated copy of the asset store.

## December 3, 2026 verification

Chrome 158 ran the viewer with WebGL2 and SwiftShader on the local Windows machine. The backend was `87304cc`. All three versioned bundles were loaded through the real resolve and asset endpoints. Automated tests checked their canonical hashes, wall geometry, reachable room cameras, obstacle-free guide routes, and asset digests. The browser verified the following for each house.

| Area | Room buttons exercised | First drawn frame from viewer startup |
| --- | ---: | ---: |
| 96 m² | 8 | 1,472 ms |
| 118 m² | 9 | 369 ms |
| 160 m² | 10 | 433 ms |

Each browser session verified real WASD movement into the entrance, collision against the facade, exterior orbit, roof removal and restoration, and orthographic plan mode. A corrupted roof digest made the host fall back before a model was drawn. The existing frontend branch accepted the replacement reference viewer and switched from the cutaway to walking and 2D. Switching to a different plan discarded the reference viewer. The locally staged pitch completed its three stops and opened the selected 2D plan without a viewer request.

The original and updated 118 m² files were also exercised with HTTP blocked. Browser readiness measured from navigation was 1,558 ms original and 2,073 ms updated at 1280 px, then 809 ms original and 645 ms updated at 390 px. These are individual observations, with the first desktop load including browser warm-up. The updated offline viewer passed four-direction WASD, drag-look, the guided entry-to-living-room route, facade and sofa collision, recovery from an induced WebGL context loss, and mobile touch movement. The 96 and 160 m² offline files opened the exact geometry and living room with zero HTTP requests.

[Browser screenshots](evidence/index.html) show the archived lighting and furniture, including the lower-detail factory bakes in the API-backed cases. The 118 m² before/after pairs compare viewer framing using the same underlying asset bytes. The upgraded graphics bundle and production API deployment are pending. When the graphics bundle is ready, repeat the validation against its registered digests and inspect the furnished views before using it at the pitch.

## Frozen handoff rerun on December 3, 2026

The complete `--blender` integration passed on Windows with Node.js 22.22.3, Chrome 158, Blender 4.3.2, and the frozen backend. The original factory archive matched the SHA-256 in the handoff. The current frontend checkout submitted each brief through the customer form. Each existing 96, 118, and 160 m² selection matched its complete published resolve response. The browser downloaded all three verified assets per house, exercised the cutaway and living-room navigation, and retained the selected geometry in the 2D view. The separate viewer pass also checked orbit, exterior collision, the walk through the entrance, and every room button.

The narrow 10 × 11 m request selected a new 96 m² house with hash `b711fc7ed6793848af6aa39a2238871b6f7a56064176a1801f4865f9d173d152`. The results stayed in technical 3D while the backend returned `generation_required`. Blender took 12,965 ms at the smoke-test settings of a 320-pixel atlas and two samples. After registration, retrying the same offer loaded the verified model, roof, and illumination. The browser displayed [the cutaway](evidence/fresh-96-website-cutaway.jpg) and accepted WASD movement through the entrance. The generated fixture documents the response shape. Live requests may generate different valid geometry, so the test follows the selected hash through rendering and resolution.

An altered roof digest prevented the viewer from presenting a frame. The 96 and 160 m² offline packs loaded with zero HTTP requests. The staged pitch reached all three stops and displayed the 2D plan with zero viewer requests. These checks ran on loopback with the current viewer build supplied by the 3D Engine checkout.

## Photoreal PBR bundle (branch `codex/irge-photorealism`)

`export_pbr.py` is a second exporter for the same `irge.house-spec/1` input and the same three `irge.house-assets/1` files. The legacy `export.py`, the reference bundles in `examples/` and their approved digests are unchanged and remain the fallback. The geometry hash does not change: every wall, opening, floor and roof box is exported from the HouseSpec exactly as before, and furniture is added around it.

What differs inside the files:

* Materials are glTF metallic-roughness sets on `TEXCOORD_0`, tiled at real-world size (CC0 scans, see [ASSET-SOURCES.md](ASSET-SOURCES.md)). Images are `EXT_texture_webp`, which the stock `GLTFLoader` decodes.
* `illumination.png` holds baked light only: Cycles diffuse direct + indirect without the colour pass, on `TEXCOORD_1`, sRGB-encoded with a linear scale. Materials and light no longer share one atlas, so surface detail does not depend on atlas resolution and nothing is lit twice.
* `furnish.py` places furniture from room types, doors, windows and fixtures, so the same rules dress 96, 118 and 160 m². CC0 models are only rotated and translated, never scaled. A piece is skipped if it would enter a door zone, a navigation spawn pose, a fixture or another piece. Beds try the west wall first, then mid-wall and corner spots on every wall, so plans whose spawn pose is the room centre still get one; the build log prints each bed spot and any bedroom left without a bed or wardrobe (`[furnish] room …`). Curtains are hung after the furniture, and a panel that would pass through a piece is left out (also logged). Standing furniture is exported as `irgeCollider` boxes, and `node check-nav.cjs <bundle>...` replays the viewer's navigation with them: no spawn pose displaced, every street-to-room and room-to-room path clear.

Backward-compatible glTF node extras added to the table above (the viewer only switches paths when they are present):

| Blender custom property exported to a glTF node | Viewer behavior |
| --- | --- |
| `irgeSurface: "lightmap"` and `irgeLightmapScale: <number>` | Keeps the node's PBR materials and applies `illumination.png` as `lightMap` on UV channel 1 with intensity `scale·π`. The ambient (diffuse) part of the environment is removed from these materials so baked light is not counted twice; the environment still supplies reflections. Requires `TEXCOORD_1`, otherwise the viewer fails closed. Switches tone mapping to AgX with interior/exterior exposure adaptation. |
| `irgeRole: "sky"` and `irgeSkyScale: <number>` | A hidden triangle that carries the CC0 sky as an LDR equirectangular image inside `baked.glb` (the API serves only three files). Used as background and environment. |
| untagged meshes in a lightmapped bundle | Small or dense props (plants, decor, curtains, mirrors). They are lit by per-room reflection probes that the viewer captures once at load from the baked rooms, so they match the bake without a lightmap. |

`export_pbr.py` requires Blender 4.3.x (built and tested with 4.3.2, the version the legacy factory was verified with). Blender 5.x removed `Scene.node_tree`, which the denoising compositor pass uses, so the script stops with a traceback there. Always run with `--python-exit-code 1`, otherwise Blender still exits 0.

Factory: `IRGE_FACTORY_ENGINE=pbr` runs `export_pbr.py` (default atlas 2048, 1024 samples; `IRGE_FACTORY_ATLAS`, `IRGE_FACTORY_SAMPLES`, `IRGE_FACTORY_TIMEOUT_MIN`, `IRGE_BLENDER` override). Without it the factory runs the legacy exporter exactly as before. `node fetch-assets.cjs` downloads the CC0 sources with MD5 checks first. `node stage-assets.cjs ../IRGE-backend <asset root> <bundle>...` stages built bundles as `house-<full hash>` directories with manifests written by the backend's own `createManifest`. The backend prefers approved historical directories, so serve a staging root that contains only the full-hash directories when testing replacements for the reference hashes.

```sh
node fetch-assets.cjs
IRGE_SPEC=examples/house-1441ca686a85/house-spec.json IRGE_OUT=build/pbr-118 blender -b --factory-startup --python-exit-code 1 -P export_pbr.py
cp examples/house-1441ca686a85/house-spec.json build/pbr-118/
node check-nav.cjs build/pbr-118
node package-viewer.cjs factory build/pbr-118 build/photoreal/irge-118-photoreal.html
node photo-qa.cjs build/photoreal/irge-118-photoreal.html build/photoreal/after after
IRGE_QA_GPU=1 node browser-qa.cjs build/photoreal/irge-118-photoreal.html build/photoreal/qa-after after
node stage-assets.cjs ../IRGE-backend build/staging-assets build/pbr-96 build/pbr-118 build/pbr-160
IRGE_ASSET_ROOT=build/staging-assets IRGE_QA_GPU=1 node browser-integration.cjs ../IRGE ../IRGE-backend
IRGE_FACTORY_ENGINE=pbr IRGE_QA_GPU=1 node browser-integration.cjs ../IRGE ../IRGE-backend --blender
node record-tour.cjs build/photoreal/irge-118-photoreal.html build/photoreal/recording
```

`IRGE_QA_GPU=1` runs the same browser checks on the hardware GPU. SwiftShader cannot render the PBR scene fast enough to finish the timed guided walk; the legacy bundle with the new viewer still passes on SwiftShader.

## Art-direction pass (branch `codex/irge-photoreal-art`)

Same contract, same three files, same geometry hashes as the photoreal bundle above; only what is inside `baked.glb` and `illumination.png` changes. The viewer is not touched, so bundles from this branch render the same in this repository's `viewer.js` and in the frozen frontend release `22b9c9d` (`../IRGE-pbr-integration/viewer`), which uses the same `irgeLightmapScale·π` light map and the same fixed exposures (inside 1.75, outside 0.92). The eac9236 bundles and the approved reference bundles stay the fallback.

* **Lighting is set in the bake.** The HDRI's own sun (peak ~1e5) is capped at 20 for lighting (`IRGE_SKY_CAP`), so the dome lights and the sun lamp is the only sun: one set of shadows, and the bake responds linearly to its knobs. Defaults: sky dome 3.2 (`IRGE_SKY`), warm tint `FFE2C4` (`IRGE_SKY_TINT`), sun 12 at 250°/34° with a 6° disc (`IRGE_SUN`, `IRGE_SUN_AZIMUTH`, `IRGE_SUN_ELEVATION`, `IRGE_SUN_ANGLE`), hall/bath downlights 20 W (`IRGE_DOWNLIGHT`; stronger ones spill flat light into every room). Because the viewers have a fixed exposure, the bundle carries its own: `IRGE_BAKE_EXPOSURE` (stops, default 0.85) multiplies the stored `irgeLightmapScale`. The visible sky and its reflections keep their own strength (`IRGE_SKY_DISPLAY`, default 1.0). `build-report.json` records every value under `lighting`.
* **Authored furniture** (`library.py`): rounded pieces are projected boxes with authored, metric lightmap UVs; resting pieces never interpenetrate (a texel inside another solid bakes black and bleeds as a seam line). Lightmap islands are packed axis-aligned with an EXTEND bake margin. `asset-registry.json` lists every authored and downloaded piece with size, placement rule, collider, texture budget, source and licence.
* **Exterior**: entrance canopy with a downlight, two wall lanterns, gutters and downpipes, a cast-concrete entrance step.
* **Texture profiles**: `IRGE_TEXTURE_PROFILE=full` (default; material maps 1024, floor and lawn 2048) or `light` (512, floor and lawn 1024, model maps halved, WebP quality 80). Downscaled maps are copied into generated images, because Blender reloads a file image from disk on a colour-space change and the downscale was silently lost before.
* **Small atlases**: when thousands of fixed 4 px island gaps do not fit (factory smoke builds at atlas 320–512), the layout is repacked from the original unwrap with half the gap, until it fits the unit square without collapsing (Blender's packer that gives up scales every island to a point, which passes a bounds check but bakes nothing). The build stops if a lightmap UV lies outside the atlas, if the layout collapsed, or if the lightmap bakes black.

```sh
IRGE_SPEC=examples/house-1441ca686a85/house-spec.json IRGE_OUT=build/art-final/pbr-118 IRGE_BAKE_SAMPLES=1024 blender -b --factory-startup --python-exit-code 1 -P export_pbr.py
IRGE_TEXTURE_PROFILE=light IRGE_SPEC=examples/house-1441ca686a85/house-spec.json IRGE_OUT=build/art-final/pbr-118-light IRGE_BAKE_SAMPLES=1024 blender -b --factory-startup --python-exit-code 1 -P export_pbr.py
node ../IRGE-pbr-integration/viewer/source/package-viewer.cjs factory build/art-final/pbr-118 build/frozen-check/irge-118-frozen.html
```

The last line packages a bundle with the frozen release's own viewer, to check it there without touching that checkout.

Results, comparison sheets, test runs and known limits of this pass: [evidence/art/REPORT.md](evidence/art/REPORT.md).
