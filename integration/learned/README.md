# IRGE learned-model rehearsal

This optional rehearsal extends the packaged competition RC `22ee747` with the frozen Pilot 4 checkpoint `a16051a`. It uses the regular written brief, catalog-first offer, saved choice, exact HouseSpec resolver and embedded interactive viewer. Deployment and normal launch keep the existing procedural planner.

## Build and launch locally

Use Node.js 22.22.3. Inputs are the extracted IRGE Competition Workspace release and a clean checkout of Pilot 4 at `a16051a`.

```powershell
node integration/learned/package.cjs <competition-release> <pilot4-checkout> dist/IRGE-Learned-Rehearsal
```

Open `Start Learned Rehearsal.cmd` in the output folder and visit `http://127.0.0.1:18863`. In the product's written brief, enter:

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
4. **Rendering.** The exact 163.63 m² assets are the existing Pilot 4 Blender Factory output in the native-material profile. Packaging verifies the embedded HouseSpec, GLB checksum and unchanged geometry buffer, then serves the normal three asset URLs. A different generated hash cannot substitute this scene. The live render worker stays offline, so new hashes without an existing asset retain the technical preview and normal availability status.

## Five previously missed briefs

The bounded test replayed the five Pilot 4 three-bathroom-plus-utility briefs with their original seeds. Each constrained search exhausted 3,500 witness checks before sampling numeric actions. Direct sampling of the same weights produced 555 raw valid HouseSpecs and 526 clearance passes in 960 attempts. Bounded numeric repair added 39 passes. The procedural comparison produced 115 clearance passes from 120 attempts. All five briefs were feasible. The bottleneck was finding a root witness within the current search budget. The rehearsal keeps the deterministic fallback for these programs while a better witness strategy is evaluated separately. [Per-brief diagnostics](results/witness.json)

```powershell
node integration/learned/witness-experiment.cjs dist/IRGE-Learned-Rehearsal/release/backend
node integration/learned/verify.cjs dist/IRGE-Learned-Rehearsal <playwright-core-dir> <chrome.exe> dist/learned-acceptance
```

The verification launches isolated loopback instances, exercises the default path, catalog cap, unsupported and impossible requests, the actual product intake and selected iframe, and checks persistent offer replay after restart.

## Acceptance result

The normal 118 m² request returned three catalog designs and two procedural alternatives with the flag off. The opt-in path preserved the three-design cap and generated five learned alternatives for a brief with no catalog match. All five unsupported briefs received five procedural alternatives and the impossible plot received zero. The exact rehearsal selected learned trial 17, verified all three asset digests, walked into the living room, switched to cutaway and plan, and replayed the same offer after restart. Chrome reported zero page errors and zero off-origin requests.

[Machine-readable acceptance](results/acceptance.json) · [Product cutaway](results/product-cutaway.jpg) · [Product living room](results/product-living.jpg)
