# TerraFlow Engine — Roadmap

> Companion to [VISION.md](VISION.md) and [ARCHITECTURE_PLAN.md](ARCHITECTURE_PLAN.md).
> This file tracks the **versioned execution plan** (0.1 → 1.0). Status reflects
> what is done in the repo today.

> **Two tracks (v0.6+):** TerraFlow is ONE product with TWO tracks.
> 1. **Core/Web** — this repo (`Aguira-Tunnel`): engine, packages, REST API and
>    the web UI. Source of truth for all behavior and this roadmap.
> 2. **Desktop Runtime** — separate repo (`TerraFlow-Desktop`): a native wrapper
>    that *hosts* the Core runtime (Watchers keep running independent of any
>    browser) and *consumes* the Core-produced web UI. It has its own
>    implementation plan and does not fork Engine/UI/domain code.
>
> The Desktop track is documented under [`docs/desktop/`](desktop/README.md),
> with the full handoff in
> [`docs/desktop/MASTER_HANDOFF.md`](desktop/MASTER_HANDOFF.md). Desktop work
> happens **outside** this repo and is not tracked in the Core milestone list
> below; only the contract (hosting + consuming the Core UI) is.

Legend: ✅ done · 🔄 in progress · ⏳ planned

**North star:** TerraFlow Engine is an intelligent **workflow engine**, not an
Excel tool. Excel is one output adapter. The MVP ships one polished workflow —
KMZ → AI → Excel — with a universal **Job** model and **safe execution**
(draft → preview → review → apply). Later workflows (PDF → OCR → Database,
CSV → Cleaning → CRM, Images → AI → Metadata, API → Transformation → Database)
are new workflow definitions, not new products.

---

## v0.1 — Foundation (monorepo) ✅

- npm workspaces monorepo: `packages/*` + `apps/*`.
- Packages: `@terraflow/shared`, `@terraflow/ai`, `@terraflow/excel`,
  `@terraflow/database`, `@terraflow/engine`.
- First workflow extracted **unchanged** into the engine package (no business
  logic changes): extract → AI enrich → DB sync → Excel fill (+ in-place fill).
- All legacy scripts (`src/scripts/*`, `src/lib/*`) deleted; CLI restored via
  `node packages/engine/src/cli.js <cmd>`.
- Excel fill made robust against shared-formula masters in the template's
  `تطابق` column (clones promoted before clearing, see DECISIONS.md D8).
- Docker Compose schema mount moved under `packages/database/schema.sql`.

## v0.2 — Engine orchestration ✅

- `runPipeline()` in `@terraflow/engine` with structured events:
  `stage:start`, `stage:progress`, `stage:end`, `stage:error`, `log`,
  `pipeline:complete`, `pipeline:error`.
- Engine is UI-agnostic and callable programmatically (not just via CLI).
- `createProvider()` AI factory; Groq adapter implements `AIProvider` interface.

## v0.3 — REST API ✅

- `apps/api` (Express) serving `http://localhost:3000`.
- Endpoints:
  - `GET /api/health` — liveness + DB check.
  - `GET /api/config` — non-secret runtime config.
  - `GET /api/status` — current / last pipeline job state.
  - `POST /api/pipeline` — trigger `extract → ai → db → fill` (202, 409 if running).
  - `GET /api/pipeline/events` — SSE stream (replays history, then live).
  - `GET /api/properties` — property catalog from PostgreSQL.
- Verified end-to-end: full pipeline via API in ~3 s (AI stage resumes from cache).

## v0.4 — Workflow MVP: the safe import loop ✅

> Scope redefined from the earlier "importer UI" plan to the product decision:
> TerraFlow Engine is a workflow engine; the frontend is the Basic-mode face of
> the MVP workflow.

**Workflow & Job model** ✅
- Workflow became the core abstraction: a workflow is `input source → steps →
  destination` (persisted store `output/jobs/workflows.json`; create/rename/
  delete/run; jobs carry `workflowId`). The KMZ → AI → Excel workflow is the
  first definition.
- Universal **Job** record: id, start / finish time, duration, status, workflow
  type, processed files, created / updated / skipped records, warnings, errors,
  execution logs. Jobs persist (`output/jobs/jobs.json`) and are the system
  history.

**Safe execution model** ✅
- `Run Workflow → Generate Draft → Preview Changes → User Review → Apply → Update
  Destination`. The destination is **never** modified before the user reviews.
