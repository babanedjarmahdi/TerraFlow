# TerraFlow â€” Phase 0 Audit: Current Architecture Report

Date: 2026-09-06 Â· Scope: engine core + desktop runtime Â· Read-only audit, nothing modified.

## 1. Repositories audited

| Repo | Path | Role |
|---|---|---|
| **Engine core** | `C:\Users\USER\Desktop\CRM_PRO\New folder (2)` | The real product: Express API + React/Vite web app + 5 workspace packages + Postgres + Vercel SPA deploy (v0.1 â†’ v0.7.5) |
| **Desktop runtime** | `C:\Users\USER\Desktop\CRM_PRO\TerraFlow-Desktop` | Local runtime wrapper: start/stop/supervise the core API process, Docker/Postgres boot, autostart, uninstall |

> Git: the **Core repo** `github.com/babanedjarmahdi/TerraFlow` (branch `main`) holds the Engine, API, Web/PWA and sibling products (`TerraFlow Dashboard`, `TerraFlow AMS`, `TerraFlow Ecosystem`, `TerraFlow ecosystem prototype`, `TerraFlow Matching system`); the **Desktop runtime** lives in its own repo `github.com/babanedjarmahdi/TerraFlow-Desktop`.

## 2. Current architecture (what exists today)

```
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Browser â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚  Spa ngs Vercel CDN (static SPA)  â”‚  apps/web â†’ Vite build (React 18, HashRouter)
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
               â”‚ https://â€¦trycloudflare.com  (VITE_API_URL baked at build time)
               â–¼
â”Œâ”€â”€ Cloudflare quick-tunnel â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚  ephemeral tunnel (restart = new URL) â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
               â”‚ localhost:3000
               â–¼
â”Œâ”€â”€ local Node process (Core API) â”€â”€â”   apps/api/src/server.js â€” Express :3000
â”‚  REST /api/* + /api/v1/* (84 routes)â”‚ SSE /api/pipeline/events, /api/jobs/events
â”‚  static web bundle from apps/api/public
â”‚  watchers run in-process (fs.watch)
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
               â”‚ postgres:5432
               â–¼
â”Œâ”€â”€ Docker Postgres 16 (terraflow_pg)â”€â”
â”‚  volume terraflow_pgdata (must persist)
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
         +  output/ on disk: jobs, json, drafts, uploads, mappings,
            settings, templates, excel, backup, watches
```

## 3. Engine core inventory (New folder (2))

### Workspaces (npm, root `package.json`)
| Package | Key deps | Role |
|---|---|---|
| `@terraflow/api` | engine, database, express ^4.21 | `apps/api/src/server.js` (~43 KB, 84 routes, dual `/api` + `/api/v1` prefix, **no auth**) |
| `@terraflow/web` | react 18, react-router 6, lucide-react; vite 5 | 12 pages + 10 components; `src/api.js` fetch wrapper (`VITE_API_URL`) |
| `@terraflow/engine` | shared, ai, database, excel, adm-zip, fast-xml-parser | orchestrator.js, stages.js, extractor.js, kmz.js, csv.js, cleaning.js, draft.js, jobs.js, workflows.js, watch.js, watchers.js, templates.js, plugins.js, workspaces.js, user.js, config.js, contract.js, events.js, cli.js, **rules.js (untracked WIP)** |
| `@terraflow/ai` | shared | provider.js (interface), groq.js (Groq adapter + free-tier guard/usage budget), index.js |
| `@terraflow/excel` | shared, exceljs | fill.js (fillCopy, fillInPlace, fillInPlaceSync, unshareSharedFormulas), rows.js, mapping.js (TYPE_PREFIX, SELLER, statusValue, buildNotes), price.js, inspect.js |
| `@terraflow/database` | shared, dotenv, pg | client.js, records.js, migrate.js, backup.js, cli.js, schema.sql, migrations/001_initial.sql |
| `@terraflow/shared` | â€” | normalize.js, price.js, async.js, standard.js |

