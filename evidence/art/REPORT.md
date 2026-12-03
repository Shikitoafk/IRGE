# IRGE art-direction sprint: results and limits

Branch `codex/irge-photoreal-art`, continued from `bc79112`. Not merged into `main`. The production deployment, the pitch link and the frozen release `22b9c9d` (`../IRGE-pbr-integration`, working tree clean before and after every test) were not touched. Contract `irge.house-spec/1`, digest verification and the three architectural geometry hashes did not change:

| House | Geometry hash |
| --- | --- |
| 96 m² | `a4f0bbd48f16d1ac294b64f91fb02a5b813280c952f78dc1415e1ca3c49e028b` |
| 118 m² | `1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406` |
| 160 m² | `f37d6196a4b629cdfe67f1b57b6822eb08743b3f0767465144fb0e75745f95a5` |

The viewer, backend, frontend, catalogue and floor-plan generator were not changed. All work is in the bake (`export_pbr.py`, `library.py`, `furnish.py`), the asset docs and this evidence.

**Realism verdict.** The renders read as a clean real-time architectural visualisation. They are **not** photographic. Lighting is now warm and soft, and the seams are gone. But surfaces stay too uniform, highlights sit below the lab reference, and the exterior reads as CG. Judge by the sheets below, not by this text.

## Evidence

* `compare-<view>.jpg`: 118 m², eight views, four columns:
  * `lab-reference`: the laboratory `irge-118.html`;
  * `eac9236`: the last verified photoreal bundle;
  * `bc79112-wip`: rendered one minute before commit `bc79112`, so the state this sprint started from;
  * `art-final`: this branch.
* `compare-96.jpg`, `compare-160.jpg`: `eac9236` against `art-final`, for living room, bedroom, kitchen and front.
* `compare-light-profile.jpg`: the full against the light texture profile, same house and views.
* `compare-frozen-viewer.jpg`: the final 118 bundle in this branch's viewer and in the frozen `22b9c9d` viewer. Interior camera poses differ between the two viewers by design.
* `tour-contact.jpg`: 12 frames of the new walkthrough recording. The recording itself (`tour.mp4`: 24.9 s, 1797 frames, 72.2 fps mean, real-time capture on Intel UHD) is private and not in the repository.
* `bundle-metrics.json`: viewer metrics, file sizes, texture memory and build settings of the four final bundles.

## What changed, by priority

1. **Dark seams on sofa and bedding, without blotchy walls.**
   * Every lightmap island gets the same fixed 4 px gap, packed axis-aligned.
   * Resting pieces no longer interpenetrate: a texel inside another solid bakes black and bleeds.
   * The authored sofa, beds and toilet carry authored, metric lightmap UVs.
   * The bake margin extends island edges instead of pulling from neighbouring faces.
   * The duvet fold is smoothed.
   * Result: the mottling on walls, sofa and duvet in `bc79112-wip` is gone in `art-final`, and the walls stay smooth.
   * Left over: a pinpoint dark speck on one pillow corner, visible only in close-ups.
2. **Interior contrast, softness and warmth.**
   * Causes found:
     * the HDRI (`dry_orchard_meadow`) carries its own sun at a peak of about 1e5, which next to the sun lamp gave double shadows and a non-linear response;
     * hall and bath downlights spilled flat light into every room;
     * the viewer's fixed exposure compressed the rest.
   * Fixes:
     * the HDRI is capped at 20 for lighting only (`IRGE_SKY_CAP`); the visible sky is unchanged;
     * warm bake tint `FFE2C4`;
     * sun 12 with a 6° angle, for softer shadows;
     * downlights halved to 20;
     * indirect clamp 8;
     * a +0.85-stop exposure gain stored in `irgeLightmapScale`, so the frozen viewers need no change.
   * Mean luminance L / 95th percentile (8-bit) of the shots:

     | View | bc79112-era (b12) | art-final | Lab reference |
     | --- | --- | --- | --- |
     | Living | 115 / 148 | 145 / 182 | 131 / 206 |
     | Bedroom | 127 / 148 | 158 / 187 | 188 / 255 |
     | Kitchen | 121 / 152 | 150 / 187 | 165 / 249 |

     Bathroom (207 vs 208), front (169 vs 166) and aerial (121 vs 112) now sit close to the lab. Highlights stay below the lab reference, which clips.
3. **Exterior.**
   * New: an entrance canopy with its own downlight, two wall lanterns, gutters and downpipes along the eaves, and a cast-concrete landing and step in place of the paver grid.
   * The plot fence and planting beds came in with `bc79112`.
   * All of it is original geometry. Sources are in [ASSET-SOURCES.md](../../ASSET-SOURCES.md) and [asset-registry.json](../../asset-registry.json).
4. **Authored furniture.**
   * Kept: the sofa, beds and toilet from `library.py`.
   * Changed: the duvet fold, the contact fixes from item 1, and a texture budget per piece.
   * No CC0 model of a contemporary sofa, upholstered bed or toilet that fits was found. The only CC0 sofa is a dark Victorian piece.
