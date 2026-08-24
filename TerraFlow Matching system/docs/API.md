# HTTP API Reference

Base: `http://127.0.0.1:8791` (env `TF_PORT`/`TF_HOST`). All `/api` routes accept and return JSON.
If `TF_API_KEY` is set, send `x-api-key: <key>` on every call except `/api/health`. CORS is enabled
for all origins. Max request body: 2 MB. Errors use `{ "error": { "code", "message", "details?" } }`.

---

## GET /api/health

Liveness + inventory. Always open (no API key).

```jsonc
{
  "ok": true, "uptime_s": 74, "node": "v24.18.0",
  "domains": ["real-estate"],
  "collections": { "real-estate.sources": 34, "real-estate.targets": 1000 },
  "events_total": 5
}
```

## POST /api/match

Rank candidates for a source entity.

```jsonc
// request
{
  "domain": "real-estate",              // required
  "actor_id": "بن عبد الله عمر#4",       // optional; enables α + exposure logging
  "source": {                            // either { id } (fetched from store)
    "id": "بن عبد الله عمر#4"            // or { attributes: {...} } inline
  },
  "k": 20,                               // optional, default 20, max 100
  "min_score": 0,                        // optional 0..1 floor
  "placement": "web_feed",               // optional, stamped into exposure context
  "constraints": {                       // optional; domain-declared predicates
    "exclude_places": ["المدية"]
  },
  "context": { },                        // optional passthrough to featurizers
  "strategy": {
    "model": "active" | "heuristic" | { "id": "...", "version": 1 },
    "retrieval": "default",
    "diversity": { "attribute": "wilaya", "min_distinct": 3 },
    "explain": true                      // false skips explanation blocks
  },
  "options": { "log_prediction": true }  // false suppresses exposure logging
}
```

```jsonc
// response
{
  "list_id": "47344f59…",
  "domain": "real-estate",
  "alpha": 0,                                  // trust weight used
  "fallback": "heuristic" | "model",           // which scorer dominated (α ≥ 0.5 ⇒ model)
  "model": { "model_id": "re-lr-v1", "version": 1 } | null,
  "items": [
    {
      "target_id": "H1000D#4",
      "score": 0.8021, "percent": 80,
      "breakdown": { "type": 1, "loc": 0.55, "area": 1, "price": 0.7 },
      "tags": ["✓ النوع مطابق", "~ الموقع قريب من المطلوب"],
      "explanation": {
        "score": 0.8021,
        "factors": [ { "feature": "re_loc_score", "value": 0.55, "weight": 3.1, "contribution": 1.7 } ],
        "tags": ["…"],
        "text": "[ '+ المساحة: 100%', … ]"
      }
    }
  ],
  "considered": 500,
  "excluded_by_constraints": 12,
  "timing_ms": 42
}
```

Errors: `404 unknown_domain`, `404 source_not_found`, `400 invalid_source`.

## POST /api/events

Ingest client-side events (batch). Envelope = C3 `EventEnvelope`; batch capped at 1000.

```jsonc
// request
{ "events": [
  { "event_id": "01J…", "occurred_at": "2026-08-24T17:20:00Z", "schema_version": 1,
    "domain": "real-estate", "actor_id": "client#4", "target_id": "H1000D#4",
    "event_type": "view_details",
    "context": { "list_id": "47344f59…" } }
]}
```

```jsonc
// response
{ "accepted": 1, "rejected": [ { "index": 0, "reason": "duplicate_event_id" } ] }
```

Per-item failures never abort the batch.

## GET /api/stats

Inventory + registry snapshot per domain:

```jsonc
{ "generated_at": "…", "events_total": 5,
  "domains": { "real-estate": {
      "sources": 34, "targets": 1000,
      "feature_schema": { "version": 1, "hash": "33cb8c7", "features": 14 },
      "active_model": null, "shadow_model": null } } }
```

## Admin — model lifecycle

| Endpoint | Body | Effect |
|---|---|---|
| `GET /api/admin/models` | — | on-disk versions per model + state buckets |
| `POST /api/admin/models/activate` | `{ domain, model_id, version, shadow? }` | validates manifest + schema hash, sets active (or shadow) bucket, previous active → prev |
| `POST /api/admin/models/deactivate` | `{ domain, shadow? }` | clears the bucket |
| `POST /api/admin/models/rollback` | `{ domain }` | active ← prev |

Activation rejections surface as `400 incompatible_schema` / `400 unsupported_runtime`.
Rollback with empty prev → `409 nothing_to_rollback`.
