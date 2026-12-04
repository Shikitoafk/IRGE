# IRGE · Premium generated gallery

The accepted customer release `78a9395` is the rollback point. The gallery uses the existing questionnaire, offer, HouseSpec and detailed 3D viewer. Graphics Lab materials and the Engine renderer are reused as shipped. The previews show the actual facade and furnished living room of each plan. Missing images leave the exact floor plan visible.

## Local integration

Use Node 22.22.3 or 24, Chrome with WebGL, Blender 4.3.2 and the approved CC0 assets. Assemble a new local payload with `integration/package-customer-rc.cjs` using the extracted Graphics RC `2249a38`, [Backend `4f35c33`](https://github.com/Shikitoafk/IRGE/commit/4f35c33) or its successor on `codex/irge-gallery-preview-backend`, and the exporter at `5f136af`. Keep the accepted runtime and its data separate during QA.

```powershell
npm ci --prefix viewer/source
node integration/package-customer-rc.cjs <graphics-release> <preview-backend> <new-payload> <exporter>
```

Run the API and Blender worker with the existing local launcher. Set a writable preview directory in the launcher's environment. The local gallery archive includes `previews/` with the three verified prepared Graphics RC pairs. Use that directory or copy its contents to the configured preview directory. Keep the offer and Factory data directories between runs to reuse their verified bundles.

```powershell
Set-Location C:/IRGE/new-payload
$env:IRGE_PREVIEW_DIR='C:/IRGE/new-payload/previews'
node start-local.cjs 'C:/IRGE/Blender/blender.exe' 'C:/IRGE/verified-cc0' 'C:/IRGE/customer-data'
```

Run one capture process for that output directory from the source checkout. It watches the Factory database read-only and uses the packaged IRGE viewer against a temporary loopback endpoint. It does not start new model jobs. Keep it running while creating offers. The output layout and pending marker lease are shared with Backend.

```powershell
node integration/capture-house-previews.cjs --watch 'C:/IRGE/new-payload/release/site' 'C:/IRGE/new-payload/previews' 'C:/IRGE/customer-data/factory'
```

The one-shot form takes one or more verified PBR bundle directories in place of the Factory directory and omits `--watch`. Use it for approved prepared bundles or offline backfill. Prepared bundles must match the packaged `graphics-manifests.json`. Set `IRGE_PLAYWRIGHT` to a local `playwright-core` directory only when using an existing install outside the checkout.

## Identity and lifecycle

- Capture verifies the HouseSpec file and geometry hash, checks all three source asset SHA-256 digests, and requires the detailed viewer to report the same lightmapped scene. A roof-on exterior and the verified living-room landmark are captured from the canvas, without controls or site photographs.
- `assetVersion` is SHA-256 of the UTF-8 JSON array `["irge.pbr-bundle/1", geometryHash, modelSha256, roofSha256, illuminationSha256]`. Both WebP roles are staged and published in one directory rename under `<previewRoot>/<geometryHash>/<assetVersion>/`. The manifest contains independent digests and dimensions.
- The browser compares offer/job geometry and asset version, verifies each image URL, byte length, SHA-256 digest and decoded dimensions, then replaces the exact plan. Image requests use the default PBR version. `POST /api/houses/resolve` and the three interactive assets load only after selecting the 3D action while in the gallery. Project confirmation remains a separate explicit action.
- Build readiness and preview readiness are separate. A live capture heartbeat closes the gap between the completed Blender job and the next watcher scan. A failed capture expires or records an exact failure marker. The job can still open as a valid interactive scene. No generated images or downloaded customer land photos enter the capture process.

## Verification

```powershell
node integration/verify-premium-gallery.cjs http://127.0.0.1:18789 dist/gallery-desktop
$env:IRGE_GALLERY_WIDTH='390'
node integration/verify-premium-gallery.cjs http://127.0.0.1:18789 dist/gallery-mobile dist/gallery-desktop/gallery.json
```

Use an empty Factory and offers store for the fresh browser run. The replay parameter keeps the same offer without generating duplicates. Use `IRGE_GALLERY_BROWSER=webkit` with an installed Playwright WebKit and its matching package to validate the mobile layout. On replay, `IRGE_GALLERY_BAD_PREVIEW=1` alters the image bytes and `IRGE_GALLERY_BAD_PREVIEW=version` changes the advertised version. Both checks require the exact floor plan to remain visible. The capture process writes `capture-timings.json` with bundle checking, renderer load, both shots, WebP sizes and total wall time.