### Database (Postgres 16 via docker-compose)
- `properties`: id, source_file, placemark_idx, name, area_m2, description, lat/lon/alt, property_type, status, location, price, price_note, owner_name, seller, owner_phone, notes, ai_raw JSONB, created_at Â· UNIQUE(source_file, placemark_idx)
- `records`: workflow_type, source_file, source_row, payload JSONB, UNIQUE(workflow_type, source_file, source_row)
- `schema_migrations`: reversible per-tablespace; applied on API boot.
- **No photo/matching columns.**

### Vercel deployment
- `.vercel/project.json`: only `apps/web` (framework `vite`, `rootDirectory: apps/web`, build â†’ dist, node 24).
- `apps/web/vercel.json`: SPA rewrite â†’ index.html. **The API is NOT and cannot be on Vercel** (persistent process, file-backed `output/`, fs.watch watchers, SSE). Failed serverless attempt preserved in `.vercel/output/`.
- `VITE_API_URL` in `.vercel/.env.production.local` currently points to a **cloudflare quick-tunnel** URL. Chain: Browser â†’ Vercel CDN â†’ tunnel â†’ local API :3000 â†’ Postgres :5432 â†’ workbook disk.

## 4. Desktop runtime inventory (TerraFlow-Desktop)

| File | Role |
|---|---|
| `bin/terraflow.mjs` | CLI entry |
| `src/{cli,supervisor,supervisor-cli,runtime,api,docker,installer,autostart,uninstaller,state,paths,net,log}.js` | lifecycle management |
| `docs/{CONTRACT_WITH_CORE,PLAN,TESTING}.md` | contracts; CONTRACT_WITH_CORE is authoritative for Core integration |
| `reference/install-draft.mjs` | installer draft |

Desktop responsibilities (per contract): start the Core API process, serve web bundle from `apps/api/public`, boot Docker Postgres (`docker compose up -d`, wait :5432), autostart via HKCU Run + startup.vbs, supervise process, no concurrent API instances on same `output/`.

## 5. Features inventory (implemented vs present-but-sibling vs absent)

