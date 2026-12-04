# Local 85 m² acceptance, December 4, 2026

CORE onboarding package `73d432a`, frozen Pilot 6 checkpoint `1e4d4b43`, exporter `5f136af`, and 3D Engine navigation `aa720b2`. Blender 4.3.2 used one serial OptiX worker, full WebP materials, 256 samples, and 2048 px illumination atlases. Chromium captured the previews with software rendering.

- Written intake through the ordinary browser questionnaire saved the synthetic 85 m² request in 947 ms. Three alternatives came from compatible catalog plans and two from Pilot 6. All five exact geometries needed their own detailed render. The run started from empty offer and Factory databases.
- A Windows file-sharing error during replacement of the readiness marker interrupted the first render. The worker now retries transient sharing errors. The same five IDs persisted and the interrupted job was explicitly retried under its original ID. Chromium touch mode reopened the in-progress offer after restart and made zero model downloads. The gallery first reported 5/5 after 1,310.440 s including the interruption and recovery. An observed 4/5 status reported a 148–231 second estimate from four local renderer samples and the measured Q72 capture baseline.
- Downloaded 15 scene files and 10 WebPs. All SHA-256 values, exact HouseSpecs, preview version bindings and per-row provenance matched. All 25 returned HTTP 304 on revalidation. Chromium opened the full gallery and the first exact lightmapped scene in walk mode. The Engine gate checked 180 routes and 50 furniture approaches. After an API-only restart, Chromium touch mode reopened all five ready alternatives and all 25 checksums matched again. Both SQLite integrity checks returned `ok`.
- The demo landing and rehearsal stayed on their respective URLs. Chromium touch mode opened the explicit prepared gallery. A fresh demo request returned 409. Normal intake without both current workers returned 503 with worker status. A recent lease from another launcher still reported offline through `/healthz`, `x-irge-generation` and `/api/generation-health`.
- The outbox recorded zero notifications while rendering and one after all required files were verified. Tests covered missing consent, an invalid bearer, duplicate consent and server restart. The result represents a local development record. External email delivery requires an authorized provider and its own delivery test.

## Measured Factory and capture times

Seconds from actual logs and durable artifact metadata, rounded to one decimal. Verification and the SQLite commit are independent. Some smaller render work is outside the listed phases. glTF calls include material image encoding.

| Geometry prefix | Prep and UV | Cycles bake | Denoise interval | glTF calls | Blender total | Verify | Preview capture |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `054bdf0d` | 24.1 | 56.8 | 4.8 | 110.4 | 213.9 | 0.6 | 14.8 |
| `27184a07` | 99.3 | 86.5 | 28.6 | 35.3 | 278.1 | 0.6 | 14.2 |
| `2e2b9163` | 22.6 | 64.3 | 4.7 | 26.2 | 123.2 | 0.4 | 12.6 |
| `4c4f0ba9` | 19.5 | 56.0 | 3.5 | 25.9 | 110.6 | 0.4 | 13.1 |
| `ef5edc54` | 19.2 | 74.2 | 4.5 | 26.6 | 141.7 | 0.5 | 12.7 |

Publication commits took 3–19 ms. Preparation, bake and denoise dominated the slowest full export. A separate house spent 110.4 seconds in glTF. The logs measure the delays without identifying a causal regression for either outlier. The previously verified Graphics Lab cache cut one same-house glTF export from 27.6 to 22.0 seconds and matched 108 independently checked WebP payloads. Its exporter and cache remain outside this release. Adaptive baking changes lightmaps and awaits a quality-controlled comparison. Exact published scene and preview reuse is active and covered by the offline replay above. [Previous performance evidence](../pilot6-five/PERFORMANCE.md)
