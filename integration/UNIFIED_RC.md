# IRGE unified release candidate

This branch combines the personal workspace at 0c43d271bb130eaf83c640868531056d27649bb9 with the PBR readiness release at c2085c553385f9256229fa4ec3162e3172b300f3. It uses the approved eac9236 PBR bundles, frozen Backend & AI 87304cc, and Backend’s hosted packager at 21a60b4dd3159ab6578ddf107bc5aeae3334fcaa. The original competition fallback is available from [irge-competition-pbr-22b9c9d](https://github.com/Shikitoafk/IRGE/tree/irge-competition-pbr-22b9c9d).

See [unified verification results](UNIFIED_TEST_RESULTS.md) for the actual customer journey and acceptance gaps.

## Backend handoff

Extract IRGE-Unified-RC.zip to a fresh directory. It contains the website, frozen API runtime, both render bundles per area, the Graphics Lab manifests, Dockerfile, Railway configuration and HTTP smoke test. RELEASE.json identifies the exact source inputs. No account credentials or rehearsal database belong in the package.

Run locally with Node.js 24 or 22.22.3.

~~~sh
node server.cjs
node smoke.cjs http://127.0.0.1:18789
~~~

Use a single managed HTTPS staging origin for the website, iframe and API. The approved Backend container configuration runs on port 18789 and keeps offers in /data/offers.sqlite. Attach a writable persistent volume before deploying and retain it across restarts. The lightweight /healthz route reports generation as offline. The app can return new floor-plan concepts. Only the three registered geometries have verified detailed 3D. Preserve variant request headers and response cache validators from the package.

For competition contingency, keep the existing tagged loopback demo and its offline house files on the presentation machine. The unified Node package itself can serve locally without internet. Projects and versions are stored in the current browser, and the API replays the associated offer from its SQLite store. Land imagery stays in the current tab. The land tool makes an adjustable perspective preview and downloads PNG. Budget figures use the rates supplied by the customer.

## Reproduce the package

Use a clean checkout of this integration branch and separate checkouts for the pinned Backend runtime and the pinned hosted packager. Use the archived reference examples and the three frozen eac9236 asset directories.

~~~sh
npm ci --prefix viewer/source
node viewer/source/package-viewer.cjs hosted - viewer/irge.html
node integration/check-assets.cjs /path/to/87304cc /path/to/eac9236-assets /path/to/reference-examples integration/graphics-manifests.json
node integration/build.cjs /path/to/87304cc /path/to/eac9236-assets /path/to/reference-examples
node /path/to/21a60b4/hosted/package-rc.cjs dist/IRGE-PBR-Demo /path/to/87304cc dist/IRGE-Unified-Deployment
~~~

The hosted packager requires a fresh output directory. Include the instruction file and record the pinned revisions in RELEASE.json before archiving. Start the packaged server and use its origin for verification. The browser suites use the same source checkout and the offline packs emitted by the build.

~~~sh
node dist/IRGE-Unified-Deployment/smoke.cjs http://127.0.0.1:18789
node integration/verify.cjs http://127.0.0.1:18789
node integration/verify-recovery.cjs http://127.0.0.1:18789
~~~

Use IRGE_CHROME to select the desktop Chromium executable. Add --record to the integrated browser command to record the actual journey with ffmpeg. Review [integration readiness](READINESS.md) for the physical-device procedure.

## Graphics release gate

Graphics Lab’s bc79112 is pending a separately published set of all three manifests and exact final GLBs. Promote a new bundle only after checksum, exact HouseSpec, offline loading, navigation, collision, roof and room validation, and visual checks for 96, 118 and 160 m². Use the pinned eac9236 assets until the gate passes.
