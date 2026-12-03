# IRGE integration verification

December 3, 2026. Windows, Node.js 22.22.3, Chromium 158.0.8127.89, Intel UHD through ANGLE/D3D11. The touch runs use Chromium's 390 px emulation on the same workstation. The graphics bundles match the manifests from `eac9236`.

## Integrated browser suite

- The real quick brief produced the exact 96, 118 and 160 m² results. All nine API file responses matched the Graphics Lab SHA-256 values. The 118 m² preset demo also resolved to its matching PBR bundle.
- All three houses passed desktop and touch navigation, room selection, exterior orbit, roof removal, floor plan identity, and flight altitude. The desktop test also checked the flight speed control and physically hit the porch planter and the facade, then crossed the entrance through its opening.
- The room check validated 27 free viewpoints and 245 collision-checked routes. The browser completed the optional live route from the yard to the living room. Fullscreen was entered and exited in Chromium.
- For the 118 m² customer journey, Chromium verified comparison, synthetic lot-photo placement, budget, and engineer ZIP download. It restored a deliberately lost WebGL context, kept the same room, rebuilt all room probes, and rendered again. Both the manual reference switch and automatic reference fallback after a changed GLB byte passed.
- All six offline PBR and reference packs rendered their matching plan, selected a room, and removed the roof with zero HTTP requests. The existing offline laboratory HTML is retained byte-for-byte. The staged pitch used zero viewer or API requests.
- The extracted demo archive started through its own server. In a disposable copy with the 96 m² PBR model corrupted, startup served the verified 96 m² reference and continued to prefer PBR for the 118 and 160 m² houses.

## Performance and memory

These are local observations, including a run with legacy browser regressions active in parallel. First frame timing starts inside the viewer and includes bundle fetching and verification, decoding, and shader setup. FPS is the short movement sample, not sustained performance on a handheld device. The image memory column estimates uncompressed scene texture residency and excludes driver and CPU allocations.

| Area | Desktop first frame / FPS | Touch first frame / FPS | Estimated texture MiB desktop → touch |
| --- | --- | --- | --- |
| 96 m² | 6.78 s / 35 | 4.71 s / 111 | 468 → 359 |
| 118 m² | 8.35 s / 22 | 3.56 s / 144 | 512 → 403 |
| 160 m² | 4.58 s / 38 | 8.93 s / 126 | 492 → 383 |

The earlier integration pass measured 63–65 FPS at desktop size and drew the first desktop frame in 3.54–4.73 s. The final run measured 43–130 ms from automated mode activation through the viewer-state change. The context loss test, with restoration requested after 300 ms, took 5.49 s including probe reconstruction. Estimated reflection textures contributed about 4–5 MiB. Real phone memory pressure and sustained frame rate remain unmeasured.

The original GLBs embed 90, 105 and 99 WebP images for 96, 118 and 160 m². Their transfer compression does not reduce GPU texel allocation. Local Brotli measurements found 20–25% smaller total asset payloads. See `INTEGRATION_PBR.md` for the touch settings and the requirements for a future GPU-compressed export.

## Existing regressions

All 19 Node test files passed. All eight cases in the existing Chromium API suite passed against the verified reference backend and the preserved frontend flow. The integrated browser suite above separately exercised the PBR release and its automatic fallback.

All nine older Python browser scripts were run. The pitch script passed. The other eight also failed on the unmodified Frontend `ba0ef34` checkout and expect older landing or panorama flows. The older static Chromium suite also stopped during its guided brief cases on both checkouts. These suites are not recorded as passing. The current quick-brief, comparison, lot, budget, export, PBR, and stable pitch paths are covered by the integrated Chromium suite above.
