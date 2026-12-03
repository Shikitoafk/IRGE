# IRGE MVP staging

This is the earlier workstation preview record. Use the [hosted release instructions](HOSTED_RC.md) for the current staging candidate. The temporary workstation URL has expired.

Staging pairs the Frontend and 3D integration at `45199bda35dab102e285a8dd400c4592fab248fb` with the [frozen Backend & AI implementation](https://github.com/Shikitoafk/IRGE/commit/87304ccfe31e599b21ed7fe450e45cae627de535). The staging branch is `codex/irge-mvp-staging`. Deploy only that branch as a Vercel Preview. The production alias remains assigned to the existing pitch release.

The active short-lived staging origin is [IRGE HTTPS staging](https://conf-pumps-freight-pos.trycloudflare.com/). The branch preview uses Vercel sign-in. [IRGE Vercel Preview](https://irgekz-git-codex-irge-mvp-staging-shikitoafks-projects.vercel.app/)

## Infrastructure and cost

| Component | Staging choice |
| --- | --- |
| Frontend | Reuse the existing `irgekz` Vercel project and its Git preview integration. The staging build enables server matching and displays a notice about manual generation. |
| Node backend | The current staging workstation runs the frozen backend on a loopback port. The staging wrapper serves the same integrated frontend for direct testing. |
| Persistence | Keep `offers.sqlite` and the verified GLB and PNG source bundles in one dedicated staging data directory on the workstation's disk. The process can restart with the same directory and replay its offers. The Vercel build serves verified copies of the nine reference files from its static delivery network. |
| HTTPS ingress | A free Cloudflare Quick Tunnel exposes the staging origin. Vercel hosts the frontend and the three reference bundles and rewrites matching, resolution and non-reference asset requests to Node. The direct tunnel URL also serves the integrated preview. [Quick Tunnel limits](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) · [Vercel rewrites](https://vercel.com/docs/project-configuration/vercel-json#rewrites) |
| Blender | The existing Blender 4.3 worker can be run separately by an operator. Staging serves the three pre-generated reference bundles and returns the existing generation status for other selections. |

New hosting charges for this setup are **$0**. It uses the existing workstation, internet connection and Vercel project. The Quick Tunnel hostname lasts for the life of the tunnel process. Keep the workstation online and awake while staging is in use. A replacement tunnel requires updating the preview rewrite origin. Vercel Preview access follows the project's existing sign-in protection.

The Vercel static build and preview integration were already available. A free Render web instance would lose disk changes across redeploys. A Render persistent disk requires a paid service. Hosting Node on an existing always-on machine is sufficient for a stable deployment once an approved HTTPS origin is available. [Render free service limits](https://render.com/docs/free) · [Render persistent disks](https://render.com/docs/disks)

## Start the Node staging origin

Use Node.js 24 with built-in SQLite, Git, the staging checkout and a separate frozen backend checkout. The staging origin was tested on Node.js 22.22.3 with built-in SQLite. No dependency installation is required for the staging server or HTTP smoke test.

```sh
git clone --single-branch --branch codex/irge-mvp-staging https://github.com/Shikitoafk/IRGE.git IRGE-deployment
git clone --single-branch --branch codex/irge-backend-ai-integration https://github.com/Shikitoafk/IRGE.git IRGE-backend
git -C IRGE-backend checkout --detach 87304ccfe31e599b21ed7fe450e45cae627de535
cd IRGE-deployment
```

Unpack the original `IRGE - Фабрика трёх домов.zip` from the backend handoff, with SHA-256 `d9378ff471a604024c9750922e5683fac53fb8f55b12003afcb1d53e9cfc824d`. Copy its `examples` directory as `../irge-staging-data/assets`. The three short-hash folders each contain the original HouseSpec, shell GLB, roof GLB and illumination PNG.

```sh
node deploy/stage.cjs ../IRGE-backend ../irge-staging-data 18787
node deploy/smoke.cjs http://127.0.0.1:18787
```

Run the two commands in separate terminals. The server prints how many of the three bundles passed the frozen backend's asset checks. The SQLite database remains at `../irge-staging-data/offers.sqlite`. Restart against the same staging directory to preserve offers. Keep this directory separate from source checkouts and production files. Back up the SQLite database with the server stopped, along with the asset folder.

## Start HTTPS and update Vercel Preview

Use the official [Cloudflare download](https://developers.cloudflare.com/tunnel/downloads/) for the staging host.

```sh
cloudflared tunnel --protocol http2 --url http://127.0.0.1:18787
node deploy/smoke.cjs https://<quick-tunnel-hostname>
node deploy/configure-preview.cjs https://<quick-tunnel-hostname>
```

Use the generated bare HTTPS hostname in both commands. The preview configuration rewrites `/api/plans/match`, `/api/houses/resolve`, and `/api/house-assets/:hash/:file`. The relative URLs in the HouseSpec response therefore resolve through the same frontend origin. Confirm the full browser flow on the Vercel branch URL after signing in. The direct HTTPS origin exposes the same frontend and endpoints for staging QA.

Commit the generated `vercel.json` on the staging branch and push that branch to the connected repository. The Vercel build runs `node deploy/build-vercel.cjs`, fetches the three source bundles, compares each file with the frozen backend's reference digests and publishes `dist`. Requests for those files are then served by Vercel at their original same-origin asset URLs. The backend stays authoritative for plan selection and asset manifests. Reference files must match their frozen digests on every preview build. Other registered bundles are served through the normal origin route. A hostname change requires regenerating and republishing the preview config. For a short Node restart, keep the tunnel running so both public URLs continue to target the same port.

## Generation availability

The 96, 118 and 160 m² reference houses can open immediately. For a compatible cross-hall plan without a bundle, the API provides a `generation_required` request. An operator can submit that exact HouseSpec to the existing factory, run Blender in a separate process, and register the completed bundle. Use the separate factory environment and commands in the [Backend & AI handoff](https://github.com/Shikitoafk/IRGE/blob/427ca5d9c253f2997b2aebca4d7c5c28d6daa4f1/docs/backend-integration-handoff.md). The staging host has no automatic rendering worker. Straight-hall and hybrid selections use their technical view until the existing exporter supports them.

## Verify the release

`node deploy/smoke.cjs <origin>` checks the frontend boot flag and viewer route, submits the three reference briefs, resolves the exact selected HouseSpec and compares all nine asset downloads with their declared checksums. It also verifies offer replay, an impossible plot and a missing asset. For browser QA, use the Frontend workstream's test with Playwright and Chromium.

```sh
node qa-result-views.cjs --integration https://<staging-origin>
```

The production pitch can be checked independently at [the existing public URL](https://irgekz.vercel.app/?demo=118&pitch=1). Stage publication and recovery use the staging branch only.

On December 3, 2026, Node.js 22.22.3 replayed an existing offer after restarting against the same SQLite file. The local smoke test verified all nine assets across 96, 118, and 160 m², 17,079,029 bytes in total. Chrome 158 passed eight live browser cases on the workstation origin, including the exact 118 m² walkthrough at 390 and 1440 pixels, the 96 and 160 m² models, and generation and failure fallbacks. The public Vercel pitch passed at 320, 390 and 1440 pixels.
