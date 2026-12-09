# IRGE V1 customer display

The baseline is CORE's competition tag `irge-competition-7e4a9d3`, commit `7e4a9d374b0b7e4f5e782c0c6d645a4377bb9579`. The international candidate uses the same verified scenes, identity checks, application shell, and solver.

## Contract

- Use `?lang=en&units=imperial&currency=USD` for an explicit US pilot entry. Use `?lang=ru&units=metric&currency=KZT` for the original Russian experience and `?lang=kk&units=metric&currency=KZT` for the supported Kazakh surfaces. Untranslated Kazakh strings fall back to the original Russian wording. Language, units, and currency remain independently selectable.
- Defaults preserve the Russian competition entry when no preference exists. A first explicit English visit defaults to imperial and USD. Settings are browser-local and also encoded in the URL. A settings reload can restore an active intake, pending offer, or confirmed project. A browser-reload cannot restore a selected local photo before it is submitted.
- The unit boundary is the interface. Geometry, HouseSpec hashing, GLBs, offers, and engineering coordinate files remain metric. Use the international foot, exactly 0.3048 m. Display whole square feet and the nearest inch. Convert custom square feet to the nearest supported whole m². Convert decimal feet or feet-and-inches building limits to two decimals in meters. Plan dimensions are preliminary. [NIST conversion table](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b9)
- Rates are user inputs. USD rates use the unrounded footprint in square feet and require a region for an intake estimate. KZT rates use its footprint in square meters. A currency change opens the separate stored inputs for that currency. There is no market-rate lookup, foreign exchange, or automatic regional adjustment. The figures cover only the costs included in the contractor rates. Display uses whole currency units and split ranges round outward.
- The prepared Q72 offer is available through `?competition=rehearsal` or the explicit prepared-demo link. The normal customer entry opens consultation and never opens the demo offer on its own. A local competition build is read-only for new jobs in demo mode.
- The offer counter uses existing server readiness. Retry is offered when permitted by the current job response. The loading UI preserves the current project and shows saved or recoverable state on interruption.

## US terminology

Use story, building footprint, separate bedroom, bathroom, mechanical room, lot, walk-through, exterior, cutaway, structural shell, weather-tight shell, and estimate. The attached layout does not measure livable floor area. The concept package is preliminary and requires professional review and approved construction documents.

## Future screens

| Surface | Entry and layout | States | Wire-up gate |
|---|---|---|---|
| Invite access | One centered card over the existing landing image. Heading “Access your IRGE pilot.” An invite-code field and a single Continue action. Legal and support links below the card. | Pending, accepted, expired or invalid invite, retry after connectivity loss. The accepted state links to Saved projects or Start a project. | An approved integration with `POST /api/pilot/invitation` and session-backed project access. Cookie management stays in the backend. |
| Account / project access | Existing Saved projects entry, with local and account-backed groups only when both actually exist. A recently opened project at the top. Show the local-to-account transfer state only after an actual successful save. | Signed out, invitation accepted, loading, empty, offline, session expired, access denied. | Project read, list, and session ownership contracts tested end to end. |
| AI Architect | Reuse the existing project-side drawer. Header shows the exact selected concept and revision. The main panel has an editable request, a proposed change with the impacted rooms and constraints, and separate Apply and Dismiss actions. | No tool support, proposal pending, proposal ready, schema validation failure, approval required, saved revision. Distinguish suggestions from persisted changes. | Server capabilities and revision APIs for the proposed operation, explicit approval and identity checks, and acceptance showing the new exact geometry and asset binding. |

The current project-side assistant edits supported brief fields through existing client logic. Open `future-direction.html` for two noninteractive interface studies. Account access and AI revision proposals have no runtime controls in this branch.

## Hosted pilot mapping for CORE

