# TerraFlow — Core Architecture & Platform Boundary

> This document describes the **actual current architecture** of the TerraFlow Core and
> the **boundary between Core and the Desktop Runtime**. It is grounded in the repository
> (branch `main`, commit `5293e24`). Distinguish CURRENT from FUTURE throughout.

---

## 1. Current architecture (as implemented)

TerraFlow is an **npm-workspaces monorepo**. Two apps and five packages:

```
apps/
  api/    Express server (single process, single port :3000). Serves /api/* and the
          static Web build from apps/api/public. Hosts the JobService (SSE events),
          the legacy watch service, and the managed watcher manager.
  web/    React + Vite + react-router (HashRouter) SPA. Talks to the API via relative
          /api/* (single-port model) or an absolute VITE_API_URL (split deploy).

packages/
  engine/  @terraflow/engine — platform-independent domain: config, jobs, workflows,
           watchers, templates, orchestrator (runPipeline), stages, draft/apply,
           plugin registry + 5 built-ins, KMZ/KML extractor, CSV parser, cleaning.
  ai/      @terraflow/ai — Groq provider (free models), testAiConnection, usage guard.
  excel/   @terraflow/excel — inspect/preview/mapping/fill (copy, in-place, sync).
  database/@terraflow/database — pg client, properties sync, generic records adapter.
  shared/  @terraflow/shared — normalize/price/standard JSON/async helpers.
```

**Process topology (single process):**

```
[Browser: Web/PWA SPA]
        │  REST /api/*  +  SSE /api/pipeline|jobs/events
        ▼
[Node process — apps/api/src/server.js]
   ├─ Express (static apps/api/public + /api/* routes)
   ├─ JobService (runs engine jobs in background, buffers events)
   ├─ watcherManager (managed watchers, fs.watch, run-on-startup boot)
   └─ watchService (legacy SOURCE_KMZ_DIR watcher)
        │ uses
        ▼
[packages/engine] → [packages/ai] [packages/excel] [packages/database] [packages/shared]
        │
        ▼
[PostgreSQL 16 — Docker container terraflow_pg on :5432, volume terraflow_pgdata]
```

**Data flow (KMZ MVP):** KMZ → extract (unzip→KML→parse→dedupe) → Standard JSON (source of
truth) → AI enrich (Groq) → PostgreSQL (`properties`) + Excel (copy/in-place/sync).
**Second workflow (v0.6):** CSV → `csv-read` → `clean` → Draft (insert/update/delete plan on
`records`) → Apply (idempotent upserts).

## 2. Component responsibilities

| Component | Responsibility | Files |
|---|---|---|
| API | HTTP adapter over the engine; job persistence + SSE fan-out; file uploads; local path browser | `apps/api/src/server.js` |
| Engine | Domain + pipeline + adapters (platform-independent) | `packages/engine/src/*` |
| AI | Groq provider, free models, daily usage budget | `packages/ai/src/*` |
| Excel | Workbook inspect/preview/mapping/fill | `packages/excel/src/*` |
| Database | Postgres client + properties/records adapters | `packages/database/src/*` |
| Shared | Normalization, price conventions, standard JSON, async helpers | `packages/shared/src/*` |
| Web | Product UI (shared source; watcher UI gated at build time) | `apps/web/src/*` |

## 3. Configuration & environment

- `.env` at the process CWD is loaded by `dotenv` (engine CLI and API).
- Core variables: `PORT`, `PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE`,
  `GROQ_API_KEY`, `GROQ_MODEL`, `AI_PROVIDER`, `GROQ_BASE_URL`, `SOURCE_KMZ_DIR`,
  `DONE_KMZ_DIR`, `EXCEL_TEMPLATE`, `ORIGINAL_EXCEL`, `EXCEL_OUTPUT_NAME`.
- Web build flag: `VITE_WATCHER_ENABLED=true` (local/desktop bundles keep the watcher UI;
  the public web build leaves it unset and shows the explainer landing page).
