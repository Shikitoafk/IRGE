# IRGE 3D viewer integration

The viewer workstream is on `codex/irge-3d-viewer` in this isolated checkout. It targets frozen backend commit `87304ccfe31e599b21ed7fe450e45cae627de535` and the published [`irge.house-spec/1` JSON Schema](https://github.com/Shikitoafk/IRGE/blob/87304ccfe31e599b21ed7fe450e45cae627de535/house-spec.schema.json). The [handoff guide](https://github.com/Shikitoafk/IRGE/blob/427ca5d9c253f2997b2aebca4d7c5c28d6daa4f1/docs/backend-integration-handoff.md) and [captured API examples](https://github.com/Shikitoafk/IRGE/tree/427ca5d9c253f2997b2aebca4d7c5c28d6daa4f1/docs/backend-api-examples) document the same backend. Use the local Node service for match, resolve, and asset requests while Vercel API routes are unavailable.

## Frozen viewer and fallback

The tested runtime is pinned to [viewer commit `b49c5cd`](https://github.com/Shikitoafk/IRGE/commit/b49c5cdc6db5d599b25b5b12c2a1142f2c3d5a8a). The branch continues to carry integration documentation and tests. Rebuild the stable fallback from that commit and retain the tested fallback asset root and offline package while evaluating graphics candidates.

| Component | Source |
| --- | --- |
| Website adapter and iframe | [`viewer-host.js`](viewer-host.js), [`template.html`](template.html), [`viewer.js`](viewer.js) |
| Geometry and asset guard | [`contract.cjs`](contract.cjs), [`engine/`](engine/) |
| Walking, room and door logic | [`navigation.cjs`](navigation.cjs), [`route.cjs`](route.cjs) |
| Hosted and offline packaging | [`package-viewer.cjs`](package-viewer.cjs), [`package.json`](package.json), [`package-lock.json`](package-lock.json), [`three-LICENSE.txt`](three-LICENSE.txt) |
| Test data and browser checks | [`examples/`](examples/), [`test-viewer.cjs`](test-viewer.cjs), [`browser-integration.cjs`](browser-integration.cjs), [`test-asset-compatibility.cjs`](test-asset-compatibility.cjs) |

If a graphics candidate fails review, continue serving the verified fallback asset root and the frozen viewer packages. The website also retains its technical plan and 3D for a result whose detailed assets are unavailable. Treat the original `/?demo=118&pitch=1` deployment and its offline pitch as separate release paths.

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

Bundled glTF geometry and images can use the stock Three.js loader. Embed textures in GLB buffer views or data URIs. Use sRGB for color and emissive textures and linear data for normal and metallic-roughness textures. The frozen hosted loader accepts each of its three served files up to 64 MiB. External textures and required Draco, meshopt or BasisU decoders require a coordinated loader change. The offline `factory` pack can embed an optional `sky.jpg`. The current shared API serves model, roof and illumination only, so verify lighting in the hosted viewer as well as the offline file.

Keep the original metric shell, openings and HouseSpec canonical hash. The backend verifies each model, roof and atlas by byte length and SHA-256. New bytes require a freshly registered `house-assets.json`, even when the plan hash is unchanged. For an upgraded site or glazing, place the corresponding `irgeRole` on a node in `baked.glb`. For blocking furniture, export the full set of tagged bounds when replacing legacy estimates and exercise the door routes in the browser. Keep roof and ceiling out of the main GLB so the cutaway hides both. Use a separate graphics branch and preserve the fallback asset root. The backend gives a verified historical example priority over a full-hash build for the same geometry. Test a replacement in a separate staging asset root that omits the old short-hash directory.

Before promotion, compare the candidate shell and doorway positions with the reference plan, register the exact asset bytes, and open the same offer in the hosted viewer. Walk through the entrance and interior doorways, approach walls and furnishings, open the living room, kitchen, bedroom and bathroom, then switch between exterior, cutaway and plan. Run the offline package with HTTP blocked. Recheck the frozen fallback after any integration change. The viewer binds a bundle to the selected HouseSpec and verifies its payload digests. It does not derive the wall geometry from the render mesh, so visual and dimension checks on the candidate export remain part of acceptance.

## Build and verify

Use Node 22.22.3 or later with SQLite support, and a recent Chrome or Edge with WebGL2. The following commands use the shared repository's three branches in sibling directories. `npm ci` installs the locked Three.js, esbuild, and Playwright test library. Set `IRGE_CHROME` to the installed Chrome or Chromium executable for the tests. Browsing the offline HTML needs no Node, Blender, or network.

```sh
git clone --single-branch --branch codex/irge-3d-viewer https://github.com/Shikitoafk/IRGE.git irge-3d-viewer
git clone --single-branch --branch codex/irge-frontend-3d https://github.com/Shikitoafk/IRGE.git irge-frontend
git clone --single-branch --branch codex/irge-backend-ai-integration https://github.com/Shikitoafk/IRGE.git irge-backend
git -C irge-frontend checkout --detach 45199bda35dab102e285a8dd400c4592fab248fb
git -C irge-backend checkout --detach 87304ccfe31e599b21ed7fe450e45cae627de535
cd irge-3d-viewer
npm ci
```

The archived reference bundles in `examples/` provide all inputs for hosted testing and the standard offline factory packs. The public Frontend checkout provides the higher-detail offline 118 m² input. The packaging command extracts its existing asset data and embeds the pinned viewer.

```sh
node package-viewer.cjs hosted - build/viewer/irge.html
node package-viewer.cjs html ../irge-frontend/viewer/irge-118.html build/viewer/irge-118.html
node package-viewer.cjs factory examples/house-a4f0bbd48f16 build/viewer/irge-96.html
node package-viewer.cjs factory examples/house-f37d6196a4b6 build/viewer/irge-160.html
node test-viewer.cjs
node browser-qa.cjs build/viewer/irge-118.html build/fallback-qa after
node browser-integration.cjs ../irge-frontend ../irge-backend ../irge-frontend/viewer/irge-118.html
node test-asset-compatibility.cjs ../irge-backend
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

## PBR compatibility probe

`test-asset-compatibility.cjs` builds a disposable mixed-material bundle from the exact 118 m² reference. It retains the shell and its accessors, adds a native glTF material with an embedded texture, and adds a hidden collider. It checks that the frozen backend accepts the staged bundle under the same plan hash and verifies the new model digest. It also checks that an external texture URL is rejected.

The probe passed in Chrome 158 with WebGL2. It measured the rendered native texture, verified that the collider was invisible and stopped WASD movement, then crossed the unchanged entrance, selected a room, changed roof visibility, and opened the plan. The offline run made zero HTTP requests. This is a format and interaction test. Promotion of the actual graphics bundle still requires the candidate acceptance checks above.
