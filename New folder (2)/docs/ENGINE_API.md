# TerraFlow Engine — Embeddable Core Contract

> **v0.7 item 1.** `@terraflow/engine` is an embeddable module: hosts call it
> programmatically with a single object and subscribe to structured events.
> No CLI, API or UI is required to drive a workflow. Workflow logic never
> depends on any UI (D22).

**Contract version:** `ENGINE_CONTRACT_VERSION = 1`
**Policy:** additive evolution only — new *optional* input fields and new event
names may ship without a bump. Removing/renaming fields or changing payload
shapes bumps the contract version (breaking).

---

## 1. Quick start

```js
import { runPipeline, createEmitter } from '@terraflow/engine';

const emitter = createEmitter();
emitter.on('stage:start', ({ stage }) => console.log('->', stage));
emitter.on('log', ({ level, message }) => console.log(level, message));

const { results, summary } = await runPipeline({
  job: {                       // every run is scoped to a Job record
    id: 'my-run-1',
    input: { sourceDir: 'C:/path/to/kmz' },   // or { files: [{ path }] }
    steps: ['extract', 'ai', 'db'],           // optional; defaults per workflow type
    destination: { templatePath: '...', outputPath: '...' }, // optional overrides
    ai: { model: 'llama-3.3-70b-versatile' }, // optional AI override
  },
  emitter,                     // optional (a private one is created by default)
  signal: controller.signal,   // optional AbortSignal for cancellation
});
// summary.ok -> stages completed, in order
```

---

## 2. `runPipeline(input)` — parameter reference

The single object argument is validated at the boundary by
`validateRunInput` — violations throw `ContractError` **before any stage runs
and before any event fires**.

| Field | Type | Default | Notes |
|---|---|---|---|
| `job` | object or null | `null` | Scopes all writes to the job's work dir (`output/jobs/job-<id>/`). Requires `id` (string or number). |
| `job.steps` | string[] | auto | Stage subset in execution order; validated against `STAGE_NAMES`. Falls back to `defaultStagesFor(job)`. |
| `job.input` | object | — | `{ files: [{ path, name? }] }`, `{ sourceDir }` (KMZ), or `{ file: { path, name } }` (single CSV). |
| `job.destination` | object | — | `{ templatePath?, outputPath?, originalPath? }` merged over runtime config for this run only. |
| `job.ai` | object | — | `{ model?, temperature?, maxTokens? }` merged over runtime AI config for this run only. |
| `job.watch` | object | — | Watch-sync mode: persistent per-watcher cache/state paths (`{ dir?, aiPath?, excelStatePath? }`) so syncs are incremental. |
| `job.autoApply` | boolean | `false` | When true, KMZ defaults include the `fill` stage. |
| `stages` | string[] or null | `null` | Direct stage list; wins over `job.steps`. |
| `env` | object | `process.env` | Environment for `loadConfig` — pass an explicit object to embed with fixed config. |
| `emitter` | EventEmitter-like | auto-created | Must expose `.on` / `.emit` (`createEmitter()` gives one). All output flows through events. |
| `signal` | AbortSignal or null | `null` | Cooperative cancellation between and within stages; aborted runs reject with `AbortError` after emitting `stage:error` + `pipeline:error`. |

**Returns:** `{ results, summary }` where `results` maps stage name to that
stage's return value, and `summary = { stages, ok, failed }`.

---

## 3. Stage registry

| Stage | Workflow | What it does |
|---|---|---|
| `extract` | KMZ | Unzip `.kmz`, parse KML placemarks, dedupe, write `properties.json` (+ report). |
| `ai` | KMZ | Groq enrichment of Arabic descriptions into `properties_ai.json`. Resume-safe: caches by `sourceFile@placemarkIndex`; enforces the daily token budget. |
| `db` | KMZ | Full sync into PostgreSQL `properties` (upsert on `(source_file, placemark_idx)`, prune stale). |
| `fill` | KMZ | Copy-fill of the Excel template (never touches the original). |
| `fill:original` | KMZ | In-place fill of a target workbook with forced backup (sanctioned exception D7). |
| `csv-read` | CSV-DB | Input plugin `input-csv.read` into raw canonical records written to job JSON. |
| `clean` | CSV-DB | Transform: trim, empty-to-null, Arabic-digit coercion, drop no-data rows. |

`defaultStagesFor(job)`:

- `workflowType === 'csv-db'` gives `['csv-read', 'clean']` (the DB plan is built in the draft phase, applied explicitly).
- `autoApply` truthy gives `['extract', 'ai', 'db', 'fill']`.
- otherwise `['extract', 'ai', 'db']`.

Unknown stage names are rejected by the contract up front.

---

## 4. Event schema

Subscribe with `emitter.on(name, handler)` (or use the `ENGINE_EVENTS`
constants). Payload shapes:

| Event | Payload | Emitted when |
|---|---|---|
| `log` | `{ level: 'info' or 'warn' or 'error', message }` | Human-readable progress lines from any stage. |
| `stage:start` | `{ stage }` | A stage begins. |
| `stage:progress` | `{ stage, message, ...data }` | Long-running stages report intra-stage progress (e.g. AI per record). Optional per stage. |
| `stage:end` | `{ stage, result }` | A stage finished successfully; `result` is the stage's return value. |
| `stage:error` | `{ stage, error }` | A stage failed (also fired when a signal aborts mid-run). |
| `pipeline:complete` | `{ results, summary }` | All requested stages finished OK. Always the last event on success. |
| `pipeline:error` | `{ stage, error }` | The pipeline aborted; always preceded by `stage:error`. Last event on failure. |

Ordering guarantee:

```
stage:start -> (log | stage:progress)* -> stage:end     per stage, in order
... all stages ...
pipeline:complete                                       exactly once, last (success)
stage:error -> pipeline:error                           failure pair (abort/failure)
```

---

## 5. Guarantees

- **Idempotent stages** — re-running any stage is safe: extraction is
  deterministic, the AI stage resumes from cache, DB load upserts, fills append
  or reconcile via persisted row state, CSV reads dedupe rows.
- **Destination safety** — nothing touches Excel/DB destinations before the
  draft -> preview -> review -> apply flow says so (D13); apply is explicit and
  backup-forced.
- **UI independence** — the engine emits events and returns values; hosts decide
  what to render (D22).

---

## 6. Public surface (stable)

Core: `runPipeline`, `engineStages`, `defaultStagesFor`, `resolveInput`,
`validateRunInput`, `ContractError`, `ENGINE_CONTRACT_VERSION`, `STAGE_NAMES`,
`ENGINE_EVENTS`, `createEmitter`, `emitLog`, `emitProgress`.
Stores and adapters: jobs, workflows, watchers, templates, draft/apply,
plugin registry (`PLUGIN_TYPES`, `CONTRACTS`, `listPlugins`, `resolvePlugin`,
`createBuiltinPlugins`), extractor/KMZ, CSV/cleaning, config.

*Back to [ARCHITECTURE_PLAN.md](ARCHITECTURE_PLAN.md) §9 · See also:
[STATUS.md](STATUS.md), [ROADMAP.md](ROADMAP.md)*
