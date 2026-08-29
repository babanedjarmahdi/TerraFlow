# TerraFlow Engine — Project Status & Task Tracker

> **This is the living master checklist for the whole project.** It records every
> step, task and feature — done vs. not done — and is updated after **every**
> completed step, task or feature.
>
> **Rule for future work:** before starting any task, read this file +
> [ROADMAP.md](ROADMAP.md). After finishing any step/task/feature, update this
> file **first**, then commit. The plan lives in
> [ROADMAP.md](ROADMAP.md) (versions), [VISION.md](VISION.md) (product),
> [ARCHITECTURE_PLAN.md](ARCHITECTURE_PLAN.md) (blueprint).

**Legend:** ✅ done · 🔄 in progress · ⏳ planned · ⛔ blocked · ⚠️ needs care

---

## 1. The plan — master checklist

The project ships in 4 parts, mapped to ROADMAP versions.

### Part 1 — Workflow MVP: the safe import loop (ROADMAP v0.4) ✅

The engine becomes a real workflow engine: Job model, safe execution
(draft → preview → review → apply), job-based API + SSE, a real 6-step Basic UI.

#### 1.1 Workflow & Job model ✅
- [x] `packages/engine/src/jobs.js` — persisted Job store (`output/jobs/jobs.json`):
  create/update/get/list, job logs. `createJob` accepts `workflowId`.
- [x] `packages/engine/src/workflows.js` — persisted Workflow store
  (`output/jobs/workflows.json`): create/get/list/update/delete, `markWorkflowRun`
  (status completed/failed on job end).
- [x] Engine index exports jobs + workflows.
- [x] Job lifecycle: `running → completed | failed`, timestamps, duration,
  processed counts, log lines.

#### 1.2 Safe execution (run → draft → preview → apply) ✅
- [x] `packages/engine/src/draft.js` — draft/build/apply state machine
  (`buildDraft`, `getDraft`, `applyDraft`, `readJobRecords`), job-scoped
  dirs (`output/jobs/<id>/`).
- [x] Destination never touched before apply; apply reads the draft, writes
  only on explicit apply.

#### 1.3 Input sources
- [x] Single KMZ file upload (browser picker → `/api/jobs/:id/input`).
- [x] Whole folder of KMZ (multi-file upload).
- [x] `extractFromFiles(fileList)` in `packages/engine/src/extractor.js`
  (single-file / file-list input, split from `extractAll`).
- [x] **Watch mode UI** — Basic step 1 input source "watch folder" with a
  visible **"Watching…" state** and start/stop.
  - [x] Server side: `createWatchService` in `packages/engine/src/watch.js`
    (debounced, reusable, start/stop/close, `autoStart`) + `runWatcher` creates a
    `watch-sync` Job; CLI `watch`.
  - [x] API: `POST /api/watch/start` + `POST /api/watch/stop` (toggle) +
    `GET /api/watch` status; `watch:state` SSE event.
  - [x] UI: "Watch folder" option in ImportWizard step 1 (Standby/Watching badge,
    start/stop button, debounce display, link to Jobs).

#### 1.4 Destination understanding ✅ (core)
- [x] `packages/excel/src/inspect.js` — `inspectExcel` (sheets/headers/sample
  rows/data sheet detection) + `buildMapping` (auto-suggest field→column map).
- [x] Row math split into `packages/excel/src/rows.js`
  (`computeCopyRows`/`computeInPlaceRows`/`findStartRow`/`excelDateSerial`);
  `fill.js` refactored to use it, added `previewRows`.
- [x] Mapping validation (`validateMapping`: ok / missing / duplicate-column /
  mismatch / duplicate-header, `valid`, `issues`, `autoCreate`) against
  `EXPECTED_HEADERS`.
- [x] Auto-create missing columns: `ensureHeaders` in `fill.js`; threaded
  `autoCreate` through `previewRows` → `buildDraft` → `applyDraft` → API → wizard.
- [x] **Mapping profiles saved with the template**: `saveMappingProfile` /
  `getMappingProfile` (`output/mappings/<hash>.json`), `POST /api/excel/mapping/profile`,
  profile shown/saved in wizard step 1.

#### 1.5 Basic mode UI (6 steps) ✅
- [x] `apps/web/src/pages/ImportWizard.jsx` — real 6-step flow:
  1 Input → 2 Excel destination → 3 Run → 4 Progress → 5 Review draft → 6 Apply/download.
- [x] `apps/web/src/pages/Jobs.jsx` — reads real persisted jobs.
- [x] `apps/web/src/components/PipelineVisual.jsx` — `JOB_STAGES` incl. draft/apply.

#### 1.6 Job-based REST + SSE API ✅
- [x] `apps/api/src/server.js` — JobService (background runs, SSE broadcast,
  stage counters), uploads, excel inspect/mapping, jobs CRUD/run/draft/apply/
  download, watch wiring, `GET /api/properties`.
- [x] SSE: `/api/pipeline/events` (legacy) + `/api/jobs/events`.
- [x] Workflow endpoints: `GET/POST /api/workflows`,
  `GET/PUT/DELETE /api/workflows/:id`, `POST /api/workflows/:id/run`.
- [x] Legacy `POST /api/pipeline` kept.

#### 1.7 Single-port serving (:3000) ✅
- [x] Web app built into `apps/api/public`, served by API on
  `http://localhost:3000`. Vite dev (5173) optional only.
- [x] `npm.cmd run build:web` = build web + copy `dist` → `apps/api/public`.
- [x] `docs/OPERATIONS.md` updated to the single-port flow.

#### 1.8 Verification ✅
- [x] 13/13 tests pass (`packages/excel/test/price.test.js` + `rows.test.js`).
- [x] `vite build` clean; runtime smoke test (upload → job → draft → apply →
  download) OK; workflow create→run→status verified.

#### 1.9 Docs-alignment pass (approved plan) ✅
- [x] `docs/VISION.md` — §3 "where we are" updated (safe loop Jobs/draft/apply,
  Watch mode start/stop, single-port monorepo); v0.4 section marked ✅.
- [x] `docs/ROADMAP.md` — v0.4 marked ✅ with full done breakdown (workflows/jobs,
  safe execution, input sources incl. watch, destination understanding, 6-step UI,
  API, single-port); v0.5–v0.7 rows aligned.
- [x] `docs/ARCHITECTURE_PLAN.md` — aligned: §4 folder tree (rows/inspect/workflows/
  kmz/mappings + serve-from-web note), §11 live-v0.4 API note, §15 roadmap (v0.4 ✅),
  §16 MVP "shipped in v0.4"; §6/§7/§8/§9/§18/§19 already aligned.
- [x] `docs/DECISIONS.md` — added **D18–D24** (engine/Excel-one-adapter, Jobs=system
  history, Basic/Professional=views not products, desktop-first/local-first, workflow
  logic never depends on UI, plugins, workspaces); D11–D17 already present.
- [x] `docs/PLAN.md` — header note now points to STATUS.md too.
- [x] `docs/ARCHITECTURE.md` — single-port diagram (`apps/web ←REST+SSE→ apps/api`
  served from :3000), module table updated, new §5 Watch mode section, folder
  listing; stale references removed.
- [x] `docs/STANDARD_JSON.md` — already reframed as canonical record contract; no
  change needed.
- [x] `docs/DATA_MODEL.md` — Job record fields updated (`workflowType` examples,
  `workflowId`, draft/output object rows), workspace reservations noted, draft/output
  paths (`output/jobs/job-<id>/`).
- [x] `docs/OPERATIONS.md` — watch rewritten to user-controlled WatchService +
  API/SSE events; outputs table (filled/jobs/workflows/mappings); API list expanded.
