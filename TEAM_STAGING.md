# IRGE team staging release and verification

Use the unified archive handed off by 3D Engine. Read `RELEASE.json` and verify the owner’s archive checksum before extracting it to a fresh directory. Upload that directory unchanged. Run the redeploy verification helper from this infrastructure checkout. Keep the frozen Vercel production project, `main`, and the `irge-competition-pbr-22b9c9d` fallback tag in their current state.

## Current deployment

The [Graphics demonstration](https://irge-rc-production.up.railway.app/?demo=118&view=3d) runs `IRGE-Graphics-Final.zip` from `2249a380b828dc6e5401482748d8ad4c8bb73e4d`, archive SHA-256 `75339745536fb9b5e89c4a9d546a4198e392737a473beacac656eb989d0837f4`. Railway deployment `8019dd02-a8f4-448d-8db3-5b78c9337f44` retains the original 500 MB volume `c5206e0c-1bbe-4ebf-b63c-4cd511310747` at `/data`. Backend `87304cc` and `irge.house-spec/1` remain pinned. Full-quality PBR is the default, with the Premium animated loader and an explicit Base 3D option for the same plan. The asset files use embedded WebP and PNG illumination. `/healthz` reports Blender offline, and planning uses the procedural default. [Graphics release guide](https://github.com/Shikitoafk/IRGE/blob/2249a380b828dc6e5401482748d8ad4c8bb73e4d/integration/GRAPHICS_RC.md)

The immediate rollback is Premium Mobile RC `0ead3223f91d16afedf41d8427e75d07ca1c44e0`, Railway deployment `3107c0ba-c9ef-4e33-858a-e9fc0eb63f95`. Its retained `IRGE-Premium-Final.zip` verifies against SHA-256 `18b32dffb3c7a45f094eaa8e7d9783bbdbbcbf8404fda7b2228aff51551dc9ee`. Restore the prior deployment if available, or upload that archive to the same staging service and retain the same volume. The Vercel pitch and the `irge-competition-pbr-22b9c9d` offline fallback remain available.

On December 4, 2026, the public HTTPS smoke verified 121,158,448 bytes across all 18 PBR and reference files for 96, 118 and 160 m². The exact geometry and HouseSpecs matched. All nine old Premium PBR ETags returned 200 with a new validator. The new validators returned 304. The browser reopened two saved 118 and 160 m² project versions created before deployment, and the server replayed each original offer and selected plan. A separate synthetic 118 m² offer also returned `reused: true` with the same five rows and SHA-256 `c7bbeebad02d7f585011623deb0cee1362a51cb07d3d64594f9e25e3f1ec6992` after deployment.

Chromium mobile emulation on the live HTTPS URL verified the animated Premium drawing, all four loading phases, a single PBR profile, cancellation back to the exact 2D plan, and retry back to the same detailed house after an injected transfer failure. The 118 m² first usable frame took 12.5 seconds on the hosted test connection. A separate 4 Mbit/s local emulation took 77.7 seconds for the 37.1 MB transfer. Physical iPhone and Android tests remain open.

## Previous Premium deployment

The isolated Railway project `irge-team-staging` serves [IRGE staging](https://irge-rc-production.up.railway.app/) and [service health](https://irge-rc-production.up.railway.app/healthz). Deployment `3107c0ba-c9ef-4e33-858a-e9fc0eb63f95` uses `IRGE-Premium-Final.zip` at `0ead3223f91d16afedf41d8427e75d07ca1c44e0`, archive SHA-256 `18b32dffb3c7a45f094eaa8e7d9783bbdbbcbf8404fda7b2228aff51551dc9ee`. The Backend remains `87304ccfe31e599b21ed7fe450e45cae627de535`. The hosted site, app, viewer and static Pilot 4 research page matched the extracted archive bytes. Blender is offline and the experimental learned offer path is disabled. [Premium release and device procedure](https://github.com/Shikitoafk/IRGE/blob/0ead3223f91d16afedf41d8427e75d07ca1c44e0/integration/PREMIUM_MOBILE_RC.md)

The deployment retained the original 500 MB volume `c5206e0c-1bbe-4ebf-b63c-4cd511310747` at `/data`. A 118 m² offer seeded on previous deployment `5bb498cb-d1ed-4c60-9849-a3f4207eca84` returned the same five plan rows and digest `bc632e7abf7e624a48bb9f70a7417a404e2aa383da4f05324f609a01b7f03f39` after deployment, with `reused: true`.

The Premium HTTPS smoke passed for 96, 118 and 160 m² and verified all 18 PBR and reference downloads, totaling 106,775,703 bytes. The archive still carries the approved Graphics Lab `eac9236` assets. The next candidate requires all three exact geometry hashes and their complete manifests, formats, checksums and interaction results. The optional learned offer overlay remains a separate loopback rehearsal with separate SQLite.

Chromium 158 mobile emulation against the public HTTPS URL confirmed all four loading phases and the exact 118 m² HouseSpec. The detailed scene requested one profile and reached a usable frame in 9.8 seconds on the test connection. Switching to plan view mid-transfer removed the loading iframe and retained the exact floor plan. After an injected transfer failure, Retry restored the same detailed geometry and enabled walk mode. On a separate local emulation capped at 4 Mbit/s, the same 32.3 MB PBR bundle took 68.0 seconds to its first usable frame. Physical-device acceptance remains open.

The rollback package is `IRGE-Unified-RC.zip` from `e236ee904d1cdc47c5faef28457b29cae4ab8735`, archive SHA-256 `e492f0676c3ee420dcb785959f1c5060fcd62c6f1a32a69c60003d051c43ba47`. Restore Railway deployment `5bb498cb-d1ed-4c60-9849-a3f4207eca84` if available, or upload that verified archive to the same service. Retain the existing volume. [Previous 3D Engine handoff](https://github.com/Shikitoafk/IRGE/blob/e236ee904d1cdc47c5faef28457b29cae4ab8735/integration/UNIFIED_RC.md)

## Previous staging checks

On December 3, 2026, the HTTPS smoke run passed the 96, 118 and 160 m² cases, including all 18 asset downloads and digests, both render variants, cache validation, private catalog routes, and offline generation. The public index, app, assistant and viewer files matched the archive byte for byte. The same five-row 118 m² offer survived the Railway redeploy from `f220a66d-18e6-4938-8147-5d4b539e75f3` to `5bb498cb-d1ed-4c60-9849-a3f4207eca84` on the same 500 MB volume, `c5206e0c-1bbe-4ebf-b63c-4cd511310747`. Replay returned `reused: true` and row SHA-256 `2039c13d9f9363ea41e39d190172437f19de5b53caa0475beb60224e999e6d05`.

Chromium 158 on Windows passed desktop and mobile emulation for all three houses against the Railway HTTPS origin. It passed customer brief, exact plan and room selection, the interactive walk-through, the 118 m² workspace, saved version replay and reference fallback. On this connection the first detailed frame took 8.8–12.8 seconds on desktop and 6.7–8.7 seconds in mobile emulation.

The owner opened the 118 m² walkthrough on a physical iPhone 14 Pro in Safari over a reported cellular connection, likely 4G. The stand was reachable. Mobile walkthrough acceptance failed because detailed 3D loaded slowly, touch navigation was awkward, and iOS showed its copy/paste menu when parts of the view or arrow controls became selected. That release's PBR bundle was 32,323,442 bytes versus 5,599,747 bytes for `Базовая 3D`, with the same geometry hash. The viewer in that release set `touch-action: none` on the canvas and arrow controls while leaving text selection and the iOS touch callout enabled there. Retest first frame, drag, held arrows and room navigation on the Graphics release.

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

## Physical-device acceptance

Use Safari on an iPhone and Chrome on an Android phone. In a private tab on each phone, open the 118 m² [walkthrough](https://irge-rc-production.up.railway.app/?demo=118&view=3d) from a second network. Record the model, OS, browser, and Wi-Fi or cellular connection.

1. Time the first usable detailed frame from opening the viewer. Check that the Premium drawing animates with reduced motion off and that byte progress is followed by scene preparation. Try the **Базовая 3D** option and confirm the layout matches.
2. In walkthrough mode, hold a movement arrow, look with a second finger, release both, and select the living room. Verify that text selection handles and the copy/paste menu stay absent. Switch apps while holding movement and confirm motion stops. Rotate once and repeat.
3. Start a fresh detailed load and switch to the plan before it finishes. Confirm the drawing remains visible and there is no late viewer pop-in. Interrupt a fresh load, restore connectivity, and try **Повторить**. Check that the selected 118 m² house opens again.
4. In a regular tab, create a synthetic project, choose one exact plan and refresh the page. Open it from **Проекты** and confirm it returns to the same plan and house.

Log each device’s first-frame time and pass or fail with any selection, cancellation, retry, or room-navigation symptoms. An emulated mobile viewport does not complete this gate.