The approved competition runtime uses its existing premium routes. An invitation-backed hosted client can first submit the invitation and let the service set its HttpOnly cookie, then read `GET /api/pilot/status`. Submit the same canonical metric brief via `POST /api/pilot/offers`; restore storage with the existing offer identifiers through `GET /api/pilot/offers` and `GET /api/pilot/offers/:offerId`. A hosted client should report 503 as preparation paused, 429 as the invite quota reached, 422 as a brief validation issue, 409 as a conflict with the current operation, and 404 as unavailable to this session. For detailed 3D, the Engine companion (`268373c6488ca7a42176ddb7f544159ae86254e2`) uses `GET /api/pilot/offers/:offerId/jobs/:jobId`. Check the selected row's geometry hash and asset version, then pass `{...exact, offerId}` with the original server asset URLs to the paired same-origin mount. The hosted routes are a separate workstream and are outside this competition-based candidate.

## Local verification build

Run from this branch's source checkout in PowerShell. Replace the first argument with the extracted CORE release directory and choose a new output directory.

```powershell
node integration/international/overlay.cjs 'C:/path/to/extracted-competition-release' 'C:/path/to/new-international-candidate'
Set-Location 'C:/path/to/new-international-candidate'
$env:PORT='19152'
node start-local.cjs --demo
```

Normal first visit is `http://127.0.0.1:19152/?lang=en&units=imperial&currency=USD`. The labelled Q72 rehearsal is `http://127.0.0.1:19152/?competition=rehearsal&lang=en&units=imperial&currency=USD`. The overlay checks the recorded competition source and keeps the copied assets, renderer, and server. Demo mode accepts only the prepared rehearsal brief.

Run the following from the source checkout with the candidate already serving. Use an installed Playwright module path, which must support the local Chrome channel. The `record` mode also uses Playwright's video recorder. Set `IRGE_QA_LOT_PHOTO` to the extracted package's `demo-photo/stubble-field.jpg` to include the exact-scene lot check and PNG export.

```powershell
node integration/international/test.cjs
node integration/international/verify.cjs 'http://127.0.0.1:19152/?competition=rehearsal&lang=en&units=imperial&currency=USD' 'C:/path/to/node_modules/playwright-core' 'C:/path/to/browser-evidence' 1440 record
node integration/international/verify-status.cjs 'http://127.0.0.1:19152' 'C:/path/to/node_modules/playwright-core' 'C:/path/to/status-evidence'
```

The journey verifier supports 390 and 320 px touch emulation. Controlled preparation status responses in `verify-status.cjs` exercise the existing browser API contract without dispatching any jobs.

## Private hosted client

For the separate private build, serve the international frontend with `data-hosted-pilot="true"`, `data-plan-server="enabled"` and `data-asset-variants="enabled"` on `html`. Load `pilot-client.js` immediately before `app.js`. Omit the competition, old premium browser, and standalone catalogue scripts. CORE owns the hosted server, selected-version export, CSP, static allowlist, and packaged pair. Keep that packager's versioned viewer `HEAD` and `GET` available to a signed-in owner.

The hosted client uses a same-origin invitation and an HttpOnly session. Saved offers come from the owner-scoped list. Opening an offer restores its server-confirmed identity when available. Approving an option waits for `POST /api/pilot/offers/:offerId/selection` to confirm the exact job ID, asset version and geometry before opening the personal workspace. The current offer ID is carried in the URL. The current browser tab keeps budget inputs in memory. They are not in the saved offer or the export. Hosted custom footprint entries can retain decimal square metres. Imperial input converts at the UI boundary using the exact international foot, rounded to four decimal places in m².

The older montage library only accepts competition asset URLs. Hosted Land photo inputs and the montage tool are gated. Enable `data-hosted-lot="true"` only with an independently verified private montage bundle using the exact scoped profile and bundle version. Footprint limits and rotation remain available in the hosted questionnaire. The competition keeps its existing Land workflow.

`verify-hosted.cjs` exercises a separate loopback server with the CORE private implementation, frozen release, verified viewer pair, and two previously approved synthetic five-house offers. It copies the input database and asset tree into a new output directory. Use only synthetic acceptance inputs, and share the screenshots and summary rather than the private QA store.