| Feature | Status | Location |
|---|---|---|
| KMZâ†’AIâ†’Excel pipeline | âœ… v0.4 | packages/engine (`stages.js`, `extractor.js`, `fill.js`) |
| Jobs + draft/preview/apply | âœ… v0.4 | jobs.js, draft.js, workflows.js |
| Single-port web serving | âœ… v0.4 | apps/api/public (build:web) |
| Watch mode + incremental sync | âœ… v0.5.x | watch.js, watchers.js, fillInPlaceSync |
| AI config, free-tier Groq guard, cost | âœ… v0.5.x | config.js, ai/groq.js, output/settings/ai*.json |
| Excel template manager | âœ… v0.5.x | templates.js, excel/inspect.js |
| CSVâ†’processingâ†’DB plugin pair | âœ… v0.6 | plugins/csv-input.js, plugins/db-output.js, cleaning.js |
| Versioned /api/v1 + OpenAPI | âœ… v0.7.1 | server.js dual-prefix helper |
| Embeddable engine contract | âœ… v0.7.0 | contract.js, docs/desktop/MASTER_HANDOFF.md |
| Workspaces + backup/restore | âœ… v0.7.2 | workspaces.js (tar.gz) |
| Plugin registry (install/enable/disable) | âœ… v0.7.3 | plugins.js, output/plugins/ |
| Local-first user scaffold | âœ… v0.7.4 | user.js, UserGate.jsx |
| DB migrations + JSON backups | âœ… v0.7.5 | migrate.js, backup.js, docker-compose.yml |
| **Rules-based Arabic extraction (offline LLM fallback)** | ðŸ”„ **uncommitted WIP** | packages/engine/src/rules.js (untracked) + modified config.js/index.js/stages.js + rebuilt bundle |
| **Photos feature** | âŒ **does not exist in core** | 0 refs in any .js; only planned v2 `photos[]` field in docs/STANDARD_JSON.md. Lives in sibling `TerraFlow Dashboard` |
| **Matching engine (MATCH_W 0.50/0.20/0.15/0.15, AUTO_THRESHOLD 0.80)** | âŒ **does not exist in core** | `M` (ØªØ·Ø§Ø¨Ù‚) column is `null (future)`. Lives in sibling `TerraFlow Matching system` (commits ec5d67câ€“ac09ef9, v0.6.1) |
| Telegram bridge | âŒ removed v0.5.12 | dead files only: output/telegram/*, telegram_bridge.log |

## 6. Risk register (pre-migration)

| # | Risk | Evidence |
|---|---|---|
| R1 | **One git repo spans all products** â€” a monorepo re-org at core must first split/subtree, else sibling dirt (Dashboard .api-test.js, AMS, etc.) lands in every commit | `git status` at CRM_PRO |
| R2 | **Zero auth**, product already reachable via public tunnel | server.js (~line 1099) |
| R3 | **Photos + matching do not exist in core** â€” the target plan's `packages/matcher` and photo feature must import from sibling repos, not extract | grep across repo = 0 hits |
| R4 | Secrets in tree: `.env` (GROQ/telegram), `.vercel/.env.production.local` (VERCEL_OIDC_TOKEN) | files exist, gitignored |
| R5 | Uncommitted WIP: `rules.js` + modified stages/config/index + rebuilt bundle â€” working tree â‰  v0.7.5 | `git status` |
| R6 | Tunnel URL baked into SPA at build; each tunnel restart â‡’ rebuild + redeploy | apps/web vercel.json + .vercel/.env.production.local |
| R7 | Excel write-safety (`safeWriteExcel`, fillInPlaceSync, RTL preservation) is hard-won; must not be bypassed | OPERATIONS.md locking history (`EPERM`) |
| R8 | Vercel can never host the API (persistent process + FS + watchers) â€” cloud story must be a control-plane, not API hosting | .vercel/output/diagnostics |
| R9 | Concurrent API processes against same `output/` = corruption (no cross-process file locking) | CONTRACT_WITH_CORE Â§6 |
| R10 | `rules.js` confidence threshold (0.55) is a new engine contract â€” must freeze before phase 1 | rules.js |

## 7. Contract requirements carried into the target (from program notes)

- Keep `MATCH_W = {name 0.50, type 0.20, area 0.15, token 0.15}`, `AUTO_THRESHOLD = 0.80` (to be imported from the Matching system).
- Keep `data/properties.json` single source of truth (or local DB).
- Manual photo assignments must survive re-import (`POST /api/photos/assign`).
- Unified business API client: `importKMZ()`, `getProperties()`, `matchPhotos()`, `assignPhotoFolder()`, `exportExcel()`, `getRuntimeStatus()` â€” UI never touches ports/tunnels directly.
- Desktopâ†”Cloud: desktop-initiated outbound HTTPS/WS/SSE; tunnel becomes dev-only; no localhost/ports exposed to user.
- Provider-agnostic AI (A/B + local model fallback) + rule-based offline fallback; offline-capable local ops; connection status UI.
- Licensing: cached authorization, offline grace; user/org/runtime/project perms.
- Dev: `pnpm install` + `pnpm dev`; Prod: installer on clean machine (no Node/Git/manual commands).
- Packaging narrative: reuse the existing `docs/desktop/MASTER_HANDOFF.md` scaffold where applicable.

## 8. What stays where (draft, to confirm in the published plan)

**Stays Vercel (cloud control plane):** auth, users, orgs, projects, licensing, AI orchestration, settings, **metadata only** â€” never the ~40 GB local photos.
**Stays local (desktop runtime):** files, KMZ, Excel, photos, DB, matching, watchers â€” everything in Â§5 implemented rows.
**Becomes shared packages (target monorepo):** engine (pure), ai (provider-agnostic), excel, database, matcher (imported from sibling), api-client, types/config, kmz handling.

## 9. Files NOT to change (preserve as-is)

- `packages/excel/src/fill.js` â€” `safeWriteExcel`, `fillInPlaceSync`, RTL/`unshareSharedFormulas` logic.
- `packages/engine/src/{orchestrator,stages,kmz,extractor}.js` â€” pipeline semantics (until extracted, not rewritten).
- `apps/api/src/server.js` route semantics â€” treated as external stable contract in the short term.
- `packages/database/migrations/001_initial.sql`, docker-compose Postgres volume contract.
- `pending rules.js` contract (freeze threshold 0.55 + extraction signatures).

## 10. POST-AUDIT: engine + desktop merge (2026-09-06)

Per direction: the sibling products (`TerraFlow Dashboard`, `TerraFlow Matching system`, `TerraFlow AMS`, `TerraFlow Ecosystem`, `TerraFlow ecosystem prototype`) are **separate projects** â€” nothing is imported from them. The merge unifies the **engine core + desktop runtime** into one monorepo. The **monitor/watcher stays local** in the supervised engine process because a server cannot watch user files/folders.

Done:
- Desktop runtime copied into the core monorepo as **`apps/desktop/`** (`bin/`, `src/`, `reference/`, `docs/`), auto-registered via the existing `apps/*` workspace glob (package `@terraflow/desktop@0.1.0`, zero deps â€” spawns the core process via `process.execPath`, talks to it only over HTTP localhost).
- Root scripts added: `desktop:launch`, `desktop:stop`, `desktop:status`, `desktop:health`, `desktop:help` (`.mjs` runtime resolved with `--core ../..`).
- `npm install` re-synced the lockfile; workspace resolves. Test suite: **54/54 pass** (unchanged).
- `apps/desktop/src/cli.js` still consumes `@terraflow/desktop` scripts via `bin/terraflow.mjs`; runtime fits the engine layout (`apps/api/src/server.js` + root `package.json` = valid runtime dir).
- The standalone `C:\Users\USER\Desktop\CRM_PRO\TerraFlow-Desktop` folder is now **legacy** (untracked in git) â€” the merged copy is the source of truth.

Verified behavior unchanged: `status`/`health`/`help` run from the monorepo; the live install at `%LOCALAPPDATA%\TerraFlow` (:3000, docker Postgres :5432) is untouched.

## 11. POST-AUDIT: Phase 3 â€” unified business API client (2026-09-06)

- New workspace `packages/api-client` (`@terraflow/api-client@0.1.0`, zero runtime deps, React hooks as optional peer): the only door the UI uses.
  - `src/base.js` â€” resolves the API base at runtime: same-origin when served locally; otherwise probes `http://127.0.0.1:3000/api/health` (1500ms) and uses the local watcher service when healthy; falls back to build-time `VITE_API_URL`; cached, resettable.
  - `src/api.js` â€” `api()`/`raw()`/`uploadFile()` (browser-safe fetch).
  - `src/index.js` â€” every SPA call as a business verb: `importKMZ`, `getProperties`, `exportExcel`, `getRuntimeStatus`, plus jobs/watchers/workflows/templates/workspaces/plugins/user/AI/pipeline groups.
  - `src/react.js` â€” `usePoll`, `usePipelineEvents`, `useJobEvents`.
- `apps/web/src/api.js` is now a 3-line re-export of `@terraflow/api-client` â€” all pages unchanged; Vite build verified (~320 KB bundle).
- Hardening: `apps/api` now binds `127.0.0.1` by default (`process.env.HOST` override) so the engine no longer listens on all interfaces with `CORS *`.
- Tests: 57/57 pass (3 new api-client tests).

## 12. POST-AUDIT: Phase 4 â€” local service polish part 1 (2026-09-06)

- **No-infinite-restart guard**: `apps/desktop/src/supervisor.js` â€” new `restartBudget()` (pure, exported) + `budgetOk()`; the supervisor gives up after `maxRestarts` (6) automatic restarts inside a rolling `restartWindowMs` (10 min), sets `status: 'failed'` + `failureReason`, and persists them in `output/logs/supervisor.json` instead of hammering forever. Budget resets on a fresh `launch`.
- **Human-readable errors**: `packages/api-client/src/errors.js` â€” `toUserMessage()` maps `ECONNREFUSED`/`Failed to fetch` â†’ "TerraFlow is not runningâ€¦", `EPERM`/`EBUSY` â†’ "A file is open in another program (usually Excel)â€¦", timeouts, and 401/403/404/5xx â†’ user sentences. `api()` now attaches `err.status`.
- Tests: **61/61** (3 supervisor budget + 1 error-mapping). SPA build verified (~320 KB).
- SaaS day-one (design): `docs/PRODUCT_DESIGN.md` Â§5.3 multi-tenant model (Orgâ†’Projectâ†’Runtime, member roles, row-level `org_id` isolation, per-seat licensing w/ offline grace) + decisions D13â€“D15. Local state will record `account/org/project` when the control plane lands (Phase 5-6).

## 13. Outstanding discrepancies (audit trail â€” supersedes Â§12)

- Platform vendor conflict (GCP/AWS/Azure): **resolved** â€” no cloud platform in repo; only Vercel (static SPA) + local Docker Postgres.
- Repo-init vendor (GitHub/GitLab/Codeberg): **resolved** â€” Core `origin github.com/babanedjarmahdi/TerraFlow`, branch `main`; Desktop `github.com/babanedjarmahdi/TerraFlow-Desktop`.
- Photos + matching location: **resolved with corrective finding** â€” they are sibling-product features, not core; migration plan must import, not extract.
- Rules WIP tree vs committed v0.7.5: **open** â€” decision needed whether to commit rules.js first (freeze contract) before Phase 1.
## 14. POST-AUDIT: Phases 5-8 (cloud control plane + SaaS UI + licensing + installer + acceptance) (2026-09-06)

- 5a control plane: services/cloud (@terraflow/cloud@0.1.0, express + pg). Dual store (JsonStore for dev/tests, PgStore cloud_docs JSONB when DATABASE_URL/CLOUD_DATABASE_URL/CLOUD_PG_ENABLED set). Auth: scrypt hash (salt:hash), 30-day bearer sessions. Routes: register/login/me/logout; orgs CRUD + members with ROLE_RANK viewer=1..owner=4 (403 below rank); projects; runtimes with deviceToken (X-Terraflow-Device) + PATCH /status heartbeat + publicRuntime strips deviceToken; settings get/put (editor+ to write); license {plan,status,graceUntil,seating}. Row-level tenant isolation org-scoped. server.js binds CLOUD_PORT or 8081 on 127.0.0.1 by default.
  - Fixed 401-vs-403: requireDeviceOrMember now authenticates inline (authFromRequest) instead of trusting a not-stacked requireAuth.
- 5b api-client cloud verbs (packages/api-client/src/cloud.js, pure fetch, no react; exports map "./cloud"); local API /api/cloud/status|link|unlink reading/writing output/cloud.json via packages/engine/src/cloudlink.js; desktop daemon apps/desktop/src/cloud.js heartbeatRuntime (60s, outbound PATCH status + license refresh, licenseStatus persisted), wired into supervisor healthy branch + CLI `terraflow cloud status|heartbeat|unlink`.
- 4b site surface: apps/web/src/pages/Cloud.jsx "Account & cloud" (site #/cloud): machine link/lastSeen/license badge + account register/login, org/project create, Connect-this-PC (browser brokers: cloudRegisterRuntime with member token, then linkCloud stores the device token locally - D16).
- 6 licensing: packages/engine/src/license.js evaluateLicense/loadLicense (cached auth, offline grace until graceUntil, disabled/expired -> executable:false) + local GET /api/license. Tests cover all branches.
- 7 installer: scripts/build-portable.mjs -> release/TerraFlow-Desktop/ (sources + prod deps via staged `npm ci --omit=dev` + workspace links) with bin/node.exe bundled, TerraFlow.vbs/startup.vbs/uninstall.cmd launchers, TerraFlow-Desktop-Setup.iss (Inno, optional Setup.exe), zipped (47 MB). Root scripts build:portable + acceptance.
- 8 acceptance: scripts/acceptance-clean-machine.mjs runs the portable stage on bundled node (isolated port via ---core): status, launch --no-db --no-browser, healthy, web served, /api/license, supervised stay-alive, stop => PASS 9/9.
- Tests: 76/76 green. Uses the staged (not dev) runtime: launch/stop/status pass --core so the %LOCALAPPDATA% install is never touched.
- Crowding note: local file output/cloud.json holds only the device token + license cache; the site never sees the token (reads the API); the watcher never holds a human password (D16).
- 9: watcher download & connect (2026-09-06): /watchers no longer a static build-flag dead-end. api-client exposes probeLocalRuntime() (same-origin shortcut, else 127.0.0.1:3000/api/health with injectable fetchImpl for tests). App.jsx RemoteWatchers gate usePolls it every 5s: local engine reachable -> real Watchers dashboard; otherwise WatcherLanding rendered as a proper watcher landing dashboard: Download TerraFlow Desktop anchor (DESKTOP_DOWNLOAD_URL from VITE_DESKTOP_DOWNLOAD_URL, default github releases/latest), connect-status strip + "Check connection again" (onRecheck = usePoll refresh), 3-step install + dashboard-preview + local-data limits. Public build (VITE_WATCHER_ENABLED unset) gets the landing; the desktop bundle keeps WATCHER_ENABLED=true -> always the real page. Tests: +2 api-client probe cases (npm test 78/78). Bundle index-C2juyMvQ.js (332.06 kB). Portable rebuilt (47.1 MB) + acceptance PASS 9/9 on it.
- 10: cloud deploy + local remediation (2026-09-06): "locally isn't working" was the stale supervised install at %LOCALAPPDATA%\TerraFlow (pre-api-client/cloud/license build) owning :3000 and respawning its legacy engine (404 on /api/cloud/* and /api/license). Fixed by upgrading that install from the fresh portable stage: bin/terraflow.mjs install --core <stage> --deps (upgrade-safe, output/ preserved -> existing watchers survived, verified /api/watchers still returns the user watcher), then launched detached via the generated TerraFlow.vbs sh.Run pattern; all routes now 200 on :3000 (health/license/cloud-status/watchers) and the SPA serves the current bundle (index-C2juyMvQ.js). Root cause of earlier launch confusion: launch defaults --core to the install dir, so a bare Start-Process launch re-supervised the stale install.
- Cloud UI: published the monorepo web to Vercel production from the repo ROOT (vercel --prod --yes; project terra-flow-api, rootDirectory apps/web). Live at https://terra-flow-api.vercel.app (bundle index-CD4myVzB.js) -> /watchers serves the download-and-connect landing (public build has no VITE_WATCHER_ENABLED; browser auto-probes 127.0.0.1:3000 and swaps to the real Watchers dashboard via probeLocalRuntime poll). Local: engine hosts the same UI at http://127.0.0.1:3000 (VITE_WATCHER_ENABLED=true build). npm test stays 78/78; acceptance PASS 9/9 again after the redeploy. Deploy flow documented in DEPLOYMENT.md section 3.
- 11: same-origin serverless control plane on Vercel + Supabase (2026-09-06): services/cloud now ships INSIDE the deployed SPA as a Vercel Function at /api/v1/*. apps/web/api/index.js lazy-boots makeServer(); apps/web/api/cloud/src is the build-copied cloud source (script scripts/copy-cloud-serverless.mjs; rerun to refresh); apps/web/vercel.json is framework vite + functions{api/index.js:{maxDuration:10}} + routes filesystem -> ^/api/v1(/.*)?$ -> /api/index -> SPA fallback (check:true). Build script reverted to plain `vite build`; express+pg added to apps/web deps (function bundler resolves them from the lockfile). Earlier attempt gotchas: //api rewritten to /api/index returns 404 from a Vite preset that ignores api/ (function never created); functions.runtime:"nodejs24.x" rejected ("Function Runtimes must have a valid version..."); framework:"other" rejected by projectSettings validation; framework:"node" fails "No entrypoint found". Working combo = vite preset + functions key (no runtime). Store: DATABASE_URL (Production Sensitive, Supabase pooled DSN, password URL-encoded @ as %40) -> PgStore ORM over JSONB cloud_docs(col,id,doc); CLOUD_DATABASE_URL || DATABASE_URL precedence; table auto-created at first insert per collection. Live verification: POST /api/v1/auth/register 200; full tour register->me->org->project->runtime->device-token PATCH status/license(+user-token variants)->settings all 200 on https://terra-flow-api.vercel.app; Supabase count check: users 3, sessions 3, memberships 2, projects 2, runtimes 2, orgs 2, settings 1. SPA still served under / (200 text/html). Rewrite->function preserves the original req.url in the express app (no normalization needed).
