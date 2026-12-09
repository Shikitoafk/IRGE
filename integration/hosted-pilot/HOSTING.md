# IRGE V1 hosting readiness

Assessment dated December 9, 2026. GPU providers here are candidates for owner approval. No account, spot instance, paid resource, billing change, or public deploy was created. The approved competition environment is a separate read-only Q72 replay; live V1 must use its own hostname, database and volume.

## First hosted pilot

Use a small HTTPS control service with one Node process and a mounted persistent disk. Place `pilot.sqlite`, SQLite WAL and immutable file folders on that same local disk. Provision enough capacity for the initial invitation cohort and backup restores. Run the available worker on a separately approved GPU host. The worker initiates HTTPS connections and needs no inbound port, shared database mount, cloud credential, or personal computer gateway. Keep a short-lived work directory on the GPU host and destroy it at the end of a session. The controller remains available during GPU maintenance, shows saved projects and pauses new intake when the heartbeat expires.

Use an isolated TLS reverse proxy or hosting ingress that preserves the exact pilot Host and Origin. Configure `IRGE_PILOT_ORIGIN=https://<pilot-host>`, `IRGE_PILOT_BIND=0.0.0.0`, `IRGE_PILOT_TRUST_TLS_PROXY=1` and apply private-network-only access to the backend port. Allow up to 64 MiB per authenticated asset upload and at least 120 seconds from proxy to controller. API and worker must read the exact pinned package. Mount the separate digest-verified viewer pair read-only for the API. Add disk alerts, credentials rotation and operator-owned backups before customer use. SQLite is single-writer with local WAL. Scale the worker through the lease API. Revisit DB/storage design before adding an API replica.

For a small pilot, the already implemented private disk delivery has the fewest parts. Move models to a private object store when retention approaches the disk limit or egress justifies the change. The API must still perform owner/asset-version checks, validate upload length and digests, then publish only after all files pass. If using short-lived signed URLs, keep them out of logs and ensure renderer and viewer redirect/CORS behavior is tested. Object-store delivery is a design option; local acceptance uses private disk and same-origin access.

## Operating cost estimates

Reference workload is five newly rendered, full-quality houses. Use 10–25 billed minutes per offer for planning, based on the prior local full-quality timing range and recovery run. Each GPU quote below is public list pricing; availability, region, tax and actual Linux Blender throughput remain unmeasured. Estimate excludes idle time, restarts beyond the allowance, egress and the control plane.

| Worker option | Public hourly rate | 10–25 minutes per five-house offer | Trade-off |
| --- | ---: | ---: | --- |
| Runpod Secure Cloud RTX A5000 | $0.27 | $0.05–$0.11 | Lowest list rate among compared RTX options. Confirm capacity, driver and retention controls. |
| Runpod Secure Cloud RTX 4090 | $0.89 | $0.15–$0.37 | 24 GB VRAM. Benchmark render and capture before choosing. |
| Lambda Quadro RTX 6000 | $0.69 | $0.12–$0.29 | 24 GB VRAM. Provider documents private VPC settings; verify allocation and driver. |

[Runpod Pods pricing](https://www.runpod.io/pricing) · [Lambda instance pricing](https://lambda.com/instances)

- API/queue budget example: 0.25–0.5 GB average memory and 0.02–0.05 average vCPU cost about $2.90–$6.00/month before minimum subscription, traffic and disk. A 5 GB Railway volume costs about $0.75/month at full billable use. A half-GB Trial volume is too small for durable customer retention, and running Blender on the Trial is unsupported by the measured working set. The existing competition service remains separate. [Railway plan resources and rates](https://docs.railway.com/pricing/plans)
- Example retention: 100 offers at 150 MB use approximately 15 GB before backups. That is $2.25/month at the Railway volume rate where available, or about $0.23/month on Railway Bucket pricing. Proxying 15 GB of one-time customer download through the service would cost about $0.75. The cheaper bucket option requires separate approval and an integration test. [Railway volume rates](https://docs.railway.com/pricing/plans) · [Railway Bucket rates](https://docs.railway.com/storage-buckets/billing)
- R2 Standard has 10 GB-month included and no R2 internet egress charge. At 15 GB, the next 5 GB would be about $0.08 at the existing $0.015 rate or $0.09 at the announced $0.0185 rate for new users from January 1, 2027. Storage operations, API proxy egress and approval depend on implementation. [R2 rates and included usage](https://developers.cloudflare.com/r2/pricing/) · [Announced rate change](https://developers.cloudflare.com/changelog/product/r2/)
- Keep durable customer files on the control plane. Runpod's separate standard network volume example is $0.07/GB-month for the first TB; 20 GB of retained install/cache would add $1.40/month, if used. The downloadable pinned package plus disposable GPU scratch avoids a permanent GPU-side customer store. [Runpod storage options](https://docs.runpod.io/pods/storage/types)

**Approval gate.** Select a provider and approved region, set a budget ceiling and limited invite cohort, agree retention/deletion and recovery ownership, then run the two full-quality synthetic offers on a single dedicated slot. Confirm Linux OptiX, Chrome, durable restore after redeploy, real interrupt/retry recovery and a second-network HTTPS replay before inviting customers.
