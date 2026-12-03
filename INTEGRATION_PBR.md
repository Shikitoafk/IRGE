# IRGE immersive viewer integration

`codex/irge-pbr-integration` starts at Frontend `ba0ef34d955d2bc54f24b50fddc49289449cd7f4`. It includes the rendering changes from Graphics Lab `eac923695cba25d796974bd3dfa0dcd84f093a85` and consumes that commit’s three verified PBR bundles. The local staging package includes Backend & AI `87304ccfe31e599b21ed7fe450e45cae627de535` and a separate, originally verified reference root. The production pitch remains a separate path.

See the [unified release instructions](integration/UNIFIED_RC.md) for the personal workspace and Backend deployment package.

See [competition readiness](integration/READINESS.md) for the frozen release tag, staging rehearsal, and Graphics Lab intake.

## Rebuild and run locally

Use Node.js 24 or 22.22.3, a WebGL2 Chromium browser, the three Graphics Lab outputs under `build/staging-assets`, and the original House Factory `examples/`. The source fixtures and generated asset directories remain separate.

```sh
npm ci --prefix viewer/source
node viewer/source/package-viewer.cjs hosted - viewer/irge.html
node integration/build.cjs /path/to/frozen-backend /path/to/pbr-assets /path/to/reference-examples
node dist/IRGE-PBR-Demo/serve.cjs 18789
```

The build compares each PBR manifest against the pinned Graphics Lab release, checks the archived reference, and requires both to contain the same complete HouseSpec. Use `http://127.0.0.1:18789`. The package runs on loopback with a disposable SQLite database and no runtime npm dependencies. `dist/offline` contains independent PBR and reference HTML packs for 96, 118 and 160 m², plus the original 118 m² laboratory fallback. The portable download uses the same staging files and starts through `Start IRGE.cmd` or `node serve.cjs`.

## Shared asset contract and fallback

The three files remain `baked.glb`, `roof.glb`, and `illumination.png` under `irge.house-assets/1`, bound to the matching `irge.house-spec/1` geometry. Keep the coordinates in metres, map plan `[x,y,z]` to glTF `[x,z,-y]`, and register checksums for the exact final bytes. The shell uses `TEXCOORD_1` for the baked light, while native PBR textures keep `TEXCOORD_0`. Graphics Lab uses embedded WebP textures and a hidden, tagged sky mesh. No external texture URLs or decoder downloads are required. Meshless `irgeCollider` nodes represent a two-metre cube centered at the local origin before their authored transform. The viewer interprets their scale as half-extents and retains its existing handling for mesh-based colliders.

At startup the local stage chooses a pinned and hash-verified PBR bundle before a reference bundle for each of the three plans. The same offer key, row ID, geometry version, and full hash are checked through 2D, resolve, and the viewer. The renderer validates all three bytes streams before loading. The explorer can switch to the verified reference of the same plan and does so automatically after a PBR renderer or download failure. A specific local request header selects the reference assets without changing URLs or the backend schema. Use the recorded fallback when the renderer cannot recover. Any new graphics candidate must be registered and checked against its own manifest before replacing these staged bytes.

## Exploration

Walk mode stays at eye level and collides with the original shell, fixed fixtures, and tagged props. Spectator flight follows camera pitch, uses Space and C for altitude, and lets the mouse wheel change speed. Mobile offers a directional pad and dedicated height controls. Orbit and roofless views remember their framing. The explorer retains the release candidate’s fullscreen and exit controls. Room selection picks clear camera locations and aims toward room fixtures or the interior. It moves between viewpoints with a short fade so it can cross the plan without passing through a wall. For continuous motion, the walkthrough button follows the calculated collision-free route to the living room in the live GLB. Reduced-motion settings disable transition fades and acceleration smoothing.

## Verify and record

Set `IRGE_CHROME` to the Chrome or Chromium executable. The screen recording requires `ffmpeg` on `PATH` and contains synthetic input only.

```sh
node integration/check-rooms.cjs dist/IRGE-PBR-Demo/assets/pbr/house-<full-hash> ...
node integration/verify.cjs http://127.0.0.1:18789 --record
```

The Chromium suite submits actual offers and downloads all nine assets. It verifies collisions, movement, room selection, free flight, roof, floor plan, the customer tools, a texture-corruption fallback, and simulated WebGL loss and recovery. Chromium saves screenshots to `dist/evidence`, frame and texture counts to `dist/performance.json`, and the live-screen capture to `dist/IRGE-Walkthrough.mp4`.

See the [test report](integration/TEST-RESULTS.md) for the measured results and the legacy-suite status.

## Memory and compression

Chrome's viewer statistics count uploaded textures and geometry. The reported MiB estimate uses unique material sources, four bytes per texel, optional mip levels, and an additional estimate for half-float reflection probes. It is an estimate of scene resources. Driver allocations, CPU image decode, render targets, and browser overhead are outside that measurement. The touch profile uploads material images at a maximum dimension of 768 pixels, uses 64-pixel reflection probes, and caps pixel ratio at 1.25. It keeps the light atlas at its authored size and preserves all verified asset bytes. WebGL recovery regenerates the room reflections after the renderer restores its context.

The delivered PBR GLBs use `EXT_texture_webp`. WebP reduces transfer size and still expands to GPU texels. A local compression comparison found about 20–25% total wire savings from Brotli quality 5 over the three raw asset files. Brotli is measured only and the portable preview serves the original bytes. KTX2 GPU compression would require a verified re-export and an offline decoder build. This branch leaves those decisions with Graphics Lab.
