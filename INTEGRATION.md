# IRGE 3D viewer integration

The viewer workstream is on `codex/irge-3d-viewer` in this isolated checkout. The governing backend references are [the integration guide](../IRGE-backend/docs/backend-house-pipeline.md) and [the JSON Schema](../IRGE-backend/house-spec.schema.json) at `87304cc`. The viewer uses these versions and requires no change to either contract.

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

The site and this viewer remain separate workstreams. The static 118 m² integration can use the new `irge-118.html` directly at its existing path. Its parent mode and status messages are compatible. The dynamic adapter is a separate file and requires the frontend owner to wire the selection lifecycle and serve the two viewer files alongside the API. The stable pitch is independent of both paths.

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

The browser integration test serves the real frontend checkout and real backend API through a disposable staging server. It overlays the packaged viewer in memory. It writes only to this checkout and does not publish a deployment. No Blender runs are needed for these tests.

## December 3, 2026 verification

Chrome 158 ran the viewer with WebGL2 and SwiftShader on the local Windows machine. The backend was `87304cc`. All three versioned bundles were loaded through the real resolve and asset endpoints. Automated tests checked their canonical hashes, wall geometry, reachable room cameras, obstacle-free guide routes, and asset digests. The browser verified the following for each house.

| Area | Room buttons exercised | First drawn frame from viewer startup |
| --- | ---: | ---: |
| 96 m² | 8 | 1,472 ms |
| 118 m² | 9 | 369 ms |
| 160 m² | 10 | 433 ms |

Each browser session verified real WASD movement into the entrance, collision against the facade, exterior orbit, roof removal and restoration, and orthographic plan mode. A corrupted roof digest made the host fall back before a model was drawn. The existing frontend branch accepted the replacement reference viewer and switched from the cutaway to walking and 2D. Switching to a different plan discarded the reference viewer. The locally staged pitch completed its three stops and opened the selected 2D plan without a viewer request.

The original and updated 118 m² files were also exercised with HTTP blocked. Browser readiness measured from navigation was 1,558 ms original and 2,073 ms updated at 1280 px, then 809 ms original and 645 ms updated at 390 px. These are individual observations, with the first desktop load including browser warm-up. The updated offline viewer passed four-direction WASD, drag-look, the guided entry-to-living-room route, facade and sofa collision, recovery from an induced WebGL context loss, and mobile touch movement. The 96 and 160 m² offline files opened the exact geometry and living room with zero HTTP requests.

[Browser screenshots](evidence/index.html) show the archived lighting and furniture, including the lower-detail factory bakes in the API-backed cases. The 118 m² before/after pairs compare viewer framing using the same underlying asset bytes. The upgraded graphics bundle and the frontend-owned production API hookup are pending. When the graphics bundle is ready, repeat the validation against its registered digests and inspect the furnished views before using it at the pitch.
