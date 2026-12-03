# IRGE team staging release and verification

Use the unified archive handed off by 3D Engine. Read `RELEASE.json` and verify the owner’s archive checksum before extracting it to a fresh directory. Upload that directory unchanged. Run the redeploy verification helper from this infrastructure checkout. Keep the frozen Vercel production project, `main`, and the `irge-competition-pbr-22b9c9d` fallback tag in their current state.

## Current deployment

The isolated Railway project `irge-team-staging` serves [IRGE staging](https://irge-rc-production.up.railway.app/) and [service health](https://irge-rc-production.up.railway.app/healthz). It uses the unified source `e236ee904d1cdc47c5faef28457b29cae4ab8735` and backend `87304ccfe31e599b21ed7fe450e45cae627de535`. The exact `IRGE-Unified-RC.zip` SHA-256 is `e492f0676c3ee420dcb785959f1c5060fcd62c6f1a32a69c60003d051c43ba47`. Railway reports the same image digest on both deployments. [3D Engine release handoff](https://github.com/Shikitoafk/IRGE/blob/e236ee904d1cdc47c5faef28457b29cae4ab8735/integration/UNIFIED_RC.md)

On December 3, 2026, the HTTPS smoke run passed the 96, 118 and 160 m² cases, including all 18 asset downloads and digests, both render variants, cache validation, private catalog routes, and offline generation. The public index, app, assistant and viewer files matched the archive byte for byte. The same five-row 118 m² offer survived the Railway redeploy from `f220a66d-18e6-4938-8147-5d4b539e75f3` to `5bb498cb-d1ed-4c60-9849-a3f4207eca84` on the same 500 MB volume, `c5206e0c-1bbe-4ebf-b63c-4cd511310747`. Replay returned `reused: true` and row SHA-256 `2039c13d9f9363ea41e39d190172437f19de5b53caa0475beb60224e999e6d05`.

Chromium 158 on Windows passed desktop and mobile emulation for all three houses against the Railway HTTPS origin. It passed customer brief, exact plan and room selection, the interactive walk-through, the 118 m² workspace, saved version replay and reference fallback. On this connection the first detailed frame took 8.8–12.8 seconds on desktop and 6.7–8.7 seconds in mobile emulation.

The owner opened the 118 m² walkthrough on a physical iPhone 14 Pro in Safari over a reported cellular connection, likely 4G. The stand was reachable. Mobile walkthrough acceptance failed because detailed 3D loaded slowly, touch navigation was awkward, and iOS showed its copy/paste menu when parts of the view or arrow controls became selected. The full PBR bundle is 32,323,442 bytes versus 5,599,747 bytes for the existing `Базовая 3D` option, with the same geometry hash. The current viewer source sets `touch-action: none` on the canvas and arrow controls while leaving text selection and the iOS touch callout enabled there. The next 3D/Frontend candidate needs a physical Safari rerun for first frame, drag, held arrows and room navigation. Keep the deployed release pinned during that work.

## Deploy over HTTPS

Have the account owner use the platform’s normal access grant or sign-in flow for the approved workspace or server. A single staging service can run the packaged Node container with one writable persistent volume mounted at `/data`. Route the staging domain to port `18789` using the host’s managed HTTPS. The SQLite database is `/data/offers.sqlite`. The release archive contains the checked GLBs, lightmaps and embedded materials for both asset variants.

For an approved Railway Trial or Free workspace, run the official CLI sign-in and finish it in the browser. From the extracted archive, create the staging project, service and volume once. On later runs, use `railway link` to select the existing staging project and service. [Railway volumes](https://docs.railway.com/volumes)

```sh
railway login
railway init --name irge-team-staging
railway add --service irge-rc --variables PORT=18789 --variables IRGE_DATA_DIR=/data --variables RAILWAY_RUN_UID=0
railway service link irge-rc
railway volume add --mount-path /data
railway volume list --json
railway up --service irge-rc
railway domain --service irge-rc --port 18789
```

For an existing approved Linux host, use the archive’s Dockerfile with a named volume mounted at `/data`. Bind the service to the host’s loopback interface and use the existing HTTPS ingress. Record the image digest and use the same volume for both container deployments. Keep the archive or image for a staging rollback.

The health endpoint `/healthz` and the `X-IRGE-Generation: offline` response header record the offline Blender worker. Existing detailed assets and technical 3D remain available. Keep the same-origin API and asset paths, including the `X-IRGE-Assets` variant header and its cache validators.

## Verify the deployed release

From the extracted release, run `node smoke.cjs https://<approved-staging-host>`. Keep its output with the exact source commit and archive digest. It verifies the 96, 118 and 160 m² matches, the two variants for each, 18 file digests, cache behavior, unsupported layouts and bad requests.

For the persistence check, save the provider’s first service deployment ID and its attached volume ID. Run the helper from this infrastructure checkout. Then redeploy the same archive using the service redeploy action with the same attached volume. On Railway, use `railway redeploy --service irge-rc` from the linked release directory. Confirm the second deployment is active and record its ID before replaying the request. [Railway redeploy](https://docs.railway.com/cli/redeploy)

```sh
node hosted/verify-persistence.cjs seed https://<approved-staging-host> <deployment-A-id> persistence.json
node hosted/verify-persistence.cjs replay https://<approved-staging-host> <deployment-B-id> persistence.json
```

The evidence file records the same offer key and plan-row SHA-256, with `reused: false` before redeploy and `reused: true` afterward. Keep the two provider deployment records and the same volume ID with the JSON. The helper can also rehearse offer replay on loopback.

Open the hosted URL on a desktop and on a physical phone using a separate network such as cellular with Wi-Fi off. Record the device and browser, network type, exact house shown, whether the walk-through runs, and any asset or technical 3D fallback. From the second network, verify that the page and `/healthz` are reachable. Use a synthetic customer brief. Keep the existing Vercel pitch and competition fallback available throughout the check.
