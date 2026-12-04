# IRGE Graphics release candidate

The candidate starts from Mobile RC [0ead322](https://github.com/Shikitoafk/IRGE/commit/0ead3223f91d16afedf41d8427e75d07ca1c44e0) and serves the three full-quality Graphics Lab bundles from [0ee3320](https://github.com/Shikitoafk/IRGE/blob/0ee33201d5667661af6515dd0fd5bcc26ec051b9/evidence/art/REPORT.md). The premium loader, viewer runtime, mobile texture upload policy, frozen Backend [87304cc](https://github.com/Shikitoafk/IRGE/commit/87304ccfe31e599b21ed7fe450e45cae627de535), and HouseSpec/API contracts are inherited from Mobile RC. The release keeps the same-plan reference as the explicit lightweight option and as recovery after a previously ready PBR scene fails permanently.

## Backend delivery

Verify the ZIP against its SHA-256 sidecar and extract it into a new directory. From there, run with Node.js 22.22.3 or the packager's Node 24 Docker image.

    node server.cjs
    node smoke.cjs http://127.0.0.1:18789

Expect health to report three PBR and three reference bundles and generation offline. For an approved staging deployment, keep site, API and viewer on one HTTPS origin. Preserve Vary on the asset paths, forward X-IRGE-Assets and keep digest-specific ETags. Bind IRGE_DATA_DIR to the existing durable SQLite volume. The ZIP ships without an offers database. Only the procedural planning mode is enabled. The exact Pilot 4 viewer is available independently at /research/irge-pilot-4.html. Mobile RC 0ead322 remains the immediate deployment rollback. The competition tag irge-competition-pbr-22b9c9d remains the separate frozen fallback.

## Reproducing the package

Use a clean graphics candidate checkout and the unchanged reference examples. Obtain the private Graphics Lab package named irge-photoreal-art-0ee3320. Its bundled report matches the pinned Git report after line-ending normalization. Verify its complete SHA256SUMS, then use only the bundles/ root. The light profile and the private Graphics Lab recording are excluded from the release.

    npm ci --prefix viewer/source
    node integration/check-assets.cjs <backend-87304cc> <art-package>/bundles <reference-examples> integration/graphics-manifests.json
    node integration/build.cjs <backend-87304cc> <art-package>/bundles <reference-examples>
    node <hosted-packager-21a60b4>/hosted/package-rc.cjs dist/IRGE-PBR-Demo <backend-87304cc> dist/IRGE-Graphics-Final
    node integration/package-competition.cjs <frozen-pitch-html> <pilot3-factory-1> dist/IRGE-Graphics-Offline <pilot4-demo>

Copy dist/IRGE-Graphics-Offline/research/IRGE-163.63.html to dist/IRGE-Graphics-Final/release/site/research/irge-pilot-4.html. The offline packer verifies the Pilot 3 and Pilot 4 HouseSpecs and every embedded asset digest while rebuilding their viewers. Add the release guide and provenance (source commit, Mobile RC, Graphics Lab, frozen Backend, hosted packager and optional learned revision) to the hosted directory before zipping its contents. Open index.html inside the extracted offline package in current Chrome or Edge with hardware acceleration.

## Verification

Run these against a loopback server started from the packaged release and a fresh SQLite directory.

    node integration/verify-deployment.cjs http://127.0.0.1:18789 integration/graphics-manifests.json <backend-87304cc>/house-asset-references.json
    node integration/verify.cjs http://127.0.0.1:18789
    node integration/verify-mobile.cjs http://127.0.0.1:18789 4
    node integration/verify-recovery.cjs http://127.0.0.1:18789
    node integration/verify-competition.cjs http://127.0.0.1:18789 dist/IRGE-Graphics-Offline --offline-only
    node integration/check-rooms.cjs <96-bundle-directory> <118-bundle-directory> <160-bundle-directory>
    node integration/compare-art.cjs <0ead322-offline-houses> dist/offline dist/art-comparison

The comparison takes screenshots after choosing the same viewer modes and room viewpoints. It asserts equality of camera coordinates, yaw, pitch, exposure, room, mode, and roof state before writing the gallery. The comparison is a single run per house and layout with a fresh isolated Chromium context. JavaScript heap is from Chromium, and texture and reflection memory are dimensional estimates from the viewer. The figures are not a measurement of total GPU or phone process memory.

For learned compatibility, use a disposable copy of the packaged [81f0c6a](https://github.com/Shikitoafk/IRGE/tree/81f0c6af46b6c53f0e198ca2eb7501a0a4364ca8/integration/learned) rehearsal. Replace only release/assets/pbr and release/graphics-manifests.json with this release's verified inputs. Check the shared viewer HTML digest against this deployment and run the learned verify.cjs against the disposable copy with fresh, isolated SQLite. This validates the opt-in with the new catalogue assets, while the deployment ZIP keeps its procedural default. The learned 163.63 m² scene uses its original native materials.

## Results · 2026-12-04

All 448 Graphics Lab package entries matched the SHA-256 list. All three manifests use the unchanged per-plan HouseSpec SHA-256 and geometry hash. The three new asset SHA-256 values and lengths for each house match the shipped bytes. Each shell and roof embeds WebP material textures, a separate 2048 × 2048 illumination atlas and lightmap UVs. No compression experiment was needed.

The complete customer journey passed in Chromium 158 with Intel UHD/D3D11 on Windows. All three plans passed on desktop and touch emulation, including exact variant resolution, entrance, wall and planter collisions, room navigation, flight, orbit, dollhouse and 2D. The 118 m² path also exercised fullscreen, land, budget, engineer export, saving and reopening versions, corrupt initial PBR, manual reference and retry. The furniture test independently blocked 11, 19 and 23 approaches for the 96, 118 and 160 m² houses in the actual navigation module. It also traversed 245 clear room/entrance routes through all 27 viewpoints. All 19 existing application Node scripts passed.

Nine staged resolution rounds alternated PBR, reference and PBR again, including digest-specific conditional requests. WebGL recovery preserved the 118 m² cutaway (948 ms measured), and permanent loss used the exact reference. Offline retry also recovered with zero HTTP requests. All six PBR/reference offline houses passed room and roof checks. The portable menu additionally ran the frozen pitch and the published learned geometry offline. The separate learned integration passed the real written brief, verified all three learned asset digests against the converted factory export, guided walking, cutaway, mobile cancellation, touch room selection and saved offer replay after restart. The opt-in keeps the learned exact hash 169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8.

| House | PBR transfer | Hosted first frame desktop / touch | Estimated textures desktop old → new | Estimated textures touch old → new |
| --- | ---: | ---: | ---: | ---: |
| 96 m² | 31,040,950 bytes | 3.52 / 1.81 s | 468 → 513 MiB | 228 → 256 MiB |
| 118 m² | 37,131,676 bytes | 2.39 / 1.92 s | 512 → 557 MiB | 258 → 286 MiB |
| 160 m² | 35,906,793 bytes | 1.87 / 1.71 s | 492 → 537 MiB | 245 → 273 MiB |

At 4 Mbit/s and 150 ms asset latency, the touch-emulated 118 m² house became interactive in 78.0 seconds from opening the explorer. The loader used 37,131,676 verified bytes across three PBR requests, followed by materials, lighting and final progress. No reference assets were requested during normal loading. Touch and pointer cancellation checks passed. The same-camera comparison captured 24 pairs across desktop and touch. It shows the new entry canopy and trim, warmer interiors and smoother sofa materials. The art still has restrained window highlights and an exterior that reads as architectural visualization.

Physical iPhone and Android acceptance is pending. The larger textures and the constrained-network wait are the main staging risks. The release keeps full-quality PBR as default and uses the inherited mobile upload profile.
