# IRGE Editable Architecture V1

The local editor imports validated single-storey `irge.house-spec/1` files. It uses the frozen Backend HouseSpec builder and the competition viewer with the continuous 130 mm clearance check. The release tag `irge-competition-7e4a9d3` is the rollback.

## Start locally

Use Node 22 and a local extraction of the accepted competition package. Keep the editor database outside that package. The launch accepts any number of approved synthetic HouseSpecs as initial projects for a new database.

```powershell
npm ci --prefix viewer/source
npm ci --prefix integration/architecture
node integration/architecture/server.cjs <competition-package>/release/backend <local-data>/architecture.sqlite <input1>/house-spec.json <input2>/house-spec.json <input3>/house-spec.json
```

Open `http://127.0.0.1:19165`. The project selector, editing form, plan, 3D and restore history share one active revision. Import extra files through the local API. The local editor uses a separate SQLite database and binds only to loopback. Use `IRGE_ARCH_PORT` to select another port. The dedicated editor is independent of the production customer shell.

## Commands

The JSON Schema in `command.schema.json` defines the only accepted commands. Use zero-based room and opening indexes from the active HouseSpec and metres for coordinates. The editor snaps dimensions to millimetres. A command always needs the current revision ID. Clients should display the server's `message` on rejection and reload on `409 stale_revision`.

| Command | Parameters | Supported change |
| --- | --- | --- |
| `resizePartition` | `roomIndex, neighborIndex, sizeM` | Move a shared wall that spans both non-hall rooms completely. `sizeM` is the resulting room dimension perpendicular to it. The adjacent room absorbs the difference. |
| `moveDoor` | `openingIndex, centerM` | Slide an existing door along its existing wall using the wall-axis coordinate. Width and height stay fixed. End clearances are at least 150 mm. |
| `swapAdjacentRooms` | `roomIndex, neighborIndex` | Exchange the function of adjacent bedrooms, living rooms or kitchens when both remain feasible. Openings stay in their wall positions. Fixtures and wall mesh are regenerated. |
| `changeExterior` | `preset` | Select mineral plaster with a flat roof, timber with a gable, or mineral and stone with a mono-pitch roof. Only these compatible pairs are accepted. |

The editor validates existing plan constraints and bath zoning, recalculates walls, fixtures and door graph, and checks all room viewpoints and clear routes from the exterior and between rooms with the existing 130 mm user clearance. The footprint stays fixed. For original dimensions already below a rule-of-thumb generator limit the editor permits improvement while refusing a further reduction on that axis. Concept feasibility and estimated quantities serve design exploration.

## Local API

| Method and path | Body or result |
| --- | --- |
| `GET /api/architecture/projects` | Project IDs, heads and supported appearance presets |
| `POST /api/architecture/projects` | `{name, houseSpec, rates}` creates a project and its immutable root revision. Use `rates: {}` for quantities only. |
| `GET /api/architecture/projects/:id` | Active revision, its preview and complete version list |
| `POST /api/architecture/projects/:id/edit` | `{baseRevision, command}` creates a child revision and advances the head atomically. |
| `POST /api/architecture/projects/:id/restore` | `{baseRevision, targetRevision}` restores a prior head in that project while preserving the whole revision tree. |

```json
{
  "baseRevision": "<current head SHA-256>",
  "command": {
    "schema": "irge.architecture-edit/1",
    "type": "moveDoor",
    "params": {"openingIndex": 0, "centerM": 5.232}
  }
}
```

Future natural-language clients can resolve room or opening names against the active plan, propose a schema-conforming command, and submit that same command after confirmation. Geometry is produced by the deterministic editor. Raw vertices, arbitrary parameters and free-form geometry mutation are unsupported.

## AI Architect prototype

The loopback UI accepts one request in Russian or English. The built-in deterministic provider recognizes the documented forms below and resolves room labels in the active plan. A provider is an object with `interpret(text,{rooms,openings})`, returning one `irge.architecture-edit/1` object. Async providers are supported. The API gives the provider only copied room names, types and indexes plus opening indexes, kinds and room links. AJV validates the returned command against `command.schema.json` and the existing engine checks dimensions, connectivity, fixtures and navigation. There is no external language service.

| Request | Example |
| --- | --- |
| Absolute door center along the wall | `Передвинь дверь №1 на отметку 4,566 м` |
| Partition move by resulting room dimension | `Измени размер комнаты «Гостевой санузел» рядом с «Кухня» до 2,154 м` |
| Exchange eligible adjacent rooms | `Поменяй местами «Спальня 2» и «Спальня 3»` |
| Select a supported appearance pair | `Выбери деревянный фасад и двускатную крышу` |

