# TerraFlow — Deployment

Two halves ship together from one monorepo:

1. **The cloud** (`services/cloud`) — optional but recommended control plane
   (accounts, orgs→projects→runtimes, settings sync, license).
2. **The device runtime** — a self-contained watcher service + local web UI on
   every PC. Data stays on the PC; the cloud only ever receives metadata.

## 1. Cloud control plane

```sh
# dev / single-node
docker compose up -d db            # local Postgres
cd services/cloud && npm run dev   # 127.0.0.1:8081 by default
```

- Bind: `HOST` / `PORT` (defaults `127.0.0.1:8081`; set `HOST=0.0.0.0` behind a
  reverse proxy).
- Postgres: set `DATABASE_URL` or `CLOUD_DATABASE_URL` (and `CLOUD_PG_ENABLED=1`).
  Without it the service falls back to an embedded JSON store — fine for dev,
  not for real SaaS.
- Schema is managed by `packages/database/migrations`; on first boot the service
  applies pending migrations.
- Recommended: node behind nginx/Caddy with TLS; stateless app; store sessions in
  the DB-backed store so any instance can serve the same user.

### Deployment options

- **Serverless (current, live)**: the SPA on Vercel ALSO ships `services/cloud`
  as a same-origin Vercel Function (`/api/v1/*` on the app itself, no CORS, no
  extra service). See §3.
- **Managed**: `@terraflow/cloud` is plain Express — deploy to any Node host
  (Dockerfile in `services/cloud/`, or Fly.io/Railway/etc.), attach managed
  Postgres.
- **Static SPA**: `apps/web` builds to `dist/` for Vercel/Netlify. Set
  `VITE_CLOUD_URL` at build time to the public API origin. The SPA also works
  served from the device local API (same-origin auto-detection).
- **Self-host**: run `services/cloud` on your own box next to the device fleet.

## 2. Device runtime (per PC)

### One-click installer (recommended for end users)

```sh
npm run build:portable
# → release/TerraFlow-Setup.exe (~30 MB, one-click Inno installer)
#   + release/TerraFlow-Desktop.zip (~51 MB portable, embeds node.exe)
```

On a clean machine (no Node, no git):

1. Download **TerraFlow-Setup.exe** (published on GitHub Releases latest).
2. Double-click it → Next → Finish. Per-user install (`%LOCALAPPDATA%\TerraFlow`),
   no admin, desktop + Start Menu icons, optional run-at-login.
3. Portable alternative: unzip `TerraFlow-Desktop.zip` anywhere and
   double-click `TerraFlow.vbs` (silent start) or run `TerraFlow.cmd`. Both
   launchers resolve their own folder, so the bundle is relocatable.

The portable bundle needs nothing else: sources + production dependencies +
`bin/node.exe` are all inside.

### Dev runtime

```sh
npm run desktop:launch    # spawns the supervised engine on 127.0.0.1:3000
npm run desktop:status | desktop:stop | desktop:health
```

## 3. Deploy the site to Vercel (the cloud UI)

The repo is already linked to the Vercel project `terra-flow-api`
(`apps/web`, build `npm run build`, output `dist`). One command from the **repo
root** publishes production:

```sh
vercel --prod --yes        # live at https://terra-flow-api.vercel.app
```

Build-time env (set once via `vercel env add` for Production):
`VITE_API_URL` (engine fallback base — usually left unset so `api-client`
auto-detects the local watcher engine), `VITE_CLOUD_URL` (public control-plane
URL when a separate one is deployed — unset on the live site so the SPA talks to
its own origin), `VITE_DESKTOP_DOWNLOAD_URL` (override for an externally hosted
installer; unset by default so the landing page serves the bundled one-click
package from `public/downloads/TerraFlow-Setup.exe` (Inno Setup installer with a
bundled node — no Node install needed), built by the
TerraFlow-Desktop repo's `npm run build:release`).

Local convention: `VITE_WATCHER_ENABLED=true` only in `apps/web/.env` for the
local/dev build; the public build leaves it unset so `/watchers` shows the
download-and-connect landing.

## 4. Cloud control plane as a Vercel Function (live setup)

The deployed SPA serves the control plane on its own origin — zero CORS, one
domain, one deploy. The pieces under `apps/web`:

| Piece | What it is |
|---|---|
| `api/index.js` | the serverless handler: lazy `makeServer()` from the stored cloud app, 503 fallback on boot failure |
| `api/cloud/src/*` | build-copied copy of `services/cloud/src` (keep fresh via `node scripts/copy-cloud-serverless.mjs`) |
| `vercel.json` | `framework vite`, `functions: { "api/index.js": { maxDuration: 10 } }`, routes: `filesystem` → `/api/v1/*` → `/api/index` → SPA fallback |
| `package.json` deps | `express` + `pg` added so the function bundle can resolve them |

Data lives in **Supabase Postgres**: set `DATABASE_URL` (Production, Sensitive)
to the pooled connection string
`postgresql://postgres.<ref>.<password>@aws-1-eu-west-2.pooler.supabase.com:6543/postgres?pgbouncer=true`
(password URL-encoded, e.g. `%40` for `@`). The store sees
`CLOUD_DATABASE_URL || DATABASE_URL` and switches from the JSON store to an ORM
over a JSONB `cloud_docs` table (`col`, `id`, `doc`) — created on first use,
no migrations to run.

Verify live:

```sh
curl -X POST https://terra-flow-api.vercel.app/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"secret123"}'
```

The Vite `dist/` build and the function deploy in the same `vercel --prod`.

## 5. Runtime supervision & lifecycle

- `apps/desktop` supervisor respawns the engine API with a restart **budget**
  (6 restarts / 10 min), then declares `status: failed` — no infinite loops.
- Cloud link: `terraform[.cmd] cloud status|heartbeat|unlink` (or the site's
  "Account & cloud" page: *Connect this PC*).
- The daemon heartbeats every 60 s (outbound only), refreshes the license cache
  with a grace window; the engine keeps working offline until `graceUntil`.

## 6. Local data & backups

- Live DB is Postgres by default (`docker compose up -d db`); fallback embedded
  JSON store under `output/`.
- `packages/database` provides dump/restore + `backup` helper; schedule it on the
  PC or push to your own storage. Nothing is sent to the TerraFlow cloud — it has
  no file/row/PII storage.

## 7. Environment knobs

| Var | Where | Default |
|---|---|---|
| `HOST` / `PORT` | local API | `127.0.0.1` / `3000` |
| `CLOUD_URL` | site / api-client | `http://127.0.0.1:8081` (dev) |
| `VITE_CLOUD_URL` | web build | desktop/local dashboards → `https://terra-flow-api.vercel.app` (public SaaS); deployed site → its own origin (`/api/v1/*` same-origin on Vercel) |
| `CLOUD_PORT` / `CLOUD_HOST` | cloud svc | `8081` / `127.0.0.1` |
| `DATABASE_URL` | cloud function (Vercel Production secret) | embedded store |
| `CLOUD_DATABASE_URL` | cloud svc standalone | embedded store |
| `VITE_DESKTOP_DOWNLOAD_URL` | web build | unset → same-origin `public/downloads/TerraFlow-Setup.exe` |

Copy `.env.example` → `.env` for your values.