# TerraFlow — Version registry (rollback points)

> Every time a task in the main plan completes, the work is committed, tagged
> with the next version number, and recorded here. **Use `git checkout <tag>`
> to roll the codebase back to any of these points.**

| Version | Commit | Date | What changed |
|---|---|---|---|
| v0.5.0 | (baseline) | 2026-08-04 | Part 1 shipped: safe import loop, Job model, draft/apply, watch mode, single-port :3000 |
| v0.5.1 | `473cf3e` | 2026-08-04 | Multi-workflow + Workflows page, single-port model |
| v0.5.2 | `254a9d2` | 2026-08-04 | Reliability: cancel, Groq 429 backoff, boot recovery |
| v0.5.3 | `f6cbe4b` | 2026-08-04 | AI configuration (real), PRO mode toggle |
| v0.5.4 | `206fde1` | 2026-08-04 | Excel template manager (real) |
| v0.5.5 | `d248222` | 2026-08-04 | Workflow builder (real) |
| v0.5.6 | `d49d1b2` | 2026-08-05 | Workflow-first UI + managed watchers + watch sync reconciliation |
| v0.5.7 | `fb503e1` | 2026-08-05 | Persisted job history (re-run/download) + professional log viewer |
| v0.5.8 | `05a7755` | 2026-08-05 | Telegram bridge + task reports with decision buttons (اكمل/انتظر/اقتراح تعديل) |
| v0.5.9 | (this commit) | 2026-08-05 | Plugin contracts solidified: built-in adapters declared as plugin-shaped implementations (input `read`, output `inspect/draft/preview/apply`, AI `extract`) — `engine/src/plugins.js` + `GET /api/plugins` |
| v0.5.10 | (this commit) | 2026-08-08 | Privacy/responsive UI pass (no groq / no localhost:3000, responsive layout), Basic/Professional mode actually gated, watcher #4 "Watch GOOGLE EARTH" restored (root cause: Postgres down → `db:"up"`, runOnStartup, sync verified: AI 152 cached / DB 152 / Excel +82−70), Vercel SPA deep-link 404s fixed (build config must live in `apps/web/vercel.json` — repo-root `vercel.json` is ignored by the edge), prod redeployed and verified end-to-end via the tunnel |
| v0.5.11 | (this commit) | 2026-08-08 | Telegram quiet + job detail popup: removed automatic job-done Telegram notifications (bridge still receives into the inbox; `telegram-ask.mjs` still sends on demand); Run history rows clickable → centered JobDetails popup with blurred backdrop showing the full job record (overview, counters, source/destination, stage results, error, full log) + Download/Re-run/Cancel actions |
| v0.5.12 | (this commit) | 2026-08-08 | Telegram feature fully removed (bridge start + import dropped from server.js, `scripts/telegram-bridge.mjs` + `scripts/telegram-ask.mjs` deleted, bot inert); modal portal fix — `.page` fadeUp animation retained a `transform` making it a containing block for `position:fixed`, trapping the popup; all modals now render via `createPortal(…, document.body)` |
| v0.5.13 | (this commit) | 2026-08-09 | **Part 2 (v0.5) complete — last two items**: (a) estimated cost & time per run — AIConfig "Estimated cost & time per run" card (records, tokens/record, prompt overhead, $ per 1M tokens with free-tier default) deriving requests, total tokens, est. time (pacing delay + measured latency) and est. cost; (b) sheet preview from the stored workbook — `previewSheet` (`excel/inspect.js`, defensive `safeCellText` for shared-formula/rich-text cells), `GET /api/templates/:id/preview`, and a portal `SheetPreview` popup with column letters / row numbers / highlighted header row in the template manager. Rebuilt + redeployed, full chain verified (Vercel SPA → tunnel → local API) |
| v0.5.14 | (this commit) | 2026-08-09 | **Free-tier usage credit guard (daily Groq token budget)**: `AIProvider` `usage` hook — `GroqProvider` reads the real `usage` from every response, persists a daily counter (`output/settings/ai-usage.json`, atomic writes, 30-day history, auto daily reset) and rejects with new `UsageLimitError` before any request once the budget (default 60,000) is spent; `aiStage` stops early (`limited:true`). Settings `usageEnabled`/`usageLimitTokens`, `GET /api/settings/ai/usage` + `POST /api/settings/ai/usage/reset`; AIConfig "Free usage credit" card (toggle, budget, progress bar, 7-day history, Reset today). Rebuilt + redeployed; verified live (real sync counted, exhausted budget throws pre-network) |
| v0.6.0 | `0a3402c` | 2026-08-10 | **Part 3 complete**: CSV → Cleaning → Database as a real plugin pair (`input-csv` + `output-database`) against a generic `records` table keyed by `(workflow_type, source_file, source_row)`; cleaning transform; `csv-read`+`clean` stages; db workflow dispatch in draft/apply; 18 engine tests incl. live-Postgres idempotency |
| — | `c50dded` | 2026-08-10 | Two-track separation docs: Core/Web (this repo) vs Desktop Runtime (`TerraFlow-Desktop`) |
| v0.6.1 | `ec5d67c`…`1e848ef` | 2026-08-24→25 | Matching Engine track: contracts, TS serving core, real-estate domain, Python ML loop, standalone UI console; Match Lab rebuilt end-user product; single-page workflow; TerraFlow design language (light/dark, sidebar). CRM v2.2/v2.3: DB-is-truth auto-sync to live Excel, inline editing everywhere, Excel drag-drop import; dark glassmorphic redesign + PROJECT.md docs |
| v0.6.2 | `976f9f5` | 2026-08-26 | Core relocated into `New folder (2)/` as a pure move (103 renames, history preserved); `.gitignore` negation order fixed so `.env.example` stays tracked |
| v0.7.0 | `fa63f20` | 2026-08-26 | **Part 4 starts — embeddable engine core**: `engine/contract.js` (`validateRunInput`, `ContractError`, `ENGINE_CONTRACT_VERSION=1`, `STAGE_NAMES`) wired into `runPipeline`; frozen `ENGINE_EVENTS` catalog; event schema documented in `docs/ENGINE_API.md`; hermetic embeddability tests; 41/41 tests pass |
| v0.7.1 | (this commit) | 2026-08-26 | **Versioned REST API**: dual-prefix serving (`/api/X` ≡ `/api/v1/X`, same handlers, 60 routes), self-describing `GET /api/v1` index + OpenAPI dump, side-effect-free `server.js` import with guarded `start()` boot, `docs/API_V1.md`, 6 API smoke tests; 47/47 tests total |
| v0.7.2 | (this commit) | 2026-08-26 | **Workspaces + Excel corruption fix**: (a) `engine/workspaces.js` — workspace store with CRUD, backup (tar.gz/zip), restore, active workspace tracking; workspace-aware stores (jobs, workflows, watchers, templates) — new workspaces get `output/workspaces/<id>/` dirs, default workspace uses flat `output/`; API routes `GET/POST/PUT/DELETE /api/workspaces`, `POST /api/workspaces/switch`, `POST /api/workspaces/:id/backup`, `POST /api/workspaces/restore`; workspace switcher dropdown in sidebar + full Workspaces management page. (b) **Excel corruption fix**: `fill.js` `safeWriteExcel()` wrapper — writes to a temp file first, validates size > 500 bytes, then atomic rename; auto-restores from backup if original was destroyed; all 3 `writeFile` call sites protected. File restored from backup (was 0 bytes). 53/53 tests pass |
| v0.7.3 | `263fd12` | 2026-08-26 | **Plugin system**: full external plugin registry — `plugins.js` extended with local plugin directory (`output/plugins/`), `manifest.json` validation, external plugin loader (`import()`), plugin lifecycle (install/uninstall/enable/disable), `scanPluginDir()` discovers available-but-not-installed plugins, `registry.json` persistence, runtime instance cache; API routes: `GET/POST /api/plugins`, `POST /api/plugins/install`, `DELETE /api/plugins/:id`, `PUT /api/plugins/:id/enable`, `PUT /api/plugins/:id/disable`, `GET /api/plugins/scan`; Professional UI Plugins page (installed/available sections, detail drawer, enable/disable/uninstall actions); 53/53 tests pass |
| v0.7.4 | (this commit) | 2026-08-26 | **Local-first account scaffold**: `engine/user.js` — local user store (`output/settings/user.json`, atomic writes, auto initials from display name, load/save/get/delete); API `GET/POST/PUT/DELETE /api/user`; first-run `UserGate` component ("Continue as Local User" onboarding); sidebar user profile + topbar avatar wired to user store; identity only, no auth/sessions; 53/53 tests pass |

## How to roll back

```
git fetch origin
git checkout v0.5.9      # e.g. roll back to the plugin contracts build
```

The next completed plan task will be tagged **v0.7.5** (Part 4 continues: migrations tooling).
