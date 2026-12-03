# IRGE premium loading and mobile release candidate

The candidate starts from competition readiness 22ee747, which includes the unified RC e236ee9 and the visual refinement e5506bf. The premium loading interface is the Frontend work at f04a7cf. The competition fallback tag irge-competition-pbr-22b9c9d remains on 22b9c9d. Backend 87304cc and Graphics Lab eac9236 remain pinned.

The [physical iPhone 14 Pro staging report](https://github.com/Shikitoafk/IRGE/blob/5fc42f9/TEAM_STAGING.md) records slow detailed loading, awkward touch navigation, and Safari copy/paste callouts. That report describes the previous deployment. **Physical iPhone and Android acceptance of this candidate is pending.**

## Open the same house in the requested quality

Detailed PBR is the first choice on both desktop and phone. The architectural drawing covers the scene until the first actual rendered frame has passed validation. While waiting, the customer can close the viewer, switch to the plan, or explicitly choose the lighter model. A failed initial PBR attempt offers retry, the verified base profile, or a technical view. If an already-open PBR context cannot recover, the exact reference of that house is the automatic fallback.

The same-origin host checks the source window and geometry hash for both loading and ready events. The viewer still checks HouseSpec, three exact descriptors, lengths and SHA-256. Transfer progress is the sum of received GLB, roof and atlas bytes relative to their declared decoded sizes. Decode, lighting preparation and first-frame initialization report indeterminate phases. The SVG is a loading illustration. It does not depict live generation. Reduced-motion preferences disable decorative animation.

The viewer streams into pre-sized buffers with a 25-second no-byte timeout. A sustained slow transfer can exceed the former 15-second overall cutoff. A playback change or close cancels the previous iframe. Only one render profile is requested during ordinary opening. The existing host separates cache entries by variant and revalidates SHA-256 ETags. The approved assets still have embedded WebP textures. No PBR textures were recompressed or substituted for this release. GPU-compressed transports can be tested when Graphics Lab publishes compatible files and all three manifests.

The iframe prevents selection, native context menus and drag defaults in the 3D interaction area. Touch arrows show a held state. One finger can hold movement while another looks around, and cancellation clears motion. Keyboard movement, mouse look, desktop quality and the existing lazy reflections stay intact.

## Reproduce the Backend and offline handoff

Use the components pinned in [Unified RC](UNIFIED_RC.md), the three verified PBR/reference pairs, Node.js 24 or 22.22.3, and the published Pilot 4 files at [a16051a](https://github.com/Shikitoafk/IRGE/tree/a16051af78a0887ce94c573db7841c003e0e5294/research/pilot4/results/cpu-001/demo).

~~~text
npm ci --prefix viewer/source
node viewer/source/package-viewer.cjs hosted - viewer/irge.html
node integration/build.cjs <frozen-backend> <eac9236-assets> <reference-examples>
node <hosted-packager>/hosted/package-rc.cjs dist/IRGE-PBR-Demo <frozen-backend> dist/IRGE-Premium-Final
node integration/package-competition.cjs <frozen-pitch.html> <pilot3-factory-1> dist/IRGE-Mobile-Offline <pilot4-demo>
~~~

The final Backend ZIP contains the unchanged hosted runtime, both verified profiles, the premium workspace and the optional exact Pilot 4 walkthrough under /research/irge-pilot-4.html. To reproduce the lab route, copy dist/IRGE-Mobile-Offline/research/IRGE-163.63.html to dist/IRGE-Premium-Final/release/site/research/irge-pilot-4.html. No Pilot 4 offer is added by this packaging step. The research scene uses native Factory materials and is separate from the three detailed PBR houses. Verified house geometry is 169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8.

Extract the deployment ZIP into a new folder and run node server.cjs. The hosted service uses one HTTPS origin and a writable persistent IRGE_DATA_DIR. Run the bundled node smoke.cjs against the selected local or approved staging origin. Extract the offline fallback ZIP and open index.html. It includes the frozen pitch, both quality profiles per production reference house and the two explicitly labelled research houses. Keep the current deployed staging archive available for rollback.

## Browser and device checks

~~~text
node integration/verify.cjs <local-packaged-origin>
node integration/verify-recovery.cjs <local-packaged-origin>
node integration/verify-mobile.cjs <local-packaged-origin> 4 2
node integration/verify-competition.cjs <local-packaged-origin> <extracted-offline-folder>
node integration/verify-custom-houses.cjs <frozen-backend> dist/pilot4-verified
~~~

The bandwidth harness limits aggregate asset throughput and introduces 150 ms of asset response latency on loopback. The timer starts at the workspace 3D action and ends when the validated live scene is visible. Report those results as emulation. An iPhone Safari rerun and Android Chrome rerun should open each profile, long-press arrows and controls, move and look simultaneously, cancel a touch by switching apps, rotate the screen, select rooms, and exercise retry on cellular. Record phone model, OS/browser, connection and first usable frame. Do not infer hardware acceptance from Chromium or desktop WebKit.

Graphics Lab intake is defined in [Competition readiness](COMPETITION.md). Only a complete, checksummed and visually verified three-house bundle can replace eac9236.

## Results on the packaged build

December 3, 2026. Chrome 158.0.8127.89 and Edge 158 on Windows. The renderer used the Intel UHD ANGLE/D3D11 stack. The 118 m² cold PBR path transferred 32,323,442 checksummed bytes while requesting only one profile.

| Asset bandwidth cap | Added asset latency | Click to first usable PBR frame |
| --- | --- | --- |
| 4 Mbit/s | 150 ms | 84.23 s |
| 2 Mbit/s | 150 ms | 134.14 s |

Both paced runs reached the true PBR frame without timing out or downloading the reference model. The loading screen showed real bytes followed by decode, lighting and first-frame phases. Initial iteration with browser-level emulation gave inconsistent throughput, so the report uses the loopback bridge with capped actual asset writes. The bridge's close-listener warning was isolated to the measurement harness. Listener cleanup is included in the checked-in harness. Speeds are desktop simulations with a mobile viewport. A full cold PBR load remains slow under these caps. The existing exact reference is about 5.60 MB for 118 m² and is available as an explicit choice. These figures cover the existing package. No graphics quality or desktop render settings changed.

- The final integrated Chromium suite passed all three sizes on desktop and in touch emulation, re-opened the saved 118/160 m² versions, checked exact identity, walked through real doors and verified export. It verified corrupt-initial-PBR recovery by explicit reference selection, along with all six offline PBR/reference scenes and the fixed pitch.
- Edge verified both recoverable and persistent context loss, automatic same-house reference after an already-running PBR lost its context, explicit retry, and standalone offline recovery.
- Chromium verified long-held arrow movement, a second-finger look gesture, a pointer cancellation without stuck movement, quick step, room selection, and scoped prevention of selection and contextmenu events. Independent Frontend Chromium checks at 1440, 390 and 320 px confirmed cancellation, reduced motion, no technical canvas during transfer, PBR-only ordinary loading, explicit exact reference after initial failure, and PBR retry.
- The final Backend payload passed API verification for all 18 files and per-variant cache validators. All 18 executable existing Node regression scripts passed. The extracted offline archive opened the fixed pitch and the live PBR and reference scenes, as well as both learned houses, with zero HTTP requests.
- Pilot 4 verified its published HouseSpec, shell, roof and atlas bytes, then passed entrance, all ten room hot spots, orbit, roof, flight and plan mode in the loopback iframe and in the standalone viewer. The release keeps eac9236 as the approved PBR input. Graphics Lab's next three-house asset handoff and the product offer integration for Pilot 4 are separate checks.

Browser screenshots and the measured and verification logs are in the release worktree's dist directory. Physical device testing and a deployment of this candidate to team staging remain pending.