- [x] `README.md` — STATUS link + docs-table row, capabilities reframe (workflows/
  jobs, destination understanding, single-port, user-controlled watch), full
  job-based API table.

### Part 2 — Professional mode & workflow building blocks (ROADMAP v0.5) ⏳
- [ ] Professional mode unlocks: AI provider config, prompt configuration,
  workflow settings, column mapping editor, JSON inspection, dry run, developer
  logs, job history, diagnostics (collapsible panels).
- [x] AI configuration (real): provider/model/key/temperature/max tokens/prompt
  templates; test connection; estimated cost & time.
  - [x] Persisted settings store + `GET|PUT /api/settings/ai` + `POST /api/settings/ai/test`
    + AIConfig panel (Groq **free-tier models only**).
  - [x] Estimated cost & time per run — AIConfig "Estimated cost & time per run" card:
    records, tokens per record, prompt overhead/request, $ per 1M tokens (0 = free tier);
    derives requests, total tokens, est. time (pacing delay + measured test latency) and
    est. cost.
  - [x] Free-tier usage credit guard — daily token budget (default 60,000 = Groq
    llama-3.3-70b free cap). The provider reads the **real token usage from every API
    response** (`data.usage`), persists a daily counter (`output/settings/ai-usage.json`,
    atomic writes, 30-day history), checks the budget before each request and rejects
    with `UsageLimitError` when spent; `aiStage` stops early instead of burning more
    requests. API: `GET /api/settings/ai/usage` + `POST /api/settings/ai/usage/reset`;
    AIConfig "Free usage credit" card (on/off toggle, daily budget, used/limit progress
    bar with warn/danger states, 7-day history bars, Reset today).
- [ ] Excel template manager: upload workbook, sheet preview, mapping editor
  (rename/ignore/add columns), validation rules, version history.
  - [x] Store + versioning + API (`GET|POST /api/templates`, `GET|PUT|DELETE /api/templates/:id`,
    `POST /api/templates/:id/map`, version download) + manager UI.
  - [x] Sheet preview rendered from the stored workbook — `previewSheet` in
    `packages/excel/src/inspect.js` (safe cell-text reader for shared-formula/rich-text
    cells), `GET /api/templates/:id/preview` (live grid of the active version's data
    sheet), **Preview** button + `SheetPreview` popup (portal) in the template manager
    with column letters, row numbers and a highlighted header row.
- [x] Workflow builder: reusable workflows (input + AI config + template +
  mapping + output); save/duplicate/export/import/run.
  - [x] Richer workflow definition: `input` (sourceDir), `templateId`, `ai`
    (model/temperature) override persisted per workflow; `runPipeline` merges
    per-job `destination` + `ai` over `loadConfig`.
  - [x] `duplicateWorkflow`/`exportWorkflow`/`importWorkflow` + API
    `POST /api/workflows/:id/duplicate`, `GET /api/workflows/:id/export`,
    `POST /api/workflows/import`; run resolves `templatePath` via
    `activeTemplatePath(workflow.templateId)`.
  - [x] Workflows UI: input folder + template dropdown + free-tier AI model +
    temperature in the create form, per-card Run/Duplicate/Export/Jobs, Import
    button, rename-in-place, run badge.
- [x] Watch jobs as managed items: folder/single-file watches, debounce,
  run-on-startup, per-watcher history/status.
  - [x] Persisted Watcher store `output/jobs/watchers.json`
    (`createWatcher`/`updateWatcher`/`deleteWatcher`/`pushWatcherHistory`,
    history capped at 20) + `createWatcherManager` (one debounced watch service
    per watcher, per-watcher run-on-startup boot, pending re-sync while busy).
  - [x] Watcher workflow settings: own stages, AI override, auto-apply, and a
    destination workbook (registered template's active version **or** an
    explicit file path, copy vs modify-original); `sync` builds the job with
    `destination` (`templatePath` via `activeTemplatePath`, or `originalPath`)
    + `ai`, merged per-job by `runPipeline`; history records status/records on
    job end (`JobService.run` returns the settled promise).
  - [x] API: `GET|POST /api/watchers`, `GET|PUT|DELETE /api/watchers/:id`,
    `POST /api/watchers/:id/start|stop|sync|history/clear`; legacy `/api/watch*`
    kept. Local path browser `GET /api/fs/roots` + `GET /api/fs/list`.
  - [x] Watchers page (PRO): create/edit form with **folder/file picker**
    (server-side explorer modal), stages editor, destination selector
    (template or explicit file + browse, copy/original), AI override; per-card
    Start/Stop/Sync now/Edit/Delete, run history table + clear.
  - [x] Import wizard "Watch folder" (step 1) linked to managed watchers:
    watcher picker + "Choose folder…" (creates/updates + starts a watcher) +
    collapsible watch-workflow editor (stages, copy/original, template or
    explicit file via browse, Save/Load) + "Manage watchers" link.
- [x] Persisted job history: date, file, duration, success, download result,
  re-run.
- [x] Professional log viewer: persisted logs + SSE, level filters, search, export.
- [x] Plugin contracts solidified: built-in adapters declared as the first
  plugin-shaped implementations (input `read`, output
  `inspect/draft/preview/apply`, AI `extract`).

### Part 3 — A second workflow / adapter (ROADMAP v0.6) ✅
- [x] Second, non-Excel destination workflow shipped as a real **plugin pair**
  (commit `0a3402c`, 2026-08-10): **CSV → Cleaning → Database**.
  - [x] Input plugin `input-csv` (`read`) — `plugins/csv-input.js` +
    `csv.js` parser; output plugin `output-database`
    (`inspect/draft/preview/apply`) — `plugins/db-output.js` +
    `packages/database/src/records.js`, generic `records` table keyed by
    `(workflow_type, source_file, source_row)`.
  - [x] Cleaning transform (`cleaning.js`: Arabic digits, numeric coercion,
    no-data drops); stages `csv-read` + `clean`;
    `defaultStagesFor('csv-db')`.
  - [x] DB workflow dispatch in draft/apply (insert/update/delete plan on
    `records`, idempotent upserts).
  - [x] 18 engine tests incl. live-Postgres idempotency (`test/csv.test.js`,
    `test/plugins.test.js`).
- [x] Two-track separation documented (Core/Web vs Desktop Runtime,
  commit `c50dded`) — `docs/desktop/`, `docs/product/`, `docs/architecture/`.
- [x] Ecosystem tracks started as sibling products around this core:
  **TerraFlow Matching system** (contracts, TS serving core, real-estate
  domain, Python ML loop, Match Lab UI console) and **TerraFlow Dashboard**
  (CRM v2.2/v2.3 — DB-is-truth auto-sync to the live Excel workbook, inline
  editing, Excel drag-drop import).

### Part 4 — Hardening & embedding (ROADMAP v0.7 → 1.0) 🔄
- [x] Engine as embeddable module: stable, input-parameter-driven
  `runPipeline({ job })` contract with boundary validation
  (`contract.js`: `validateRunInput`/`ContractError`/`ENGINE_CONTRACT_VERSION`),
  documented event schema (`ENGINE_EVENTS`, `STAGE_NAMES`) in
  [docs/ENGINE_API.md](ENGINE_API.md), and a hermetic embeddability test suite
  (`test/embed.test.js`) proving a plain-object call drives a real pipeline
  end-to-end with no API/CLI/UI.
- [x] Versioned REST API + API docs; UI is a thin adapter.
  - [x] Dual-prefix serving: every business route registered once through a
    helper that mounts it at both `/api/X` (legacy) and `/api/v1/X` (stable) —
    same handlers, zero duplication. Self-describing `GET /api/v1` index
    (conventions + live endpoint catalog with legacy twins) +
    `GET /api/v1/openapi.json` (OpenAPI 3.0 dump).
  - [x] Side-effect-free import of `apps/api/src/server.js` — job recovery,
    watcher boot and the listener moved into `start()` (auto-invoked only when
    run directly). The API is now embeddable/testable like the engine.
  - [x] `docs/API_V1.md` + smoke tests `apps/api/test/api.test.js`
    (ephemeral port, prefix-equivalence, catalog sanity); root test glob now
    covers `apps/*/test`.
