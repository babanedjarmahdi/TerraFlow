# The Three Contracts — Field-Level Specification

All three live as TypeScript types in `src/contracts.ts`. Any change bumps a version field and
requires conformance tests on both sides.

---

## C1 — `DomainAdapter`

The only way domain logic enters the engine. A domain is a plain object; the engine never
`instanceof`-checks or imports domain modules.

```ts
interface DomainAdapter {
  name: string;                       // unique, used in API + registry keys ("real-estate")
  sourceType: string; targetType: string;       // entity type tags
  sourceCollection: string; targetCollection: string;  // storage collection names

  featureSchema: FeatureSchema;       // versioned + hashed (see below)
  constraints: Constraint[];          // hard exclusions, request-parameterized
  heuristic(source, target, ctx): HeuristicResult;   // MANDATORY deterministic scorer

  retrievers?: Record<string, RetrieverFactory>;     // optional; default = all-scan
  normalizeSource?(attrs): Entity;                   // inline-source support
  prepareContext?(source, deps): Promise<helpers>;   // e.g. gazetteer precompile
  alpha?(informativeEvents: number): number;         // optional override of default curve

  eventTaxonomy: EventTypeDecl[];     // semantics-only declaration (see below)
  explain?(input): string | undefined;               // human explanation text
}

interface FeatureSchema {
  version: number;                    // bump on any semantic change
  hash: string;                       // stable hash of ordered names — compatibility key
  names: string[];                    // ordered; vectors are positional
  defs: { name; scope: "pair"|"source"|"target"|"context"; compute(ctx): number }[];
}

interface HeuristicResult {
  score: number;                      // 0..1, engine blends this with model score
  percent: number;                    // legacy-facing 0..100 display value
  breakdown: Record<string, number>;  // component scores for UI/explanation
  tags: string[];                     // legacy-facing Arabic tag strings
}
```

**Event taxonomy declaration** (domains declare *kinds*, never semantics):

```ts
type EventKind = "exposure" | "engagement" | "outcome" | "rejection";
interface EventTypeDecl {
  type: string;            // wire name, e.g. "impression", "contact_agent"
  kind: EventKind;
  reasons?: string[];      // required iff kind === "rejection"
}
```

Real-estate instance: impression→exposure; view_details/save/share→engagement;
contact_agent/visit_requested/offer_made/closed_deal→outcome;
reject→rejection with reasons `[too_expensive, wrong_location, wrong_type, too_small, too_large,
condition, unsuitable_other, already_seen, unavailable]`.

Only `engagement` + `outcome` events feed the α trust curve. Exactly one `exposure` type must exist.

---

## C2 — `tf.model.v1` ModelArtifact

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
  "feature_schema_hash": "33cb8c7…",   // MUST equal the domain's current schema hash
  "feature_names": ["re_loc_score", …], // MUST equal the domain's ordered names

  "runtime": { "kind": "js-linear" },   // js-linear|onnx|remote-http|python-service
  "params": {                            // js-linear payload
    "weights": [/* per feature_names */],
    "bias": 0,
    "calibration": { "a": 1, "b": 0 }    // p = sigmoid(a·z + b)
  },

  "created_at": "2026-08-24T…",
  "training": {                          // provenance (informational)
    "dataset_window": "…", "events_used": 0, "metrics": {}
  },
  "compatibility": {
    "min_feature_schema_version": 1,
    "max_feature_schema_version": 1
  }
}
```

**Rules**

1. Immutability: publishers write new versions; never edit an existing directory.
2. Activation-time gate (`validateManifest` + hash check in `resolveModel`):
   missing fields → reject; `feature_schema_hash` ≠ domain's → `incompatible_schema`;
   unknown `runtime.kind` → `unsupported_runtime`. Rejected artifacts can be on disk but can
   never be activated.
3. Missing/corrupt active artifact at serve time → warning + heuristic fallback (no exception).
4. `js-linear` prediction: `p = σ(a·(w·x + b) + b_cal)`; returns top factors sorted by |wᵢ·xᵢ|
   for explanations.

---

## C3 — `EventEnvelope`

Append-only JSONL at `data/events/events.jsonl`. Dedup by `event_id` (in-memory set rebuilt from
file on boot). Validation is structural only — semantics belong to Python.

```jsonc
{
  "event_id": "ulid",              // required, unique
  "occurred_at": "ISO-8601",       // required
  "ingested_at": "ISO-8601",       // set by sink if absent
  "schema_version": 1,             // required, currently always 1
  "domain": "real-estate",         // required
  "actor_id": "client#4",          // required for exposures (drives α)
  "source_id": "client#4",         // matched entity
  "target_id": "H1000D#4",         // engaged object (absent on actor-level events)
  "event_type": "impression",      // must exist in the domain taxonomy
  "context": { "placement": "web_feed", "list_id": "…" },
  "serving": {                     // REQUIRED on exposure events
    "model_ref": { "model_id": "...", "version": 1 } | null,  // null ⇒ heuristic-served era
    "position": 0,                 // rank in list
    "list_id": "…",                // groups one served response
    "propensity": 1.0,             // logging propensity (inverse-propensity weighting later)
    "alpha": 0.0,                  // trust weight used for this serving
    "feature_schema_hash": "33cb8c7…",
    "feature_values": [/* positional, matches feature_names order */]
  }
}
```

**Dataset guarantees for training** (consumed by Python):

- Every exposure row carries its exact feature vector — no recompute, ever.
- `schema_hash` segments training eras; models train per-era and export the same hash.
- Join pattern: `impressions.list_id` ←→ engagement/outcome events' `context.list_id` +
  `target_id`, within the attribution window chosen by the trainer.
- Rejections carry `reason` inside `context.reason` and act as explicit negatives.
