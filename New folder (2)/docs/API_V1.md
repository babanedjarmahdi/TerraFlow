# TerraFlow API — Versioned Surface (`/api/v1`)

> **v0.7.1.** The REST surface is now **versioned**: every business endpoint
> exists twice — its legacy path and a stable versioned twin — served by the
> *same handler*, so behavior is always identical between prefixes.

```
GET /api/health      ≡  GET /api/v1/health
POST /api/jobs       ≡  POST /api/v1/jobs
...one exception-free mapping: /api/<X> ≡ /api/v1/<X>
```

- **Legacy `/api/*`** keeps working for the existing web UI and scripts; it is
  maintained until a hypothetical v2 breaking change, then deprecated.
- **`/api/v1/*`** is the stable contract for embedders and future TerraFlow
  products (Desktop Runtime, ecosystem apps).
- **Policy:** additive evolution only on v1 (new endpoints, new optional
  request/response fields). Removing or renaming fields, changing semantics,
  or changing error shapes requires `/api/v2`.

---

## 1. Self-describing endpoints

| Endpoint | Description |
|---|---|
| `GET /api/v1` | Live index: conventions + every endpoint as `{ method, path, legacy }` |
| `GET /api/v1/openapi.json` | OpenAPI 3.0 catalog of all mirrored paths |

The index is generated from the actual route registrations at boot, so it can
never drift from reality.

## 2. Conventions

- **Errors:** JSON `{ "error": string }` with proper 4xx/5xx status codes.
  Unknown routes: 404 `No route: <METHOD> <path>`.
- **No auth:** local-first product (D21). Before exposing the port through a
  tunnel, read [OPERATIONS.md §8](OPERATIONS.md) — put real auth in front.
- **SSE:** event streams exist at both `/api/pipeline/events` +
  `/api/jobs/events` and their `/api/v1/` twins (`?jobId=` filter supported).
  Engine event names/payloads are documented in [ENGINE_API.md](ENGINE_API.md) §4.
- **IDs:** jobs/workflows/watchers are numeric ids in paths (`:id`);
  templates use string ids (`t1`, `t2`, …).

## 3. Endpoint families (v1 = legacy twin)

| Family | Routes |
|---|---|
| Core | `health`, `config`, `status`, `properties`, `plugins` |
| AI settings | `GET/PUT settings/ai`, `POST settings/ai/test`, `GET settings/ai/usage`, `POST settings/ai/usage/reset` |
| Excel templates | CRUD under `templates`, plus `:id/map`, `:id/preview`, `:id/versions/:v/download` |
| Excel understanding | `excel/inspect`, `excel/mapping`, `excel/mapping/profile` |
| Uploads | `POST uploads` |
| Jobs | create/list/get/re-run/cancel/draft (build+get)/apply/download |
| Workflows | CRUD, `import`, `:id/run`, `:id/duplicate`, `:id/export` |
| Watchers | CRUD, `:id/start`, `:id/stop`, `:id/sync`, `:id/history/clear`; legacy single-folder `watch`/`watch/start`/`watch/stop` |
| Filesystem browser | `fs/roots`, `fs/list` |
| Events (SSE) | `pipeline/events`, `jobs/events` |

The authoritative, always-current list is `GET /api/v1` (or read the source:
every route registers through one helper that fills both prefixes).

## 4. Embedding notes

- Importing `apps/api/src/server.js` is now side-effect-free: no listener, no
  watcher auto-start, no job recovery. Call `start()` to boot those
  (done automatically when run directly via `npm run api`). This mirrors the
  engine's embeddable contract ([ENGINE_API.md](ENGINE_API.md)).
- Smoke tests live in `apps/api/test/api.test.js`: they boot the app on an
  ephemeral port and assert prefix-equivalence.

## 5. Example

```bash
# identical responses from both prefixes
curl http://localhost:3000/api/watchers
curl http://localhost:3000/api/v1/watchers

# machine-readable catalog
curl http://localhost:3000/api/v1 | jq '.endpoints[].path'
curl http://localhost:3000/api/v1/openapi.json | jq '.openapi'
```

---

*Back to [README](../README.md) · See also: [ENGINE_API.md](ENGINE_API.md),
[ARCHITECTURE_PLAN.md](ARCHITECTURE_PLAN.md) §11, [STATUS.md](STATUS.md)*
