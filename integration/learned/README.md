# IRGE learned model on Graphics RC

This optional overlay extends Graphics RC `2249a38` with the frozen Pilot 4 checkpoint `a16051a` and the regular written brief, catalog-first offer, saved choice, exact HouseSpec resolver and premium loader from the accepted mobile rehearsal. Normal launch uses the procedural planner. Hosted activation requires Backend coordination. The standalone research scene and the approved 96, 118 and 160 m² PBR/reference pairs stay in the package.

## Build and launch locally

Use Node.js 22.22.3. Extract the 3D Engine handoff archive `IRGE-Graphics-Final.zip` with SHA-256 `75339745536fb9b5e89c4a9d546a4198e392737a473beacac656eb989d0837f4`. The package pins Graphics RC `2249a38`, Backend `87304cc`, and Graphics Lab `0ee3320`. The second input is a clean checkout of Pilot 4 at `a16051a`. [Graphics RC build instructions](https://github.com/Shikitoafk/IRGE/blob/2249a380b828dc6e5401482748d8ad4c8bb73e4d/integration/GRAPHICS_RC.md)

```powershell
node integration/learned/package.cjs <extracted-graphics-release> <pilot4-checkout> dist/IRGE-Graphics-Learned
```

Open `Start Learned Rehearsal.cmd` in the output folder and visit `http://127.0.0.1:18867`. Enter the following written brief in IRGE.

> Нас четверо, 163,63 м², 4 спальни, 2 санузла, без котельной. 13,64 × 12,74 м, поворот разрешён.

Confirm the brief, choose the card marked **План от обученной модели**, and open the interactive view. The selected learned plan has area 163.63 m² and hash `169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8`. The launcher uses a separate SQLite directory for repeated rehearsal. On startup the rehearsal runs the frozen model on this exact brief with seed 104773 and a 10 s process ceiling. It holds the verified output in memory for live selection when the submitted brief matches. Other opt-in requests perform bounded inference with a request-specific seed.

`node server.cjs` alone runs with the procedural planner. `IRGE_LEARNED=1` enables local learned proposals, and `IRGE_LEARNED_REHEARSAL=1` additionally enables the pinned rehearsal seed. The optional runtime binds to loopback and rejects Railway. A standalone inference request can also be replayed from the packaged directory:

```powershell
node release/backend/learned/inference.cjs rehearsal-request.json
```

## Fresh Factory input from the product

Run the Graphics package on loopback with a fresh local SQLite directory, `IRGE_LEARNED=1` and `IRGE_LEARNED_REHEARSAL=0`. Submit this written brief in the real product.

> Нас четверо, 151,47 м², 4 спальни, 2 санузла, без котельной. 13,80 × 12,66 м, поворот разрешён.

The browser test pins only the generated request ID for reproducibility. The written brief, alternatives, selection and resolver use the standard UI and API. It verifies five distinct alternatives, two catalog matches, exact canonical geometry, clearance, model provenance and retained offer replay. The selected 151.47 m² cross-hall plan uses seed 336552894, trial 0, and hash `bc088b6dec7f42fa4e777979fdf4d73bf5b21caf625ad627d3edfddfed8d93f4`. The frozen backend resolves it as `generation_required` with Factory profile `cross-hall-baked-v1`. The exported HouseSpec is ready for the shared customer queue and contains the original learned geometry. [Exact HouseSpec](results/fresh-factory-house.json) · [Selected offer and provenance](results/fresh-factory-offer.json)

```powershell
node integration/learned/verify-fresh-factory.cjs <loopback-origin> dist/IRGE-Graphics-Learned <playwright-core-dir> <chrome.exe> dist/fresh-factory-capture
```

For the automatic Factory path, apply Backend’s shared `install(root)` to the built disposable overlay. Use the ordinary offer match and selected HouseSpec resolver. The render worker consumes the shared queue, and the standard asset service returns verified PBR for the same selected hash when the job is ready. An offline worker reports unavailability and the offer continues to carry the exact plan.

```powershell
node -e "require(process.argv[1]).install(process.argv[2])" <backend-checkout>/integration/customer-generation/package.cjs <absolute-overlay-path>
```

Use separate empty offer and Factory directories on loopback. Keep the Factory path short on Windows for the original worker revision. Start the server and the shared worker using the [Backend Factory instructions](https://github.com/Shikitoafk/IRGE/blob/1be8228ff26dc1399ee9b314e08baec206d1aafc/integration/customer-generation/README.md) and the [customer PBR exporter](https://github.com/Shikitoafk/IRGE/tree/4c9b1aae7621f2658ac009fc8fff5d9b8754c24c). The measured run used Blender 4.3.2, `IRGE_CPU=1`, `IRGE_FACTORY_THREADS=4`, `IRGE_FACTORY_SAMPLES=64`, full materials, and a 2048 px atlas. The same verifier accepts `--wait-for-factory` on a package that includes the customer generation UI.

The exact browser-captured selection entered the shared job queue, returned the same job ID when resolved again, and became ready in 883 seconds. The worker kept the input bytes unchanged in its bundle. The published Backend validator separately verified the completed shell, roof, lighting, ten openings, six windows and primary furniture in eight rooms. Navigation checks covered ten viewpoints, 100 routes and 19 furniture approaches. The standalone copy reopened the same lightmapped geometry with zero HTTP requests. [Job evidence](results/fresh-factory-job.json) · [Render evidence](results/fresh-factory-render.json) · [Offline viewer evidence](results/fresh-factory-offline.json)

The saved offer reopened the new detailed scene in the real product on the published Backend API. Chromium matched the exact HouseSpec, provenance and all three served asset digests. Guided walking reached the living room, and the same scene switched to roof cutaway and 2D plan. [Browser evidence](results/fresh-factory-browser.json) · [Living room](results/fresh-factory-viewer.jpg) · [Cutaway](results/fresh-factory-cutaway.jpg)

To make a portable competition copy from the verified bundle, use the existing viewer packer.

```powershell
npm ci --prefix viewer/source
node viewer/source/package-viewer.cjs factory <ready-factory-bundle> dist/IRGE-Learned-151.47.html
```

## What each stage does

1. **Private catalog.** The existing server retrieves up to three genuinely compatible catalog entries first. Learned generation fills remaining slots, and the normal deterministic generator fills any remaining eligible slots. Unavailable or incompatible candidates are skipped. Geometry and reflected duplicates are screened before selection. The opt-in path validates every generated HouseSpec and checks fixed-fixture and door zones. The offer carries the learned origin, checkpoint digest, seed, trial and geometry hash. Saved offers replay from SQLite.
2. **Learned generation.** The frozen checkpoint proposes a spatial program, room order and numeric actions. The bounded worker has 24 draws, a 1.8 s process cap and 112 MiB V8 old space. The enabled service falls back if an inference worker fails, times out, or lacks a feasible witness. Three bathrooms plus utility route directly to the deterministic planner.
3. **Constrained decoding and procedural geometry.** The decoder masks infeasible choices and retains validated numerical witnesses. IRGE’s geometric compiler materializes the rooms, openings and fixtures and independently validates the canonical HouseSpec. No model was retrained in this integration.
4. **Rendering.** The exact 163.63 m² assets are the existing Pilot 4 Blender Factory output in its single native-material profile. Packaging verifies the pinned HouseSpec, shell, roof, illumination and unchanged geometry buffer. Each file uses the same-origin URL for that exact geometry hash. New hashes without an existing asset use the technical preview while the live render worker is offline. The three approved catalog houses still offer both PBR and reference quality.

## Five previously missed briefs

The bounded test replayed the five Pilot 4 three-bathroom-plus-utility briefs with their original seeds. Each constrained search exhausted 3,500 witness checks before sampling numeric actions. Direct sampling of the same weights produced 555 raw valid HouseSpecs and 526 clearance passes in 960 attempts. Bounded numeric repair added 39 passes. The procedural comparison produced 115 clearance passes from 120 attempts. All five briefs were feasible. The bottleneck was finding a root witness within the current search budget. The rehearsal keeps the deterministic fallback for these programs while a better witness strategy is evaluated separately. [Per-brief diagnostics](results/witness.json)

```powershell
node integration/learned/witness-experiment.cjs dist/IRGE-Graphics-Learned/release/backend
```

## Accepted Mobile RC rehearsal

The evidence below records the original mobile checkpoint at `81f0c6a`.

The normal 118 m² request returned three catalog designs and two procedural alternatives. The opt-in path preserved the three-design cap and generated five learned alternatives for a brief with no catalog match. The five unsupported briefs received five procedural alternatives each. The impossible plot returned no results.

The exact rehearsal selected learned trial 17, verified all three asset digests, walked into the living room, switched to cutaway and plan, and replayed the same offer after restart. At 320 px with reduced motion, the loader concealed the technical canvas, canceled a pending transfer, reopened the same verified scene with three asset requests, and selected the living room by touch. Chrome reported zero page errors. Physical iPhone and Android verification remains pending.

The default-server smoke check verified 18 files across both quality profiles. With inference enabled, the existing Chromium suite passed all three PBR homes on desktop and in touch emulation, exact reference recovery and six offline scenes. At 4 Mbit/s with 150 ms added latency, the 118 m² home reached its first usable PBR frame in 68.03 s after 32,323,442 verified bytes. The premium loader reported model, materials, lighting and final phases and requested one profile. The run verified long-held movement, simultaneous look, touch cancellation and room selection. This measurement used laptop Chromium and a shaped loopback connection.

```powershell
node integration/learned/verify.cjs dist/IRGE-Graphics-Learned <playwright-core-dir> <chrome.exe> dist/learned-mobile-acceptance
node dist/IRGE-Graphics-Learned/smoke.cjs <origin-with-default-procedural-planner>
node integration/verify.cjs http://127.0.0.1:18867
node integration/verify-mobile.cjs http://127.0.0.1:18867 4
```

For the latter two checks against the original mobile assets, follow the [mobile RC instructions](https://github.com/Shikitoafk/IRGE/blob/0ead3223f91d16afedf41d8427e75d07ca1c44e0/integration/PREMIUM_MOBILE_RC.md). The Graphics RC instructions cover the new bundles.

[Mobile acceptance](results/mobile-acceptance.json) · [320 px learned loader](results/mobile-learned-loading.jpg) · [320 px learned living room](results/mobile-learned-living.jpg) · [Desktop cutaway](results/product-cutaway.jpg) · [PBR regression](results/mobile-pbr-full.json) · [Shaped PBR transfer](results/mobile-pbr-loading.json) · [Original rehearsal checkpoint](https://github.com/Shikitoafk/IRGE/tree/d75a5923a7c635b8e51f76c423940092f310531f/integration/learned)
