# TerraFlow Matching Engine — System Architecture (Ratified)

**Version:** 2.0 · **Status:** Ratified · Supersedes the v1.0 board proposal (SQL two-stage,
~50 features, LLM parsing — preserved as background, not implemented).

---

## 1. Shape

```
┌──────────────────────────── TypeScript serving runtime ────────────────────────────┐
│  HTTP API ──► generic engine core ──► DomainAdapter(s)                             │
│                    │                     (real-estate first)                       │
│                    ├── modelRegistry ──► js-linear inference (in-process)          │
│                    └── event sink ──► data/events/events.jsonl (append-only)       │
└────────────────────────────────────┬───────────────────────────────────────────────┘
                          JSONL events │  ▲ immutable tf.model.v1 artifacts
                                       ▼  │
┌──────────────────────────── Python ML subsystem (offline) ─────────────────────────┐
│  dataset builder → trainer → artifact exporter → conformance check → publisher     │
│  (owns labels, attribution windows, negative sampling; never in request path)      │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

The two sides share exactly **three versioned contracts** and nothing else.

## 2. The three contracts

| # | Contract | Owner of definition | Direction |
|---|---|---|---|
| C1 | `DomainAdapter` | TS runtime (`src/contracts.ts`) | domain plugs into engine |
| C2 | `tf.model.v1` ModelArtifact | shared schema | Python publishes → Node consumes |
| C3 | `EventEnvelope` + dataset semantics | shared schema | Node logs → Python consumes |

Full field-level specs: [CONTRACTS.md](CONTRACTS.md).

## 3. Ownership laws (non-negotiable)

1. **Labels & learning policy** — owned by the Python system: attribution windows, negative
   sampling, label definitions. Domains declare an event *taxonomy* (types + kinds + rejection
   reasons); they never interpret event semantics.
2. **Features** — computed by TS only. Serve-time logging writes the exact vector used for each
   impression (`feature_values[]` keyed by `feature_schema_hash`). Training reads logged vectors
   immutably; there is **no history recompute** (accepted cost: feature changes create new schema
   hashes and new training eras).
3. **Registry split** — Python publishes immutable artifacts to `data/models/<model_id>/<version>/manifest.json`
   (+ optional binary payload). Only the Node runtime writes activation state
   (`data/models/registry-state.json`) with three buckets per domain: `active`, `shadow`, `prev`.
4. **No Python in the request path.** V1 inference is `js-linear` (logistic regression weights
   evaluated in-process). ONNX/remote runtimes are contract-legal but not built.
5. **Mandatory heuristic** — every domain ships a deterministic scorer. It cold-starts the system,
   provides α=0 behavior, and is the permanent degradation path.
6. **α trust curve** — final score = `α·model + (1−α)·heuristic`. α is a function of the actor's
   informative event count (engagement/outcome kinds): 0 events → α=0; ≥`minEvents`(8) → ramp;
   ≥`fullEvents`(16) → α=1. Cold traffic is never exposed to an unproven ranker beyond its trust.
7. **Reject ≠ mispredict** — compatibility (feature schema hash + version range) is checked at
   *activation* time. An incompatible artifact can never load; serve time only handles missing
   files/corruption by falling back to heuristic with a warning.

## 4. Request pipeline (`src/core/pipeline.ts`)

```
resolve source (by id from store, or inline attributes via normalizeSource)
  → prepareContext helpers
  → retrieve candidates (domain retriever or all-scan, cap candidateLimit=500)
  → apply requested constraints (domain-declared predicates; violations counted)
  → featurize every survivor (schema v1: 14 features for real-estate)
  → heuristic score (deterministic, always)
  → model score if active artifact resolves (always scored even at α=0,
    so impressions carry training-ready vectors)
  → blend with α → sort desc → take k (default 20, max 100)
  → optional diversity re-order by attribute cap
  → explanations (factors/tags/text)
  → log one impression per item with full C3 serving metadata
```

## 5. Data layout

```
data/
  collections/            one JSON file per collection (JsonStore driver)
    re_properties.json    1000 docs, id = "<excelId>#<row>"
    re_clients.json        34 docs, id = "<name>#<row>"
  events/events.jsonl     append-only EventEnvelope stream (deduped on ingest)
  models/
    registry-state.json   { active: {domain: ref}, shadow: {...}, prev: {...} }
    <model_id>/<version>/ manifest.json (+ optional weights.bin)
tests/fixtures/
  legacy_snapshot.json    frozen legacy output: 1000 properties × 34 clients with
                          matches[{key,percent,breakdown,tags}] — golden parity baseline
```

## 6. Testing strategy

| Suite | Enforces |
|---|---|
| `architecture.test.ts` | core has zero domain vocabulary / brand names; import direction rules; every domain ships heuristic + exposure taxonomy; schema hash stable |
| `golden-parity.test.ts` | ported real-estate scoring ≡ legacy engine across the entire population (order, percent, breakdown, tags) |
| `compat.test.ts` | manifest validation; schema-mismatch reject; unknown-runtime reject; activate→prev→rollback chain |
| `engine.test.ts` | α blending, constraint exclusion, selector override, exposure logging with full metadata, dedup |

## 7. Milestones

- **M0 ✅** contracts + scaffold + legacy frozen
- **M1 ✅** generic engine core (pipeline, registry, events, js-linear)
- **M2 ✅** real-estate adapter + golden parity + HTTP API live-seeded smoke test
- **M3 ⬜** docs suite (this document set)
- **M4 ⬜** Python ML subsystem (needs Python install; uv approved)
- **M5 ⬜** shadow mode acceptance test (shadow bucket scores alongside active; compare offline)
