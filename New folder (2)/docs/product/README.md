# TerraFlow — Shared Product & Architecture Truth

> This directory is the **shared, platform-independent product truth** for TerraFlow.
> It is owned by the Core/Web track and is equally authoritative for the Desktop
> Runtime track. The Desktop track reads these contracts; it never redefines them.

TerraFlow is **ONE product with TWO development tracks**: **Core/Web** (this repository)
and **Desktop Runtime** (`TerraFlow-Desktop` repository). The product vision and the
platform-independent architecture in this directory are shared. The implementation
roadmaps of the two tracks are separate (Core roadmap: `docs/ROADMAP.md`; Desktop plan:
`docs/desktop/MASTER_HANDOFF.md` and the Desktop repository's `docs/PLAN.md`).

---

## 1. Product vision

**TerraFlow is an intelligent, local-first workflow engine.** It turns messy input files
into organized output (Excel workbooks, PostgreSQL records) without modifying the source
files, one workflow at a time.

- **What TerraFlow IS:** a configurable real-estate import/processing engine. Users define
  a workflow (input source → stages → destination), run it as a Job, review a Draft, and
  apply the result. Watch workflows run the same pipeline automatically when input changes.
- **What TerraFlow is NOT:** not a CRM, not an Excel tool, not a database product. Excel and
  PostgreSQL are *output adapters*; the engine is destination-agnostic.
- **The MVP flow:** KMZ → Extract (unzip → KML → parse → dedupe) → Standard JSON (source of
  truth) → AI enrichment (Groq) → PostgreSQL + Excel. A second workflow, **CSV → Cleaning →
  Database**, is implemented as a real plugin pair (v0.6).
- **Long-term direction (ecosystem ladder):** Desktop App → TerraFlow Agent → Cloud
  Dashboard → CRM → Automation → Multi-user. The current product already delivers the
  "Desktop App" *hosting* model via the Desktop Runtime; a web-only build also exists.

Design philosophy (13 principles from `docs/VISION.md`):
workflow is the core abstraction; Standard JSON is the single source of truth; every run is
a Job; safe by default (draft/apply, forced backups); AI is enrichment, not hallucination;
idempotent and resumable; Arabic-first; deterministic IDs; never commit secrets; plugins
over forks; npm workspaces; local-first.

## 2. What belongs to the Engine (and why it exists)

The Engine exists so that product logic is independent of UI, transport, and platform.
It lives in `packages/engine` and must remain **platform-independent**:

- Job, workflow, watcher and template **domain logic** and persistence.
- The **pipeline execution model** (stages, events, cancellation, resume).
- **Input/output adapters** behind a plugin contract (`PLUGIN_TYPES`, `CONTRACTS`).
- **Draft/apply semantics** (plan before write; apply is idempotent).
- **Idempotency, resumability, dedupe, and the daily AI usage ledger.**

The Engine is UI-agnostic and transport-agnostic. The API (`apps/api`) is the adapter that
persists jobs and fans events out over SSE; the Web UI (`apps/web`) is one client of that API.

## 3. Domain model

| Entity | Purpose | Lifecycle | Persistence | Source of truth |
|---|---|---|---|---|
| **Job** | One execution of a workflow | `queued → running → completed \| failed` (plus `canceled`) | `output/jobs/jobs.json` (all jobs) + per-job dir `output/jobs/job-<id>/` for records/drafts | job record + job workdir |
| **Workflow** | Reusable pipeline definition | create → edit → run (spawns Jobs) → duplicate/export/import | `output/jobs/workflows.json` | workflow record |
| **Watcher** | Background trigger: a folder/file that reruns a pipeline on change | create → start/stop → sync (spawns watch-sync Jobs) → delete | `output/jobs/watchers.json` (+ `runOnStartup` flag) | watcher record |
| **Template** | Versioned Excel workbook store | register → version → update mapping/sheet → delete | `output/templates/<id>/v<N>/` + `index.json` | template store |
| **Draft** | Reviewable plan before apply (Excel rows or DB insert/update/delete) | build → review → apply | `output/jobs/job-<id>/draft.json` | draft file |
| **Record** | Canonical row (DB output adapter) | planned → applied | PostgreSQL `records` table | DB row |
| **AI usage** | Daily token ledger | per-request increments; daily rollover | `output/settings/ai-usage.json` | usage file |

Identity keys: jobs/workflows/watchers use auto-increment numeric ids; templates use string
ids (`t1`, `t2`, ...); DB rows use `(workflow_type, source_file, source_row)` for `records`
and `(source_file, placemark_idx)` for `properties`.

## 4. Execution model

- The pipeline is an **ordered list of stages**, executed **sequentially** in one process.
- Stage registry: `extract`, `ai`, `db`, `fill`, `fill:original`, `csv-read`, `clean`.
- Default stage lists depend on workflow type and `autoApply` (`defaultStagesFor`).
- **Cancellation** via `AbortSignal`; stages call `throwIfAborted`.
- **Resume/incremental:** the AI stage caches by `sourceFile@placemarkIndex` and rewrites
  results after every record; re-runs reuse cached entries and never re-bill.
- **Idempotency:** DB upserts use `ON CONFLICT`; Excel fill uses forced backups; watch syncs
  use a persisted row-state so adds/updates/removes reconcile exactly.
- **Failure:** first error aborts the pipeline; the job is marked `failed`; events
  `stage:error` / `pipeline:error` are emitted. On boot, jobs left `running` are marked
  failed and `runOnStartup` watchers are restarted.

## 5. Artifact model

All runtime artifacts live under the engine `ROOT/output/`:

- `output/json/` — standard JSON (source of truth), AI JSON, dedupe report.
- `output/jobs/` — `jobs.json`, `workflows.json`, `watchers.json`, per-job work dirs.
- `output/uploads/` — uploaded raw files; `output/mappings/` — Excel mapping profiles.
- `output/settings/` — `ai.json`, `ai-usage.json`.
- `output/templates/` — versioned templates; `output/excel/` + `output/backup/` — outputs.
- `output/watches/` — per-watcher incremental sync state (`ai.json`, `excel-state.json`).

`ROOT` resolves relative to the engine package location (`path.resolve(__dirname, '../../..')`),
so preserving the workspace layout keeps paths correct in any hosting layout.

## 6. Event model

The JobService buffers a history (cap 5000) and fans events to SSE subscribers at
`/api/pipeline/events` and `/api/jobs/events`. Event names:
`log`, `stage:start`, `stage:progress`, `stage:end`, `stage:error`, `pipeline:complete`,
`pipeline:error`, plus `job:create`, `job:start`, `job:end`, `job:error`, `job:canceled`,
`draft:ready`, `apply:done`, `watch:change`, `watch:log`, `watch:state`.

## 7. Watcher contract (conceptual)

A Watcher is a **persistent background trigger**. It watches a folder (`.kmz` filter) or a
single file with a debounce (default 1500 ms), and on each change batch creates and runs a
`watch-sync` job through the same pipeline. Concurrency is serialized per watcher
(busy/pending). State such as AI cache and Excel row-state is persisted per watcher so each
sync is incremental. A watcher with `runOnStartup` is restarted automatically on API boot.

**Platform consequence:** watchers must run continuously, independent of any browser. This is
the single most important reason the Desktop Runtime exists.

## 8. API contract

The Core API is a single-port Express service (`http://localhost:3000`) that serves both
`/api/*` and the static Web/PWA build. Route groups: health/config/status, uploads, excel
inspect/mapping, templates (+ preview/download/map), jobs (create/list/run/cancel/re-run/
draft/apply/download), workflows (CRUD + import/export/duplicate/run), watch (legacy
start/stop) + managed watchers (CRUD + start/stop/sync/history), filesystem browser
(`/api/fs/roots`, `/api/fs/list`), AI settings/usage, properties (PostgreSQL), and SSE.
See `docs/architecture/README.md` for the full route table.

## 9. Database / domain contracts

- PostgreSQL 16 via `postgres:16-alpine` (Docker compose), named volume `terraflow_pgdata`,
  schema from `packages/database/schema.sql` (mounted at first init).
- Table `properties`: one row per KMZ property; unique `(source_file, placemark_idx)`;
  upserted on full sync (prunes rows whose source file vanished).
- Table `records`: generic DB-output adapter; unique `(workflow_type, source_file, source_row)`;
  payload JSONB; changes detected via key-order-insensitive comparison (`canonicalJson`/`jsonEq`).
- Connection env: `PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE` (defaults localhost/5432/terraflow).
- See `docs/DATA_MODEL.md` for the full schema.

## 10. Security & reliability principles

- **Never commit secrets:** `.env*` is gitignored (`.env.example` is the template).
- **Safe by default:** writes happen at apply time; Excel fills are preceded by backups;
  templates version every upload; atomic tmp+rename writes for JSON stores.
- **Resumable + idempotent:** AI cache, DB upserts, watch row-state.
- **Daily free-tier credit guard:** default 60,000 Groq tokens/day; `UsageLimitError` stops
  the AI loop early.
- **Local-first:** the product is stateful and local; the public web build is a static SPA
  only (see `docs/OPERATIONS.md` §8 for the split-deploy caveats and the no-auth warning).

## 11. Future product direction (shared, not implemented now)

Room is preserved for: Linux/macOS desktop runtimes, non-Docker database strategies, cloud
deployment, multiple agents, additional AI providers, plugin discovery/local plugin
directories (v0.7+), workspace backup/restore, and additional TerraFlow clients — all without
changing the platform-independent contracts in this document.

## Cross-links

- Product vision & principles: `docs/VISION.md`
- Current/planned architecture: `docs/ARCHITECTURE.md`, `docs/ARCHITECTURE_PLAN.md`
- Database model: `docs/DATA_MODEL.md`
- Standard JSON (source of truth): `docs/STANDARD_JSON.md`
- Decisions: `docs/DECISIONS.md`
- Operations (run, troubleshooting, split deploy): `docs/OPERATIONS.md`
- Roadmap (Core/Web): `docs/ROADMAP.md`; version/rollback registry: `docs/VERSIONS.md`; parts status: `docs/STATUS.md`
- Core architecture & platform boundary: `docs/architecture/README.md`
- Desktop track: `docs/desktop/README.md`, `docs/desktop/MASTER_HANDOFF.md`
- Desktop repository: `TerraFlow-Desktop` (contracts: `docs/CONTRACT_WITH_CORE.md`)
