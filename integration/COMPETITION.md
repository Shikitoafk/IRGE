# IRGE competition readiness

The candidate starts from the verified unified release e236ee904d1cdc47c5faef28457b29cae4ab8735 and includes the published Frontend visual pass e5506bfdd0dfc93021d6e4ddf94789d0fc761144. The competition tag remains irge-competition-pbr-22b9c9d at 22b9c9d. The packaged assets are the same approved Graphics Lab eac9236 GLBs and atlases.

## What changed and what the journey exposed

- Walking starts closer to the entrance. The camera searches for a free point facing the real doorway, with clear approach preferred. Routes use recorded interior door connections, then calculate a collision-free path using walls, fixtures and exported collider metadata. Room framing scores clear sight lines. The live entrance-to-living route accelerates, eases near the destination and turns smoothly into the room. Starting to walk or look still cancels it. Room selection uses a short dissolve to the chosen safe viewpoint. The guided walk moves through the actual doors.
- Quick taps now register a short step on touch controls. Desktop movement, free flight, orbit, roof state and existing parent/iframe messages stay compatible with Frontend. The 320 and 390 px regression verifies tap, portrait-to-landscape flight, exact fallback, plan zoom and reset, comparison and Architect. A physical phone rehearsal is still open.
- Opening the façade previously created all eight to ten room reflection maps. The viewer now makes a reflection map immediately before drawing a newly visited room, using the same capture size, sky and lighting. It caches that room's map for later visits. The base texture resolution and antialiasing are preserved. After a restored WebGL context the active room is rebuilt on demand. Standalone loading clears each embedded Base64 string after decoding. Total memory still depends on scene size and how many rooms were visited.
- The tested customer journey covers matching, precise 2D/3D identity, variants, the local land PNG, budget and materials, engineer ZIP, saved versions, stale ID reselection, and loss or corruption of 3D. The archived analytics only measure a single local Chromium run per pair. Local mobile emulation cannot establish physical-device memory, thermal limits, or Safari behavior.
- External staging and the presentation device remain unverified. New plan generation and published 3D generation are distinct. The current staged service leaves the Blender worker offline. The local land tool is a perspective overlay and saved projects remain browser-local.

## Verified results

December 3, 2026. Windows, Node 22.22.3, Chrome 158.0.8127.89, Intel UHD with ANGLE/D3D11. The integrated run served the hosted candidate payload using the existing Backend 87304cc and packager 21a60b4.

| Area | Desktop first frame before → after | Touch first frame before → after |
| --- | --- | --- |
| 96 m² | 3.29 → 2.94 s | 2.06 → 1.76 s |
| 118 m² | 2.79 → 1.59 s | 2.28 → 1.63 s |
| 160 m² | 2.76 → 1.57 s | 2.47 → 2.08 s |

The paired measurements use the standalone viewers, exact same PBR bytes, and separate page sessions. Exterior starts with zero room captures, down from eight to ten and about 4–5 MiB of estimated reflection render targets. First interior visit builds one map. Main material texture estimates are the same before and after. The check excludes process memory, image decode peaks and driver allocations.

- All 18 executable Node suites passed. The HTTP smoke verified 18 assets across both profiles, cache separation, the private catalogue, and the worker-offline behavior. The geometry check covered 27 viewpoints and 245 collision-checked routes.
- Desktop and touch Chromium each passed all three houses and covered the full customer journey with exact 118 and 160 m² saved versions. Six offline reference/PBR scenes passed. Edge verified cutaway recovery in 1.78 seconds, persistent loss to the exact reference, then technical view, then successful retry. The Chrome integrated run recovered the living-room context in 2.70 seconds. Restoration was requested after 300 ms in the test.
- The extracted offline ZIP passed its menu, stable 118 m² pitch, actual guided walkthrough, same-hash reference and research scene with zero HTTP requests. The narrow live workspace blocked third-party HTTP and passed at 320 and 390 px. See dist/evidence and the competition logs for the observed outputs.

## Custom geometry and research house

The 155.66 m² research example comes from f4d09560e49b85e3d77e8bcb572b3c30101f6ea2, with exact hash f27ff489ac55a05b3938f338a6958a1b8a0bbc1219ede24e31ac51b9ce67ee6c. The offline packager validates the published HouseSpec and extracts the published native-material shell, roof and illumination using pinned SHA-256s. It uses original renderer assets and the latest viewer. The same hosted iframe accepted the exact validated descriptors from a loopback test harness. The demo walked in through the entrance, opened all ten room viewpoints, and exercised orbit, cutaway, flight and plan mode online and offline. The native-material preview represents research. It has no PBR or exhaustive furniture collider proof.

The same browser test ran against the existing 122.02 and 162.02 m² Factory bundles without special-case hashes in the viewer. Geometry and descriptor checks stayed in force. Two other validated center-hall layouts, 82 and 120 m², passed navigation path checks for all rooms. The frozen Factory does not export a detailed bundle for those layouts. HouseSpec validity supplies exact technical geometry. Detailed viewing also requires a compatible, registered shell, roof and illumination. No research fixtures enter the live offer catalogue from this branch.

## Rehearse or reproduce

Use the three verified frozen artifact folders and reference examples from the unified release. Build and launch the hosted package with the commands in [Unified RC](UNIFIED_RC.md). The competition browser checks run on that local origin. The package uses a loopback SQLite database and runs with internet access removed. Node 22.22.3 or 24 is required for the full workspace. The offline ZIP needs only the browser.

~~~text
node integration/verify.cjs http://127.0.0.1:18809
node integration/verify-recovery.cjs http://127.0.0.1:18809
node integration/compare-startup.cjs <unified-offline-folder> dist/offline
node integration/package-competition.cjs <frozen-standalone-pitch.html> <pilot3-factory-1-folder> dist/IRGE-Offline-Competition
node integration/verify-custom-houses.cjs <frozen-backend> dist/pilot3-published <other-verified-bundle> ...
node integration/verify-competition.cjs http://127.0.0.1:18809 <extracted-offline-folder>
~~~

Archive the contents of dist/IRGE-Offline-Competition. During the show, extract the archive and open index.html. It has the frozen pitch and both profiles for each reference house. The independent 155.66 m² research example is labelled separately. Use the tested e236ee9 workspace package and its own tag fallback if needed.

## Graphics Lab intake

Apply [the existing intake check](READINESS.md) to the exact candidate files from Graphics Lab, with a separately published three-house manifest list. Then run the route checker and browser verification on an isolated preview. Compare site, entrance, every room, and cutaway images at the same viewpoints, with PBR, reference, desktop, touch and offline coverage. Confirm the new fence, doors and props have correct walkable gaps and collider tags. Keep the approved eac9236 manifest as the default until the candidate and its visual evidence pass. Graphics Lab owns asset creation, materials and lightmaps. Frontend owns the host layout and keeps the same iframe contract.
