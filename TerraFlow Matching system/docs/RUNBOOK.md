# Runbook — Operating the Matching Engine

## Daily operation

```powershell
npm start                # boot; auto-seeds only when collections are empty
npm run dev              # same with --watch for development
TF_PORT=9000 npm start   # custom port
```

Boot sequence: createRuntime → register domains → HTTP up → auto-seed (if empty) → listen.
Seed of the full workbook takes ~14 s (exceljs parse); health answers immediately after listen.

### Verify liveness

```powershell
curl http://127.0.0.1:8791/api/health
```

`collections` counts should read `real-estate.sources: 34, real-estate.targets: 1000`.

### Re-seed from scratch (dangerous: wipes collections)

```powershell
Stop-Process -Name node                       # stop server first
Remove-Item data\collections\re_*.json
npm start                                     # re-imports from TF_EXCEL workbook
```

Excel path override: `$env:TF_EXCEL = "D:\path\to\workbook.xlsx"` before `npm start`.

Expected import summary: `{ imported: 1034, properties: 1000, clients: 34 }`.
Filler rows (`id "?0"` with no notes/loc/owner) are skipped by design.

## Model lifecycle

```powershell
# inspect what's on disk and what's active
curl http://127.0.0.1:8791/api/admin/models

# activate a published artifact (validates schema hash first)
curl -X POST http://127.0.0.1:8791/api/admin/models/activate `
  -H "Content-Type: application/json" `
  -d '{"domain":"real-estate","model_id":"re-lr-v1","version":3}'

# stage without serving (M5 shadow evaluation)
curl -X POST .../activate -d '{"domain":"real-estate","model_id":"re-lr-v1","version":4,"shadow":true}'

# instant rollback to previous version
curl -X POST .../rollback -d '{"domain":"real-estate"}'
```

Rules of thumb:

- Activation is **atomic and offline-safe**: state file is written last; a crash mid-write leaves
  the previous state intact.
- If `/api/match` suddenly reports `"fallback": "heuristic"` with a warning in logs right after a
  deploy, check that `data/models/registry-state.json` still references an existing directory.
- Deleting a model directory that is currently active does **not** crash serving — the runtime
  falls back to heuristic per-request until you activate something else.

## Events

- Stream: `data/events/events.jsonl` (one JSON object per line).
- Corrupt lines are skipped with a warning on boot; they are never rewritten.
- Backup = copy the file. Rotation: rename the file while the server is stopped (sink appends by
  path, not handle).
- Dedup is in-memory per process: restarting resets dedup state, so clients must not replay
  event_ids across restarts expecting rejection — duplicates will append.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `HEALTH FAILED: unable to connect` during first 15 s | Excel seed still running | wait; watch stdout log |
| `auto-seed skipped:` in log | workbook missing / locked by Excel | set `TF_EXCEL`, close the file, restart |
| Arabic shows as mojibake in PowerShell | console codepage | use Node scripts or `curl`; files on disk are UTF-8 |
| `400 incompatible_schema` on activate | artifact trained against a different feature era | publish a model trained on the current `feature_schema.hash` (see `/api/stats`) |
| match returns 0 items but `considered > 0` | constraints excluded everything or `min_score` too high | relax request |
| `duplicate_event_id` spikes | client retry storm without new ULIDs | fix client id generation |

## Data safety

- Everything lives under `data/` — back up that folder and the workbook.
- Collections flush ~250 ms after writes; kill -9 can lose the last fraction of a second.
  For bulk imports use the importer path (single putMany → single flush).

## Smoke test checklist after any deploy

1. `/api/health` → counts correct.
2. POST `/api/match` with a known client id → items non-empty, `fallback:"heuristic"` expected
   until a model is activated.
3. Confirm `data/events/events.jsonl` grew by `items.length` lines with `serving.feature_values`
   of length 14 and matching `feature_schema_hash`.
4. `npm test` → 19 passing (includes golden parity vs legacy snapshot).
