# IRGE hosted release candidate

The release uses the working integrated PBR demo and frozen Node backend `87304ccfe31e599b21ed7fe450e45cae627de535`. Run a single Node.js 24 instance with a mounted SQLite directory. The image contains the vetted frontend and six render bundles for the three reference plans. One managed HTTPS origin serves the website, matching, resolution and assets.

## Hosting choice

| Option | Fit for this release |
| --- | --- |
| Existing Vercel project | Can host the frontend and static files. A Vercel Function needs a separate durable store for SQLite. The production Vercel alias stays on the frozen pitch. [Vercel file storage](https://vercel.com/kb/guide/how-can-i-use-files-in-serverless-functions) |
| Existing approved Linux host | Can use the bundled Dockerfile and a named volume. An existing HTTPS proxy can route the staging hostname to it. |
| Railway Free or credit-only trial | Supports Node, an HTTPS service URL and a persistent 0.5 GB volume. Free includes $1/month of resources, with no credit card and idle sleep. The trial includes a one-time $5 grant and expires after 30 days or when credits run out. [Railway Free limits](https://docs.railway.com/pricing/free-plan) |

The workstation tunnel is unavailable and the hosted design has no workstation dependency. The release runs on a Railway trial VM for verification. That VM only accepts preview traffic from the originating IP until an account owner claims it. The permanent deployment still needs a workspace with an attached persistent volume or an approved Linux host. New spend is $0. Railway Hobby starts at $5/month for always-on service with usage-based charges beyond the included amount. A 107 MB full asset smoke run uses roughly $0.006 of Railway service egress before compute and storage. [Railway rates](https://railway.com/pricing) · [Trial access and lifetime](https://railway.com/free-vm)

## Prepare the deployment payload

Use the built `IRGE-PBR-Demo` directory from the integrated handoff and the pinned backend checkout. Use a new output directory.

```sh
git clone --branch codex/irge-backend-ai-integration --single-branch https://github.com/Shikitoafk/IRGE.git IRGE-backend
git -C IRGE-backend checkout --detach 87304ccfe31e599b21ed7fe450e45cae627de535
node hosted/package-rc.cjs /path/to/IRGE-PBR-Demo /path/to/IRGE-backend /path/to/new-payload
```

Packaging checks the backend commit, PBR and reference HouseSpecs, and all file checksums. It copies the deployable site and the three original and three upgraded bundles, omits internal catalog browser scripts, and excludes prior SQLite databases and request logs. A downloaded deployment ZIP can start at the next section.

## Deploy to one hosted service

For a Railway workspace on a confirmed no-charge plan, authenticate with Railway in its normal sign-in flow. Link the extracted payload to a staging-only project and a single new service. Attach the volume before deploying. All commands below run from the extracted payload.

```sh
railway login
railway link
railway add --service irge-rc --variables PORT=18789 --variables IRGE_DATA_DIR=/data --variables RAILWAY_RUN_UID=0
railway volume add --mount-path /data --service irge-rc
railway up --service irge-rc
railway domain --service irge-rc --port 18789
```

Railway currently mounts volumes as root. The service variable above lets SQLite create files on that volume. The process checks for the mounted path in Railway and fails start-up if it is missing. Railway will check `/healthz`. Deployments on a single mounted volume can have brief downtime during container replacement. [Railway volume setup](https://docs.railway.com/volumes)

For an approved Linux host with Docker and existing HTTPS ingress, run the service behind that ingress.

```sh
docker build -t irge-hosted-rc .
docker run -d --name irge-hosted-rc --restart unless-stopped \
  -p 127.0.0.1:18789:18789 \
  --mount type=volume,source=irge-staging,target=/data irge-hosted-rc
```

The staging hostname points to the managed service or the existing HTTPS reverse proxy. Keep `/data/offers.sqlite` on the same staging volume across deploys. Take a SQLite-consistent backup when stopping or replacing that volume. The immutable release bundle contains the original lightmaps, models and embedded materials. Keep the verified payload or tagged image for rollback. If Vercel Preview is used later, forward matching, resolution and asset paths to the hosted origin, including the `X-IRGE-Assets` header. Use preview-specific configuration.

## Catalog, privacy and rendering behavior

- The private matching endpoint searches reusable compatible plans first, includes up to three, then fills available slots with distinct rule-based alternatives. It targets five valid rows, preserves their existing or new provenance, and leaves the list shorter when constraints prevent more results. Public responses contain just the matching offer. The inventory, SQLite files and catalog scripts stay server-side.
- `irge.house-spec/1` and the full geometry hash connect the selected plan to either set of verified assets. Both variants use the established endpoint and exact URL shape. `X-IRGE-Assets: reference` picks the reference render of the same geometry. SHA-256 ETags and per-variant revalidation keep a cached PBR file from being reused for the reference variant. Immutable file inputs are checked before launch. Missing or changed bundles produce an asset miss and the UI retains the selected technical model.
- The current web service advertises `X-IRGE-Generation: offline`. `generation_required` still describes an eligible HouseSpec. Customer requests create floor-plan alternatives when needed and cannot enqueue a Blender job on this release. The existing worker identifies jobs by the full geometry hash. Connecting a hosted worker and exposing a queued state requires a tested worker-availability signal and agreement on the contract. Unsupported layouts retain technical 3D.
- The reusable inputs in this release are synthetic. The request handler retains normalized matching fields in offer storage. Photos and addresses stay out of the server catalog. Plans and engineer exports are conceptual. The product copy distinguishes them from professionally approved construction drawings.
- A future project-version contract should reference its validated HouseSpec, geometry and material revisions, a versioned budget and constraint assessment, and separately stored customer land data. The web release keeps the existing budget and land workflows and needs team agreement before changing the model for customer modifications.

## Verification and rollout gate

Run the same smoke test after the managed HTTPS URL is available.

```sh
node smoke.cjs https://your-staging-host
```

It checks the three exact catalog matches, both asset variants, all 18 file digests, `304` cache responses, cross-variant ETags, offer replay, private routes, tight plots, offline generation and unsupported layouts. Run the integrated browser suite against that same HTTPS origin on desktop and mobile. Then restart the hosted service with its volume, verify offer replay, and confirm the previous public pitch remains unchanged.

On December 3, 2026, the packaged Node service passed the HTTP smoke test locally and on the Railway VM, verifying 106,775,703 bytes across 18 files. Chrome 158 passed all six local 96/118/160 m² desktop and mobile walkthrough cases, including reference fallback after a corrupt transfer and WebGL recovery for 118 m². The 160 m² PBR first frame took 13.2 seconds in one local desktop run.

Over Railway HTTPS, desktop at 1440 px matched and walked into the exact 118 m² PBR house. Mobile at 390 px matched the 96 m² house, opened the verified reference fallback and walked inside. The actual HTTPS API returned the same five-plan offer and digest after the hosted Node process restarted with the existing SQLite file. The offer carried the expected existing provenance. A local check verified that synthetic private notes, addresses and photos did not enter the returned offer, persisted offer or plan inventory. The original Vercel pitch returned HTTP 200. Team-shareable access and the persistent-volume verification are pending account access.
