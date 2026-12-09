# IRGE V1 cold-generation release gates

This runbook starts from pilot `268373c`, competition `7e4a9d3`, and the approved paired viewer. CORE owns the combined UI. Use international Frontend `dbe369d` plus the Frontend-owned bridge selected by CORE. The UI passes `{...exact,offerId}` to the paired viewer, sends metres and square metres to the same API, and keeps every asset URL intact. Run both the browser intake and reopen paths against the combined candidate before inviting customers.

## Before provisioning

Get founder approval for the provider, region, cost cap and stop time. Keep the competition hostname and deployment separate. The isolated HTTPS controller needs a local persistent volume for SQLite and private object files. Use a new empty state directory with no copied assets, a separate hostname, and two synthetic one-use accounts. Never copy a production or competition database. Install the verified CORE ZIP and the separately verified hosted viewer pair according to [the pilot runbook](README.md).

Candidate GPU configuration is a single on-demand Runpod Secure Cloud RTX A5000 or RTX 4090, subject to availability and approval. An equivalent Linux NVIDIA VM with supported drivers is suitable for qualification. An initial target is 16 GB RAM and 20 GB free scratch. Use private outbound connectivity and an isolated HTTPS control plane. Keep the service in the foreground or use the included systemd config on an approved Linux VM. On a Runpod container without systemd, install the same binaries and run the Node worker as the one foreground process with equivalent environment and protected token injection. Build the browser dependencies on Linux using the locked Playwright version if needed, and set `IRGE_PLAYWRIGHT` to that absolute Playwright module path. Keep the platform runtime separate from the frozen baseline. Chrome and its headless WebGL2 path must work before the first worker heartbeat.

Use Blender 4.3.2 at `IRGE_BLENDER`, Chrome Stable, Node 22.22.3 or a tested compatible Node 22 release, pinned CORE runtime, private local scratch, and an injected worker token. An approved deployment uses `IRGE_PILOT_REQUIRE_OPTIX=1`. The worker checks for a real OptiX device before advertising and rejects a CPU-rendered result. The production-quality settings stay at **256 samples, 2048 px atlas, full textures**. No lower-quality substitute counts. The optional service units are [in deployment/](deployment/), with automatic restart disabled for the deliberately interrupted acceptance run. If using systemd, install the unit and environment file, store the issued token at `/etc/irge/worker-token` as root, mode 0600, and run `systemctl start irge-worker` only on the approved host. The main process needs no cloud provider token and opens no inbound port. A stopped worker does not stop GPU billing. The provider operator must stop or terminate the GPU allocation after the approved window and export its attributable usage.

## Two uncached briefs and one real interruption

Prepare `IRGE_PILOT_BASELINE`, `IRGE_PILOT_BASELINE_MANIFEST`, `IRGE_PILOT_ORIGIN` and the new `IRGE_PILOT_DATA` on the control-plane operator's machine. Feed `IRGE_TEST_INVITE_1` and `IRGE_TEST_INVITE_2` privately to the verifier. It keeps redeemed cookies in process memory; alternatively supply the independent `IRGE_TEST_SESSION_1` and `IRGE_TEST_SESSION_2` cookies. Start one real worker and confirm its genuine availability before accepting a new request.

```text
node integration/hosted-pilot/cold.cjs preflight
node integration/hosted-pilot/cold.cjs submit start.json
node integration/hosted-pilot/cold.cjs status start.json <job-id>
node integration/hosted-pilot/cold.cjs before-stop start.json <baking-job-id> before-stop.json
```

The fixtures are **91 m²** with two bedrooms, one bathroom and 14.1 × 13.8 m bounds, and **137 m²** with three bedrooms, two bathrooms, 15.4 × 14.2 m bounds and rotation allowed. Both currently produce five distinct Pilot 6 alternatives. The verifier requires new offer and job rows with zero ready files. The start receipt has only synthetic identifiers and hashes. If submission fails partway, retain its database and logs for diagnosis. Restart the qualification in a fresh isolated directory after fixing the fault.

