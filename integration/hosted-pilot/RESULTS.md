# Local acceptance, December 9, 2026

Scope: the isolated V1 controller, invite-only browser, outbound worker protocol, verifier and private persistence from competition tag `irge-competition-7e4a9d3`. The loopback test sends real HTTPS through a local TLS reverse proxy. Browser checks use desktop Chromium and a 390 px touch context with software WebGL2. No new Blender process was started.

| Synthetic questionnaire | Catalog plans | Genuine Pilot 6 plans | Detailed results | Verified delivery |
| --- | ---: | ---: | ---: | ---: |
| 72 m², two bedrooms, one bath, utility | 0 | 5 | 5 previously validated exact bundles | 25 files, 148,433,575 bytes |
| 85 m², two bedrooms, one bath, no utility | 3 | 2 | 5 previously validated exact bundles | 25 files, 161,875,355 bytes |

Each request ran real planning against the pinned Pilot 6 checkpoint, followed by uploading the existing matching scene and preview bytes through the same HTTP transport used by the worker. This verifies the planner and control plane; actual remote Blender and Chrome worker execution still requires a cold-run slot. In the final HTTPS pass with the versioned viewer, planning plus durable admission took 1,098 ms and 800 ms, respectively. These local times include no render time and are not a hosted performance estimate.

Passed checks:

- Two distinct five-house offers with the catalog-first cap and exact frozen checkpoint provenance. Reposting an identical request preserved the offer and job IDs. A conflicting payload and a second concurrent offer were rejected. The customer quota held.
- Third-party origin, invalid or reused invitation, unsigned worker, incompatible worker, fresh intake while offline, cross-customer offer read, retry and all 50 cross-customer asset reads were denied. Logout invalidated the session. The API rejected photos and unknown private fields.
- Simulated worker interruption expired the attempt while a job reported baking. After an API restart, replacement worker claimed the same job ID with a new lease. The stale attempt could not publish. Two explicit retries yielded one job; re-sending completion returned the prior asset version.
- A corrupt staged preview was rejected. Tampering with a published preview lowered the verified ready count and withheld its asset descriptors. Restoring the original bytes restored readiness. After a second restart with the worker offline, both offers reopened, all 50 downloaded bytes matched SHA-256, and the same files supported conditional and range reads. SQLite integrity check passed.
- Chromium opened the exact private lightmapped scene and switched to walk at 1440 px and 390 px touch. Each opened model fetched exactly three owner-scoped files through the versioned routes. The iframe reported the matching geometry hash and asset version. Unauthenticated iframe requests returned 401. Another owner, a wrong version, and the removed geometry-only asset route returned 404. The paired files reproduced Engine's SHA-256 values, passed five Node tests and rejected a mismatched adapter at startup. The unchanged CORE competition launcher separately returned the original five Q72 variants and continued to reject fresh generation.

Remaining acceptance is two uncached end-to-end Blender executions under the released worker client, a real process interruption on the approved remote GPU host, HTTPS from a second network, hosted storage restore/redeploy and owner approval of onboarding and retention. See [hosting options and indicative operating costs](HOSTING.md).