5. **Texture profile and compression.**
   * `IRGE_TEXTURE_PROFILE=light` uses 512 px material maps (1024 for floor and lawn) and halves model maps.
   * Downscaled maps are copied into generated images. Blender reloads a file image from disk on a colour-space change and drops the scale.
   * Measured on 118 m²:

     | | Full | Light |
     | --- | --- | --- |
     | `baked.glb` | 31.0 MB | 17.4 MB |
     | Packed viewer HTML | 50.2 MB | 29.7 MB |
     | RGBA8 texture memory | 504 MB | 134 MB |
     | First frame (Intel UHD) | 3.4 s | 3.0 s |

   * The light profile visibly softens close-up fabric and wood grain (`compare-light-profile.jpg`), so the full profile stays the default.
   * **KTX2 / Basis Universal: evaluated, not applied.**
     * Downloaded: the official encoder, Apache-2.0. `basis_encoder.js` sha256 `d225ce1e7012…`, `basis_encoder.wasm` sha256 `48d4e39ccaa1…`.
     * The session's safety policy refused to run the downloaded encoder, and that refusal was not worked around.
     * Estimate only: BC7/ASTC GPU memory of about 126 MB (full) and 34 MB (light), against 504 / 134 MB in RGBA8. Encode time, file size and visual loss were not measured.
     * Applying it would also need a KTX2 loader in the viewer, which is a viewer change.
6. **96 and 160 m² regenerated** with the same pipeline and defaults; hashes unchanged.

   | House | Bake | Total build |
   | --- | --- | --- |
   | 96 m² | 267 s | 328 s |
   | 118 m² | 323 s | 515 s (measured while another bake was running) |
   | 160 m² | 207 s | 266 s |

   In the 96 and 160 plans, curtain panels are left out where furniture stands in front of the window: 96 rooms 2, 5 and 7; 160 rooms 5, 7 and 8.

### Defect found by the factory test, and fixed

The first factory fresh build (atlas 320, 2 samples) passed every harness check, but its `illumination.png` was **entirely black**:

* The packer could not fit the fixed 4 px and 2 px gaps.
* At 1 px it gave up and scaled every island to a single point (lightmap UV extent 0, area 0).
* The bounds check passed, because a point is inside the unit square.
* Later repacks could not recover a collapsed layout.

Fix in `export_pbr.py`:

* every packing attempt restarts from the unwrap;
* a collapsed layout counts as a failed attempt, like an overflow;
* the build asserts a sane layout and a non-black lightmap, so a bad bake now fails the job instead of shipping an unlit house.

After the fix, the same spec packs at 1 px (spread 0.99) and bakes lit (mean 40/255, the same range as the previous sprint's fresh builds). Build time dropped from 112 s to 48 s. Full-size builds are unaffected: they pack on the first attempt.

## Tests

Final code. Intel UHD (ANGLE D3D11), system Chrome, Blender 4.3.2.

| Test | Result |
| --- | --- |
| `check-nav` 96 / 118 / 160 / 118-light | 64 / 81 / 100 / 81 routes, no problems; 13 / 22 / 25 / 22 colliders |
| `test-viewer` | pass |
| Legacy compatibility (old 118 bundle in this viewer, GPU) | 8/8 frames byte-identical to the `eac9236` baseline; packaged legacy HTML byte-identical |
| `browser-qa` GPU, 118 | pass. Ready in 7.5 s at 1280 px and 4.1 s at 390 px; 0 network requests, 0 errors |
| `photo-qa` 96 / 118 / 160 / 118-light | first frame 3.8 / 3.4 / 4.3 / 3.0 s; walk 114 / 91 / 107 / 116 fps; 42 / 61 / 44 / 61 draw calls; no errors |
| Staged integration, this branch's bundles against `../IRGE` (`45199bd`) and `../IRGE-backend` | exit 0. First frame 3.7 / 1.8 / 2.8 s through the UI and 2.9 / 2.8 / 2.6 s through the API (96 / 118 / 160). A corrupt digest fails closed; the pitch makes zero viewer requests; offline packs OK |
| Factory fresh build (`IRGE_FACTORY_ENGINE=pbr`, `--blender`) | exit 0. Fresh 96 m² variant built in 47.6 s, lit lightmap; same-offer retry opened verified assets; WASD crossed the entrance; all API, UI, digest, pitch and offline checks pass |
| Frozen viewer `22b9c9d` renders the final 118 bundle | `package-viewer.cjs` from `../IRGE-pbr-integration` + `photo-qa`: first frame 3.4 s, walk 95 fps, no errors |
| Integration harness against the frozen frontend `22b9c9d` | does not reach the house: the harness opens the intake through `#describeOpen`, which is in that page's DOM but hidden on first load, so Playwright times out before any asset is requested. This is a mismatch between the harness and that UI, not a bundle failure. The frozen checkout was not modified to make it pass |

## Known limits

* Not photographic (see the verdict at the top).
* Highlights and window bloom are weaker than the lab reference: bedroom and kitchen p95 is about 187, against 249–255.
* The light profile visibly softens close-up textures.
* KTX2 was not run.
* Curtains are left out in five rooms of the 96 and 160 plans.
* The 118 build time was measured under contention.

## Fallbacks

* `22b9c9d` (integrated PBR release) is untouched in `../IRGE-pbr-integration`.
* The `eac9236` bundles and viewers stay in `build/package/irge-photoreal-eac9236`.
* The legacy `export.py` path and the `examples/` bundles are unchanged.
* Without `IRGE_FACTORY_ENGINE=pbr`, the factory still uses the old exporter.
