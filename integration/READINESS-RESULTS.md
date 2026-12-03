# IRGE readiness verification

December 3, 2026. The readiness build used the frozen eac9236 asset bytes and 87304cc backend. The competition tag resolves to 22b9c9d. The original ZIP hashes and contents were checked. No Graphics Lab work-in-progress assets were served.

## Readiness results

- The current integrated Chromium suite passed on Windows with Chrome 158.0.8127.89 and Intel UHD through ANGLE/D3D11. It checked all three exact 96, 118 and 160 m² offers, downloaded and verified all nine PBR assets, and exercised desktop and touch walking, collisions, roofs, rooms, orbit, flight and floor plan. The 118 m² customer journey verified comparison, lot placement, budget, export, manual fallback and automatic fallback for a changed asset.
- All six rebuilt standalone PBR and reference packs passed the geometry, room and roof checks with zero HTTP requests. The room checker passed 27 viewpoints and 245 collision-checked routes. All 18 executable existing Node suites passed.
- The unchanged stage server passed default → reference → default through a local HTTPS reverse proxy for all three houses. Each resolve returned the chosen plan and each asset body matched its published SHA-256. The test checked MIME types, variant headers and no-store behavior. This was a local staging rehearsal.
- In Edge 158.0.4370.45 the HTTPS recovery test preserved the 118 m² cutaway after a restorable loss. Permanent loss went from PBR to the verified reference and then to the technical view of the same house. Retry reopened PBR. The packaged PBR file exposed a retry after a permanent loss and reopened the same house with zero HTTP requests.
- The new asset intake checker accepted the frozen three-house manifests and rejected both a byte-altered roof and a wrong geometry identity. The pending art direction has no separately published three-house checksum set to test.

## Texture memory and performance

| Area | Frozen → readiness touch textures, estimated MiB | Readiness desktop first frame | Readiness touch first frame |
| --- | --- | --- | --- |
| 96 m² | 359 → 228 | 4.95 s | 1.64 s |
| 118 m² | 403 → 258 | 4.72 s | 1.93 s |
| 160 m² | 383 → 245 | 2.49 s | 2.56 s |

The short desktop movement samples measured 64–86 FPS. The touch samples reached the workstation's 144 Hz sampling ceiling. Desktop texture estimates remained 468–512 MiB. The touch estimates fell 36–37% with the 768 px material cap. The figures cover estimated scene texture bytes and exclude transient image decode and GPU driver allocations. Antialiasing stayed enabled after the no-antialias trial showed visible stair-stepping. The authored light atlas, verified file bytes and room probes were kept. Chrome recovered in 1.85 s and HTTPS Edge runs recovered in 2.72–3.52 s. Both tests requested restoration after 300 ms. The touch tests were emulated. Phone frame rate and peak memory remain open.

## Inherited browser failures

| Legacy case | Earliest failure | Impact on competition |
| --- | --- | --- |
| qa-budget-compare.py, qa-cross.py, qa-site-photo.py | Clicked the hidden text entry inside the guided modal from the landing page | The actual entry is the quick brief or the guided opener. Modern browser tests exercised comparison, lot photo, budget and export from the current flow. |
| qa-compare.py, qa-wizard.py | Expected the modal open at navigation or attempted to select “Четверо” before opening it | The current questionnaire passed at 390 and 1440 px. |
| qa-cinema-demo.py | The earlier run stopped at the film dialog. The current staged rerun reached its zero-API assertion after the film, matching plan, ZIP and stored-brief checks. | The two observed POST bodies contained only the fixed 118 m² demo fixture. The stored brief was preserved. The competition pitch path made zero viewer or API requests. |
| qa-panorama-motion.py, qa-panoramic-walk.py | Expected the old panorama source or tour dialog in the current demo route | The live route loads the exact 3D model. The fixed pitch still passed its exterior, entrance and living-room sequence. |

The same eight Python scripts failed on the unchanged frontend release candidate ba0ef34. The dedicated Python pitch case passed served and offline at 320, 390 and 1440 px, with the exact plan and engineer ZIP. The current 3D journey and fixed pitch have their own passing tests.

On the frozen static checkout, the combined legacy Chromium suite intermittently timed out at the questionnaire, a fault-injection case or the 1440 px pitch when served by the Python fixture. A targeted rerun logged a refused local script request from that server. The 404 fallback passed three isolated attempts and the pitch passed all three widths in isolation. Serving the same frozen files with a local Node static server gave all 16 passes, including offline pitch. The server comparison links the observed timeouts to the test setup. The original timeout logs do not establish the exact cause of every occurrence.

Hosted production and physical phones were outside this run. The competition team should use the actual display browser and network for its final pitch rehearsal.