- [x] **Workspaces**: Projects / Workflows / Templates / Jobs / Settings per
  workspace; `workspaceId` reserved in schema now; backup/restore; switching.
- [ ] **Plugin system**: registry + manifest + discovery for input / output / AI /
  workflow plugins; local plugin directory; Professional UI lists plugins.
- [ ] Local-first account scaffold ("Continue as Local User"); offline-ready.
- [ ] Migrations tooling (`node-pg-migrate`), backups, Docker Compose for the
  whole stack (db + api + web).
- [ ] v1.0 = polished, production-ready, sellable engine with KMZ→AI→Excel shipped.

---

## 2. Done log (chronological)

| Date | What | Files | Commit |
|---|---|---|---|
| 2026-08-26 | **Part 4 item 6 — migrations tooling (v0.7.5)**: `packages/database/src/migrate.js` — file-backed schema migrations (`packages/database/migrations/001_initial.sql` = canonical properties + records schema), `schema_migrations` tracking table, `migrateUp`/`migrateDown`/`migrateStatus`/`createMigrationFile`, reversible `-- ==== DOWN ====` sections, per-migration transactions; `packages/database/src/backup.js` — portable JSON DB backup/restore (`backupDatabase`/`restoreDatabase`, no pg_dump binary needed; `output/backup/db/<ts>.json`); `packages/database/src/cli.js`; root scripts `migrate`/`migrate:status`/`migrate:down`/`migrate:create`/`db:backup`/`db:restore`; **Docker Compose whole stack** (postgres + api which migrates on boot + web-nginx SPA on :8080 proxying `/api`); verified live: Docker started, `terraflow_pg` healthy, `001_initial` applied + tracked, real DB backup (3 tables, 157 rows), 54/54 tests pass (DB tests no longer skip). | `packages/database/src/{migrate,backup,cli,index}.js`, `packages/database/migrations/001_initial.sql`, `packages/database/test/migrate.test.js`, `packages/database/package.json`, `package.json`, `docker-compose.yml`, `apps/nginx.conf` | this commit |
| 2026-08-26 | **Part 4 item 5 — local-first account scaffold (v0.7.4)**: `engine/user.js` — local user store (load/save/get/delete, `output/settings/user.json`, atomic writes, auto-generated initials from display name); API routes `GET/POST/PUT/DELETE /api/user`; first-run `UserGate` component — full-screen "Welcome to TerraFlow" gate with "Continue as Local User" onboarding; sidebar user profile (avatar + display name, click → settings); topbar avatar wired to user initials (replaces hardcoded "MJ"); user state threaded through `App.jsx` → `Shell` → `Sidebar`/`TopBar`; `engine/index.js` exports updated; gate screen CSS + sidebar-user + responsive compact rule; 53/53 tests. | `engine/user.js`, `engine/index.js`, `api/server.js`, `web/api.js`, `web/components/UserGate.jsx`, `web/App.jsx`, `web/components/Layout.jsx`, `web/styles.css` | this commit |
| 2026-08-26 | **Part 4 item 4 — plugin system (v0.7.3)**: `plugins.js` extended with local plugin directory (`output/plugins/`), `manifest.json` validation + external plugin loader (`import()`), plugin lifecycle (install/uninstall/enable/disable), `scanPluginDir()` discovers available-but-not-installed plugins, `registry.json` persistence, runtime instance cache; new API routes: `POST /api/plugins/install`, `DELETE /api/plugins/:id`, `PUT /api/plugins/:id/enable`, `PUT /api/plugins/:id/disable`, `GET /api/plugins/scan`; Professional UI Plugins page (`pages/Plugins.jsx`) with installed/available sections, detail drawer, enable/disable/uninstall actions, install-from-path input; `engine/index.js` exports updated; 53/53 tests pass. | `engine/plugins.js`, `engine/index.js`, `api/server.js`, `web/api.js`, `web/pages/Plugins.jsx`, `web/App.jsx`, `web/components/Layout.jsx`, `web/styles.css` | this commit |
| 2026-08-26 | **Part 4 item 3 — workspaces (v0.7.2) + Excel corruption fix**: (a) `engine/workspaces.js` — workspace store (CRUD, backup tar.gz/zip, restore, active workspace tracking, stats); workspace-aware stores (`jobs.js`, `workflows.js`, `watchers.js`, `templates.js` — new workspaces get `output/workspaces/<id>/` dirs, default uses flat `output/`); workspace path resolvers in `config.js`; API routes `GET/POST/PUT/DELETE /api/workspaces`, `POST /api/workspaces/switch`, `POST /api/workspaces/:id/backup`, `POST /api/workspaces/restore`, `GET /api/workspaces/:id/stats`; workspace switcher dropdown in sidebar + full Workspaces management page (`pages/Workspaces.jsx`). (b) **Excel corruption fix** (`fill.js`): root cause — ExcelJS `writeFile()` calls `fs.createWriteStream()` which truncates to 0 bytes instantly; any failure after truncation = data loss. Fix: `safeWriteExcel()` wrapper writes to temp file → validates > 500 bytes → atomic rename; auto-restores from backup if original destroyed. File restored from 300KB backup (was 0 bytes). 53/53 tests. | `engine/workspaces.js`, `engine/config.js`, `engine/jobs.js`, `engine/workflows.js`, `engine/watchers.js`, `engine/templates.js`, `engine/index.js`, `api/server.js`, `web/api.js`, `web/Layout.jsx`, `web/Workspaces.jsx`, `web/App.jsx`, `web/styles.css`, `excel/fill.js` | this commit |
| 2026-08-26 | **Part 4 item 2 — versioned REST API (v0.7.1)**: every route now served at both `/api/X` (legacy) and `/api/v1/X` (stable) via a single dual-registration helper (60 routes, zero duplication); self-describing `GET /api/v1` index + `GET /api/v1/openapi.json`; `server.js` import made side-effect-free (`start()` guards recover + watcher boot + listen) so the API embeds/tests like the engine; `docs/API_V1.md`; 6 API smoke tests on an ephemeral port; root test glob covers `apps/*/test`. 47/47 tests total. | `apps/api/src/server.js`, `apps/api/test/api.test.js`, `package.json`, `docs/API_V1.md`, README | this commit |
| 2026-08-26 | **Part 4 item 1 — embeddable engine core (v0.7)**: `packages/engine/src/contract.js` — stable input-parameter-driven boundary for `runPipeline({ job, stages, env, emitter, signal })` with `validateRunInput` (fails loudly with `ContractError` before any stage/event) + pinned `ENGINE_CONTRACT_VERSION`, canonical `STAGE_NAMES`, and a frozen `ENGINE_EVENTS` catalog in `events.js`; documented event schema in `docs/ENGINE_API.md`; hermetic embeddability tests `test/embed.test.js` (plain-object call → csv-read+clean run → ordered events asserted; violations reject pre-stage). 41/41 tests. | `engine/contract.js`, `events.js`, `orchestrator.js`, `index.js`, `test/embed.test.js`, `docs/ENGINE_API.md` | this commit |
| 2026-08-26 | **Repo relocation**: TerraFlow Engine core moved into `New folder (2)/` — committed as a pure move (103 renames, history preserved); `.gitignore` negation order fixed so `.env.example` stays tracked. Sibling products (`TerraFlow Matching system`, `TerraFlow Dashboard`, `TerraFlow AMS`, `TerraFlow-Desktop`) live next to the core folder. All run commands now execute from `New folder (2)/`. | repo layout, `.gitignore` | `976f9f5` |
| 2026-08-25 | **CRM v2.2 → v2.3 + redesign** (`TerraFlow Dashboard`): DB-is-truth auto-sync to the live Excel workbook, every info inline-editable (v2.3), Excel drag-drop import; CRM-inspired dark glassmorphic redesign with comprehensive PROJECT.md docs. | `TerraFlow Dashboard/*`, docs | `d5c8b8e` → `1e848ef` |
| 2026-08-24 | **Matching Engine track** (`TerraFlow Matching system`): contracts, TypeScript serving core, real-estate domain, Python ML loop, standalone UI console (`ec5d67c`); Match Lab rebuilt as an end-user product — pick / what-for / results / why over real engine output + read-only store API (`a557eff`); single-page pick/look-for/matches workflow (`e289ae8`); TerraFlow design language — gradient header, light/dark themes, sidebar workflow, descriptor-driven multi-domain UI (`ac09ef9`). | `TerraFlow Matching system/*` | `ec5d67c` → `ac09ef9` |
| 2026-08-10 | **Part 3 (v0.6) complete**: CSV → Cleaning → Database as a real plugin pair (`input-csv` read + `output-database` inspect/draft/preview/apply) against a generic `records` table keyed by `(workflow_type, source_file, source_row)`; cleaning transform (Arabic digits, numeric coercion, no-data drops); `csv-read`+`clean` stages with `defaultStagesFor('csv-db')`; db workflow dispatch in draft/apply; 18 engine tests incl. live-Postgres idempotency. Plus two-track separation docs (Core/Web vs Desktop Runtime). | `engine/plugins/*`, `engine/csv.js`, `engine/cleaning.js`, `stages.js`, `draft.js`, `database/src/records.js`, `docs/desktop/`, `docs/product/`, `docs/architecture/` | `0a3402c`, `c50dded` |
| 2026-08-08 | **Privacy/responsiveness UI pass**: removed "groq"/"Groq" wording from all visible UI (TopBar AI chip now "AI engine", AIConfig provider label "cloud", "Free-tier models only", "OpenAI-compatible endpoint", About "pluggable provider", plugin audit name "AI extract"); removed internal host reveals (StatusBar `localhost:3000` deleted, Settings "Private workspace" / "Local store" / "SSE events enabled"); made the layout responsive (icon-only sidebar ≤1000px, compact topbar/hero/page ≤700px, `.nav-item` labels wrapped in `<span>` so icon-only collapsing works); Basic/Professional mode now actually gates nav + PRO pages (`ProGate`, nav filtering, Settings Segmented wired to `mode`/`setMode`, `.pro-lock`). Web rebuilt and copied to `apps/api/public`. | `components/Layout.jsx`, `pages/AIConfig.jsx`, `pages/About.jsx`, `pages/Settings.jsx`, `App.jsx`, `apps/api/src/server.js`, `engine/plugins.js`, `styles.css`, docs | — |
| 2026-08-08 | **Restore watcher #4 + full end-to-end verification**: watcher #4 "Watch GOOGLE EARTH" restored in the store (`output/jobs/watchers.json`, id 4, full history, `runOnStartup:true`, `autoApply:false`, steps `extract/ai/db/fill:original`, template `t2`, target `CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx`, mode `original`) — root cause of it "not doing its job" was **Postgres down** (`db:"down"` → every sync's `db` stage failed) + `runOnStartup` off. Docker Desktop started, `terraflow_pg` healthy, `/api/health` → `db:"up"`. Server restarted (PID 16632) → watcher auto-started (`runtime.watching:true`); manual sync **job #41 completed** (149 processed, AI 152 OK from cache, DB 152 rows, Excel **Added 82 / updated 70 / removed 0**, last row 255, backup first) + a real folder change triggered **job #42 completed** (pending-change loop). Vercel split-deploy routing fixed: `vercel.json` lives at repo root but project `rootDirectory` is `apps/web` so the edge never read it (`routes` blank on the server config → native 404s on deep links) — added `apps/web/vercel.json` with SPA `rewrites` `/(.*)` → `/index.html`; redeployed prod, now `/`, `/jobs`, `/watchers`, `/ai`, `/settings`, `/properties` all return 200 SPA. Deployed SPA confirmed to contain the fixed UI (`AI engine`, `Private workspace`, `pro-lock`, no `localhost:3000`) and to use the tunnel base `https://mins-playback-motels-bolt.trycloudflare.com`. Full chain verified: Vercel SPA → cloudflare tunnel → local API :3000 → Postgres → workbook. | `output/jobs/watchers.json`, `apps/web/vercel.json`, docs | — |
| 2026-08-08 | **Telegram quiet + job detail popup**: (a) removed the automatic job-done Telegram notifications — JobService `finish()` no longer calls `notifyTelegram`, so TerraFlow no longer messages the user for every completed/canceled/failed job (the bridge still runs to receive messages into the inbox; `telegram-ask.mjs` still sends on demand); (b) every job row on the Run history page is now clickable (plus a Details button) and opens a centered **JobDetails popup** with a blurred backdrop (`job-overlay`, blur 10px) showing the full job record: status badge, overview (workflow/type/start/finish/duration/steps), counters (files/created/updated/skipped/in-DB/errors/warnings/AI-uncertain), source & destination paths + mode, per-stage result (OK/failed), the error message when failed, the full job log, and actions (Download / Re-run / Cancel / Close). New `components/JobDetails.jsx` + `.jd-*` CSS. Verified: bundle served locally (`index-DHnXbF3v.js`) and deployed to Vercel prod (`index-DSXMwBo4.js`), `/jobs` 200. | `apps/api/src/server.js`, `pages/Jobs.jsx`, `components/JobDetails.jsx`, `styles.css`, docs | — |
| 2026-08-09 | **Free-tier usage credit guard (daily Groq token budget)**: the AI provider now reads the **real token usage from every Groq response** (`data.usage`) and a persisted daily counter (`output/settings/ai-usage.json`, atomic tmp+rename writes, 30-day history, auto-reset on local day rollover) enforces a daily budget (default 60,000 = llama-3.3-70b free cap). `AIProvider` gained an optional `usage` hook — `GroqProvider` checks `remainingTokens()` before each request and rejects with the new `UsageLimitError` when the credit is spent; `aiStage` catches it and **stops the run early** (logs "Stopping the AI stage after N record(s)") instead of burning requests, returning `limited:true`. New settings `usageEnabled`/`usageLimitTokens` (validated on PUT: non-negative), `GET /api/settings/ai/usage` (today's used/limit/percent/history) + `POST /api/settings/ai/usage/reset`; AIConfig gained a "Free usage credit" card (on/off toggle, daily budget, used/limit progress bar with warn/danger states, 7-day history bars, Reset today). Live verified: real watcher sync recorded 4,760 tokens/6 calls into the counter, exhausted budget throws `UsageLimitError` before any network call, reset clears today, invalid budget → 400. Rebuilt (`index-M7ajxeUB.js` local, `index-DNvVvLsZ.js` deployed), API restarted, redeployed prod, usage endpoint reachable via the tunnel. | `packages/ai/src/{provider,groq,index}.js`, `packages/engine/src/{config,stages,index}.js`, `apps/api/src/server.js`, `web/api.js`, `pages/AIConfig.jsx`, `styles.css`, docs | — |
| 2026-08-09 | **Part 2 finished — estimated cost/time + sheet preview**: (a) AIConfig gained an "Estimated cost & time per run" card (records, tokens per record, prompt overhead/request, $ per 1M tokens with 0 = free tier) deriving requests, total tokens, est. time from the pacing delay + measured test latency, and est. cost; (b) Excel template manager gained a live **sheet preview** of the stored workbook — `previewSheet` (`packages/excel/src/inspect.js`) renders the data sheet's top rows/cols as a 2D grid with a defensive `safeCellText` (shared-formula/rich-text cells no longer crash `cell.text`), new `GET /api/templates/:id/preview`, and a portal `SheetPreview` popup with column letters, row numbers and a highlighted header row. Rebuilt (`index-BB5z-9Bp.js` local, `index-LpheYPhw.js` deployed), API restarted (PID 9316), preview verified against the real workbook (sheet `العقارات`, start row 174, header row 3, 1003 rows, 14 cols), redeployed prod, full chain re-verified (Vercel SPA → trycloudflare tunnel → local API → preview JSON). This closes the last two open Part 2 (v0.5) plan items. | `packages/excel/src/inspect.js`, `apps/api/src/server.js`, `web/api.js`, `pages/AIConfig.jsx`, `pages/ExcelTemplates.jsx`, `components/SheetPreview.jsx`, `styles.css`, docs | — |
| 2026-08-08 | **Telegram fully removed + modal portal fix**: (a) **Telegram feature removed entirely** — `startBridge()` call + import dropped from `apps/api/src/server.js` and the bridge scripts deleted (`scripts/telegram-bridge.mjs`, `scripts/telegram-ask.mjs`); the bot no longer runs or sends anything (the API log shows zero Telegram activity after restart). Root cause of "still sending": the old API process (started before the notify fix) was still bound to :3000 — a fresh restart now runs the telegram-free server. (b) **Job detail popup not appearing** was a stacking-context bug: `.page`'s `animation: fadeUp … both` retains `transform: translateY(0)`, which turns `.page` into a containing block for `position: fixed`, so the modal overlay got trapped/clipped inside the scrolling page. Fixed by rendering all modals through `createPortal(…, document.body)` (`JobDetails.jsx`, `PathBrowser.jsx`, `NewWorkflowChooser.jsx`). Rebuilt (`index-CSSXK1Ok.js` local), redeployed prod (`index-BP2rayWh.js`, `/jobs` 200). | `apps/api/src/server.js`, `components/JobDetails.jsx`, `components/PathBrowser.jsx`, `components/NewWorkflowChooser.jsx`, `scripts/*`, docs | — |
| 2026-08-04 | Part 1 loop: input-driven `runPipeline({ job })`, Job store, draft/apply, job-based API, real Basic 6-step wizard, real Jobs page, rows/inspect refactor, WatchService | engine `jobs/draft/stages/orchestrator/extractor/watch`, excel `rows/inspect/fill`, `apps/api/server.js`, `apps/web/*` | `8bf0031` (pushed) |
| 2026-08-04 | Fixed "nothing changed in the software": replaced stale `apps/api/public` with fresh web build; API serving new UI on :3000 | `apps/api/public/*` | — |
| 2026-08-04 | Single-port model (:3000 only) + multi-workflow: workflow store, API routes, Workflows page, `build:web` script, OPERATIONS update | `engine/workflows.js`, `jobs.js`, `server.js`, `Workflows.jsx`, `api.js`, `package.json`, `docs/OPERATIONS.md` | `473cf3e` |
| 2026-08-04 | BOM corruption (PowerShell `Set-Content -Encoding UTF8`) diagnosed + repaired; stale `running` jobs reset to failed | `output/jobs/*.json` (via Node) | — |
| 2026-08-04 | Created this master tracker + README status link | `docs/STATUS.md`, `README.md` | `473cf3e` |
| 2026-08-04 | **Watch mode done (1.3)**: `createWatchService` start/stop/close + `autoStart`; `POST /api/watch/start|stop` + `watch:state` SSE; wizard "Watch folder" input (Standby/Watching badge, start/stop, debounce) | `engine/watch.js`, `server.js`, `api.js`, `ImportWizard.jsx` | `473cf3e` |
| 2026-08-04 | **Mapping validation + profiles done (1.4)**: `validateMapping` (ok/missing/duplicate-column/mismatch/duplicate-header + autoCreate), `ensureHeaders` auto-create threaded through draft/apply, `saveMappingProfile`/`getMappingProfile` (`output/mappings/`), `POST /api/excel/mapping/profile`, validation UI + save-profile in wizard | `excel/inspect.js`, `fill.js`, `engine/draft.js`, `config.js`, `index.js`, `server.js`, `api.js`, `ImportWizard.jsx` | `473cf3e` |
| 2026-08-04 | **Docs-alignment pass done (1.9)**: VISION, ROADMAP, ARCHITECTURE_PLAN, DECISIONS (D18–D24), PLAN, ARCHITECTURE, STANDARD_JSON (no-op), DATA_MODEL, OPERATIONS, README aligned to the v0.4 workflow-engine reality | `docs/*.md`, `README.md` | `25d557e` |
| 2026-08-04 | **Bugfix: black screen after "Continue" (upload → Excel destination)**: `ImportWizard.jsx` used `<Field>` without importing it → `ReferenceError` the moment `inspect` data rendered; added `Field` to the ui import. Rebuilt web → new bundle served on :3000; verified only :3000 listening (no Vite/5173) | `apps/web/src/pages/ImportWizard.jsx` | `43c7eba` |
| 2026-08-04 | **Reliability fixes**: (a) job cancellation — `AbortController` per running job, `abortableSleep`/`throwIfAborted` in `packages/shared`, signal threaded through `runPipeline` → stages → `provider.enrich`; `POST /api/jobs/:id/cancel` + `job:canceled` SSE + Cancel buttons (Jobs page + wizard progress); (b) Groq 429 — respect `Retry-After`, backoff capped 120s, retries=8 (verified: job #13 waited out the rate limit and completed instead of failing); (c) boot recovery — leftover `running` jobs marked `failed` + their workflow `failed` (verified job #11 → failed, wf #1 → failed). Live tests: job #12 canceled mid-AI; full smoke job #13 upload→complete→draft→apply→file OK; 13/13 tests | `shared/async.js`, `ai/groq.js`, `provider.js`, `engine/orchestrator.js`, `stages.js`, `api/server.js`, `web/api.js`, `Jobs.jsx`, `ImportWizard.jsx` | `254a9d2` |
| 2026-08-04 | **AI configuration (real) — Part 2 item 2**: persisted settings store `output/settings/ai.json` (`loadAiConfig`/`loadAiSettings`/`saveAiSettings` — saved settings override env, applied live by `loadConfig` each job); `GET|PUT /api/settings/ai` (key masked to hint, never returned; **Groq free-tier model allow-list** `GROQ_FREE_MODELS` enforced on save) + `POST /api/settings/ai/test` (connection probe → latency/model); AIConfig page rewritten as a real panel (free-tier model dropdown, key, baseUrl, temperature, maxTokens, pacing budget, custom system prompt, Save + Test); Professional mode toggle persisted; PRO nav tags; StatusBar corrected to `v0.5 · localhost:3000`. Verified live: save round-trip, `gpt-4o` rejected (400), test connection OK 498 ms, `/api/config` picks up saved model | `engine/config.js`, `ai/groq.js`, `ai/index.js`, `provider.js`, `api/server.js`, `web/api.js`, `pages/AIConfig.jsx`, `components/Layout.jsx`, `App.jsx`, `styles.css`, docs | `f6cbe4b` |
| 2026-08-04 | **Excel template manager (real) — Part 2 item 3**: engine template store `output/templates/<id>/v<N>/` + `index.json` (`registerTemplate` auto-inspects → sheets/start row/headers; `updateTemplate`/`deleteTemplate`/`templateVersionPath`/`activeTemplatePath`); `GET|POST /api/templates`, `GET|PUT|DELETE /api/templates/:id`, `POST /api/templates/:id/map` (reuses `buildMapping`), `GET /api/templates/:id/versions/:v/download`; ExcelTemplates page rewritten (upload workbook, per-template new version, mapping editor with include/remap + validation + autoCreate, download copy, delete, version history). Verified live with the real workbook: register → sheet `العقارات`/startRow 174/14 headers; map → 14 columns valid; save mapping; v2 versioning (mapping kept); download 200 / missing-version 404; delete | `engine/templates.js`, `api/server.js`, `web/api.js`, `pages/ExcelTemplates.jsx`, `styles.css` | `206fde1` |
| 2026-08-04 | **Workflow builder (real) — Part 2 item 4**: richer workflow definition — `createWorkflow`/`updateWorkflow` accept `input` (sourceDir), `templateId`, `ai` (model/temperature) override; `runPipeline` merges per-job `destination` + `ai` over `loadConfig`; new `duplicateWorkflow`/`exportWorkflow`/`importWorkflow` + API `POST /api/workflows/:id/duplicate`, `GET /api/workflows/:id/export` (JSON attachment), `POST /api/workflows/import`; `POST /api/workflows/:id/run` resolves the workbook via `activeTemplatePath(workflow.templateId)` (400 if the template is missing) and threads `templateId`/`ai`/`input` into the job. Workflows UI rewritten: create form with input folder + template dropdown + free-tier AI model + temperature, per-card Run/Duplicate/Export/Jobs, head Import button, rename-in-place, run badge. Verified live: create → duplicate → export → import round-trip; run created job #15 with template path + AI override + input, completed (151 records); docs updated | `engine/workflows.js`, `jobs.js`, `orchestrator.js`, `index.js`, `api/server.js`, `web/api.js`, `pages/Workflows.jsx` | `d248222` |
| 2026-08-05 | **Managed watchers (real) — Part 2 item 5**: persisted Watcher store (`output/jobs/watchers.json`) + `createWatcherManager` (folder **or single-file** watch, debounce, run-on-startup boot, pending re-sync, per-watcher history); watcher workflow settings (own stages, AI override, destination workbook = template active version or explicit file path, copy vs modify-original) — `sync` builds the job with `destination.templatePath`/`originalPath` + `ai`, merged per-job in `runPipeline` (added `originalPath` merge); `JobService.run` now returns the settled promise so history records the real end status; API `GET|POST /api/watchers`, `GET|PUT|DELETE /api/watchers/:id`, `POST /api/watchers/:id/start|stop|sync|history/clear` (legacy `/api/watch*` kept) + local path browser `GET /api/fs/roots|/api/fs/list`; Watchers PRO page (create/edit form with folder/file picker modal, stages editor, destination selector, AI override, Start/Stop/Sync now, history table + clear). Verified live: fs roots/list, create→start→sync→history (`completed`, records), PUT update, destination templatePath + originalPath carried into jobs, clear, delete. (Debug fix: `run()` was missing `return` before the pipeline promise chain — `await service.run` resolved `undefined` and history logged `failed` even though jobs completed.) | `engine/watchers.js`, `watch.js`, `jobs.js`, `orchestrator.js`, `index.js`, `api/server.js`, `web/api.js`, `pages/Watchers.jsx`, `components/PathBrowser.jsx`, `App.jsx`, `Layout.jsx`, `styles.css` | `5530673` |
| 2026-08-05 | **Import wizard watch-mode wired to managed watchers (fix + finish of item 5)**: replaced legacy `/api/watch*` calls in the wizard with managed `getWatchers`/`createWatcher`/`updateWatcher`/`startWatcher`/`stopWatcher` + `getTemplates`; "Choose folder…" opens the PathBrowser and creates/updates a watcher (named after the folder, `autoApply:true`) then starts it; watch picker dropdown defaults to the first watcher (poll 4s); collapsible watch-workflow editor (stage checkboxes, copy/original mode, template select or explicit destination file via browse, Save watch workflow / Load current); "Manage watchers" link → `/watchers`; PathBrowser modal mounted in the wizard. Bugfix: `Pencil2` was used but never imported → `ReferenceError` crashed the component on entering Watch mode (mode switch appeared broken). Verified live: switch to Watch mode renders; picker creates+starts watcher; workflow save/load round-trips. | `pages/ImportWizard.jsx` | `fbfd5e6` |
| 2026-08-05 | **Wizard "Create watch workflow…" (dashboard = new workflows)**: picking a folder in the wizard now creates a **new** watcher workflow (draft, named after the folder) instead of reusing/auto-starting the selected one — the dashboard flow is for creating new workflows; the user configures stages/destination then explicitly clicks Start watching. New workflow's settings auto-load into the workflow editor. | `pages/ImportWizard.jsx` | `8c15f5b` |
| 2026-08-05 | **Watch workflow destination required + always visible**: creating a watcher now needs a destination — a registered template or an explicit .xlsx ("choose the destination or create a new file"); guards in the wizard (`saveWatchWorkflow`) and the Watchers page (`save`) block saving a watcher with no `templateId` and no `targetPath`. Destination/workflow editor moved **out of the collapsed `<details>`** — it now renders always-visible in the watch card ("Destination & workflow": Create new file / Modify existing file segmented, required template dropdown, explicit file path + Browse, stages checkboxes, Save watch workflow); amber notice prompts for a destination, and **Start watching is disabled until a destination is set**. Mode labels clarified ("Create new file"/"Modify existing file"); template dropdown reads "— choose a template (required) —". | `pages/ImportWizard.jsx`, `pages/Watchers.jsx` | `1ae4103` |
| 2026-08-05 | **Dashboard surfaces watch workflows (clickable)**: new "Watch workflows" card lists every watcher (name, status badge Watching/Stopped/Off, folder path, stages + destination summary) — clicking a row navigates to `/watchers` with `state.editWatcherId`, and the Watchers page auto-opens that watcher's edit modal (deep link). "Recent activity" row is now clickable → `/jobs`; Quick actions gained "Watch a folder" → `/watchers` and "Manage workflows" → `/workflows`. Empty state offers "New watch workflow". | `pages/Dashboard.jsx`, `pages/Watchers.jsx` | `850785c` |
| 2026-08-05 | **Hero shows watch workflows + "Start new workflow"**: the hero section now lists the watch workflows as clickable cards (name, Watching/Stopped badge, folder, stages/destination) — click opens that watcher's editor — plus a "Manage all →" link; new "Start new workflow" hero button goes to `/watchers` with `state.createNew`, which auto-opens the create form. Added `.hero-workflows`/`.hero-wf` CSS. | `pages/Dashboard.jsx`, `pages/Watchers.jsx`, `styles.css` | (this commit) |
| 2026-08-05 | **Workflow-first reframe — the UI now treats workflows as the unit of work (Part 2, item 5 extension)**: new unified catalog `GET /api/workflows/all` merges one-shot imports + managed watch workflows, type-tagged (`import`/`watch`) and sorted by last activity; `web/api.js` gains `getAllWorkflows`. Dashboard hero rewritten ("Your workflows, one dashboard.") — "Start a new workflow" opens the new **NewWorkflowChooser** modal (Import workflow → `/import`, Watch workflow → `/watchers?createNew`); hero + Workflows card list **all** workflows with type/status badges and "Manage →" affordances; when a run is active a "Running now: \<workflow\> — stage X" banner identifies the exact running workflow (via `getJob(currentJobId)`) with an "Open run" button → `/jobs` (`.hero-running` + `.is-running` highlight CSS). **Workflows.jsx rewritten as the unified hub** (both types, per-type actions: watch → Start/Stop/Sync now/Edit/Delete, import → Run/Duplicate/Export/Delete, rename, JSON import/export, `usePoll(getAllWorkflows)`). **Jobs.jsx rewritten as "Run history"** — every run of any workflow, new clickable Workflow column (`flowLookup` for `import:<id>`/`watch:<id>`, "Open" links back to the right workflow) + Source column. **Layout nav reframed**: Workflows (now 2nd), Import workflow, Watch workflows (PRO). ImportWizard page title "Import workflow"; its watch pane reads as creating a watch workflow ("Manage workflows" link → `/workflows`, "Each watcher is a watch workflow…"). Watchers deep-link state (`createNew`, `editWatcherId`). Verified live: `/api/workflows/all` merges a created import (`[import:6]`) and a created watcher (`[watch:3]`) with type tags; build `index-CPqwsItW.js` served on :3000. | `api/server.js`, `web/api.js`, `pages/Dashboard.jsx`, `pages/Workflows.jsx`, `pages/Jobs.jsx`, `pages/ImportWizard.jsx`, `pages/Watchers.jsx`, `components/Layout.jsx`, `components/NewWorkflowChooser.jsx`, `styles.css`, docs | `d49d1b2` (pushed) |
| 2026-08-05 | **Watch sync now actually updates the Excel (add / update / remove)**: the watched-folder loop was broken end-to-end — every change re-ran the WHOLE folder through AI (job #28 stuck 15 min) then wrote rows append-only, and watcher #4's destination pointed at a garbage `~$` lock-file path. Fixes: (a) **incremental per-watcher AI cache + row state** in `output/watches/<id>/` — `watch.js` `sync()` now attaches `job.watch {dir, aiPath, excelStatePath}`; `orchestrator.buildContext` routes watch jobs to those persistent paths; `aiStage` resumes from cache so a new file only AIs itself (job #29: 151 cached → 5.8s vs 15 min); (b) **reconciliation fill** — `rows.computeInPlaceSyncRows` (update rows in place by `sourceFile@placemarkIndex`, splice rows whose KMZ vanished, fingerprint-adopt previously-written rows so the first sync doesn't duplicate, fresh ids for new files) + `fill.fillInPlaceSync` (`writeSyncRows` keeps existing id/added-date on updates; persisted `excel-state.json`); (c) **destination correctness** — `buildDestination` for `original` mode now resolves `targetPath` → `originalPath` (was setting `templatePath`), `runPipeline` already merged `destination.originalPath`; `sync()` fails fast with a history entry if the workbook file is missing; (d) **guards** — API `validateWatcherDestination` rejects missing files and Office `~$` lock/temp paths on create/update, `/api/fs/list` filters `~$*` so the browser never offers lock files; (e) **crash fix** — deleting rows via `spliceRows` broke shared formulas on save ("Shared Formula master must exist above and or left of clone for cell M302"); `fill.js` now `unshareSharedFormulas()` before splicing, writes via temp file + atomic rename (never leaves a 0-byte workbook), and backups are timestamped (`*_before_fill_<ts>.xlsx`). Verified live on watcher #4 ("Watch GOOGLE EARTH", 150 KMZ → `CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx`): full rebuild `Added 81, updated 70` (job 34), **remove** on deleting `test.kmz` → `removed 1` row, sheet re-saved clean (job 35), **add** on re-adding → `added 1` (job 37), repeated syncs idempotent (`added 0`), and the running watcher auto-synced on the file add (`pending change`) and remove (`remove: test.kmz`) events; workbook valid (318 KB), state `output/watches/4/excel-state.json` 151 entries → 151 unique rows. 18/18 excel tests pass. (Also restored the workbook after an external process truncated it to 0 bytes — recovered from the pristine `1785780680636_…xlsx` copy.) | `excel/rows.js`, `excel/fill.js`, `engine/stages.js`, `engine/orchestrator.js`, `engine/watch.js`, `engine/index.js`, `api/server.js`, `excel/test/rows.test.js`, docs | (this commit) |
| 2026-08-05 | **RTL + identity-safe writes (follow-up hardening of item 5)**: (a) **sheet views preserved on sync** — `fill.fillInPlaceSync` now snapshots `ws.views` before splicing/writing and restores them afterwards, so the Arabic workbook keeps its RTL direction, freeze panes and panes on every watch sync (verified `rightToLeft="1"` in the raw XML of all 6 sheets + `fullCalcOnLoad` so stale cached formulas recalc on open); (b) **write-in-place instead of rename** — sync no longer writes to a `.sync.tmp` then `renameSync` over the original (a rename changes the file's identity, trips OneDrive/Excel deny-locks and can `EPERM` on an open workbook); ExcelJS now streams straight to the original path so the file stays put; (c) **dry-run preview** — `fillInPlaceSync` gained a `dryRun` param and a `previewInPlaceSync` helper that computes exactly what a sync would add/update/remove (with deletions) without touching the workbook or the state file, ready to back an approval gate. 18/18 tests pass. | `packages/excel/src/fill.js` | (this commit) |
| 2026-08-05 | **Telegram bridge + task reports with decision buttons (v0.5.8)**: `scripts/telegram-bridge.mjs` — long-polls `getUpdates` (`message` + `callback_query`), answers callback queries, appends every inbound message/button-press to `output/telegram/inbox.jsonl`, exports `sendTelegram` (silent, keyboard), `decisionKeyboard()` (اكمل / انتظر / اقتراح تعديل), `startBridge()` (auto-started with the API server when `TELEGRAM_BOT_TOKEN` set in `.env`); JobService `finish()` pushes a ✅/❌/⏹ job-done notification to Telegram (best-effort, non-blocking). `scripts/telegram-ask.mjs` — sends a task report with the 3 buttons and blocks up to `--timeout` (default 60s) for the decision, printing `DECISION=continue|wait|modify|timeout` (+ `MODIFICATION=<text>`); on `modify` it re-prompts and collects the typed change. Verified end-to-end: report delivered (msg 266), all 3 buttons registered as callbacks, `wait` honored. `.env` holds `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` (gitignored). | `scripts/telegram-bridge.mjs`, `scripts/telegram-ask.mjs`, `apps/api/src/server.js`, `.env` | `v0.5.8` (this commit) |
| 2026-08-05 | **Plugin contracts solidified — Part 2 item (v0.5.9)**: built-in adapters declared as the first plugin-shaped implementations. `packages/engine/src/plugins.js` — `PLUGIN_TYPES` + `CONTRACTS` (input `read`, output `inspect/draft/preview/apply`, ai `extract`), `validateManifest`/`validatePlugin` (fails loudly at load), built-in factories `createInputPlugin` (KMZ → `read` → `{records,removed,failures}`), `createOutputPlugin` (Excel → `inspect`/`draft`/`preview`/`apply` covering copy, original-with-backup and watch-sync reconcile modes), `createAiPlugin` (Groq → `extract`/`test`/`pacingMs` over `createProvider`); registry `listPlugins` (declarative audit manifests), `resolvePlugin(type,id,{config})`, `createBuiltinPlugins`. Exported from `@terraflow/engine`; `GET /api/plugins` audit list in the API. Verified: engine smoke test — all contracts resolve + real-workbook inspect/draft/preview (14 headers / 14-col mapping / validation / rows), unknown plugin throws, bad manifest rejected; 18/18 excel tests pass. v0.6 ships the second workflow as a real plugin pair against these contracts. | `engine/plugins.js`, `engine/index.js`, `api/server.js`, docs | `v0.5.9` (this commit) |

## 3. In progress (current)

- **Watch sync = real add/update/remove against the folder (Part 2 item 5, shipped)**: watch
  mode now keeps the destination workbook mirrored to the watched folder — each sync
  re-uses a persistent AI cache (`output/watches/<id>/ai.json`) and a persisted
  row map (`excel-state.json`), updates changed rows in place, appends new ones and
  splices out rows whose KMZ was deleted; the watcher auto-syncs on folder changes.
  Writes preserve RTL/views and go straight to the original path (no rename). Committed.
- **Plugin contracts solidified (Part 2, shipped v0.5.9)**: built-in adapters declared as the
  first plugin-shaped implementations in `packages/engine/src/plugins.js` — input `read`,
  output `inspect/draft/preview/apply`, AI `extract` — with manifests + validation, a small
  registry (`listPlugins`/`resolvePlugin`/`createBuiltinPlugins`) and `GET /api/plugins`.
  Committed and tagged.
- **Next:** Parts 1–3 are complete (v0.4 → v0.6, commits through `1e848ef`).
  **Part 4 is underway**: embeddable engine core (v0.7.0), versioned
  REST API (v0.7.1), and workspaces (v0.7.2) shipped. Excel corruption
  bug fixed (safeWriteExcel wrapper). Next up: plugin registry/discovery,
  local-first account scaffold, migrations tooling, full-stack Docker Compose.

## 4. Not started / next up (backlog order)

1. ~~Part 2 — Professional mode (v0.5)~~ ✅ complete (v0.5.14).
2. ~~Part 3 — second workflow / plugin pair (v0.6)~~ ✅ complete (`0a3402c`,
   CSV → Cleaning → Database).
3. **Part 4 — hardening & embedding (v0.7→1.0)** — engine as an embeddable
   module; versioned REST API + docs; workspaces; plugin system
   (registry + manifest + discovery); local-first account scaffold;
   migrations/backups/Docker Compose for the whole stack.
4. Ongoing sibling tracks (outside this core folder): TerraFlow Matching
   system ML loop, TerraFlow Dashboard CRM, Desktop Runtime
   (`TerraFlow-Desktop`).

## 5. Runtime & environment notes

- **Project root (2026-08-26):** this repo's working directory is now
  `C:\Users\USER\Desktop\CRM_PRO\New folder (2)` — run every `npm.cmd` /
  `docker compose` command from there. Git repo root stays `CRM_PRO`
  (sibling product folders live beside this one).
- **Single-port model:** `npm.cmd run build:web` (build web + copy to
  `apps/api/public`) then `npm.cmd run api` → everything on
  `http://localhost:3000`. Vite dev (5173) is optional, API must be running.
- **⚠️ PowerShell `Set-Content -Encoding UTF8` writes a UTF-8 BOM** which breaks
  the engine's `JSON.parse` on `output/jobs/*.json` **silently** (store resets to
  empty). Only write/repair those JSON files via Node
  (`fs.writeFileSync(path, str, 'utf8')`); strip BOM if
  `raw.charCodeAt(0) === 0xfeff`.
- **npm** must be invoked as `npm.cmd` (PowerShell policy blocks `npm.ps1`).
- **git** needs `$env:PATH += ";C:\Program Files\Git\cmd"` first.
- Real template: `C:\Users\USER\Desktop\CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx`
  (sheet `العقارات`, header row 3: A معرف العقار … N تاريخ البيع); pristine backup copy
  `1785780680636_CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx`.
- Source dir: `C:\Users\USER\Documents\MEGA UPLOAUD\GOOGLE EARTH` (150 `.kmz`).
  **Watcher #4 "Watch GOOGLE EARTH" is restored and active (2026-08-08)**: id 4,
  `runOnStartup:true`, steps `extract/ai/db/fill:original`, template `t2`, target
  `C:\Users\USER\Desktop\CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx`, mode `original`.
  Requires the local API + `terraflow_pg` (Docker) to be running — the sync's `db`
  stage fails while Postgres is down. Sync state in `output/watches/4/` (AI cache +
  row map) is re-used by the restored watcher.
- Test: `$env:EXCEL_TEMPLATE=...; node --test "packages/excel/test/*.test.js"` → 18/18.
- Earlier live state: jobs #1–23 — #3, #7, #13, #15, #16–#23 completed; #12 canceled
  (live cancel test); #11 failed (boot recovery); workflows #1 "Smoke test flow" + #2
  "Listing import (test)"; watcher #1 "Source KMZ watch" (folder, extract+ai+db, copy →
  template t2); mapping profile saved for the template; template `t2` registered (14-col
  mapping). API runs on :3000, watch is user-controlled (start/stop via UI).
- **Groq free tier rate-limits:** during heavy runs the API returns 429; the AI
  stage now respects `Retry-After` and backs off (cap 120s, 8 retries) per record,
  so a run stays `running` longer instead of failing — a single record can wait
  a few minutes while the quota resets.
- **Free-tier token budget guard (2026-08-09):** the AI stage also enforces a **daily
  token budget** (default 60,000 = Groq llama-3.3-70b free cap) tracked from the real
  `usage` each API response reports, persisted in `output/settings/ai-usage.json`
  (auto-resets on the local day rollover; 30-day history). When the budget is spent the
  provider throws `UsageLimitError` and the stage stops early. Configure in
  AIConfig → "Free usage credit" (toggle + budget + Reset today) or
  `GET|PUT /api/settings/ai`, `GET /api/settings/ai/usage`,
  `POST /api/settings/ai/usage/reset`. Watch syncs keep writing the counter on every
  sync; cached records don't consume budget.
- **Cancel semantics:** `POST /api/jobs/:id/cancel` aborts a running/queued job →
  `status=canceled`, `error="Canceled by user"`; terminal jobs return 409. On
  server restart, leftover `running` jobs are marked `failed` (boot recovery).
- **⚠️ Watch-sync needs the destination workbook closed in Excel:** if the workbook is
  open in Excel when a sync tries to write it, the fill fails with `EBUSY`/`EPERM` (job #28's
  original failure). Keep `CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx` closed during
  watch syncs; failed syncs never corrupt the file anymore (write-in-place via ExcelJS,
  timestamped `output/backup/*_before_fill_<ts>.xlsx` backups before every sync,
  fail-fast destination check). Syncs preserve the workbook's RTL sheet views; a
  `previewInPlaceSync` dry-run exists to show add/update/remove before writing.
- **Split deploy (Vercel static SPA + local API via cloudflared tunnel):** project
  `terra-flow-api`, `rootDirectory: apps/web`, `outputDirectory: dist`. Build config
  must live **inside `apps/web/`** (e.g. `apps/web/vercel.json` with SPA
  `rewrites: [{"source":"/(.*)","destination":"/index.html"}]`); a `vercel.json` at the
  repo root is ignored by the edge (was the cause of 404 deep links). The SPA's API base
  is baked at build time via the Vercel env `VITE_API_URL` (currently the trycloudflare
  URL `https://mins-playback-motels-bolt.trycloudflare.com`); deploy with
  `node <vc.js> deploy --prod --yes` from the repo root. Rebuild the web bundle
  (`npm.cmd run build:web`) before deploying so the fixed UI ships.
- **Telegram: fully removed.** No bridge, no job notifications, no scripts — the
  bot is inert (API log shows zero Telegram activity). Job info lives in the job
  detail popup on the Run history page (click any job row).

*Companion docs: [README](../README.md) · [ROADMAP.md](ROADMAP.md) ·
[VISION.md](VISION.md) · [ARCHITECTURE_PLAN.md](ARCHITECTURE_PLAN.md) ·
[PLAN.md](PLAN.md) (historical Phase-1) · [DECISIONS.md](DECISIONS.md) ·
[DATA_MODEL.md](DATA_MODEL.md) · [STANDARD_JSON.md](STANDARD_JSON.md) ·
[ARCHITECTURE.md](ARCHITECTURE.md) · [OPERATIONS.md](OPERATIONS.md)*