- Draft preview (`output/jobs/job-<id>/draft.json`) shows the exact rows and
  row range that would be written; apply writes the filled copy (or the original
  with a forced backup).

**Input sources** ✅
- Single KMZ file, whole folder (browser upload), and **watch mode**: server-side
  `createWatchService` with debounce; start/stop from the UI or API
  (`POST /api/watch/start|stop`); each change batch becomes a `watch-sync` Job;
  visible **"Watching…"** state.

**Destination understanding** ✅
- `inspectExcel`: sheets, headers, sample rows, data sheet and start row.
- Auto-suggested mapping + **validation** (`ok / missing / duplicate-column /
  mismatch / duplicate-header`), **auto-create** of missing columns on apply,
  and **mapping profiles saved per template** (`output/mappings/`,
  `POST /api/excel/mapping/profile`).

**UI — Basic mode (6 visible steps)** ✅
1. Choose input (KMZ file / folder / watch)
2. Choose Excel template (+ write mode + column mapping with validation)
3. Run workflow
4. Progress (live SSE stages + log)
5. Review results (draft preview in-app)
6. Apply changes (download / write destination)

Everything else — provider, AI settings, advanced mapping, developer options,
logs, debug — stays hidden in Basic mode and unlocks in v0.5 (Professional mode).

**API** ✅
- Job-based endpoints (upload, inspect-excel, mapping + profile, run-with-mapping,
  draft preview, apply, watch start/stop/status, download). SSE streams job +
  watch events (`/api/jobs/events`, `watch:change` / `watch:log` / `watch:state`).
- Served on one port: the API builds and serves the web UI on `http://localhost:3000`.

## v0.5 — Professional mode & workflow building blocks ✅

- **Professional mode unlocks:** AI provider, prompt configuration, workflow
  settings, column mapping, JSON inspection, dry run, developer logs, job
  history, advanced diagnostics. All collapsible panels.
- **AI configuration** (real, applied): provider / model / API key / temperature /
  max tokens / prompt templates; test connection; **estimated cost & time** — the
  AI config page's "Estimated cost & time per run" card sizes a run (records,
  tokens per record, prompt overhead, $ per 1M tokens with free-tier default)
  and derives requests, total tokens, est. time (pacing delay + measured latency)
  and est. cost; **free-tier usage credit guard** — a daily token budget
  (default 60,000) is enforced from the real `usage` each Groq response reports
  (persisted daily counter, 30-day history, auto daily reset); the provider
  checks the budget before every request and the AI stage stops early with
  `UsageLimitError` once today's credit is spent (AIConfig "Free usage credit"
  card + `GET /api/settings/ai/usage` + `POST /api/settings/ai/usage/reset`).
- **Excel template manager**: upload workbook, **sheet preview** (live cell grid of
  the stored workbook via `GET /api/templates/:id/preview`, rendered in a portal
  popup with column letters / row numbers / highlighted header row), mapping editor
  (rename / ignore / add columns), validation rules, version history.
- **Workflow builder**: reusable workflows (input source + AI config + template +
  mapping + output); save / duplicate / export / import / run.
- **Watch jobs as managed items**: folder / single-file watches, debounce,
  run-on-startup, per-watcher run history and status.
- **Watch sync reconciles the destination workbook** (add / update / remove) with
  an incremental per-watcher AI cache + persisted row map, preserves the workbook's
  RTL sheet views on every write, writes in place (no rename → no OneDrive/Excel
  `EPERM`), and exposes a `previewInPlaceSync` dry-run for the add/update/remove
  plan before any write.
- **Persisted job history** ✅: date, file, duration, success, download result,
  re-run — `POST /api/jobs/:id/re-run` clones a terminal job into a fresh run;
  the Run history page links each job's result file.
- **Professional log viewer** ✅: persisted logs + SSE stream, level filters,
  search, export — `GET /api/logs` aggregates every persisted `pushJobLog`
  entry from `output/jobs/jobs.json` (survives restarts); the Logs page toggles
  Persisted / Live modes, filters by level, searches, and exports JSON or text.
- **Plugin contracts solidified** ✅: built-in adapters declared as the first
  plugin-shaped implementations (input `read`, output
  `inspect/draft/preview/apply`, AI `extract`) — `packages/engine/src/plugins.js`
  (contracts `CONTRACTS`, manifest validation `validateManifest`/`validatePlugin`,
  built-in factories `createInputPlugin`/`createOutputPlugin`/`createAiPlugin`,
  registry `listPlugins`/`resolvePlugin`/`createBuiltinPlugins`, `GET /api/plugins`
  audit list) so v0.6's plugin pair has a stable contract to ship against.

