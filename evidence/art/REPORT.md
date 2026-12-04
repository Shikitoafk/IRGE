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
* `ktx2-metrics.json`, `compare-ktx2-crops.jpg`: the KTX2 measurement of item 5. The crops are centre 192 px squares at 2×: shipped WebP, UASTC, ETC1S.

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
   * Mean / 95th percentile of 8-bit luma (Rec. 601) over each shot. `bc79112` is the b5 render, `art-final` the `after-118` shots:

     | View | bc79112 | eac9236 | art-final | Lab reference |
     | --- | --- | --- | --- | --- |
     | Living | 112 / 149 | 123 / 159 | 149 / 185 | 136 / 210 |
     | Bedroom | 119 / 141 | 129 / 149 | 161 / 188 | 193 / 255 |
     | Kitchen | 119 / 152 | 128 / 167 | 154 / 190 | 171 / 253 |
     | Bathroom | 182 / 198 | 183 / 201 | 209 / 223 | 216 / 249 |
     | Front | 150 / 255 | 149 / 255 | 172 / 255 | 169 / 247 |
     | Aerial | 100 / 169 | 113 / 165 | 126 / 173 | 118 / 198 |

     Interiors gain 27–42 levels of mean luma over `bc79112`. Highlights (p95) stay 25–67 levels below the lab reference, which clips; front and aerial are at or slightly above it.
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
   * **KTX2 / Basis Universal: measured, not applied.** The bundles still ship WebP. Data: `ktx2-metrics.json`, crops: `compare-ktx2-crops.jpg`.
     * Encoder: the official prebuilt WebAssembly encoder of Basis Universal `v2_50` (Apache-2.0), run with the user's approval. `basis_encoder.js` sha256 `d225ce1e7012…`, `basis_encoder.wasm` sha256 `48d4e39ccaa1…`.
     * Two settings, both with full mip chains:
       * UASTC: every map UASTC 4x4 at the default pack level, no RDO, Zstd supercompression;
       * mixed: colour maps ETC1S at quality 128, the other maps as in UASTC.
     * The source is the WebP images decoded from the shipped `baked.glb`, so the loss is measured against what ships now. Figures cover the 107 images of `baked.glb`. `roof.glb` adds 7 more (37 MB RGBA8 in the full profile).

       | 118 m², `baked.glb` images | Full, WebP (shipped) | Full, UASTC | Full, mixed | Light, WebP (shipped) | Light, UASTC | Light, mixed |
       | --- | --- | --- | --- | --- | --- | --- |
       | Texture bytes | 16.2 MB | 86.6 MB | 59.4 MB | 2.6 MB | 20.8 MB | 13.0 MB |
       | GPU memory with mips | 504 MB RGBA8 | 126 MB BC7 | 126 MB BC7 | 134 MB RGBA8 | 33.5 MB BC7 | 33.5 MB BC7 |
       | Colour-map PSNR, median / worst | – | 49.9 / 39.8 dB | 36.3 / 26.8 dB | – | 51.2 / 39.2 dB | 36.7 / 27.3 dB |
       | Normal-map PSNR, median / worst | – | 45.3 / 32.6 dB | 45.3 / 32.6 dB | – | 47.9 / 33.1 dB | 47.9 / 33.1 dB |
       | Encode time | – | 752 s | 605 s | – | 185 s | 138 s |
       | Transcode to BC7 | – | 2.6 s | 2.5 s | – | 0.7 s | 0.7 s |

     * **GPU memory.** BC7 has a fixed rate of 1 byte per pixel, so the transcode only confirms the earlier estimate: a quarter of RGBA8. BC7 is what three.js's `KTX2Loader` (0.187) would upload on this machine. Chrome on the Intel UHD exposes BPTC and S3TC but not ASTC or ETC, so both codecs transcode to BC7.
     * **Download.** The texture payload grows 3.7–8× over WebP. In the full profile `baked.glb` would grow from 31.0 MB to about 74–101 MB. That size is derived: no KTX2 glb was built.
     * **Look.** In the 2× crops, UASTC cannot be told from the shipped WebP, the worst-scoring maps included: gravel normals at 32.6 dB and leafy-grass colour at 39.8 dB. ETC1S visibly blurs and blocks detailed colour maps; leafy grass is the worst at 26.8 dB.
     * **Conditions.**
       * Encoding ran in Node 22 as single-threaded WebAssembly, four runs in parallel, so the encode times are contended.
       * The transcode time was measured in Node, not in a browser.
       * PSNR is over RGB of the mip-0 RGBA32 transcode, not of the BC7 blocks.
     * **Verdict: not worth applying now.**
       * The light profile in plain RGBA8 (134 MB) already comes close to the full profile in BC7 (126 MB). It needs no viewer change and keeps `baked.glb` at 17.4 MB instead of 74–101 MB, though it is softer in close-ups.
       * KTX2 pays off only if GPU memory, not download size, becomes the limit on target devices.
       * Applying it needs `KTX2Loader` and its transcoder in the viewer, which is a viewer change.
     * **Not measured:**
       * UASTC with RDO (smaller files at some loss);
       * first-frame time and real GPU memory in a browser;
       * the look in the scene.
