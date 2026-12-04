# IRGE premium asynchronous generation

This local-only candidate builds from the unmodified CORE `73d432a56f50e40e09c916fe608f54581876eb9e` onboarding bundle and preserves Pilot 6 GRU `1e4d4b4313bbf224bc0c56a0993d2b2c30207f90246eafb8f0179315ce1e59b4`, exact HouseSpec, renderer `5f136af` and the separate planner databases. The accepted archives and public deployment are separate.

## Launch and restore

```powershell
node integration/premium-async/stage.cjs <extracted-73d432a> <new-local-directory>
Set-Location <new-local-directory>
node start-local.cjs --demo
node start-local.cjs <Blender-4.3.2-executable> <short-isolated-data-directory>
```

The two invocations are alternative modes. The demo opens the onboarding landing page and can load the rehearsal at `/?competition=rehearsal` or the exact prepared gallery at `/?competition=1`. It owns no Blender generation worker. The fresh intake path requires the normal launch. Both the actual Factory process and the independent Chromium capture process must advertise the current launcher identity. The capture process checks WebGL2 before advertising. The readiness markers expire after a crashed or disconnected process. Logs identify each failing process. On Windows, transient heartbeat file sharing errors are retried without terminating an already-running render. Use one Blender GPU worker with the existing full 2048 px, 256-sample OptiX renderer and software previews. An openable saved offer uses the same data directory and planner mode as its original launch.

## Wire contract

- `GET /api/generation-health` returns `{mode, blender, capture, canSubmit}`. Readiness is tied to the current launch. `POST /api/plans/match` in demo returns HTTP 409 `demo_read_only` for any request other than its exact persisted Q72 offer. A new live request without both workers returns HTTP 503 `generation_workers_unavailable`. An existing exact offer remains readable while either worker is offline.
- The standard successful live match adds `premium` with a resume token, state (`pending`, `partial`, `unavailable`, `ready`), counts, per-plan job stages, failure/retry information and a timing estimate when meaningful. A detailed home counts as ready once its exact models, asset version and both verified views are available. The identifier passed to `/api/houses/resolve` remains the same saved `offerKey` and `planId`. Planning provenance still comes from the saved row.
- `GET /api/premium-offer` uses an `Authorization: Bearer <token>` header and returns the same saved request, offer, live statuses and readiness summary. The 256-bit opaque resume URL fragment expires after 30 days. The browser removes it after reading and saves it locally. The token is stored by digest for lookup and does not encode email or brief data. Keep copied links private. The bearer and database are local-only. A hosted deployment would require authenticated customer ownership, HTTPS, and a privacy policy for retention.
- The progress page can survive page close or service restart. It shows verified model/preview readiness. No technical-view action or primitive render is presented in the customer path. If only some models complete, each unavailable row remains explicit and only complete variants can be opened.
- Remaining time uses the queue ahead of the last requested render, elapsed time for the active render, the recent renderer median and upper sample, and the measured Q72 capture baseline. It is suppressed while readiness is blocked or workers are offline. Fresh hosts seed the estimate with five measured full-quality durations. Each successful Factory commit adds a local renderer duration sample. The estimate is a range, not a deadline.

## Optional local notification

Set `IRGE_DEVELOPMENT_OUTBOX=1` before live startup. The optional consent form sends `POST /api/premium-offer/notification` using the bearer and `{email, consent:true}`. Missing consent or malformed email returns 422 without a stored address. When all persisted entries simultaneously have verified PBR files and previews, the application adds one `premium_outbox` record keyed by offer. Deduplication is durable across API restart. A later sender would consume that idempotent record through a provider accepted for the deployment, with an approved HTTPS origin and explicit retention policy. This candidate makes no provider calls. A record in the outbox does not indicate email delivery. The accepted Q72 assets and verifier use synthetic addresses only.

## Reproduction and performance limits

```powershell
node integration/premium-async/verify-guards.cjs <staged-release> <prepared-Q72-data> <new-test-directory>
node integration/premium-async/verify-browser.cjs demo http://127.0.0.1:18790 <staged-release> <evidence-directory>
node integration/premium-async/verify-browser.cjs submit http://127.0.0.1:18913 <staged-release> <private-evidence-directory>
node integration/premium-async/verify-browser.cjs pending http://127.0.0.1:18913 <staged-release> <private-evidence-directory>
node integration/premium-async/verify-browser.cjs finish http://127.0.0.1:18913 <staged-release> <private-evidence-directory>
```

These checks run from the source branch. The tests use a synthetic 85 m² written questionnaire. The private evidence directory contains a reusable bearer and must stay outside Git or release archives. To repeat only the completed-offer check without rendering, start the API by itself with the same offers, Factory and preview directories, `IRGE_PREMIUM_MODE=live` and a fresh `IRGE_LAUNCH_ID`. Keep the same `IRGE_LEARNED=1` and `IRGE_LEARNED_MODEL=pilot6` from the test. The `offline` verifier takes the same remaining arguments as `finish` and checks that both workers are offline and all 25 files retain their original SHA-256 values.

Unchanged Q72 profiling shows baking and denoise are the largest costs, followed by exported textures. The existing encode-cache A/B verified 108 exact embedded WebPs across cache-off, verify and warm. The pinned `5f136af` renderer explicitly disables Cycles adaptive sampling and bakes at 256 samples. Adaptive sampling would change the lightmaps. A promotion needs a controlled same-geometry comparison of illumination and navigation across representative rooms. The encode cache belongs to the separate Graphics Lab exporter. It measured a 5.6 s export saving in one full-quality A/B and stays disabled here. The live path reuses only exact versioned PBR bundles and previews. The current acceptance retains one serial OptiX worker and the existing geometry and quality gates. See [the performance evidence](../pilot6-five/PERFORMANCE.md).
