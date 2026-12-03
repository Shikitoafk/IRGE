# IRGE mobile learned-model rehearsal

This optional rehearsal extends the packaged mobile RC `0ead322` with the frozen Pilot 4 checkpoint `a16051a`. It uses the regular written brief, catalog-first offer, saved choice, exact HouseSpec resolver and premium loader. Normal launch uses the procedural planner. Hosted activation requires Backend coordination. The standalone research scene and the approved 96, 118 and 160 m² PBR/reference pairs stay in the package.

## Build and launch locally

Use Node.js 22.22.3. Extract the 3D Engine handoff archive `IRGE-Premium-Final.zip` with SHA-256 `18b32dffb3c7a45f094eaa8e7d9783bbdbbcbf8404fda7b2228aff51551dc9ee`. The package pins mobile RC `0ead322`, Backend `87304cc`, and Graphics `eac9236`. The second input is a clean checkout of Pilot 4 at `a16051a`. [Mobile RC build instructions](https://github.com/Shikitoafk/IRGE/blob/0ead3223f91d16afedf41d8427e75d07ca1c44e0/integration/PREMIUM_MOBILE_RC.md)

```powershell
node integration/learned/package.cjs <extracted-mobile-release> <pilot4-checkout> dist/IRGE-Mobile-Learned
```

Open `Start Learned Rehearsal.cmd` in the output folder and visit `http://127.0.0.1:18867`. Enter the following written brief in IRGE.

> Нас четверо, 163,63 м², 4 спальни, 2 санузла, без котельной. 13,64 × 12,74 м, поворот разрешён.

Confirm the brief, choose the card marked **План от обученной модели**, and open the interactive view. The selected learned plan has area 163.63 m² and hash `169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8`. The launcher uses a separate SQLite directory for repeated rehearsal. On startup the rehearsal runs the frozen model on this exact brief with seed 104773 and a 10 s process ceiling. It holds the verified output in memory for live selection when the submitted brief matches. Other opt-in requests perform bounded inference with a request-specific seed.

`node server.cjs` alone runs with the procedural planner. `IRGE_LEARNED=1` enables local learned proposals, and `IRGE_LEARNED_REHEARSAL=1` additionally enables the pinned rehearsal seed. The optional runtime binds to loopback and rejects Railway. A standalone inference request can also be replayed from the packaged directory:

```powershell
node release/backend/learned/inference.cjs rehearsal-request.json
```

## What each stage does

1. **Private catalog.** The existing server retrieves up to three genuinely compatible catalog entries first. Learned generation fills remaining slots, and the normal deterministic generator fills any remaining eligible slots. Unavailable or incompatible candidates are skipped. Geometry and reflected duplicates are screened before selection. The opt-in path validates every generated HouseSpec and checks fixed-fixture and door zones. The offer carries the learned origin, checkpoint digest, seed, trial and geometry hash. Saved offers replay from SQLite.
2. **Learned generation.** The frozen checkpoint proposes a spatial program, room order and numeric actions. The bounded worker has 24 draws, a 1.8 s process cap and 112 MiB V8 old space. The enabled service falls back if an inference worker fails, times out, or lacks a feasible witness. Three bathrooms plus utility route directly to the deterministic planner.
3. **Constrained decoding and procedural geometry.** The decoder masks infeasible choices and retains validated numerical witnesses. IRGE’s geometric compiler materializes the rooms, openings and fixtures and independently validates the canonical HouseSpec. No model was retrained in this integration.
4. **Rendering.** The exact 163.63 m² assets are the existing Pilot 4 Blender Factory output in its single native-material profile. Packaging verifies the pinned HouseSpec, shell, roof, illumination and unchanged geometry buffer. Each file uses the same-origin URL for that exact geometry hash. New hashes without an existing asset use the technical preview while the live render worker is offline. The three approved catalog houses still offer both PBR and reference quality.

## Five previously missed briefs

The bounded test replayed the five Pilot 4 three-bathroom-plus-utility briefs with their original seeds. Each constrained search exhausted 3,500 witness checks before sampling numeric actions. Direct sampling of the same weights produced 555 raw valid HouseSpecs and 526 clearance passes in 960 attempts. Bounded numeric repair added 39 passes. The procedural comparison produced 115 clearance passes from 120 attempts. All five briefs were feasible. The bottleneck was finding a root witness within the current search budget. The rehearsal keeps the deterministic fallback for these programs while a better witness strategy is evaluated separately. [Per-brief diagnostics](results/witness.json)

```powershell
node integration/learned/witness-experiment.cjs dist/IRGE-Mobile-Learned/release/backend
```

## Acceptance result

The normal 118 m² request returned three catalog designs and two procedural alternatives. The opt-in path preserved the three-design cap and generated five learned alternatives for a brief with no catalog match. The five unsupported briefs received five procedural alternatives each. The impossible plot returned no results.

The exact rehearsal selected learned trial 17, verified all three asset digests, walked into the living room, switched to cutaway and plan, and replayed the same offer after restart. At 320 px with reduced motion, the loader concealed the technical canvas, canceled a pending transfer, reopened the same verified scene with three asset requests, and selected the living room by touch. Chrome reported zero page errors. Physical iPhone and Android verification remains pending.

The default-server smoke check verified 18 files across both quality profiles. With inference enabled, the existing Chromium suite passed all three PBR homes on desktop and in touch emulation, exact reference recovery and six offline scenes. At 4 Mbit/s with 150 ms added latency, the 118 m² home reached its first usable PBR frame in 68.03 s after 32,323,442 verified bytes. The premium loader reported model, materials, lighting and final phases and requested one profile. The run verified long-held movement, simultaneous look, touch cancellation and room selection. This measurement used laptop Chromium and a shaped loopback connection.

```powershell
node integration/learned/verify.cjs dist/IRGE-Mobile-Learned <playwright-core-dir> <chrome.exe> dist/learned-mobile-acceptance
node dist/IRGE-Mobile-Learned/smoke.cjs <origin-with-default-procedural-planner>
node integration/verify.cjs http://127.0.0.1:18867
node integration/verify-mobile.cjs http://127.0.0.1:18867 4
```

For the latter two checks, install the viewer dependencies and build the six offline reference/PBR scenes as described in the [mobile RC instructions](https://github.com/Shikitoafk/IRGE/blob/0ead3223f91d16afedf41d8427e75d07ca1c44e0/integration/PREMIUM_MOBILE_RC.md).

[Mobile acceptance](results/mobile-acceptance.json) · [320 px learned loader](results/mobile-learned-loading.jpg) · [320 px learned living room](results/mobile-learned-living.jpg) · [Desktop cutaway](results/product-cutaway.jpg) · [PBR regression](results/mobile-pbr-full.json) · [Shaped PBR transfer](results/mobile-pbr-loading.json) · [Original rehearsal checkpoint](https://github.com/Shikitoafk/IRGE/tree/d75a5923a7c635b8e51f76c423940092f310531f/integration/learned)
