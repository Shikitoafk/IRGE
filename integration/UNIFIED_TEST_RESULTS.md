# Unified release verification

December 3, 2026. Windows, Node 22.22.3, Chrome 158.0.8127.89 with Intel UHD through ANGLE/D3D11. Browser verification used the same site, backend and asset files as the unified deployment payload. Edge 158.0.4370.45 independently exercised recovery.

- The actual customer flow opened the personal workspace, compared plans, walked and flew through the exact 118 m² model, adjusted a synthetic plot image and exported PNG, selected a wall material and calculated a budget from test rates. The engineer ZIP’s dimensions and room coordinates matched the active plan at millimetre precision.
- Editing the project produced an exact 160 m² revision. Reloading the site and choosing the two saved revisions reopened their own 118 and 160 m² plan hashes and PBR scenes. An old catalogue bookmark with a stale plan ID displayed its unavailable state and let the customer explicitly pick a current match.
- All three houses matched their exact offer and passed desktop and touch viewer checks. The suite verified orbit, dollhouse, rooms, roof switching, flight and the 2D identity. Desktop walking hit the real entrance-side collider and the facade, then entered through the actual gap. The independent route checker verified 27 viewpoints and 245 collision-checked routes.
- The packaged HTTP smoke test verified the PBR and reference variants, content validators and variant separation for all three houses. It checked 106,775,703 bytes across 18 files by SHA-256, private catalogue handling and worker-offline behavior. All 18 executable Node regression scripts passed.
- Chromium recovered a lost 118 m² context in 1.37 s, preserving the selected room. The automated check restored after a 300 ms delay. Deliberately changed GLB bytes triggered the exact reference fallback. The separate Edge run recovered the cutaway in 2.81 s. Permanent loss switched to the same reference house, then to its own technical model when that context also failed. Retry brought back PBR. The standalone file exposed a retry control and reloaded without network access.
- The six independent offline files rendered the matching model, selected a room, and removed the roof with zero HTTP requests. The fixed competition pitch passed all three viewpoints and its 2D step with zero API or viewer requests.

| Area | Desktop first frame | Touch first frame | Estimated touch textures |
| --- | --- | --- | --- |
| 96 m² | 3.06 s | 2.20 s | 228 MiB |
| 118 m² | 2.67 s | 2.37 s | 258 MiB |
| 160 m² | 1.29 s | 2.23 s | 245 MiB |

Texture estimates exclude image decode peaks and driver allocations. Touch testing used desktop emulation. Physical Android and iPhone, the approved external staging origin and its durable volume, and the upgraded Graphics Lab package remain separate acceptance gates.

The browser run produced screenshots in dist/evidence, timings in dist/performance.json and IRGE-Walkthrough.mp4 from the live Chromium compositor. The recording includes test data only. Use [the release instructions](UNIFIED_RC.md) to reproduce the package and checks.