6. **96 and 160 m² regenerated** with the same pipeline and defaults; hashes unchanged.

   | House | Bake | Total build |
   | --- | --- | --- |
   | 96 m² | 267 s | 328 s |
   | 118 m² | 323 s | 515 s (measured while another bake was running) |
   | 160 m² | 207 s | 266 s |

   Curtain panels are left out where furniture stands in front of the window: 3 panels in the 96 plan (rooms 2, 5 and 7, one each) and 8 in the 160 plan (two each in rooms 5, 7, 8 and 9).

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

Intel UHD (ANGLE D3D11), system Chrome, Blender 4.3.2. The four bundles and the runs above the factory row were made before the last packing fix in `export_pbr.py`. That fix only acts when the first packing attempt fails, which happens at small atlases, so full-size output does not change: a full-size 96 m² rebuild on the committed code packs at 4 px on the first attempt with the same 76,294 faces, and its lightmap matches the shipped one (mean 64.29 in both, largest per-pixel difference 3/255 from render noise, lightmap scale equal to six significant digits).

| Test | Result |
| --- | --- |
| `check-nav` 96 / 118 / 160 / 118-light | 64 / 81 / 100 / 81 routes, no problems; 13 / 22 / 25 / 22 colliders |
| `test-viewer` | pass |
| Legacy compatibility (old 118 bundle in this viewer, GPU) | 8/8 frames byte-identical to the `eac9236` baseline; packaged legacy HTML byte-identical |
| `browser-qa` GPU, 118 | pass. Ready in 7.5 s at 1280 px and 4.1 s at 390 px; 0 network requests, 0 errors |
| `photo-qa` 96 / 118 / 160 / 118-light | first frame 3.8 / 3.4 / 4.3 / 3.0 s; walk 114 / 91 / 107 / 116 fps; 42 / 61 / 44 / 61 draw calls; no errors |
| Staged integration, this branch's bundles against `../IRGE` (`45199bd`) and `../IRGE-backend`, final harness | exit 0. First frame 2.5 / 2.2 / 2.0 s through the UI and 1.5 / 1.8 / 1.6 s through the API (96 / 118 / 160). A corrupt digest fails closed; the pitch makes zero viewer requests; offline packs OK |
| Same, with the light-profile 118 bundle staged in place of the full one | exit 0. 118 m² first frame 1.1 s (UI) and 0.8 s (API); 96 and 160 as above |
| Factory fresh build (`IRGE_FACTORY_ENGINE=pbr`, `--blender`) | exit 0. Fresh 96 m² variant built in 47.6 s, lit lightmap; same-offer retry opened verified assets; WASD crossed the entrance; all API, UI, digest, pitch and offline checks pass |
| Frozen viewer `22b9c9d` renders the final 118 bundle | `package-viewer.cjs` from `../IRGE-pbr-integration` + `photo-qa`: first frame 3.4 s, walk 95 fps, no errors |
| Staged integration against the frozen frontend `22b9c9d` (`../IRGE-pbr-integration`, read-only) | partial. That page opens on a landing screen with the intake behind «Ответить на вопросы»; the harness now opens it from there when the intake is hidden. 96 m²: every UI and API check passes (first frame 7.9 s UI, 2.9 s API). 118 m²: match, resolve, three verified downloads, cutaway, walk, room selection and same-plan 2D pass; the next, UI-only check (choosing another plan variant must call `/api/houses/resolve`) gets no request from this frontend within 20 s, and the harness stops there, so 160 m² is not reached. The frozen checkout was not modified |

## Known limits

* Not photographic (see the verdict at the top).
* Highlights and window bloom are weaker than the lab reference: bedroom and kitchen p95 is 188–190, against 253–255.
* The light profile visibly softens close-up textures.
* KTX2 was measured on the textures only, not applied: no viewer loaded a KTX2 bundle.
* 11 curtain panels are left out: 96 rooms 2, 5 and 7; 160 rooms 5, 7, 8 and 9.
* The 118 build time was measured under contention.

## Fallbacks

* `22b9c9d` (integrated PBR release) is untouched in `../IRGE-pbr-integration`.
* The `eac9236` bundles and viewers stay in `build/package/irge-photoreal-eac9236`.
* The legacy `export.py` path and the `examples/` bundles are unchanged.
* Without `IRGE_FACTORY_ENGINE=pbr`, the factory still uses the old exporter.
