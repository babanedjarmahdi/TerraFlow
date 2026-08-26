# TERRAFLOW MASTER HANDOFF — Desktop Runtime Track

**Author:** TerraFlow Core/Web track
**Audience:** a future Desktop Runtime implementation agent working in a separate session/repository
**Repository:** `TerraFlow-Desktop` (https://github.com/babanedjarmahdi/TerraFlow-Desktop)
**Status:** This is a handoff of **shared product truth + contracts + a planned (not implemented) desktop design.**

This document is self-contained. It does not rely on any prior conversation. Everything
necessary to start the Desktop track is either stated here, or in the referenced files below.

---

## 1. PRODUCT VISION

### What TerraFlow is

TerraFlow is an intelligent, local-first workflow engine. It takes messy input files
(KMZ/Google Earth exports, CSV files, ...) and turns them into organized output — Excel
workbooks and PostgreSQL records — without modifying the source files. Users define a
*workflow* (input → stages → destination), run it as a *Job*, review a *Draft*, and *apply*
the result. *Watch workflows* run the same pipeline automatically whenever the watched
folder or file changes.

MVP flow: **KMZ → Extract → Standard JSON → AI enrichment (Groq) → PostgreSQL + Excel**.
A second implemented flow: **CSV → Cleaning → Database** (generic `records` table).

### What TerraFlow is NOT

- NOT a CRM, NOT an Excel tool, NOT a database product.
- NOT a cloud-hosted service by default (it is local-first and stateful).
- The web build is a static SPA; it does NOT contain the local runtime.

### Long-term vision

Ecosystem ladder: Desktop App → TerraFlow Agent → Cloud Dashboard → CRM → Automation →
Multi-user. Today the product delivers the Core plus a web-only build; the Desktop Runtime
delivers the "Desktop App" hosting model. Future: Linux/macOS runtimes, non-Docker databases,
cloud deployment, multiple agents, additional AI providers, plugin discovery.

### Core design philosophy (13 principles)

Workflow is the core abstraction; Standard JSON is the single source of truth; every run is a
Job; safe by default (draft/apply, forced backups); AI is enrichment not hallucination;
idempotent and resumable; Arabic-first; deterministic IDs; never commit secrets; plugins over
forks; npm workspaces; local-first; reliability first.

### Intended users / use cases

Real-estate agencies importing Google Earth (KMZ) exports and CSVs into Excel workbooks and
PostgreSQL, with optional AI enrichment. Users run one-shot workflows or set up persistent
watchers on folders they keep adding files to.

### Why the Engine exists

The Engine (`packages/engine`) exists so product logic is independent of UI, transport, and
platform. It owns the domain, the pipeline, persistence of jobs/workflows/watchers/templates,
draft/apply semantics, idempotency, resumability, and the AI usage ledger. It must remain
platform-independent.

### The role of AI agents

AI (Groq, free-tier models) enriches records as one pipeline stage (`ai`). It is guarded by a
daily token budget (default 60,000 tokens), is resume-safe (per-record cache), and never
overwrites the source of truth — AI output is stored as enriched JSON.

### The role of the filesystem

The filesystem is the product's home: input files are read from local folders, standard JSON
is the source of truth under `output/json/`, artifacts live under `output/`, watchers watch
local paths via `fs.watch`. Local-first is a core property — it is why a local runtime exists.

### The role of Artifacts

Artifacts are the durable outputs of a run: standard JSON, AI-enriched JSON, Excel workbooks,
PostgreSQL rows, drafts, backups. They live under `output/` and in PostgreSQL. They must
survive restarts and upgrades.

### The execution model

A Job is a sequential run of named stages over a set of input files, emitting structured
events, honoring cancellation (`AbortSignal`), and producing a draft that can be reviewed
before apply. See §4.

---

## 2. CURRENT ARCHITECTURE (what actually exists)

### Repository layout (Core)

npm-workspaces monorepo, ESM throughout:

```
apps/
  api/   Express single-port server (:3000). Entry apps/api/src/server.js (~929 lines).
         Serves /api/* and the static Web build from apps/api/public. In-process JobService
         (SSE fan-out), legacy watchService, managed watcherManager (auto boot).
  web/   React 18 + Vite 5 + react-router (HashRouter) SPA. Build → dist → copied to
         apps/api/public by `npm run build:web`.
packages/
  engine/   Domain + pipeline + plugin registry (98 exports from src/index.js).
  ai/       Groq provider + free models + daily usage guard.
  excel/    Excel inspect/preview/mapping/fill (copy, in-place, sync reconcile).
  database/ pg client + properties/records adapters + schema.sql.
  shared/   normalize, price, standard JSON, async helpers.
scripts/    (was untracked prototype `scripts/desktop/install.mjs` — REMOVED; ported to the
            Desktop repo as reference/install-draft.mjs, reference-only)
docs/       flat documentation (VISION, ARCHITECTURE, ARCHITECTURE_PLAN, DATA_MODEL,
            DECISIONS, OPERATIONS, PLAN, ROADMAP, STANDARD_JSON, STATUS, VERSIONS) +
            new product/, architecture/, desktop/ directories.
```

### Applications & services (current)

- **API** (`apps/api`): Express; single port; REST + SSE; static SPA hosting; local path
  browser endpoints; uploads; draft/apply orchestration; watcher management.
- **Engine** (`packages/engine`): the domain + pipeline (imported by the API and by the CLI).
- **CLI** (`packages/engine/src/cli.js`): `extract | loaddb | ai | fill | fill:original |
  pipeline | watch` subcommands reading `.env`.
- **Watchers**: two layers — legacy `watchService` (watches `SOURCE_KMZ_DIR`, `.kmz`) and the
  managed `watcherManager` (first-class watchers persisted in `output/jobs/watchers.json`,
  each with `fs.watch`, debounce, `runOnStartup`).
- **Database**: PostgreSQL 16 (`postgres:16-alpine` via `docker-compose.yml`, container
  `terraflow_pg`, named volume `terraflow_pgdata`, port 5432, schema init from
  `packages/database/schema.sql`).
- **Frontend**: React/Vite SPA; watcher UI gated by build flag `VITE_WATCHER_ENABLED`
  (`apps/web/.env` sets it true locally; public web build leaves it unset → `/watchers`
  shows an explainer landing page).

### Process relationships (single process)

```
Browser (SPA) ── REST /api/* + SSE ──▶ Node process (server.js)
                                            │ runPipeline / jobs
                                            ▼
                                  engine → ai / excel / database / shared
                                            ▼
                                  PostgreSQL (:5432) + output/ artifacts
```

### Configuration & environment variables (Core)

`.env` at process CWD via `dotenv`: `PORT`, `PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE`,
`GROQ_API_KEY`, `GROQ_MODEL`, `AI_PROVIDER`, `GROQ_BASE_URL`, `SOURCE_KMZ_DIR`,
`DONE_KMZ_DIR`, `EXCEL_TEMPLATE`, `ORIGINAL_EXCEL`, `EXCEL_OUTPUT_NAME`.
Web build-time: `VITE_WATCHER_ENABLED`, `VITE_API_URL`.

### Scripts (Core, root package.json)

`extract`, `loaddb`, `ai`, `fill`, `fill:original`, `pipeline`, `watch`, `api`, `dev`,
`build`, `build:web`, `preview`, `test` (`node --test "packages/*/test/**/*.test.js"`).

### Dependencies (Core)

Pure-JS everywhere: `express`, `pg`, `exceljs`, `adm-zip`, `fast-xml-parser`, `dotenv`,
`react`, `react-dom`, `react-router-dom`, `lucide-react`, `vite` (dev). **No native modules.**

---

## 3. DOMAIN MODEL

| Entity | Purpose | Lifecycle | Relationships | Persistence | Source of truth |
|---|---|---|---|---|---|
| Job | One execution of a workflow | `queued → running → completed/failed` (cancelable) | `workflowId` → Workflow; `watcherId` → Watcher | `output/jobs/jobs.json` + `output/jobs/job-<id>/` | job record + workdir |
| Workflow | Reusable pipeline definition | create/edit/run/duplicate/export/import | spawns Jobs; may use a Template | `output/jobs/workflows.json` | workflow record |
| Watcher | Persistent background trigger (folder/file + debounce) | create → start/stop → sync (spawns watch-sync Jobs) → delete | templateId/targetPath; history | `output/jobs/watchers.json` + `output/watches/<id>/` state | watcher record |
| Template | Versioned Excel workbook store | register → version → update mapping/sheet → delete | used by workflows/watchers/destinations | `output/templates/<id>/v<N>/` + `index.json` | template store |
| Draft | Reviewable plan before apply | build → review → apply | belongs to a Job | `output/jobs/job-<id>/draft.json` | draft file |
| Record | Canonical row (DB output) | planned (insert/update/delete/unchanged) → applied | belongs to a workflow_type + source_file | PostgreSQL `records` | DB row |
| AI usage | Daily token ledger | per-request increment; daily rollover (30-day history) | attached to AI config | `output/settings/ai-usage.json` | usage file |
| Template fill state | Excel row reconciliation for watch syncs | per watcher | keyed `sourceFile@placemarkIndex` | `output/watches/<id>/excel-state.json` | state file |

ID conventions: Jobs/Workflows/Watchers use auto-increment ints; Templates use string ids
(`t1`, `t2`, ...); DB keys: `(workflow_type, source_file, source_row)` for `records`,
`(source_file, placemark_idx)` for `properties`.

---

## 4. ENGINE CONTRACT (platform-independent)

**Full export surface:** `packages/engine/src/index.js` re-exports 98 names from
`orchestrator`, `events`, `config`, `templates`, `extractor`, `kmz`, `jobs`, `workflows`,
`draft`, `watch`, `watchers`, `plugins`, `csv`, `cleaning`.

Key contract items:

- **Inputs:** job config (`workflowType`, `steps`, `input:{files[],sourceDir}`, `destination`,
  `ai`, `autoApply`); env (`loadConfig(env)`); stage lists (`defaultStagesFor`).
- **Outputs:** job record (status, counters, logs, output paths); artifacts under
  `output/jobs/job-<id>/`; DB rows; Excel workbooks; SSE events.
- **State transitions:** `queued → running → completed | failed` (jobs); watcher services
  `stopped → watching`; stage `start → progress → end | error`.
- **Events:** `log`, `stage:start/progress/end/error`, `pipeline:complete/error` (+ API-level
  `job:*`, `draft:ready`, `apply:done`, `watch:*`).
- **Persistence:** JSON stores under `output/jobs/` (full-file rewrite, atomic tmp+rename for
  settings/templates); per-job workdirs; per-watcher state under `output/watches/`.
- **Execution behavior:** sequential stages, first-error-aborts, `AbortSignal` cancellation,
  AI stage paced + resume-safe (per-record cache keyed `sourceFile@placemarkIndex`).
- **Error handling:** stage throws → `stage:error` + `pipeline:error`; job marked `failed`;
  on boot `recover()` marks leftover `running` jobs failed.
- **Recovery/resumability:** AI cache rewrite after every record; watch syncs incremental;
  boot recovery for interrupted jobs; watchers with `runOnStartup` restarted on boot.
- **Idempotency:** DB upserts `ON CONFLICT`; `records` changes detected via
  `canonicalJson`/`jsonEq` (key-order-insensitive); Excel fills backup-first; watch row-state
  reconciliation.
- **Concurrency:** sequential pipeline; watcher syncs serialized per watcher (busy/pending);
  JSON stores have no cross-process locking → **one API instance per `output/`**.
- **Filesystem behavior:** `path.resolve`/`path.join` everywhere; `ROOT` computed as
  `path.resolve(engineDir, '../../..')` — engine must sit 3 levels below the root (workspace
  layout); watcher `matches()` filters `.kmz` (folder) or exact basename (file); uploads land
  in `output/uploads/`; templates version every upload.

**Plugin contract:** `PLUGIN_TYPES = ['input','output','ai','workflow']`;
`CONTRACTS = { input:['read'], output:['inspect','draft','preview','apply'], ai:['extract'], workflow:[] }`;
5 built-ins (`input-kmz`, `input-csv`, `output-excel`, `output-database`, `ai-groq`);
`validateManifest` (semver id), `validatePlugin`, `resolvePlugin(type,id)`, `listPlugins`.

---

## 5. API CONTRACT

Single-port Express service on `:3000`. Route groups (all under `/api`):

- **System:** `GET /health` (`{status, db, time}`), `GET /config`, `GET /status`, `GET /plugins`.
- **AI settings:** `GET|PUT /settings/ai`, `POST /settings/ai/test`, `GET /settings/ai/usage`,
  `POST /settings/ai/usage/reset`.
- **Templates:** `GET|POST /templates`, `GET|PUT|DELETE /templates/:id`,
  `POST /templates/:id/map`, `GET /templates/:id/preview`, `GET /templates/:id/versions/:v/download`.
- **Uploads:** `POST /uploads` (raw octet-stream, `?name=`, 200 MB cap).
- **Excel (non-template):** `POST /excel/inspect`, `POST /excel/mapping`, `POST /excel/mapping/profile`.
- **Jobs:** `POST /jobs`, `GET /jobs`, `GET /jobs/:id`, `POST /jobs/:id/run`,
  `POST /jobs/:id/re-run`, `POST /jobs/:id/cancel`, `POST /jobs/:id/draft`,
  `GET /jobs/:id/draft`, `POST /jobs/:id/apply`, `GET /jobs/:id/download`, `GET /logs`.
- **Workflows:** `GET /workflows`, `GET /workflows/all` (imports + watchers, type-tagged),
  `POST /workflows`, `POST /workflows/import`, `GET|PUT|DELETE /workflows/:id`,
  `POST /workflows/:id/run|duplicate`, `GET /workflows/:id/export`.
- **Watch (legacy):** `GET /watch`, `POST /watch/start`, `POST /watch/stop`.
- **Managed watchers:** `GET|POST /watchers`, `GET|PUT|DELETE /watchers/:id`,
  `POST /watchers/:id/start|stop|sync`, `POST /watchers/:id/history/clear`.
- **Filesystem browser:** `GET /fs/roots`, `GET /fs/list?path=`.
- **Properties (Postgres):** `GET /properties?limit=`.
- **SSE:** `GET /pipeline/events`, `GET /jobs/events?jobId=`.
- **Static:** `apps/api/public` served at `/`; 404 JSON handler at the end.

**Platform-independent classification:** all `/api/*` routes are Core-owned and platform-
independent. The Desktop runtime consumes them over `http://localhost:3000`; it must not
re-implement them. Desktop may add its own local endpoints only if it never touches `/api/*`.

---

## 6. DATABASE

Schema (`packages/database/schema.sql`), `pgcrypto` extension:

- **`properties`** (KMZ output): `id uuid PK default gen_random_uuid()`, `source_file text`,
  `placemark_idx int`, `name`, `area_m2 numeric`, `description text` (never overwritten),
  `lat/lon/alt double precision`, AI fields (`property_type`, `status`, `location`, `price`
  numeric, `price_note`, `owner_name`, `seller`, `owner_phone`, `notes`), `ai_raw jsonb`,
  `created_at timestamptz default now()`; unique `(source_file, placemark_idx)`; indexes on
  name and (lat,lon).
- **`records`** (generic output, v0.6): `id uuid`, `workflow_type text`, `source_file text`,
  `source_row int`, `payload jsonb`, `created_at`/`updated_at`; unique
  `(workflow_type, source_file, source_row)`; index on workflow_type.

Adapter behavior: full sync for `properties` (prune + upsert); plan/apply for `records`
(insert/update/delete/unchanged, JSONB key-order-insensitive equality). Connection uses a
`pg.Client` per operation, env-mapped with defaults `localhost/5432/terraflow/terraflow/terraflow`.

**What the Desktop runtime must preserve:** the `terraflow_pgdata` Docker volume (survives
upgrades), the schema (owned by Core), and DB env contract. Schema migrations are Core-owned.

---

## 7. FILESYSTEM / ARTIFACT MODEL

- `ROOT` = 3 levels above `packages/engine/src` (workspace root / install root).
- `output/json/` — `properties.json` (source of truth), `properties_ai.json`, `dedupe_report.txt`.
- `output/jobs/` — `jobs.json`, `workflows.json`, `watchers.json`, `job-<id>/` (records,
  AI JSON, `draft.json`).
- `output/uploads/`, `output/mappings/`, `output/settings/` (`ai.json`, `ai-usage.json`),
  `output/templates/` (`<id>/v<N>/` + `index.json`), `output/excel/`, `output/backup/`,
  `output/watches/<id>/` (`ai.json`, `excel-state.json`).
- Per-job isolation: jobs never clobber each other (job-scoped paths).
- Path assumptions: template store JSON must be written via Node only (PowerShell `Set-Content`
  adds a BOM that breaks `JSON.parse`). The default `ORIGINAL_EXCEL` path points outside the
  repo root (a sibling file) — platform-specific and must be configurable.

---

## 8. CURRENT PRODUCT STATE

### Implemented (Core)

- Monorepo + all five packages; CLI; single-port API; React SPA; SSE; draft/apply; managed
  watchers; template manager; workflow builder; AI config + usage guard; plugin contracts;
  CSV→Database plugin pair; 36 tests (18 engine + 9 + 9 excel). Versions v0.5.0–v0.5.14 in
  `docs/VERSIONS.md`; v0.6 CSV→DB commit `0a3402c` is **committed but not yet tagged/recorded**.

### Partially implemented

- Web build separation (`VITE_WATCHER_ENABLED`): local/desktop bundle has watcher UI; public
  web bundle shows the landing page. The **Desktop runtime itself does not exist**.
- Docs: new `docs/product/`, `docs/architecture/`, `docs/desktop/` directories added by this
  handoff; existing flat docs remain authoritative.

### Planned / deferred (Core)

- v0.6 tag + registry entry; v0.7+ plugin discovery/local plugin dirs, workspace backup/
  restore, migrations tooling, full Docker Compose stack, embeddable engine contract.

### Known technical debt / observations

- `createJob` default `steps` includes `'draft'`, which is not in the stage registry
  (server supplies its own steps).
- JSON stores: full-file synchronous rewrites, no locking.
- Sequential pipeline, no retries, first-error-aborts.
- `loadAiSettings(env)` ignores its argument.
- `DRAFTS_DIR`/`UPLOADS_DIR`/`MAPPINGS_DIR` constants exist but are unused by the engine.
- Root `schema.sql` is a stale copy missing the `records` table.
- No API authentication (documented caveat in `docs/OPERATIONS.md`).

### Architectural decisions already made

Single-port model; Standard JSON as source of truth; draft/apply; plugin contracts; managed
watchers with run-on-startup; build-flag separation for watchers; Docker Postgres; local-first;
Vercel hosts only the static SPA.

---

## 9. DESKTOP PRODUCT BOUNDARY

| Concern | Core | Desktop |
|---|---|---|
| Engine | YES | NO (hosts, never duplicates) |
| Domain logic | YES | NO |
| API | YES | NO/host (starts it) |
| Web UI source | YES | NO |
| Web UI hosting | YES (serves bundle) | hosts the Core-produced bundle |
| Database model | YES | NO (preserves volume) |
| Artifact model | YES | platform paths only |
| Launcher | NO | YES |
| Process lifecycle / supervision | NO | YES |
| Auto-start (login) | NO | YES |
| Docker/Postgres startup | NO | YES (where required) |
| Health monitoring | shared contract (`/api/health`) | Desktop implementation |
| Filesystem | core contract | platform-specific paths |
| Packaging / distribution | NO | YES |
| Windows integration | NO | YES |
| Update / uninstall | NO | YES |

---

## 10. DESKTOP ARCHITECTURE (evaluation of the candidate)

**Candidate: "Launcher + auto-start" — thin runtime layer.**

This is the correct architecture for this repository, because:

1. **Everything is pure-JS ESM** — no native modules anywhere. The Core API is a single
   `node apps/api/src/server.js` process; hosting it requires no compilation.
2. **The engine self-hosts** — the API already serves the Web/PWA bundle and the whole API.
3. **PostgreSQL is Docker-based** — Docker Desktop + `docker compose up -d` already bootstrap
   the DB; the launcher only needs to orchestrate what the repo already provides.
4. **Watchers need a persistent process** — `fs.watch` runs inside the API process; a launcher
   that keeps that process alive (and auto-starts on login) is exactly what's needed.
5. **No requirement for a native window** — the browser + localhost is sufficient; the Web/PWA
   UI remains the primary interface.

**Rejected alternatives (with reasons):**
- **Electron:** a native desktop shell adds weight and complexity with no architectural
  requirement that cannot be satisfied by the launcher + browser model.
- **Node SEA / single .exe:** producing a single binary is a distribution convenience, not an
  architectural need; ESM + workspaces make it fragile. Defer unless a concrete requirement
  (e.g., no-Node-installed machines) appears.
- **Desktop-owned UI:** explicitly forbidden — no separate UI, ever.

**What the launcher must do (high level):** validate runtime → ensure PostgreSQL → start Core
API → open browser at `http://localhost:3000` → supervise (restart on crash) → keep watchers
alive → auto-start on login → health/recovery → update/uninstall.

---

## 11. PROCESS / RUNTIME TOPOLOGY

Planned double-click flow (NOT implemented):

```
User launches TerraFlow
   │
   ▼
Launcher (validate Node runtime, install layout, ports)
   │
   ▼
Environment checks (paths exist, output dir writable, single instance on :3000)
   │
   ▼
PostgreSQL health (port 5432)  ── down ──▶ start Docker Desktop → docker compose up -d → wait
   │
   ▼
Start Core API (node apps/api/src/server.js, hidden, logs to output/logs/)
   │
   ▼
Engine boots; recover() marks leftover jobs failed; watcherManager.boot() starts runOnStartup watchers
   │
   ▼
Web/PWA UI served by the API at http://localhost:3000
   │
   ▼
Open default browser (or installed PWA surface) — browser is NOT the runtime
```

**Failure & recovery paths:**
- Docker unavailable → clear message, bounded retry, do not crash.
- Postgres unreachable → `/api/health` reports `db: down`; UI still loads where possible.
- Port 3000 already in use by an API instance → treat as already-running; open browser.
- API crash at runtime → health loop restarts with backoff; logs preserved; watchers resume
  via Core boot recovery.
- Machine restart / login → autostart brings Docker+Postgres+API back; `runOnStartup` watchers
  resume. Browser closed → runtime keeps running.

---

## 12. INSTALLATION / UPDATE MODEL (planned)

Install into `%LOCALAPPDATA%\TerraFlow`.

- **Copied:** workspace layout (root package.json, package-lock.json, `packages/*`,
  `apps/api`), the Core-produced Web bundle into `apps/api/public`, `.env`, `docker-compose.yml`.
- **Generated:** launcher/scripts (e.g. `run.ps1`, `.vbs` wrappers), autostart registration
  (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`), log files.
- **Persistent (must survive upgrades):** `output/` entirely (jobs, workflows, watchers,
  templates, settings, uploads, mappings) and the PostgreSQL volume `terraflow_pgdata`.
- **Replaceable (upgrade):** application code, node_modules (fresh `npm ci --omit=dev`), the
  Web bundle.
- **Never deleted:** user data — `output/` and the DB volume (documented choice; uninstall
  removes autostart + processes but preserves user data unless explicitly requested).

---

## 13. PLATFORM ABSTRACTION

| Kind | Item |
|---|---|
| Core assumptions | `path.resolve`/`path.join`; `ROOT` depth rule; `output/**` layout; JSON as truth; Docker Postgres; single-port; watchers `.kmz`; draft/apply; idempotency |
| Platform assumptions | Docker Desktop at `C:\Program Files\Docker\Docker\Docker Desktop.exe`; drive-letter enumeration in `/api/fs/roots`; `wscript`/vbs; HKCU Run; `Test-NetConnection` port checks; default browser |
| Needs abstraction | `ROOT`/install-dir resolution; Docker/Postgres lifecycle; process supervision; auto-start; update/uninstall; health monitoring; log rotation |
| Stays platform-specific | All launcher/installer/supervisor/autostart code (Desktop repo only) |

Rule: Core gains platform-neutral contracts when needed; Windows-specific mechanics stay in
the Desktop repository.

---

## 14. AGENT WORK SPLIT

- **Agent A — TerraFlow Core/Web** (owns this repository): Engine evolution, API evolution,
  Web/PWA, domain features, core watchers/business behavior, integrations, AI/automation,
  service improvements, product architecture, shared docs.
- **Agent B — TerraFlow Desktop** (owns `TerraFlow-Desktop`): launcher, installer, packaging,
  local runtime management, process supervision, auto-start, Docker/PostgreSQL lifecycle,
  Windows integration, local health monitoring, runtime recovery, update/uninstall,
  desktop distribution.

Both agents work independently and must not modify each other's responsibilities. Agent B
must never become a second Core team.

---

## 15. CROSS-AGENT CONTRACT

Agent B must:

- Treat Core as an **external contract** (API, engine exports, env vars, output layout,
  build artifacts).
- **Never modify Core behavior, engine, domain logic, or UI source.**
- Consume Core via contracts/build artifacts/runtime interfaces, **not duplicated source**.
- If a concrete platform incompatibility is proven, **propose** a documented change/contract
  request to Agent A; never implement speculative Core changes itself.
- Keep desktop implementation out of the Core repository.

---

## 16. IMPLEMENTATION ROADMAP (Desktop track)

- **Phase 0 — Discovery:** read this handoff + `docs/product/README.md` +
  `docs/architecture/README.md`; verify `CONTRACT_WITH_CORE.md` against the Core checkout.
- **Phase 1 — Runtime packaging:** ship the Core runtime to the install dir without forking
  (workspace copy or npm workspace tarball; `npm ci --omit=dev`); stage the
  `VITE_WATCHER_ENABLED=true` Web bundle into `apps/api/public`.
- **Phase 2 — Launcher:** double-click launcher → validate → boot DB → start API → open browser.
- **Phase 3 — Process lifecycle:** hidden background process, log capture, single-instance guard.
- **Phase 4 — Docker/PostgreSQL lifecycle:** start Docker Desktop, `docker compose up -d`,
  bounded wait for :5432; handle unavailable states.
- **Phase 5 — Health/recovery:** monitor `/api/health` + process; auto-restart with backoff.
- **Phase 6 — Installation:** `%LOCALAPPDATA%\TerraFlow` layout, autostart registration,
  upgrade preserving `output/` + DB volume, uninstall.
- **Phase 7 — Testing:** implement the matrix in the Desktop repo `docs/TESTING.md`.
- **Phase 8 — Release packaging:** distributable artifact + versioning tied to Core versions.

Adjustments: Phase 1 must be validated against the actual Core checkout; phase ordering may
change based on discovery findings.

---

## 17. TEST STRATEGY (planned)

Matrix in the Desktop repo (`docs/TESTING.md`): clean install, first launch, subsequent
launch, already-running services, Docker unavailable, Postgres unavailable, API crash, engine
crash, watcher crash, browser closed, machine restart, Windows login, corrupted state,
upgrade, uninstall, resume after interruption. Core tests already cover engine/database
behavior (36 tests via `node --test`).

---

## 18. FUTURE COMPATIBILITY (preserve, don't implement)

Leave room for: Linux/macOS runtimes (keep launcher/services/installer split portable),
non-Docker database strategies, possible cloud deployment, multiple agents, external AI
providers, and additional TerraFlow clients — without changing Core contracts.

---

## 19. ARCHITECTURAL DECISIONS

| Decision | Reason | Alternatives rejected | Consequences |
|---|---|---|---|
| Single-port API + static hosting | One process, simple topology | Separate web/API servers | One Node process to supervise |
| Standard JSON as source of truth | Adapters derive from it | DB/Excel as master | All adapters idempotent |
| Draft/apply before writes | Safe by default | Direct writes | Reviewable jobs |
| Plugin contracts | Extensibility without forks | Hard-coded adapters | 5 built-ins; discovery deferred |
| Managed watchers + runOnStartup | Background automation | Cron/OS services | Persisted in output/jobs/watchers.json |
| Build-flag watcher separation | Web cannot have watchers | Removing watchers | Desktop bundle enables; public hides |
| Docker Postgres | Reproducible DB | Native Postgres | Desktop owns its lifecycle |
| Launcher + auto-start (not Electron/SEA) | No native-window/exe need | Electron, Node SEA | Thin, portable runtime layer |
| Separate Desktop repository | Independent tracks | One monorepo | Contract-based integration |
| Desktop adapts to Core | One product | Distorting Core | Change requests, not silent edits |

---

## 20. TERRAFLOW MASTER HANDOFF

### What TerraFlow is

A local-first, intelligent workflow engine (KMZ/CSV → stages → Excel/PostgreSQL), one product
with two tracks: **Core/Web** (this repository) and **Desktop Runtime** (separate repository).

### What already exists (Core)

Complete monorepo: engine (98 exports, 7 stages, 5 plugins), single-port Express API with
full REST + SSE, React/Vite PWA, managed watchers, template manager, draft/apply, AI config +
daily usage guard, CSV→DB plugin pair, 36 tests. Postgres via Docker compose. Public web
build deployed to Vercel (static SPA only). Watcher UI separated by `VITE_WATCHER_ENABLED`.

### What Core owns

Engine, API, Web/PWA, domain model, database contracts, artifact contracts, execution model,
watcher contracts, platform-independent architecture and docs (`docs/product/`,
`docs/architecture/`).

### What Desktop owns

Launcher, installer, packaging, process lifecycle/supervision, auto-start, Docker/Postgres
lifecycle, Windows integration, local health monitoring, recovery, update/uninstall,
distribution. **Nothing implemented yet — GREENFIELD.**

### What Desktop must NOT touch

Engine source, domain logic, API semantics, UI source, database schema. No fork, no
duplication, no second UI, no Electron/SEA-for-its-own-sake.

### Why Desktop exists

The product is local-first; watchers and background processing must run independently of the
browser. The downloadable runtime makes the existing Core service locally runnable and
continuously operational.

### How the local runtime is expected to work

Launcher → validate → ensure PostgreSQL (Docker) → start Core API → open browser to
`http://localhost:3000` → supervise + auto-start on login + health/recovery. Browser is not
the runtime.

### How the Web UI relates to Desktop

The Web/PWA UI is the primary interface. Desktop consumes the Core-produced bundle and hosts
it locally via the Core API's static serving. No UI fork.

### How API/Core/Engine communicate

Browser ↔ REST/SSE ↔ single-port Express API ↔ engine ↔ ai/excel/database/shared ↔ Postgres +
`output/`. All platform-independent.

### Contracts to preserve

Env contract, output/artifact layout, `/api/health`, single-instance-per-output rule, Docker
compose + `terraflow_pgdata` volume, watcher `runOnStartup` boot, build flag
`VITE_WATCHER_ENABLED=true` for the desktop bundle.

### Relevant files/modules (Core)

`packages/engine/src/index.js` (exports), `config.js` (paths/env), `orchestrator.js` +
`stages.js` (pipeline), `watch.js` + `watchers.js` (watchers), `plugins.js` + `plugins/`
(contracts), `apps/api/src/server.js` (API), `apps/web/src/{env.js,App.jsx,api.js}` (UI/flag),
`packages/database/{schema.sql,src/records.js}`, `docker-compose.yml`, `docs/*`.

### Implemented vs not implemented

Implemented: all Core above. **Not implemented:** the entire Desktop Runtime (launcher,
installer, supervisor, auto-start, Docker orchestration, packaging, update/uninstall).

### What remains to be built

The 8 desktop phases (§16), in the `TerraFlow-Desktop` repository, against the contracts in
`CONTRACT_WITH_CORE.md`, validated with the test matrix (§17 / Desktop `docs/TESTING.md`).

### Getting started (next agent)

1. Clone `TerraFlow-Desktop` and this Core repo (branch `main`, commit `5293e24`).
2. Read this handoff, then `docs/product/README.md` and `docs/architecture/README.md`.
3. Read `docs/CONTRACT_WITH_CORE.md` in the Desktop repo; verify every fact against the Core
   checkout.
4. Build the Web bundle with `VITE_WATCHER_ENABLED=true` and confirm the API boots from a
   clean install dir before writing any launcher code.
5. Implement phases 1–2 (runtime packaging, launcher) first; do not design new Core features.