- Web build-time API base: `VITE_API_URL` (empty = single-port relative `/api/*`).
- `docker-compose.yml`: PostgreSQL 16-alpine, container `terraflow_pg`, port 5432, named
  volume `terraflow_pgdata`, schema init from `packages/database/schema.sql`.

## 4. Platform abstraction table

| Concern | Core assumption | Platform-specific reality | Needs abstraction? |
|---|---|---|---|
| Paths | `path.resolve`/`path.join`; `ROOT` = 3 levels above `packages/engine/src` | Install layout must preserve that depth | Yes — Desktop preserves workspace layout |
| Runtime data | `<ROOT>/output/**` | On Windows install it lives at `%LOCALAPPDATA%\TerraFlow\output` | Yes — resolved by preserving layout |
| PostgreSQL | Docker compose, `postgres:16-alpine`, port 5432 | Docker Desktop may be off; container start is Desktop's job | Yes — lifecycle owned by Desktop |
| Browser | SPA opened at `http://localhost:3000` | Default browser; no runtime dependency | Desktop opens it; not a runtime |
| Process | One long-lived Node process per `output/` | No cross-process locking on JSON stores | Desktop must ensure single instance |
| Watchers | `fs.watch` in-process, `.kmz` filter, `runOnStartup` | Must persist beyond any browser | Desktop keeps the process alive |
| Shell | None in Core | `wscript`/vbs, Docker Desktop path, HKCU Run | Desktop-only (must stay out of Core) |
| File filters | `.kmz` (folder watch), `.csv`, `.kml`, `.xlsx` | Product behavior, not platform | No |
| Secrets | `.env*` gitignored | Install copies real `.env` | Desktop handles on the user's machine |

## 5. Core ↔ Desktop boundary

| Concern | Core | Desktop Runtime |
|---|---|---|
| Engine | YES | NO (hosts, never duplicates) |
| Domain logic | YES | NO |
| API | YES | NO/host (starts it) |
| Database model | YES | NO (preserves volume) |
| Artifact model | YES | platform paths only |
| Web UI source | YES | NO |
| Web UI hosting | YES (serves static bundle) | hosts the Core-produced bundle |
| Launcher | NO | YES |
| Process lifecycle / supervision | NO | YES |
| Auto-start on login | NO | YES |
| Docker/Postgres startup | NO | YES (where required) |
| Health monitoring | shared contract (`/api/health`) | Desktop implementation |
| Filesystem access | core contract | platform-specific paths |
| Packaging / distribution | NO | YES |
| Windows integration | NO | YES |
| Update / uninstall | NO | YES |

**Rule:** Desktop adapts to Core. If the Desktop implementation discovers a genuine Core
change is required, it proposes a documented contract/change request — it never implements
speculative Core changes itself.

## 6. Deployment reality (important)

- The product is **local-first and stateful** — it cannot run as a Vercel serverless
  function (`app.listen()` at module load, read-only filesystem). Vercel hosts **only the
  static SPA** (`apps/web`, `vercel.json` rewrites, production build has watchers disabled).
- The local API + engine run on the user's machine on :3000. In a split deploy the SPA can
  point at a remote API via `VITE_API_URL` (tunnel) with documented caveats: **no API auth**,
  tunnel URL changes, and local-first features operate on the API host's filesystem.
- The Desktop Runtime is the supported way to get the full local product (watchers included).

## 7. What belongs in this directory

- `docs/product/README.md` — shared product & architecture truth (vision, domain, execution,
  artifact, event, watcher, API, database, principles, future direction).
- Existing deep docs remain authoritative: `docs/VISION.md`, `docs/ARCHITECTURE.md`,
  `docs/ARCHITECTURE_PLAN.md`, `docs/DATA_MODEL.md`, `docs/DECISIONS.md`, `docs/OPERATIONS.md`,
  `docs/ROADMAP.md`, `docs/VERSIONS.md`, `docs/STATUS.md`, `docs/STANDARD_JSON.md`.
