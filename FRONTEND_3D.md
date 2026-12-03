# IRGE frontend 3D handoff

Frontend branch `codex/irge-frontend-3d` starts at stable pitch commit `e0b0aa5`. Backend & AI integration was verified against `codex/irge-backend-ai-integration` at `87304cc`.

## Run the integrated preview

Use the Backend & AI checkout and a folder containing the verified factory archive's `examples` directory. Run the frontend preview from this checkout.

```sh
node qa-integrated-preview.cjs ../IRGE-backend ../.irge-factory-reference/examples 8088
```

Node.js 24 provides SQLite directly. On Node.js 22.22.3, use `node --experimental-sqlite`. The preview serves the frontend and viewer from this checkout and dispatches same-origin `/api/` requests to the Backend & AI server with a disposable, in-memory database. The archived example files stay in their original folders. In the preview, submit “Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.” Select the verified house and switch between the 2D plan, exterior, roofless dollhouse, and walkthrough.

The browser-only build keeps its matching and technical views. The exact frozen control house remains available at `/?demo=118&view=3d`. The stable pitch is `/?demo=118&pitch=1`. Run `python package_offline.py` with UTF-8 enabled to rebuild `IRGE - Субботний показ.html` for the three-stop offline pitch.

## Shared contract

The frontend retains the match response's `key` and the selected `rows[].id`, then sends `{offerKey, planId}` to `POST /api/houses/resolve`. The selected row's plan drives the 2D drawing, technical 3D and engineer export.

For a successful response, the frontend compares the row ID, locally computed canonical SHA-256, geometry version `irge-pano-geometry-v1`, and the `irge.house-spec/1` hash and selected plan. An `asset` response supplies an `irge.house-assets/1` manifest. The same-origin 3D iframe receives that selection through the 3D Engine's message interface and verifies the HouseSpec, geometry and checksums for the model, roof and illumination. The frontend reveals the iframe after the renderer reports a ready frame with the matching full hash. Changing the selected plan clears the previous viewer and cancels or disregards in-flight work.

For `generation_required`, the UI explains that the scene needs preparation and offers to check availability again. For `generation_unsupported`, it keeps the technical view and walk mode. Lookup errors, incorrect identities, download errors, and renderer failures also keep the technical view of the selected plan. The worker owns generation and registration.

The `viewer/` directory uses the 3D Engine workstream's host adapter and byte-preserved build outputs. `irge.html` is the hosted viewer and `irge-118.html` is its packaged 118 m² scene. The bundled geometry uses SHA-256 `1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406` and an existing synthetic detailed model. The backend examples use the archived, checksummed factory assets. The renderer, navigation, source geometry, and Blender pipeline are owned by 3D Engine. Existing internal storage and concept schema identifiers remain compatible.

## Release requirements

- Serve the frontend, both viewer HTML files, the `viewer/irge-host.js` adapter, and the Backend & AI routes on the same origin. The current stable Vercel pitch deployment is separate from the local integration preview.
- Configure Backend & AI with the verified asset directory and its matching/resolve service. The current renderer uses the registered cross-hall assets. Other layouts use technical 3D until their assets are available.
- Workstream coordination used the Backend & AI integration guide and schema, the 3D Engine source and its hosted build, and browser verification against both. The app rejected direct messages to the workstream chats under its approval policy.

## Verification

Use Playwright with a Chromium-family browser. Set `CHROMIUM` to a system Chrome executable if needed.

```sh
node qa-result-views.cjs --integration http://127.0.0.1:8088
node qa-result-views.cjs http://127.0.0.1:8087
node qa-result-views.cjs --public "https://irgekz.vercel.app/?demo=118&pitch=1"
```

Port 8087 serves this directory as static files. Start the integrated preview with a fresh in-memory database before a full test run so the matcher's history does not affect the available generated candidates.

- Chrome 158 passed all eight real-API browser cases. The 118 m² result was opened at 390 and 1440 px, including a walkthrough through the entrance using touch or WASD. The 96 and 160 m² results opened at 1440 px. The same run verified pending generation, an unsupported layout, a tight plot, missing assets and retry, HTTP 503, a mismatched geometry hash, and a changed GLB byte.
- All 16 static browser cases passed. They covered the frozen demo, ordinary browser-only requests, the existing questionnaire, land-photo preview, budget and engineer export, plus the served and offline pitch. The pitch ran in a fresh Chrome process after the 3D failure-path checks.
- The public pitch passed at 320, 390, and 1440 px. Each run opened the courtyard, entrance and living room, then the 2D plan and engineer ZIP.
- All 19 repository `test*.cjs` suites passed with Node.js 22.22.3 and experimental SQLite. The two legacy assistant mocks supply the document and URL expected by the original bootstrap.

The static browser log, real-API browser log, and screenshots are under `qa-tools`.

## Changed files

- `app.js`, `index.html`, `onboarding.css`, and `tour.js` implement the result views, resolve API and technical fallback.
- `viewer/irge.html`, `viewer/irge-118.html`, `viewer/irge-host.js`, `viewer/THREE-LICENSE.txt`, and `.gitattributes` bring in the 3D Engine builds.
- `qa-integrated-preview.cjs`, `qa-result-views.cjs`, `test-match-retry.cjs`, and `test-saved-variant.cjs` verify integration and compatibility.