## v0.6 — A second workflow / adapter ✅

- **Second workflow shipped as a real plugin pair** ✅ (`0a3402c`):
  **CSV → Cleaning → Database** — input plugin `input-csv` (`read`) +
  output plugin `output-database` (`inspect/draft/preview/apply`) against a
  generic `records` table keyed by `(workflow_type, source_file, source_row)`;
  cleaning transform (Arabic digits, numeric coercion, no-data drops);
  `csv-read` + `clean` stages with `defaultStagesFor('csv-db')`; DB workflow
  dispatch in draft/apply; 18 engine tests incl. live-Postgres idempotency.
  Reuses the same Job model, draft/preview/apply flow and engine — proving
  Excel is one adapter, not the product.
- **Two-track separation** ✅ (`c50dded`): Core/Web (this repo) vs Desktop
  Runtime (`TerraFlow-Desktop`) documented in `docs/desktop/`,
  `docs/product/`, `docs/architecture/`.
- **Ecosystem tracks started** ✅ (2026-08-24/25): Matching Engine + Match Lab
  UI (`TerraFlow Matching system`) and the CRM dashboard track
  (`TerraFlow Dashboard`, v2.2/v2.3) evolving as sibling products around this core.

## v0.7 → v1.0 — Hardening & embedding 🔄

- **Engine as an embeddable module** ✅: stable, input-parameter-driven
  `runPipeline({ job })` contract with boundary validation
  (`contract.js` — `validateRunInput`, `ContractError`, pinned
  `ENGINE_CONTRACT_VERSION`); documented event schema (`ENGINE_EVENTS`,
  `STAGE_NAMES` in [docs/ENGINE_API.md](ENGINE_API.md)); hermetic
  embeddability tests (`engine/test/embed.test.js`) prove a plain-object call
  drives a real pipeline with no API/CLI/UI; workflow logic never depends on
  the UI (D22).
- **Versioned REST API + API docs** ✅: every business route served on both
  `/api/X` (legacy) and `/api/v1/X` (stable) by the same handler; live
  self-describing index (`GET /api/v1`) + OpenAPI dump
  (`GET /api/v1/openapi.json`); conventions and policy in
  [docs/API_V1.md](API_V1.md); the API module imports side-effect-free and is
  covered by smoke tests. The UI remains a thin adapter so TerraFlow
  ecosystem products (CRM, Cloud) can reuse the engine or the API.
- **Workspaces**: Projects / Workflows / Templates / Jobs / Settings stored
  locally per workspace; **backup/restore**; workspace switching (single default
  workspace before this).
- **Plugin system** ✅: registry + manifest + discovery for input / output / AI /
  workflow plugins; local plugin directory (`output/plugins/`); install /
  uninstall / enable / disable lifecycle; external plugin loader with
  `manifest.json` validation; Professional UI Plugins page with detail drawer;
  `scanPluginDir` discovers available plugins in the directory.
- **Local-first account scaffold** ✅: "Continue as Local User" first-run gate;
  local user store (`output/settings/user.json`) with display name, initials,
  theme, mode preferences; `GET/POST/PUT/DELETE /api/user` routes; sidebar user
  profile + topbar avatar wired to the user store; no real auth, no cloud, no
  sessions — identity only.
- **Migrations tooling** ✅ (`node-pg-migrate`-style): file-backed schema migrations
  (`packages/database/migrations/001_initial.sql` = canonical properties + records
  schema, reversible via `-- ==== DOWN ====` sections); `schema_migrations`
  tracking table; `migrateUp` / `migrateDown` / `migrateStatus` /
  `createMigrationFile` in `packages/database/src/migrate.js`; CLI
  (`migrate`, `migrate:status`, `migrate:down`, `migrate:create`); JSON **db
  backups + restore** (`backupDatabase` / `restoreDatabase`, portable, no
  pg_dump binary needed, `db:backup` / `db:restore`); **Docker Compose for the
  whole stack** (postgres + api + web-nginx, api migrates on boot and serves
  :3000, web SPA on :8080 proxying `/api`).
- v1.0 = a polished, production-ready, sellable workflow engine with the
  KMZ → AI → Excel workflow fully shipped.

---

*Next: [DECISIONS.md](DECISIONS.md) · [VISION.md](VISION.md) · [ARCHITECTURE_PLAN.md](ARCHITECTURE_PLAN.md) ·
[Desktop track](desktop/README.md)*
