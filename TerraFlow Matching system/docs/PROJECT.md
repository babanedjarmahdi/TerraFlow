# TerraFlow Matching Engine — Complete Project Documentation

**Version:** 0.5.0 · **Date:** 2026-08-24 · **Status:** M0–M4 complete, M5 (shadow acceptance) pending

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [System Architecture](#2-system-architecture)
3. [The Three Contracts (C1/C2/C3)](#3-the-three-contracts)
4. [Engine Core (TypeScript)](#4-engine-core)
5. [Domain Adapter: Real Estate](#5-domain-adapter-real-estate)
6. [HTTP API](#6-http-api)
7. [Data Layout](#7-data-layout)
8. [Python ML Subsystem](#8-python-ml-subsystem)
9. [UI — "Match Lab"](#9-ui--match-lab)
10. [Configuration](#10-configuration)
11. [Testing Strategy](#11-testing-strategy)
12. [Git History](#12-git-history)
13. [Environment](#13-environment)
14. [Known Issues & Bugs Fixed](#14-known-issues--bugs-fixed)
15. [Design Decisions (ADRs)](#15-design-decisions)
16. [Current Live State](#16-current-live-state)
17. [Future Work](#17-future-work)

---

## 1. Project Overview

A **general-purpose Matching, Ranking & Learning Engine**. TypeScript serving runtime + independent Python ML subsystem, joined by three versioned contracts. Real estate is only the first domain adapter — the engine core knows nothing about properties or clients.

**What it does:**

| Stage | Behavior |
|---|---|
| Cold start | Deterministic per-domain heuristic scores every candidate; α = 0 |
| Events accumulate | Every served list logs `impression` events with full serving metadata (position, model_ref, α, feature_schema_hash, feature_values) — C3 contract |
| Trust grows | Per-actor informative event count → α trust curve (8 events → ramp starts, 16 → α = 1) |
| Model serves | Active artifact (`tf.model.v1`) scored in-process (`js-linear`); final = α·model + (1−α)·heuristic |
| Model fails | Missing/broken/incompatible artifact → heuristic serves instantly with `fallback:"heuristic"` |
| Learning loop | Python trains offline on logged events → publishes immutable artifact → Node activates pointer → zero engine changes |

**Language:** TypeScript (Node v24.18.0) for serving, Python 3.12 (uv-managed) for ML. No build step. No framework. Plain ES modules.

**Key design principles:**
- Domain-agnostic core (grep-enforced: no property/client/budget vocabulary in `src/core/`)
- Heuristic-first with α trust curve for safe cold-start
- Features computed once at serve time, logged immutably — no train/serve skew
- Publish can never break serving (registry split: Python publishes, only Node activates)
- Any model problem downgrades to heuristic, never to an error page
- Cross-language conformance verified by golden-vector tests at 1e-9 tolerance

---

## 2. System Architecture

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

### Ownership Laws (non-negotiable)

1. **Labels & learning policy** — owned by Python: attribution windows, negative sampling, label definitions. Domains declare an event *taxonomy* (types + kinds + rejection reasons); they never interpret event semantics.
2. **Features** — computed by TS only. Serve-time logging writes the exact vector used for each impression. Training reads logged vectors immutably; there is no history recompute.
3. **Registry split** — Python publishes immutable artifacts to `data/models/<model_id>/<version>/manifest.json`. Only the Node runtime writes activation state (`data/models/registry-state.json`) with three buckets: `active`, `shadow`, `prev`.
4. **No Python in the request path.** V1 inference is `js-linear` (logistic regression weights evaluated in-process). ONNX/remote runtimes are contract-legal but not built.
5. **Mandatory heuristic** — every domain ships a deterministic scorer. It cold-starts the system, provides α=0 behavior, and is the permanent degradation path.
6. **α trust curve** — `final = α·model + (1−α)·heuristic`. α ramps 0→1 over an actor's informative event count: 0 events → α=0; ≥8 events → ramp; ≥16 → α=1.
7. **Reject ≠ mispredict** — compatibility (feature schema hash + version range) checked at *activation* time. Incompatible artifacts can never load.

---

## 3. The Three Contracts

All three live as TypeScript types in `src/contracts.ts`.

### C1 — DomainAdapter

The only way domain logic enters the engine:

```typescript
interface DomainAdapter {
  name: string;                          // "real-estate"
  sourceType: string;                    // entity type tag
  targetType: string;
  sourceCollection: string;              // storage collection name
  targetCollection: string;
  featureSchema: FeatureSchema;          // versioned + hashed
  constraints: ConstraintDef[];          // hard exclusions
  heuristic(source, target, ctx): HeuristicResult;  // MANDATORY
  explain?(args): string[];
  eventTaxonomy: EventTypeDecl[];
  retrievers?: Record<string, RetrieverFactory>;
  alpha?(informativeEvents: number): number;
  prepareContext?(source, deps): Promise<Record<string, unknown>>;
  normalizeSource?(raw): Entity;
  normalizeTarget?(raw): Entity;
  importers?: Record<string, ...>;
}
```

**FeatureSchema:**
```typescript
interface FeatureSchema {
  version: number;
  hash: string;              // stable hash of ordered names — compatibility key
  names: string[];           // ordered; vectors are positional
  defs: { name; scope: "pair"|"source"|"target"|"context"; compute(ctx): number }[];
}
```

**HeuristicResult:**
```typescript
interface HeuristicResult {
  score: number;             // 0..1
  percent: number;           // legacy-facing 0..100 display
  breakdown: Record<string, number>;  // component scores
  tags: string[];            // legacy-facing Arabic tag strings
}
```

**Event taxonomy declaration** (domains declare *kinds*, never semantics):
```typescript
type EventKind = "exposure" | "engagement" | "outcome" | "rejection";
interface EventTypeDecl {
  type: string;      // e.g. "impression", "view_details", "contact_agent"
  kind: EventKind;
  reasons?: string[];
}
```

Real-estate taxonomy: impression→exposure; view_details/save/share→engagement; contact_agent/visit_requested/offer_made/closed_deal→outcome; reject→rejection with 9 reasons.

### C2 — tf.model.v1 ModelArtifact

Immutable once written. One directory per version:

```
data/models/<model_id>/<version>/manifest.json
```

```jsonc
{
  "artifact_format": "tf.model.v1",
  "model_id": "re-lr-v1",
  "version": 1,
  "algorithm": "logistic_regression",
  "domain": "real-estate",
  "feature_schema_version": 1,
  "feature_schema_hash": "33cb8c7…",
  "feature_names": ["re_loc_score", …],  // 14 features
  "runtime": { "kind": "js-linear" },
  "params": {
    "weights": [/* 14 floats */],
    "bias": 0,
    "calibration": { "a": 1, "b": 0 }    // p = sigmoid(a·z + b)
  },
  "compatibility": {
    "min_feature_schema_version": 1,
    "max_feature_schema_version": 1
  }
}
```

**Rules:**
- Publishers write new versions; never edit an existing directory.
- Activation-time gate: missing fields → reject; `feature_schema_hash` ≠ domain's → `incompatible_schema`; unknown `runtime.kind` → `unsupported_runtime`.
- Missing/corrupt active artifact at serve time → warning + heuristic fallback.
- `js-linear` prediction: `p = sigmoid(a·(w·x + b) + b_cal)`; factors sorted by |wᵢ·xᵢ| for explanations.

### C3 — EventEnvelope

Append-only JSONL at `data/events/events.jsonl`. Dedup by `event_id`:

```jsonc
{
  "event_id": "ulid",
  "occurred_at": "ISO-8601",
  "schema_version": 1,
  "domain": "real-estate",
  "actor_id": "client#4",
  "target_id": "H1000D#4",
  "event_type": "impression",
  "context": { "list_id": "…" },
  "serving": {                    // REQUIRED on exposure events
    "model_ref": { "model_id": "re-lr-v1", "version": 1 } | null,
    "position": 0,
    "list_id": "…",
    "propensity": 1.0,
    "alpha": 0.0,
    "feature_schema_hash": "33cb8c7…",
    "feature_values": [/* 14 floats, positional */]
  }
}
```

**Dataset guarantees:** Every exposure row carries its exact feature vector — no recompute. `schema_hash` segments training eras.

### Full TypeScript Contract Types

The complete `src/contracts.ts` defines: Entity, FeatureScope, FeatureContext, FeatureDef, FeatureSchema, FeatureVector, ConstraintContext, ConstraintDef, RetrieveContext, Retriever, RetrieverFactory, Factor, Prediction, ModelRef, ModelArtifact, Model, EventKind, ServingMeta, EventEnvelope, EventTypeDecl, LabelPolicy, LabeledPair, DatasetArtifact, Explanation, MatchRequest, MatchItem, MatchResult, HeuristicResult, ExplanationRendererArgs, ExplanationRenderer, DomainAdapter, Collection, Store, EventSinkLike, EngineDeps.

---

## 4. Engine Core

All in `src/core/` — grep-enforced domain-agnostic.

### File Map

| File | Purpose |
|---|---|
| `src/core/pipeline.ts` | Match orchestration: resolve→retrieve→constraints→featurize→score→blend→rank→diversity→explain→log |
| `src/core/modelRegistry.ts` | Immutable artifacts + active/shadow/prev activation pointers |
| `src/core/scoring.ts` | α trust curve + blend formula |
| `src/core/events.ts` | Append-only JSONL sink, dedup by event_id, per-actor counters |
| `src/core/modelAdapters/jsLinear.ts` | V1 in-process inference (logistic regression) |
| `src/config.ts` | Env-driven config (TF_PORT, TF_EXCEL, etc.) |
| `src/contracts.ts` | ALL contract types |
| `src/util.ts` | Shared utilities |
| `src/storage/jsonStore.ts` | Local-first JSON store (debounced atomic writes) |
| `src/services/` | Service layer |

### Request Pipeline (pipeline.ts)

```
resolve source (by id from store, or inline attributes via normalizeSource)
  → prepareContext helpers (e.g. gazetteer precompile)
  → retrieve candidates (domain retriever or all-scan, cap candidateLimit=500)
  → apply requested constraints (domain-declared predicates; violations counted)
  → featurize every survivor (schema v1: 14 features for real-estate)
  → heuristic score (deterministic, always)
  → model score if active artifact resolves (always scored even at α=0)
  → blend with α → sort desc → take k (default 20, max 100)
  → optional diversity re-order by attribute cap
  → explanations (factors/tags/text)
  → log one impression per item with full C3 serving metadata
```

### Model Registry

- Three buckets per domain: `active`, `shadow`, `prev`
- `registry-state.json` is written last (atomic-safe)
- `resolveModel`: validates manifest + hash at activation; at serve time handles missing/corrupt by returning heuristic fallback

### Scoring / α Trust Curve

```
α(informativeEvents) =
  0                          if count < minEvents (8)
  (count - minEvents) / (fullEvents - minEvents)   if 8 ≤ count < 16
  1                          if count ≥ fullEvents (16)
```

`informativeEvents` = engagement + outcome event count for the actor.

Final score = `α × model_score + (1 - α) × heuristic_score`

### Events Sink

- JSONL append-only, dedup by event_id (in-memory set rebuilt on boot)
- `countByActor(actorId, types[])` for α computation
- Corrupt lines skipped with warning on boot; never rewritten

---

## 5. Domain Adapter: Real Estate

First domain. All in `src/domains/real-estate/`.

### Files

| File | Purpose |
|---|---|
| `domain.ts` | DomainAdapter implementation — the adapter object |
| `heuristic.ts` | Legacy ported heuristic: type 20/loc 35/area 30/price 15 weights |
| `features.ts` | 14-feature schema v1 (hash `33cb8c7…`) |
| `gazetteer.ts` | Location gazetteer for fuzzy matching |
| `explainAr.ts` | Arabic explanation text renderer |
| `importer.ts` | Excel importer (filler-row skip, `${id}#${row}` keys) |
| `text.ts` | Arabic text utilities |

### Heuristic Weights

| Component | Weight |
|---|---|
| Type match | 20% |
| Location match | 35% |
| Area match | 30% |
| Price match | 15% |

### Feature Schema (v1, hash `33cb8c7`)

14 features, all computed at serve time:
- `re_type_match`, `re_loc_score`, `re_area_score`, `re_price_score`
- `re_area_ratio`, `re_price_ratio`, `re_bedrooms`, `re_has_pool`
- `re_has_garage`, `re_furnished`, `re_floor_level`, `re_building_age`
- `re_distance_center`, `re_views_score`

### Event Taxonomy

| Event Type | Kind | Purpose |
|---|---|---|
| `impression` | exposure | Logged per served item |
| `view_details` | engagement | User opens item details |
| `save` | engagement | User saves/bookmarks |
| `share` | engagement | User shares |
| `contact_agent` | outcome | User contacts agent |
| `visit_requested` | outcome | User requests property visit |
| `offer_made` | outcome | User makes offer |
| `closed_deal` | outcome | Deal closed |
| `reject` | rejection | User rejects (reasons: too_expensive, wrong_location, wrong_type, too_small, too_large, condition, unsuitable_other, already_seen, unavailable) |

### Constraints

Domain-declared, request-parameterized:
- `exclude_places`: exclude by location
- `exclude_types`: exclude by property type
- `min_price` / `max_price`: price bounds
- `min_area` / `max_area`: area bounds
- `bedrooms_min` / `bedrooms_max`: bedroom count bounds

### Data

- **1000 properties** (`data/collections/re_properties.json`), id format `<excelId>#<row>`
- **34 clients** (`data/collections/re_clients.json`), id format `<name>#<row>`
- Excel import: ~1034 total rows, filler rows skipped

---

## 6. HTTP API

Base: `http://127.0.0.1:8791`. CORS enabled. Max body 2MB. If `TF_API_KEY` set, requires `x-api-key` header.

### Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness + inventory (always open) |
| POST | `/api/match` | Rank candidates for a source entity |
| POST | `/api/events` | Ingest client-side events (batch, cap 1000) |
| GET | `/api/stats` | Inventory + registry snapshot per domain |
| GET | `/api/domains` | List registered domain names |
| GET | `/api/domains/:name` | Full capability descriptor |
| GET | `/api/store/:collection` | List entities (domain-declared collections only) |
| GET | `/api/store/:collection/:id` | Get single entity |
| GET | `/api/admin/models` | On-disk versions + state buckets |
| POST | `/api/admin/models/activate` | Activate artifact (validates schema hash) |
| POST | `/api/admin/models/deactivate` | Clear bucket |
| POST | `/api/admin/models/rollback` | active ← prev |

### POST /api/match — Request

```jsonc
{
  "domain": "real-estate",
  "actor_id": "بن عبد الله عمر#4",
  "source": { "id": "بن عبد الله عمر#4" },   // or { "attributes": {...} }
  "k": 20,
  "min_score": 0,
  "placement": "web_feed",
  "constraints": { "exclude_places": ["المدية"] },
  "strategy": {
    "model": "active",
    "retrieval": "default",
    "diversity": { "attribute": "wilaya", "min_distinct": 3 },
    "explain": true
  },
  "options": { "log_prediction": true }
}
```

### POST /api/match — Response

```jsonc
{
  "list_id": "47344f59…",
  "domain": "real-estate",
  "alpha": 0,
  "fallback": "heuristic",
  "model": { "model_id": "re-lr-v1", "version": 1 },
  "items": [
    {
      "target_id": "H1000D#4",
      "score": 0.8021,
      "percent": 80,
      "breakdown": { "type": 1, "loc": 0.55, "area": 1, "price": 0.7 },
      "tags": ["✓ النوع مطابق", "~ الموقع قريب من المطلوب"],
      "explanation": {
        "score": 0.8021,
        "factors": [
          { "feature": "re_loc_score", "value": 0.55, "weight": 3.1, "contribution": 1.7 }
        ],
        "text": ["+ المساحة: 100%", "~ الموقع: قريب من المطلوب"]
      }
    }
  ],
  "considered": 500,
  "excluded_by_constraints": 12,
  "timing_ms": 42
}
```

**Important notes on response:**
- `explanation.text` is an **array of lines** (not a string)
- Tags use Arabic with leading `+`/`~`/`-` markers OR trailing `✓`/`✕` markers — both formats handled by UI
- `fallback: "model"` when α ≥ 0.5; `"heuristic"` otherwise
- `alpha` value reflects the trust weight used for this specific serving

### POST /api/events — Request

```jsonc
{ "events": [
  { "event_id": "01J…", "occurred_at": "2026-08-24T17:20:00Z", "schema_version": 1,
    "domain": "real-estate", "actor_id": "client#4", "target_id": "H1000D#4",
    "event_type": "view_details",
    "context": { "list_id": "47344f59…" } }
]}
```

Response: `{ "accepted": 1, "rejected": [{ "index": 0, "reason": "duplicate_event_id" }] }`

### Store Endpoints

Restricted to domain-declared collections only. For real-estate: `re_properties` (targets) and `re_clients` (sources). Supports `?limit=&offset=&q=` query params.

### Admin Endpoints

| Endpoint | Body | Effect |
|---|---|---|
| `POST /activate` | `{ domain, model_id, version, shadow? }` | Validates + activates (or shadows) |
| `POST /deactivate` | `{ domain, shadow? }` | Clears bucket |
| `POST /rollback` | `{ domain }` | active ← prev (409 if prev empty) |

---

## 7. Data Layout

```
data/
  collections/
    re_properties.json          1000 docs, id = "<excelId>#<row>"
    re_clients.json              34 docs, id = "<name>#<row>"
  events/
    events.jsonl                 append-only EventEnvelope stream (deduped on ingest)
  models/
    registry-state.json          { active: {domain: ref}, shadow: {...}, prev: {...} }
    re-lr-v1/
      1/
        manifest.json            tf.model.v1 artifact
tests/fixtures/
  legacy_snapshot.json           frozen legacy output: 1000 properties × 34 clients with
                                 matches[{key,percent,breakdown,tags}] — golden parity baseline
```

### Registry State (live)

```json
{
  "active": { "real-estate": { "model_id": "re-lr-v1", "version": 1 } },
  "shadow": {},
  "prev": { "real-estate": null }
}
```

### Trained Artifact

`re-lr-v1@1`: 805 rows, 20.4% positive rate, val AUC 0.55 on synthetic traffic, feature schema hash `33cb8c7`, 14 features, js-linear runtime, calibration `a=1, b=0`.

---

## 8. Python ML Subsystem

All in `ml/`. uv-managed Python 3.12. Deps: pydantic, numpy, scikit-learn.

### Layout

```
ml/
  pyproject.toml              uv-managed; deps: pydantic, numpy, scikit-learn
  src/tfml/
    __init__.py
    schemas.py                pydantic mirrors of C2/C3 (artifact + envelope)
    dataset.py                events.jsonl → labeled impression table
    train.py                  per-schema-era logistic regression trainer
    export.py                 writes tf.model.v1 manifest.json (+ params)
    conform.py                conformance check vs golden vectors
    publish.py                copies artifact into data/models/<id>/<ver>/ atomically
    cli.py                    CLI entry points for all commands
```

### Commands

```bash
cd ml/
uv sync                                            # one-time env setup
uv run tfml-dataset                                # era/label summary of events.jsonl
uv run tfml-train --min-rows 500                   # train largest era → ml/publish/<id>/<ver>
uv run tfml-conform golden/js_linear_cases.json    # cross-language identity checks
uv run tfml-publish --model-id re-lr-v1 --version N
```

### Dataset Build (`dataset.py`)

Input: `data/events/events.jsonl`. Output: labeled impression table.

Rules:
- **Era split first**: group by `serving.feature_schema_hash`. Never mix eras.
- **Positives** = exposures whose `(list_id, target_id)` received engagement/outcome within attribution window (default 7 days).
- **Negatives** = exposures with no positive event + explicit rejections at weight > 1.
- **Weighting**: inverse propensity (V1 always 1.0).
- Position bias: kept as column, V1 trains without it.

### Train (`train.py`)

- Model: L2-regularized logistic regression (sklearn), class weights from label balance
- Split: temporal (train on older 80% by `occurred_at`, validate on newest 20%). No random splits.
- Metrics: AUC, PR-AUC, calibration error, positive rate, row counts
- Minimum data gate: refuse below `min_events` (default 500)

### Export (`export.py`)

Emits: `data/models/publish/<model_id>/<version>/manifest.json` with `runtime.kind = "js-linear"`, weights aligned to `feature_names`, `feature_schema_hash` = era's hash.

### Conformance (`conform.py`)

Cross-language score identity check:
1. Take N frozen `(feature_values, expected_score)` pairs from TS `jsLinearAdapter.predict`
2. Run Python forward pass on identical inputs
3. Assert max abs diff < 1e-6

**Current state:** 137/137 conformance checks passing at 1e-9 tolerance.

### Hard Rules

| Rule | Why |
|---|---|
| Never recompute features from history | logged vectors are the only truth |
| Never edit a published version | immutability = safe rollback |
| Never mix schema hashes in training | positional vectors meaningless across eras |
| Refuse to train below data gate | protects cold domains from overfit garbage |
| Conformance or no publish | cross-language drift would be invisible |

---

## 9. UI — "Match Lab"

Standalone domain-agnostic client in `ui/`. Zero framework, zero build step, zero imports from engine code. Own static server (`ui/serve.mjs`), own tests (`ui/test/`).

### Run

```powershell
cd ui
npm start          # http://127.0.0.1:5580  (UI_PORT / UI_HOST to override)
npm test           # 16 pure-logic unit tests
```

### Current Architecture (v0.5.0 — TerraFlow Design Language)

```
ui/
  serve.mjs                    zero-dep static server (any static host works)
  index.html                   shell: brand header, sidebar, main, modal, toast root
  styles/app.css               design system (light + dark, CSS vars, no framework)
  src/
    main.js                    bootstrap + theme switcher + domain switcher + gear popover
    api/client.js              THE ONLY module that knows HTTP exists
    core/
      entity.js                pure helpers: pickTitle, attrSummary, attrAll, tagParts, prettifyLabel, scoreBand, tierOf, engagementType
      format.js                CSV/JSON export builders, toJson
      request.js               emptyForm() + validate() for MatchRequest serialization
      store.js                 localStorage wrapper (theme, domain, baseUrl, apiKey, actorId, form drafts)
    ui/
      dom.js                   safe DOM builder h(tag, attrs, ...children) — textContent-only, no injection
      components.js            toast, scoreRing, tagChips, breakdownBars, factorBars, fieldTiles, attrTable, openModal, jsonSection, copyText, tierOf
    views/
      workspace.js             single-page workflow view (renderWorkspace)
  test/
    entity.test.mjs            tagParts, prettifyLabel, scoreBand, tierOf, engagementType
    format.test.mjs            CSV/JSON export
    request.test.mjs           emptyForm, validate
```

### Design Language (TerraFlow AMS DNA)

- **Header**: blue→cyan gradient banner with live stat pills (sources, targets, matches, personalization %)
- **Typography**: Cairo font family (Arabic-friendly)
- **Themes**: light (default) + dark toggle via `data-theme` attribute
- **Color system**: CSS variables for both themes
  - Light: `--bg:#f2f5fa, --card:#ffffff, --primary:#2563eb, --primary2:#0891b2`
  - Dark: `--bg:#0b1220, --card:#131c2e, --primary:#3b82f6, --primary2:#22d3ee`
- **Tier colors**: excellent(#16a34a/#4ade80), good(#0891b2/#67e8f9), medium(#d97706/#fbbf24), low(#dc2626/#f87171)
- **Layout**: 330px sidebar + main content, responsive (collapses at 960px)
- **Cards**: rounded corners, shadow, hover lift with color shift
- **Score rings**: conic gradient, 64px diameter
- **Tag chips**: ok/warn/bad color states, Arabic text with `dir=auto`
- **Mini-bars**: breakdown component scores with tier-colored fills
- **Modal**: backdrop blur, animated slide-up, scrollable
- **Print stylesheet**: hides sidebar/header/toolbar

### Descriptor-Driven Workflow

The UI is **entirely descriptor-driven** — no real-estate knowledge in UI code:

1. **Connect** → engine URL + optional API key (persisted in localStorage)
2. **Domain discovery** → `GET /api/domains` fills domain selector
3. **Descriptor fetch** → `GET /api/domains/:name` provides all labels, collections, taxonomy
4. **Sidebar** → step 1, pick a source entry from `source_collection`
5. **Profile panel** → displays selected source attributes
6. **Toolbar** → step 2, configure: result count (k), minimum match %, Smart vs Classic ranking
7. **Results grid** → step 3, live-updating match cards with score rings, tag chips, component mini-bars
8. **Detail modal** → click "Why this match?" → full explanation text, model factor bars, breakdown, raw JSON
9. **Engagement tracking** → opening details fires real `view_details` events via `POST /api/events`
10. **CSV export** → downloads results
11. **Learning pill** → header shows personalization level from live α trust curve

### Result Card Structure

Each card contains:
- **Score ring** (conic gradient, percentage in center)
- **Rank chip** (position number)
- **Tier label** (Excellent/Strong/Possible/Weak)
- **Target ID** (clickable → detail modal)
- **Attribute grid** (4 fields, hydrated async from store)
- **Tag chips** (signal indicators with ✓/✕ markers)
- **Component mini-bars** (breakdown: type/loc/area/price with tier-colored fills)
- **Footer** (rank number + "Why this match?" button)

### Detail Modal Sections

1. Score ring + tier label + engine score
2. Signal chips (tags)
3. Explanation text (Arabic, multi-line array joined with newlines)
4. Match components (breakdown bars)
5. Model factors (signed contributions, bar visualization)
6. Details (attribute key-value table)
7. Raw JSON (collapsible)

### Response Contract for UI

The UI handles these exact shapes from the engine:
- Tags: leading `+`/`~`/`-` OR trailing `✓`/`✕` markers (Arabic engine output)
- `explanation.text`: array of strings (joined with `\n` for display)
- `breakdown`: object with numeric values (0..1 range, displayed as percentages)
- `explanation.factors`: array of `{ feature, value, weight, contribution }` with signed contributions

### UI Architecture Rules

1. **Swap point**: replace `src/api/client.js` with ecosystem SDK — everything else unchanged
2. **No build step** — plain ES modules; deployable as static files behind any host
3. **Pure logic testable without DOM** — `core/*` tested independently
4. **Domain-agnostic** — zero domain vocabulary in `src/` (grep-audited)
5. **Safe DOM** — `h()` builder uses `textContent` for string children (no injection surface)

---

## 10. Configuration

### Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `TF_PORT` | `8791` | HTTP port |
| `TF_HOST` | `127.0.0.1` | Bind host |
| `TF_EXCEL` | desktop workbook path | Seed source for real-estate domain |
| `TF_DATA_DIR` | `<repo>/data` | Collections root |
| `TF_API_KEY` | none | If set, required as `x-api-key` on all `/api` except health |
| `TF_AUTOSEED` | `true` | Seed from Excel when collections are empty |
| `TF_LOG` | `info` | Log level |

### UI Environment

| Variable | Default | Purpose |
|---|---|---|
| `UI_PORT` | `5580` | UI static server port |
| `UI_HOST` | `127.0.0.1` | UI bind host |

### localStorage Keys (UI)

| Key | Purpose |
|---|---|
| `theme` | "light" or "dark" |
| `baseUrl` | Engine URL (default: http://127.0.0.1:8791) |
| `apiKey` | Optional API key |
| `domain` | Last selected domain |
| `actorId` | Generated visitor-XXXXXXXX |
| `lab.<domain>` | Per-domain form draft (k, minScorePct, rankMode, sourceId) |
| `sources.<domain>` | Cached source list (up to 200 items) |

---

## 11. Testing Strategy

### Engine Tests (root `node --test`, 35 tests)

| Suite | Enforces |
|---|---|
| `architecture.test.ts` | core has zero domain vocabulary/brand names; import direction rules; every domain ships heuristic + exposure taxonomy; schema hash stable |
| `golden-parity.test.ts` | ported real-estate scoring ≡ legacy engine across entire population (order, percent, breakdown, tags) |
| `compat.test.ts` | manifest validation; schema-mismatch reject; unknown-runtime reject; activate→prev→rollback chain |
| `engine.test.ts` | α blending, constraint exclusion, selector override, exposure logging with full metadata, dedup |

### UI Tests (`ui/test/`, 16 tests)

| Suite | Coverage |
|---|---|
| `entity.test.mjs` | tagParts (leading + trailing markers), prettifyLabel, scoreBand, tierOf, engagementType |
| `format.test.mjs` | CSV export, JSON export, escape functions |
| `request.test.mjs` | emptyForm defaults, validate (missing source, invalid k, min_score bounds, constraint serialization) |

### Headless Browser Verification

Verified against live engine (port 8791) using headless Edge:
- 34 sidebar items (clients/sources)
- Profile panel with attribute tiles
- 10 result cards with score rings
- 11 tag chips (signal indicators)
- 10 mini-bars (breakdown components)
- 10 "Why this match?" buttons
- Zero console errors

---

## 12. Git History

Repo root: `C:/Users/USER/Desktop/CRM_PRO`

### Key Commits (TerraFlow Matching system)

| Hash | Date | Description |
|---|---|---|
| `ec5d67c` | 2026-08-24 | feat: TerraFlow Matching Engine — contracts, TS serving core, real-estate domain, Python ML loop, docs, standalone UI console |
| `4c9035f` | 2026-08-24 | fix(ui): missing h import in main.js killed boot (black screen); paren imbalance in compare table; first-run auto-connect |
| `e289ae8` | 2026-08-24 | feat(ui): single-page workflow — pick/look-for/matches on one screen, auto-runs on load, visible error states |
| `a557eff` | 2026-08-24 | feat(ui): rebuild Match Lab as end-user product — pick/what-for/results/why flow over real engine output; add read-only store API |
| `ac09ef9` | 2026-08-24 | feat(ui): TerraFlow design language — gradient header, light/dark themes, sidebar workflow, descriptor-driven multi-domain UI |

### Earlier CRM Commits (parent repo, not touched)

The parent CRM project has extensive history (Telegram bridge, watchers, CSV workflows, plugin system, etc.) — none of which has been modified during the Matching Engine work.

---

## 13. Environment

| Component | Version |
|---|---|
| Node.js | v24.18.0 |
| Python | 3.12.14 (uv-managed) |
| uv | 0.12.5 |
| npm | (bundled with Node) |
| OS | Windows (win32) |
| Shell | PowerShell 5.1 |
| Edge | Available for headless testing |

### Platform Notes

- Use `npm.cmd` (not `npm`) in PowerShell scripts
- PowerShell mangles Arabic text — use `node -e` for exact string comparisons
- Servers launched via `Start-Process ... -PassThru` for background operation
- `fileURLToPath` + `%20` decoding needed for Windows-safe root resolution in tests

### Live Servers

| Service | Port | Status |
|---|---|---|
| Engine | `:8791` | Running |
| UI | `:5580` | Running |
| Idle shutdown watcher | PID 1804 | Active (5 min idle → `shutdown /s /t 60`, abort via `shutdown /a`) |

---

## 14. Known Issues & Bugs Fixed

### Fixed

| Issue | Cause | Fix | Commit |
|---|---|---|---|
| Black screen on boot | Missing `h` import in main.js | Added `import { h } from "./ui/dom.js"` | `4c9035f` |
| Paren imbalance in compare table | Unmatched parentheses in template | Fixed closing parens | `4c9035f` |
| First-run domain never loads | `domainSel` change listener only fires on user change; first run has no saved domain → `loadDomain(null)` → `!app.domains.includes(null)` → silent no-op | `loadDomain` falls back to first domain when saved value is missing/stale | `e289ae8` / `ac09ef9` |
| `explanation.text` as string vs array | Engine returns text as array of lines; UI tried to use as string | Added `Array.isArray(raw) ? raw.join("\n") : raw ? String(raw) : ""` | `ac09ef9` |
| Trailing ✓ marker not recognized | Arabic engine output uses trailing `✓`/`✕` in addition to leading `+`/`~`/`-` | Updated `tagParts()` in entity.js to handle both formats | `ac09ef9` |

### Known Limitations

- Arabic text renders as mojibake in PowerShell console (files on disk are UTF-8 — correct)
- Collections flush ~250ms after writes; kill -9 can lose fraction of a second
- Dedup state is in-memory per process; restarting resets dedup
- No light/dark theme detection from OS (manual toggle only)
- UI reads `explanation.text` as array but some older events may have string format

---

## 15. Design Decisions

### ADR-0001: Three-contract boundary

Three versioned contracts (C1 DomainAdapter, C2 tf.model.v1, C3 EventEnvelope) cross the language boundary. Anything else lives entirely on one side.

### ADR-0002: Heuristic-first with α trust curve

Cold start uses mandatory deterministic heuristic. α ramps 0→1 over actor's informative events (8→16). Both scorers always run so training data accumulates from day one.

### ADR-0003: Features computed once, logged immutably

Feature vectors computed at serve time, written into exposure events keyed by schema hash. Training reads logged vectors verbatim. Feature changes start new eras.

### ADR-0004: js-linear is the first runtime

V1 inference is logistic regression evaluated in-process in TypeScript. Python's role is training/export only. ONNX etc. require new ADRs.

---

## 16. Current Live State

### Engine Health

```json
{
  "ok": true,
  "domains": ["real-estate"],
  "collections": { "real-estate.sources": 34, "real-estate.targets": 1000 },
  "events_total": 1091
}
```

### Model Registry

- **Active**: `re-lr-v1@1` for real-estate (feature schema hash `33cb8c7`, 14 features)
- **Shadow**: none
- **Previous**: null

### α Trust Curve (verified live)

| Informative Events | α Value | Behavior |
|---|---|---|
| 0 | 0.000 | Pure heuristic |
| 4 | 0.000 | Below minEvents (8) |
| 8 | 0.000 | Ramp starts |
| 12 | 0.500 | Half trust |
| 15 | 0.875 | Near full trust |
| 16+ | 1.000 | Full model trust |

### Test Status

- Root `node --test`: 35/35 passing
- UI `npm.cmd test`: 16/16 passing
- Conformance: 137/137 passing at 1e-9 tolerance

---

## 17. Future Work

### M5 — Shadow Mode Acceptance

- Shadow bucket scores alongside active model
- Compare offline before promotion
- A/B comparison tooling

### UI Redesign (In Progress)

Currently working on a **premium dark glassmorphic redesign** inspired by the CRM app at `C:\Users\USER\Desktop\CRM_PRO\New folder (2)\apps\web\`. Design DNA:

- **Dark-first** (`#0a0b0f` bg), glassmorphic surfaces (`rgba(255,255,255,0.028–0.09)`)
- **Cyan `#22d3ee` + Blue `#3b82f6` accent gradient**
- **Inter font** + JetBrains Mono
- **Backdrop blur** on modals, glass card effects
- **Glow shadows** (`box-shadow: 0 0 20px rgba(34,211,238,.15)`)
- **App-shell layout**: sidebar (248px) + topbar + main + status bar
- **Hero sections** with radial gradient ambient lighting
- **Card hover lift** with glow effect
- **Badge system** (ok/warn/err/info) replacing current tag chips
- **StatusBar** at bottom (engine connection, event count, latency)
- **Radial gradient** ambient body lighting (CRM signature effect)

Key CRM files studied:
- `apps/web/src/styles.css` — complete dark-first design system (680 lines)
- `apps/web/src/components/Layout.jsx` — Sidebar, TopBar, StatusBar patterns
- `apps/web/src/pages/Dashboard.jsx` — Hero section, stat tiles, card grid
- `apps/web/src/components/ui.jsx` — Button, Card, Stat, Badge, Progress, Empty, Toggle, Segmented, Tabs, Dot, Spinner, Toast

Files to rewrite for redesign:
- `ui/styles/app.css` — complete rewrite (CRM dark-first DNA)
- `ui/index.html` — restructure for app-shell (sidebar + topbar + statusbar)
- `ui/src/main.js` — default dark theme, statusbar population
- `ui/src/views/workspace.js` — updated class names for new design system
- `ui/src/ui/components.js` — updated component class names

### Other Future Work

- Additional domain adapters (beyond real-estate)
- ONNX/remote runtime support (requires new ADR)
- Platform SDK integration (replace `ui/src/api/client.js`)
- Position debiasing in training
- Inverse propensity weighting (V1 always 1.0)
- Shadow mode acceptance tests
- Production deployment guide
