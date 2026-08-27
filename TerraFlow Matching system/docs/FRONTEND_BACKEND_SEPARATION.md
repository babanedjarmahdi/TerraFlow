# Match Lab — Frontend / Backend Separation (Architecture)

**Status:** Ratified · **Date:** 2026-08-25

## The principle: separate products, shared API contract, optional unified runtime

Match Lab is **not** a two-process monolith launched ad hoc. It is **two genuinely
independent products** that communicate only through a clean API boundary, with a
convenient one-command dev/start runner as an optional convenience — never as a
coupling.

```
┌───────────────────────┐         HTTP (JSON)         ┌───────────────────────┐
│   Match Lab UI        │   ────────────────────▶     │   Matching Engine      │
│   (frontend product)  │  GET /api/health            │   (backend product)    │
│                       │  GET /api/domains        ◀── │                        │
│  ui/                  │  GET /api/domains/:name     │  server.ts + src/      │
│  talks ONLY to the    │  GET /api/store/:collection │  serves ONLY /api/*    │
│  EngineClient wrapper │  POST /api/match            │  no UI imports          │
│                       │  POST /api/events           │  no static UI serving   │
└───────────────────────┘                             └───────────────────────┘
     standalone static app                                standalone service
```

## What this means in practice

1. **Backend does not know the frontend exists.** `src/` and `server.ts` contain
   zero references to `ui/`, `serve.mjs`, or any Match Lab UI asset. The backend
   serves only `/api/*`. It is usable by *any* consumer — the Match Lab UI today,
   or a Dashboard, Watcher Desktop, a CLI, a test harness, or a third-party client
   tomorrow — with no changes.

2. **Frontend does not know the backend implementation.** The UI's entire HTTP
   surface is isolated in `ui/src/api/client.js` (`EngineClient`). Every view
   consumes only its methods. Swapping the backend, or embedding the SDK, touches
   exactly one file.

3. **The API contract is the only shared artifact.** C1/C2/C3 contracts in
   `src/contracts.ts` define the boundary. Both sides conform independently.

4. **Unified runtime is optional and additive.** `scripts/start-all.mjs`
   (`npm start`) spawns the backend and the UI as two separate child processes for
   the standalone Match Lab product. It does not couple them: each can run alone.

## Run commands (root package.json)

| Command | What it starts | Standalone? |
|---|---|---|
| `npm start` | unified runner: backend `:8791` + UI `:5580` | both |
| `npm run backend` | matching engine only (`node server.ts`) | backend only |
| `npm run ui` | Match Lab UI only (`node ui/serve.mjs`) | UI only |
| `npm run backend:dev` | backend with `--watch` | backend only |
| `npm test` | engine tests (root) + UI tests (`test:ui`) | — |

## Why not "API serves the frontend build" (like TerraFlow Engine's web app)

Some engines serve their compiled frontend from the backend's static folder on one
port (e.g. TerraFlow Engine's `apps/api` serving `apps/api/public`). That is the
right choice for a tightly-coupled single delivery unit.

Match Lab deliberately does **not** do this, because:

- The backend is a **reusable product** by itself. Other TerraFlow ecosystem
  products (Dashboard, Watcher Desktop, etc.) will consume it as an API and will
  never load Match Lab's UI.
- Coupling the backend to serving a specific frontend would mean the backend
  "knows about" and ships a UI it doesn't own, and other products would inherit a
  UI they don't want.
- A static app is trivially hostable by any static server / CDN / Electron shell.
  The backend should not be the reason a frontend must be served.

If a future single-binary "Match Lab desktop app" is desired, that packaging layer
belongs in an **optional** wrapper that launches both — which is exactly what
`scripts/start-all.mjs` provides today, and what an Electron shell would replace.

## Verification (how the separation is enforced)

- Grep: backend `src/` + `server.ts` contain no `ui/`, `serve.mjs`, or UI asset
  references → returns nothing.
- Grep: UI `ui/src/` imports nothing from backend (`../src`, `../server`) →
  returns nothing.
- Test layout: engine tests run without the UI; UI tests run without the backend
  (pure logic, no fetch/DOM).
- The UI points at the engine by URL (default `http://127.0.0.1:8791`), overridable
  via the gear popover — proving runtime decoupling.

## Boundaries

| Concern | Owned by |
|---|---|
| Serving `/api/*`, domain logic, ML runtime, events | Backend (`src/`, `server.ts`, `ml/`) |
| Rendering, results grid, explanation UI, CSV export | Frontend (`ui/`) |
| Request/response JSON shapes | The API contract (C1/C2/C3 + HTTP) |
| Unified dev/start convenience | `scripts/start-all.mjs` (optional, non-coupling) |