User-facing room references and door numbers start at one. Exact room names and `#1` room references inside quotes are supported. The API maps those references to zero-based indexes. English commands use `Move door #1 to … m`, `Resize room "…" next to "…" to … m`, `Swap "…" and "…"`, or `Use timber facade and gable roof`. A unique entrance can also be addressed by name, e.g. `Move the entrance door to 5.24 m`. Missing references, competing instructions, unsupported commands and infeasible geometry return an explanation without saving a revision.

| Method and suffix under `/api/architecture/projects/:id` | Body | Result |
| --- | --- | --- |
| POST `/proposals` | `{baseRevision,text}` | `irge.architecture-proposal/1`, a validated command, proposed revision ID, exact proposed plan, before/after rooms, openings, appearance and budget. The saved head and history stay on the base. |
| POST `/confirm` | `{baseRevision,proposalId}` | Revalidates the saved command in a database transaction, checks the exact predicted revision and advances the head. A caller may only confirm the current, most recent proposal for its project. |
| POST `/factory-request` | `{baseRevision,exporterRevision}` | `irge.architecture-factory-request/1`, an independent detailed-render key and exact renderer input for the committed current revision. This route prepares the request without enqueuing a render. |

Proposals expire after 15 minutes. Saving or restoring another version invalidates them. Stale base revisions and superseded proposals return HTTP 409 with `stale_revision` or `stale_proposal`. Raw prompts are never written to SQLite. Undo uses the existing history and restore endpoint.

Optionally supply existing `generation` provenance with the original HouseSpec during import. The CLI accepts a JSON object with `houseSpec` and `generation` as an input file. Existing root files work as before. The project stores original geometry hash, original HouseSpec digest and unchanged source generation together. Model metadata continues to describe the original generated geometry after editing.

For Factory, the independent key is SHA-256 of the schema, geometry version and hash, appearance key, SHA-256 of `JSON.stringify(houseSpec)`, exact exporter revision and frozen render settings. Use all of them in the worker scope. Appearance-only revisions get a different Factory key even when the geometry hash is unchanged. Never serve the original geometry-only cache entry for an edited appearance. On actual completion, publish a separate assetVersion from the delivered checksums and verify both identities. The hosted pilot and its Factory queue are outside this prototype.

## Binding for Frontend, Backend and ML Research

- The envelope is `irge.architecture-revision/1`. `geometryHash` remains the canonical plan hash used by existing HouseSpec, Backend and ML. `id` is the revision and identifies its parent, command, budget rates and appearance. Floor plan and estimate both identify the exact revision and geometry. Restoring an old version restores those outputs together.
- The `appearanceKey` identifies the exact geometry plus the validated appearance preset. A facade/roof-only edit keeps the canonical plan hash and produces a distinct appearance key and concept bundle version.
- The preview uses the two real GLBs generated from the revision and embeds their digest and length. The iframe and download verify the active HouseSpec and both assets. The 2D, 3D and estimate reject mismatched revision identifiers. The interactive scene is explicitly labelled a 3D sketch.
- The Factory currently uses canonical geometry for its job key and serves `baked.glb`, `roof.glb` and `illumination.png` from geometry-addressed endpoints. A detailed architecture revision needs an agreed cache key scoped to the appearance and exporter revision plus an immutable versioned publication for its three checksums. Render the exact revision HouseSpec using the approved appearance preset, verify the exported HouseSpec and colliders, and publish its real assetVersion once ready. The editor and comparison gallery must reject any previous appearance bundle even if it shares the same geometry hash. The shared HouseSpec and Factory APIs need no immediate changes for the local editor.
- The hosted viewer source now validates a supplied detailed `assetVersion` using the existing `irge.pbr-bundle/1` hash tuple. Rebuild the hosted HTML with `node viewer/source/package-viewer.cjs hosted - <output>` and deploy it together with `viewer/irge-host.js` in an integration candidate. The adapter pins the version on the iframe URL and checks the ready handshake. The reference/legacy profile can still open without an assetVersion.
- The estimate uses existing project rates per square metre and adds estimated partition and exterior quantities. Geometry and material selection are current in every revision. Material and roof-specific supplier prices are outside this rate model.

## Acceptance

```powershell
node --test viewer/source/navigation.test.cjs viewer/source/contract.test.cjs
node integration/architecture/verify.cjs <competition-package>/release/backend <fresh-output> <96-m2-spec> <118-m2-spec> <160-m2-spec>
node integration/architecture/verify-pbr-handshake.cjs <rebuilt-hosted-html> <accepted-Q72-bundle> <output>
node integration/architecture/verify-architect.cjs <competition-package>/release/backend <fresh-output>
```

The browser harness selects real shipped 96, 118 and 160 m² HouseSpecs, checks each edit and rejected command, walks, switches room and camera, restores the originals, and opens one edited standalone HTML with networking disabled. The PBR harness uses an already accepted Q72 bundle to check the versioned iframe handshake, rollback without a version, a mismatched version and a wrong ready message. Renderer QA for new edited PBR versions and physical devices requires a separate coordinated run. The competition archive remains available unchanged.
