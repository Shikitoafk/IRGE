# IRGE competition fallback and PBR readiness

The competition fallback is pinned by the Git tag [irge-competition-pbr-22b9c9d](https://github.com/Shikitoafk/IRGE/tree/irge-competition-pbr-22b9c9d) at commit 22b9c9d167d9b82944893624c4a9ced8c8af3c00. Rebuild its portable demo and independent offline houses from that revision using INTEGRATION_PBR.md. Preserve the original local downloads and verify them against the following SHA-256 values before a rehearsal or handoff.

| Frozen download | SHA-256 |
| --- | --- |
| IRGE-Integrated-Demo.zip | a4813b9a39f658cd792fa23ed959ee68e260655ef09b344c93e0ba0e14e5a592 |
| IRGE-Offline-Houses.zip | ea5fc0b3579526f8e0756d54a4b35699c97cfbe0c8a695be5d04f26bda811e81 |

See the [readiness results](READINESS-RESULTS.md) for the measured memory, recovery and regression outcomes.

The readiness worktree rebuilds the same eac9236 graphics and 87304cc backend into its own dist directory. It retains antialiasing, the full light atlas and sky, and the existing camera, collisions and modes. The coarse-pointer profile uploads material maps with a maximum 768 px dimension when bitmap resizing is supported. If the browser rejects resizing, it uses the decoded texture. Hosted viewers recover in place when WebGL returns, then use the verified reference for the same plan when restoration times out. Standalone viewers offer a local reload after persistent loss.

## Candidate intake for Graphics Lab

The art-direction source at bc7911238580f5efca4ab097997d73e2db9bcaa8 is a local work in progress. The commit changes authoring scripts and keeps the prior release manifest. It has no new published three-house manifest. The current integration continues to use eac9236.

Provide an immutable source revision and three full-hash asset directories with a separately published manifest list in the existing [{area, manifest}] format. Keep the exact geometry hash and complete irge.house-spec/1 for each area. The file roles are baked.glb for the shell and furnishing, roof.glb for the separate roof/ceiling, and illumination.png for baked lighting. Export standalone glTF 2.0 with embedded textures and preserve metre units, the [x,z,-y] glTF axis mapping, TEXCOORD_1 for atlas UVs, the lightmap and sky tags, and the current collision metadata. Keep the 64 MiB limit per file. Optional extensions need a browser smoke test. The current offline build has no Draco, Meshopt or Basis/KTX2 decoder.

Use the pinned Backend & AI checkout to check the published manifests, exact HouseSpecs, file hashes and basic GLB structure without building or enabling the candidate.

~~~sh
node integration/check-assets.cjs /path/to/frozen-backend /path/to/candidate-assets /path/to/reference-examples /path/to/published-manifests.json
~~~

After preflight, validate room camera clearance and walking routes against the new colliders. The new exterior fence geometry in bc79112 is authored as site geometry. Confirm the walkable region and any visible fence sections inside it on each plan, including the open gate and entrance. Verify furniture clearance, roof visibility, texture budget, illumination seams, and outdoor/indoor screenshots with the actual browser. Review Android and iOS evidence before promoting future bundles. An art candidate needs its own pinned preview and acceptance results before it can replace the current PBR files.

## Deployment rehearsal

Use one HTTPS origin for the site, viewer iframe and API on deployed staging. Loopback HTTP is sufficient for local rehearsal. The stage server binds only to loopback. Forward the original request path and X-IRGE-Assets through the HTTPS proxy, preserve content types, and preserve Vary: X-IRGE-Assets and Cache-Control: no-store on resolve and asset responses. The PBR and reference variants intentionally share geometry-bound URLs. Do not configure an intermediary to cache these routes by URL alone. Test checksums over the decoded HTTP body as delivered to the viewer. The browser needs SubtleCrypto, WebGL2, iframe scripts and a same-origin parent/child handshake. Stage must serve the interactive routes as well as the pitch path.

~~~sh
npm ci --prefix viewer/source
node viewer/source/package-viewer.cjs hosted - viewer/irge.html
node integration/build.cjs /path/to/frozen-backend /path/to/eac9236-assets /path/to/reference-examples
node dist/IRGE-PBR-Demo/serve.cjs 18796
~~~

Use the staging origin as the first argument to verify-deployment.cjs. The browser checks require Chrome or Edge. IRGE_CHROME can point to its executable.

~~~sh
node integration/verify-deployment.cjs http://127.0.0.1:18796 integration/graphics-manifests.json dist/IRGE-PBR-Demo/backend/house-asset-references.json
node integration/verify.cjs http://127.0.0.1:18796
node integration/verify-recovery.cjs http://127.0.0.1:18796
~~~

The 15-second asset-transfer timeout remains in place. The frozen 118 m² shell is 29.1 MB, which alone needs about 16 Mb/s to arrive in that window before accounting for latency and concurrent requests. Rehearse the exact competition network and keep the portable local server and offline files available during the event.

## Physical-device acceptance

Use the HTTPS staging address on Android Chrome and iPhone Safari. An attached Android device with USB debugging can rehearse a local server by running adb reverse tcp:18796 tcp:18796 and opening http://127.0.0.1:18796 in Chrome on the device. Record model, OS, browser/version, connection, first visible frame, and sustained movement after five minutes. Test cold and repeat loads for all three areas, pinch/orbit and drag/walk, room selection, flight, roof removal, portrait/landscape rotation, and browser background/foreground. Switch the 118 m² quality manually and repeat under memory pressure. Record a recovery, fallback or tab reload with the selected plan identity. On iOS, verify the browser-based stage independently from desktop file opening, since the launch path differs.

No Android was listed by adb devices -l and no iPhone or iPad was available in this session. The touch browser tests ran on the Windows workstation. Hosted production and physical phones still require their own acceptance results.