When the selected job reports `baking`, run `before-stop`, then use the approved provider or service supervisor to actually stop the worker process. For the systemd unit, use `systemctl stop irge-worker` then verify that the worker and its Blender child exited. Record UTC timestamps and log references for both the stop and replacement start. **Wait until the first lease has expired**, then start a replacement under a separate worker credential without starting a second Blender. Observe the same job ID get a new attempt and new lease. The combined international UI must show the pause and recovery honestly. Capture two private worker logs with structured claim, stage, render, capture, publish and transfer metrics. Keep time synchronized on both hosts. The two logs and process stop record are required; simulated stage changes are insufficient.

## Backup and restore

```text
node integration/hosted-pilot/recovery.cjs backup <pilot-data> <new-snapshot>
node integration/hosted-pilot/recovery.cjs restore <snapshot> <new-restored-data>
```

The tool takes a consistent SQLite backup, inventories immutable committed bundles from that snapshot and checks every copied byte. In-flight uploads are excluded. Restore verifies every byte and the database, retains customer ownership, preserved jobs and completed asset versions, invalidates old worker credentials and expires interrupted leases. During cutover, keep the original controller and workers stopped. Boot a new controller against the restored directory, confirm both original offers open with the same job IDs and asset versions, and admit no worker until a new token is issued. Store snapshots in access-controlled encrypted storage and keep them separate from releases. Local filesystem backup was exercised. Provider volume attachment, replacement process and a hosted restore remain part of acceptance.

## Independent HTTPS and cost evidence

Audit the worker and restored storage first. From a physical device or machine on a different network, obtain fresh one-use invites for the same two synthetic customer IDs using `admin.cjs reinvite`. Test the real HTTPS origin using normal certificate verification, without disabling TLS checks. On the device, open the combined international UI, sign in, reopen a house from each offer and start the private walkthrough. Record browser, locale, device and network type. Use separate fresh invites for the CLI verification if running both the manual browser and CLI. The CLI compares all five files per house to the audited cold outputs and records bytes and transfer time. Use a label such as mobile hotspot and omit IP addresses.

```text
node integration/hosted-pilot/cold.cjs audit start.json before-stop.json <restored-data> <first-worker.log> <replacement-worker.log> process-proof.json result.json [billing.json]
node integration/hosted-pilot/cold.cjs second-network start.json result.json second-network.json "mobile hotspot"
```

`process-proof.json` contains `stoppedAt`, `replacementStartedAt`, `workerStopEvidence` and `replacementStartEvidence`. Use ISO 8601 UTC strings and redacted source references. An attributable `billing.json` contains `amount`, `currency`, `billedSeconds` and `source` pointing to an invoice line or provider usage export. Report the total billed GPU amount across both offers, including interruption and idle time, and label any per-offer allocation methodology. Keep storage and transfer charges separate. Missing invoices remain pending. A price-table estimate is not an actual charge.

## Current status

- The two new synthetic briefs were planned locally on the frozen checkpoint, yielding ten distinct layouts. None matches the 13 unique geometry hashes from the local Q72 and 85 archives and the competition's prepared PBR bundle set. The test used no Blender or remote service.
- Local backup and restore verified ten existing synthetic bundles and 90 committed files totaling **310,489,776 bytes**. The restored controller reopened an owned ready offer with no restored worker credentials. A separate live SQLite snapshot retained an in-flight test job and offered the same ID under a new lease on restore. A deliberately damaged backup receipt was refused without publishing a restore directory. These are storage and lease checks, with no Blender execution.
- Existing dashboard availability, second-network access, GPU, recovery after a real process stop, hosted restore and actual cost can only be claimed from this run's recorded evidence.

[Provider pricing and billing](https://docs.runpod.io/pods/pricing) · [Blender OptiX requirements](https://docs.blender.org/manual/en/4.3/render/cycles/gpu_rendering.html) · [IRGE hosting and estimates](HOSTING.md)
