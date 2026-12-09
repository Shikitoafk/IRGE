# IRGE interactive viewer

The browser source in this directory comes from the verified 3D Engine snapshot `a9e106a`. The frontend owns the viewer controls, camera modes and integration in this copy. The 3D Engine workstream supplies geometry, materials, lighting and scene bundles.

Build from the project root with Node.js 22:

```sh
npm ci --prefix viewer/source
node viewer/source/package-viewer.cjs hosted - viewer/irge.html
node viewer/source/package-viewer.cjs html viewer/irge-118.html viewer/irge-118.html
```

The second build reuses the assets embedded in the checked-in 118 m² viewer. Staging serves `viewer/irge.html` for backend-selected assets. Register a new bundle through the existing backend manifest and asset routes. A matched plan must resolve to the same geometry hash in the selected plan, HouseSpec, manifest and viewer handshake. Keep the checked-in 118 m² viewer available for the standalone demo. Rehearse the pitch and offline export separately after any viewer update.

## P0 hosted viewer pair

```sh
npm ci --prefix viewer/source
node --test viewer/source/contract.test.cjs viewer/source/host.test.cjs viewer/source/navigation.test.cjs
node viewer/source/package-viewer.cjs hosted-pair - <new-output-directory>
```

Install the built `irge.html` and matching `irge-host.js` together. The parent supplies `assetVersion` in the iframe URL when the resolver advertises it. The iframe recomputes the `irge.pbr-bundle/1` identity from the HouseSpec geometry hash and model, roof and illumination digests before requesting bytes. The ready message echoes the verified version. Unversioned competition and reference selections retain the existing geometry-only route and three-file integrity checks.

The owner-only pilot passes the selected offer ID alongside the resolver response, for example `mount(container,{...exact,offerId},{expectedHash:row.geometryHash})`. Keep the resolver's asset URLs intact. For a private selection, the offer ID, job ID and asset version must match every same-origin descriptor and its file role. The pilot server admits the authenticated iframe route with `?hash=<geometryHash>&assetVersion=<assetVersion>`. The existing authorization on the data endpoints still supplies the owner boundary. Use the same SHA tuple and descriptor checks in the client and Backend.

`integration/verify-pilot-viewer-pair.cjs` runs the pilot's local HTTPS verification with a separate temporary server-source copy and synthetic Q72/85 data. It injects the built pair, disables the legacy asset bridge in the scratch server and asserts the actual three owner-only file routes and the iframe-ready identity on desktop and touch Chromium. The release filesystem is read-only for this run. The script accepts the Backend pilot source directory, new viewer-pair directory, verified competition release directory, synthetic Q72 and 85 directories, fresh output directory and signed baseline manifest SHA. Set `IRGE_TEST_TLS_KEY`, `IRGE_TEST_TLS_CERT` and `NODE_EXTRA_CA_CERTS` for a loopback test certificate. See the Backend pilot verifier for the fixture shape. No Blender or remote service is used.
