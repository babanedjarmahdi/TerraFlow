# Matching Console

A **standalone, domain-agnostic client** for a Matching & Learning Engine.

One job: let a user provide matching inputs, configure a matching request, run it, and
understand the ranked output. It is not tied to any deployment, platform, or business vertical —
it discovers everything it needs from the engine at runtime.

## Run it

```powershell
cd ui
npm start          # http://127.0.0.1:5580  (UI_PORT / UI_HOST to override)
npm test           # pure-logic unit tests
```

Requires an engine somewhere reachable over HTTP with CORS enabled (default config qualifies).
Set the base URL on the Connection screen; it persists locally.

## Screens

| Screen | Purpose |
|---|---|
| **Connection** | Endpoint + optional API key, health snapshot, active-domain picker |
| **Request & Results** | The core loop: source entity → parameters → scoring strategy → constraints → run → ranked table → per-item detail drawer |
| **Domain Metadata** | Live capability descriptor: feature schema, constraints, event taxonomy, retrievers, model registry state, inventory |

## What makes it domain-agnostic

- Zero domain vocabulary anywhere in `src/` (audited by grep, same discipline as engine core).
- All forms are generated from the runtime **capability descriptor**
  (`GET /api/domains/:name`): feature names, constraint list + docs, retriever names,
  taxonomy, whether inline sources are supported.
- Source input accepts either an existing entity id or arbitrary inline attributes JSON —
  the console never interprets either.
- Results render generic fields only: rank, target id, score bar, percent, tags (`dir=auto`
  so RTL content displays correctly), signed factor contributions, breakdown components, raw JSON.
- A new domain adapter registered on the engine appears in this UI automatically, with no changes.

## Architecture

```
ui/
  serve.mjs              zero-dep static server (any static host works)
  index.html             shell: nav + mount points
  styles/app.css         design system (dark, CSS vars, no framework)
  src/
    main.js              bootstrap + hash router + shared app object
    api/client.js        THE ONLY module that knows HTTP exists
    core/request.js      pure form-state ⇄ MatchRequest serialization + validation
    core/format.js       pure formatting + CSV/JSON export builders
    core/store.js        localStorage (endpoint, per-domain form drafts, recent ids)
    ui/dom.js            safe DOM builder (textContent-only — no injection surface)
    ui/components.js     toast, pills, score bars, factor chart, chips, drawer
    views/{connect,match,schema}.js   one file per screen
  test/                  node:test suites for the pure modules
```

Design rules:

1. **Swap point for platform integration**: replace `src/api/client.js` with the future
   ecosystem SDK — every view consumes only its methods. Nothing else changes.
2. **No build step** — plain ES modules; deployable as static files behind any host.
3. **Pure logic is testable without DOM/fetch** (`core/*`), enforced by the test layout.
4. **No auth/multi-tenancy/billing** — out of scope until platform integration day.
