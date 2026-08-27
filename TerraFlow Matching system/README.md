# TerraFlow Matching Engine

A general-purpose **Matching, Ranking & Learning Engine**: TypeScript serving runtime + independent
Python ML subsystem, joined by three versioned contracts. Real estate is only the first domain
adapter — the engine core knows nothing about properties or clients.

**Status:** M0–M4 complete — engine + real-estate domain + HTTP + docs + **Python ML subsystem
operational** (uv-managed; trained `re-lr-v1@1` on simulated traffic, 137/137 cross-language
conformance checks at 1e-9, activated live with α-trust serving verified). M5 (shadow-mode
acceptance) remains.

---

## Quickstart

```powershell
# requirements: Node >= 22.18 (no build step, no TS compiler needed)
npm install

npm test          # engine tests (root) + UI tests (ui/)
npm start         # unified Match Lab runner: backend on :8791 + UI on :5580
```

The Match Lab is **two genuinely separate products sharing one API contract** — the
matching engine (backend, serves only `/api/*`) and the Match Lab UI (frontend, a
standalone static app). The unified runner starts them together for convenience only;
neither depends on the other. Run them independently with:

```powershell
npm run backend     # matching engine only — http://127.0.0.1:8791
npm run ui          # Match Lab UI only     — http://127.0.0.1:5580
```

Smoke test:

```bash
curl http://127.0.0.1:8791/api/health
curl -X POST http://127.0.0.1:8791/api/match -H "Content-Type: application/json" \
     -d '{"domain":"real-estate","source":{"id":"بن عبد الله عمر#4"},"k":5}'
```

## What it does

| Stage | Behavior |
|---|---|
| Cold start | Deterministic per-domain heuristic scores every candidate; α = 0 |
| Events accumulate | Every served list logs `impression` events with full serving metadata (position, model_ref, α, feature_schema_hash, feature_values) — C3 contract |
| Trust grows | Per-actor informative event count → α trust curve (8 events → ramp starts, 16 → α = 1) |
| Model serves | Active artifact (`tf.model.v1`) scored in-process (`js-linear`); final = α·model + (1−α)·heuristic |
| Model fails | Missing/broken/incompatible artifact → heuristic serves instantly with `fallback:"heuristic"` |
| Learning loop | Python trains offline on logged events → publishes immutable artifact → Node activates pointer → zero engine changes |

## Repo map

```
server.ts                  backend boot: HTTP + auto-seed (API only)
src/contracts.ts           THE boundary: DomainAdapter, tf.model.v1, EventEnvelope types
src/core/                  generic engine (no domain vocabulary — lint-enforced)
  pipeline.ts              match orchestration: constraints→retrieve→score→blend→log
  modelRegistry.ts         immutable artifacts + Node-owned activation state
  scoring.ts               α trust curve + blend
  events.ts                append-only JSONL sink, dedup, per-actor counters
  modelAdapters/jsLinear.ts  V1 in-process inference
src/domains/real-estate/   first adapter (heuristic port of legacy match-engine.mjs)
src/http/                  router + routes (health, match, events, stats, admin)
src/storage/jsonStore.ts   local-first JSON store (swap for Postgres later)
ml/                        Python subsystem (M4) — trainer, exporter, conformance
tests/                     architecture lint, golden parity, registry compat, engine
data/                      collections/, events/events.jsonl, models/<id>/<ver>/
docs/                      architecture, contracts, API, runbook, ML guide, ADRs
scripts/start-all.mjs      unified dev/start runner (launches backend + UI together)
public/                    legacy static console (decoupled from Match Lab UI)
ui/                        Match Lab FRONTEND — standalone static app (own server, tests)
legacy/                    verbatim reference implementation (never imported at runtime)
```

## Configuration (env)

| Var | Default | Purpose |
|---|---|---|
| `TF_PORT` | `8791` | HTTP port |
| `TF_HOST` | `127.0.0.1` | Bind host |
| `TF_EXCEL` | desktop workbook path | Seed source for real-estate domain |
| `TF_DATA_DIR` | `<repo>/data` | Collections root |
| `TF_API_KEY` | none | If set, required as `x-api-key` on all `/api` except health |
| `TF_AUTOSEED` | `true` | Seed from Excel when collections are empty |
| `TF_LOG` | `info` | Log level |

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system design (ratified)
- [docs/CONTRACTS.md](docs/CONTRACTS.md) — C1/C2/C3 field-level specs
- [docs/API.md](docs/API.md) — endpoint reference
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — operate: seed, activate, rollback, shadow, troubleshoot
- [docs/ML_GUIDE.md](docs/ML_GUIDE.md) — Python side: dataset → train → publish workflow
- [docs/adr/](docs/adr/) — decision records

## Guarantees

1. **Parity**: the ported heuristic reproduces the legacy engine byte-for-byte across the full
   1000×34 population (percent, breakdown, tags, order) — enforced by `tests/golden-parity.test.ts`.
2. **No silent mispredicts**: an artifact whose feature schema hash differs from the domain's is
   rejected at activation, never loaded at serve time.
3. **Graceful degradation**: any model problem downgrades to heuristic, never to an error page.
4. **Language hygiene**: `src/core` cannot mention domain words or algorithm brands (grep-linted).
