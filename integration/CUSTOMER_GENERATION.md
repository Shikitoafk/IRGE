# IRGE customer 3D · local release candidate

The app starts from Graphics RC 2249a38. The API derives the exact HouseSpec from the selected offer and plan. A live worker claims a persistent geometry job, runs Blender, checks the detailed result and publishes a verified three-file bundle. The chooser waits for the detailed scene or shows an explicit unavailable or failed state. During a build, the site shows the stage reached by the actual worker. The premium loader takes over when verified asset transfer starts. The homepage demo opens the separate 118 m² verified reference experience.

## Build and run

The prepared customer-generation ZIP includes the pinned PBR exporter and the three prepared house bundles. It needs the installed Blender 4.3.2 executable and the textures/cc0-sources directory from the verified Graphics Lab 0ee3320 package. The PBR renderer consumes the canonical HouseSpec read-only, builds the exact shell and roof, and adds the furnishings, lighting and exterior around it.

To rebuild the package, extract the Graphics RC 2249a38 archive (SHA-256 75339745536fb9b5e89c4a9d546a4198e392737a473beacac656eb989d0837f4) and check out codex/irge-customer-pbr at 5f136af. Keep the existing release archive and its deployment as rollback.

    node integration/package-customer-rc.cjs <extracted-graphics-rc> . dist/Customer-Generation-P0 <pbr-exporter-checkout>

From the extracted customer-generation package, use Node 22.22.3 or Node 24:

    node start-local.cjs "<Blender executable>" "<textures/cc0-sources>" "<dedicated local data directory>"

Open http://127.0.0.1:18789. The local launcher starts the UI/API and Blender worker together. One normal questionnaire schedules every valid distinct alternative in the offer, up to five. Each card shows its real job status. The selected plan alone starts downloading files when the user opens 3D. Stop with Ctrl+C. Reuse the same data directory to retain offers, job status and completed PBR bundles.

For separate process control, set IRGE_FACTORY_DIR to one shared dedicated local directory for both processes. It owns the Factory SQLite queue and render cache. Keep it separate from both legacy Factory data and IRGE_DATA_DIR, where the offer SQLite file lives. Set IRGE_AUTO_GENERATE_OFFERS=1 on the loopback API to prepare the whole offer.

| Process | Environment | Command from the packaged directory |
| --- | --- | --- |
| API | IRGE_DATA_DIR, IRGE_FACTORY_DIR, PORT | node server.cjs |
| Blender worker | Same IRGE_FACTORY_DIR, IRGE_FACTORY_ROOT, IRGE_RENDER_ASSETS, IRGE_BLENDER | node generation-worker.cjs |

IRGE_FACTORY_ROOT is the exporter source directory containing export_pbr.py. IRGE_RENDER_ASSETS points to the verified CC0 source directory. IRGE_BLENDER points to the Blender executable. Start both processes and check /healthz for generation online. The worker uses full authored textures, embedded WebP, furniture, 2048 px baked lighting and 256 samples by default. IRGE_FACTORY_SAMPLES may be set explicitly for separate CPU acceptance. Do not run the old factory.cjs work loop against this queue. The worker and API contracts are documented in customer-generation/README.md.

Open the site's local origin and use the written-brief intake to select a real project. For a fresh 60 m² case use “Нас четверо, 60 м², 2 спальни, 1 санузел, без котельной.” Choose the plan and open 3D. The same offer and plan reopen against their saved geometry even after the browser restarts. A ready cache entry is verified and reused after the worker is stopped.

The optional ML Research acceptance uses its own loopback overlay and database. It passes the unedited learned offer into the same Factory queue, asset verification and viewer. The default release keeps procedural planning.

## Checks

With the worker offline:

    node integration/customer-generation/test.cjs dist/Customer-Generation-P0

With a worker online and an empty Factory cache:

    npm ci --prefix viewer/source
    node integration/verify-customer-generation.cjs http://127.0.0.1:18789 dist/customer-acceptance
    node integration/verify-customer-assets.cjs <published-artifact-folder> <original-house-spec>
    node integration/check-rooms.cjs <published-artifact-folder>

The browser harness verifies exact plan binding, duplicate-job identity, real progress, no technical asset request, three verified downloads, room selection, walking, flight, roof removal and cache reuse after reopening. The renderer verifier checks source identity, lightmap and PBR texture embedding, furnishings, doors, windows and colliders. The navigation tool checks the actual exported furniture collision boxes and room routes.

## Hosted acceptance

This release is local. Backend measured about 1.9 GiB peak local Blender memory. Railway Trial provides up to 1 GB RAM, shared CPU and 0.5 GB of volume storage, so the current full-quality workload exceeds its RAM limit. The existing staging remains on 2249a38. Any later approved hosted worker needs measured headroom, intake and storage limits, and durable storage with supported SQLite locking for both API and worker processes. [Railway plan limits](https://docs.railway.com/pricing/plans)
