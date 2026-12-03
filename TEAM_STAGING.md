# IRGE team staging release and verification

Use the unified archive handed off by 3D Engine. Read `RELEASE.json` and verify the owner’s archive checksum before extracting it to a fresh directory. Upload that directory unchanged. Only the hosted verification helper lives on this branch. Keep the frozen Vercel production project, `main`, and the `irge-competition-pbr-22b9c9d` fallback tag in their current state.

## Deploy over HTTPS

Have the account owner use the platform’s normal access grant or sign-in flow for the approved workspace or server. A single staging service can run the packaged Node container with one writable persistent volume mounted at `/data`. Route the staging domain to port `18789` using the host’s managed HTTPS. The SQLite database is `/data/offers.sqlite`. The release archive contains the checked GLBs, lightmaps and embedded materials for both asset variants.

For an approved, no-charge Railway workspace, link the CLI to the staging project from the extracted archive. Create the service and volume once. The owner can set workspace access to fit the team. [Railway volumes](https://docs.railway.com/volumes)

```sh
railway login
railway link
railway add --service irge-rc --variables PORT=18789 --variables IRGE_DATA_DIR=/data --variables RAILWAY_RUN_UID=0
railway volume add --mount-path /data --service irge-rc
railway up --service irge-rc
railway domain --service irge-rc --port 18789
```

For an existing approved Linux host, use the archive’s Dockerfile with a named volume mounted at `/data`. Bind the service to the host’s loopback interface and use the existing HTTPS ingress. Record the image digest and use the same volume for both container deployments. Keep the archive or image for a staging rollback.

The health endpoint `/healthz` and the `X-IRGE-Generation: offline` response header record the offline Blender worker. Existing detailed assets and technical 3D remain available. Keep the same-origin API and asset paths, including the `X-IRGE-Assets` variant header and its cache validators.

## Verify the deployed release

From the extracted release, run `node smoke.cjs https://<approved-staging-host>`. Keep its output with the exact source commit and archive digest. It verifies the 96, 118 and 160 m² matches, the two variants for each, 18 file digests, cache behavior, unsupported layouts and bad requests.

For the persistence check, save the provider’s first service deployment ID and its attached volume ID. Run the helper from this infrastructure checkout. Then redeploy the same archive using the service redeploy action with the same attached volume. Confirm the second deployment is active and record its ID before replaying the request.

```sh
node hosted/verify-persistence.cjs seed https://<approved-staging-host> <deployment-A-id> persistence.json
node hosted/verify-persistence.cjs replay https://<approved-staging-host> <deployment-B-id> persistence.json
```

The evidence file records the same offer key and plan-row SHA-256, with `reused: false` before redeploy and `reused: true` afterward. Keep the two provider deployment records and the same volume ID with the JSON. The helper can also rehearse offer replay on loopback.

Open the hosted URL on a desktop and on a physical phone using a separate network such as cellular with Wi-Fi off. Record the device and browser, network type, exact house shown, whether the walk-through runs, and any asset or technical 3D fallback. From the second network, verify that the page and `/healthz` are reachable. Use a synthetic customer brief. Keep the existing Vercel pitch and competition fallback available throughout the check.
