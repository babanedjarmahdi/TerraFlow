# TerraFlow CRM — Complete Documentation
> **Version 2.3** · 2026-08-25 · Local-first Arabic Real Estate CRM
> Source Excel: `CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx`
> **Maintenance:** This doc is updated after every task — see [Changelog](#15-changelog--maintenance-log) for history.

---

## Table of Contents
0. [Changelog & Maintenance Log](#15-changelog--maintenance-log)
1. [Project Overview](#1-project-overview)
2. [Folder Structure & Every File](#2-folder-structure--every-file)
3. [Data Model](#3-data-model)
4. [Excel Source Mapping](#4-excel-source-mapping)
5. [Server API (server.js)](#5-server-api-serverjs)
6. [Frontend Views (index.html + app.js)](#6-frontend-views-indexhtml--appjs)
7. [Feature Catalog](#7-feature-catalog)
8. [Price Parsing Logic](#8-price-parsing-logic)
9. [Matching Engine (محرك البحث)](#9-matching-engine-محرك-البحث)
10. [Installation & Daily Usage](#10-installation--daily-usage)
11. [Backup / Restore / Excel Round-Trip](#11-backup--restore--excel-round-trip)
12. [Keyboard Shortcuts & Theme](#12-keyboard-shortcuts--theme)
13. [Troubleshooting](#13-troubleshooting)
14. [Tech Stack & Dependencies](#14-tech-stack--dependencies)

---

## 1. Project Overview
TerraFlow is a **100% offline, Arabic-first (RTL) CRM** for a real-estate agency. It was built to replace a 6-sheet Excel workbook with a professional web app that:
- Preserves the exact Excel column structure (so export → Excel is lossless).
- Adds full **CRUD** (Create / Read / Update / Delete) for every entity.
- Persists automatically to a local JSON file (`crm-data.json`) — no cloud, no account.
- Runs via a tiny Node.js server on `http://localhost:5871` (launched by double-clicking `start-crm.cmd`).
- Works with **no internet** once installed (Chart.js is bundled locally as `chart.umd.min.js`).

**Language:** UI is Arabic (Algerian dialect for locations). Code & comments are English. All field labels are Arabic as in the source sheets.

---

## 2. Folder Structure & Every File

```
TerraFlow Dashboard/
├── index.html              # Single-page app shell (9 views, modals, palette, toasts)
├── styles.css              # Dark theme (default) + light theme [data-theme="light"], responsive, print styles
├── app.js                  # ~1 550 lines — all frontend logic, state, renderers, forms, matching, drag-drop
├── chart.umd.min.js        # Chart.js v4.4.9 UMD bundle (206 KB) — offline charts
├── data.js                 # Static snapshot generated from Excel (window.DASHBOARD_DATA) — fallback when server offline
├── server.js               # Node HTTP server: static hosting + JSON API + persistence + Excel export + uploads
├── lib/
│   └── extract.js          # Shared Excel → records extractor (used by server seeding AND build-data.js)
├── build-data.js           # `node build-data.js` → regenerates data.js from the source Excel
├── crm-data.json           # **Live database** — auto-created on first run, auto-saved on every mutation
├── uploads/                # Property photos (created on first upload). Files: <rowId>-<timestamp>.jpg/png
├── CRM_Export/             # Generated Excel exports: TerraFlow_CRM_YYYY-MM-DD.xlsx
├── start-crm.cmd           # ★ Launch the CRM (runs node server.js + opens browser)
├── refresh-dashboard.cmd   # Legacy: regenerates data.js only (for static read-only mode)
├── package.json            # npm manifest (dependencies: xlsx, jsdom for tests)
├── package-lock.json       # Locked dependency tree
├── server.log              # Last server stdout (created when launched via start /B)
├── smoke-test.js           # Legacy jsdom smoke test for the v1 static dashboard
├── .api-test.js            # Internal API test (CRUD + dup-guard + match + delete + export)
├── .api-test2.js           # Extended API test (bulk patch, photo upload/remove, audit, backup, restore)
├── .api-test3.js           # Minimal photo upload/remove + backup/restore verification
├── .ui-test.js             # jsdom UI test (KPIs, props table, client cards, engine, board, form save)
└── .testpid                # PID file written during automated tests (can be deleted)
```

### File-by-File
| File | Purpose | When it changes |
|---|---|---|
| **index.html** (19 283 B) | App shell. `<aside>` sidebar (8 nav items + quick-add buttons + theme toggle), 9 `<section class="view">` blocks, generic modal, Ctrl+K palette overlay, toasts container. Loads `chart.umd.min.js` then `app.js`. | Only when adding views/nav items. |
| **styles.css** (24 134 B) | CSS variables in `:root` (dark) + `body[data-theme="light"]` overrides. Components: sidebar, brand, nav, KPIs, charts grid, data-table, client cards, board/kanban, bulk bar, gallery, timeline, palette, audit list, toasts, banner, print `@media`. | When adding components or theme tweaks. |
| **app.js** (86 221 B) | `const App = { S, online, propState, selected, charts, ... }` — init (fetch `/api/state` → fallback to `data.js`), renderers for every view, CRUD forms (`openForm`, `openCallLog`), matching (`runMatch`), WhatsApp (`whatsappProp`, `whatsappMatches`, `openWhatsApp`), photos (`pickPhoto`, `compressImage`, `removePhoto`), palette (`bindPalette`), bulk (`bulkApply`), theme (`toggleTheme`), tasks (`computeTasks`), reports (`renderReports`), client/property 360 modals. Exposes `window.App` + `window.switchView` + `window.closeModal`. | Core logic — edited for any feature change. |
| **chart.umd.min.js** (206 944 B) | Chart.js UMD. Loaded before app.js. `Chart.defaults` configured for RTL tooltips, grid color, font. | Static — update only to bump Chart.js. |
| **data.js** (164 262 B) | `window.DASHBOARD_DATA = { generatedAt, sourceFile, counts, properties, clients, calls, followups }`. Produced by `build-data.js`. Used only when server unreachable (read-only banner). | Regenerated via `node build-data.js` or `refresh-dashboard.cmd`. |
| **server.js** (22 509 B) | See §5. Stateless HTTP: `GET /api/state`, `POST /api/save`, `POST /api/delete`, `POST /api/match`, `POST /api/bulk`, `POST /api/upload-photo`, `POST /api/remove-photo`, `GET /api/backup.json`, `POST /api/restore`, `GET /api/export.xlsx`, `GET /api/health`, plus static file serving. Persists to `crm-data.json` via debounced `saveDb()`. Migrates old DBs with `ensureRowIds()`. | Edit for new endpoints or persistence rules. |
| **lib/extract.js** (5 882 B) | Exports `extractFromExcel(file?)` and `findExcel()`. Handles: `clean()`, `excelDate()`, `parsePriceTokens()`, `parsePrice()`, `priceConfidence()`. Returns `{ sourceFile, properties, clients, calls, followups }`. Searches two candidate Excel paths on Desktop. | Edit price/date parsing or sheet column mapping. |
| **build-data.js** (906 B) | Thin wrapper: `const data = extractFromExcel(); fs.writeFileSync('data.js', 'window.DASHBOARD_DATA = ...')`. | Rarely edited. |
| **crm-data.json** (176 867 B) | Live DB. JSON: `{ meta: { created, sourceFile, seededAt, updatedAt, audit: [...] }, properties: [...], clients: [...], calls: [...], followups: [...] }`. Each record has `_rowId` (internal stable key) + domain fields. Written atomically via `*.tmp` + rename. | Auto-written; never edit by hand while server runs. |
| **uploads/** | Created on demand. File names: `<propertyRowId>-<Date.now()>.<ext>`. Served statically as `/uploads/...`. Limit 6 MB per image. | Auto-managed via upload/remove endpoints. |
| **CRM_Export/** | Created on demand. Each export: `TerraFlow_CRM_YYYY-MM-DD.xlsx` (also streamed directly as download). 5 sheets: العقارات, العملاء, الاتصالات والزيارات, المتابعة اليومية, ملخص. | Auto-managed. |
| **start-crm.cmd** (303 B) | `cd /d "%~dp0" && title TerraFlow CRM && node server.js` + pause on error. **This is the entry point users double-click.** | Static. |
| **refresh-dashboard.cmd** (208 B) | Legacy: `node build-data.js && start index.html`. Kept for static-mode users. | Static. |
| **package.json** (326 B) | `dependencies: { xlsx: "*", jsdom: "*" }`. Scripts: none (run `node server.js` directly). | Edit to add deps. |
| **server.log** | Captured stdout when server was launched via `start /B`. Contains `[DB] loaded ...` and `[CRM] running at http://localhost:5871`. Safe to delete. | Auto-created. |
| **smoke-test.js / .api-test.js / .api-test2.js / .api-test3.js / .ui-test.js** | Internal automated tests (jsdom + fetch). Not needed for daily use; kept for regression checks. Run with `node <file>`. | Test files — can be deleted in production. |
| **.testpid** | One-line PID written by earlier test harness. Can be deleted. | Test artifact. |

---

## 3. Data Model

### 3.1 Property (عقار) — `db.properties[]`
| Field | Type | Source Column | Notes |
|---|---|---|---|
| `_rowId` | string | (internal) | Stable key: `P<base36>` — used for all API ops. Migrated into old DBs on load. |
| `id` | string | A: معرف العقار | Display code: `H1771001`, `L960`, `G1650`, `SA700`... Prefix derived from `type`. Duplicate-ID guard on save. |
| `type` | string | B: نوع العقار | One of: منزل، أرض، كركاس، محل، محل تجاري، محل + منزل، كراج، شقة، سومي فيني افونسي، منزل سومي فيني، غير محدد. Free-text allowed. |
| `status` | string | C: حالة العقار | متوفر / محجوز / للإيجار / مباع. Dashboard charts group by this. Setting to مباع auto-fills `saleDate` if empty. |
| `location` | string | D: الموقع/العنوان | Free text, often `32.4913, 3.6582` coords or `ناحية شعبة بكة`. Tokenized for matching. |
| `area` | number \| null | E: المساحة (م²) | Numeric. Used in area histogram and supply/demand. |
| `priceText` | string | F: السعر المطلوب | **Raw text as entered**: `850M`, `1.2B`, `35000 - 40000`, `على باب الله`, `مزال`... Shown verbatim in tables. |
| `priceNum` | number \| null | (derived) | High-confidence total price (M/B suffixes or numeric ≥100 000). Used for price histogram, revenue calc, matching budget check. Null if low-confidence. |
| `priceEstimate` | number \| null | (derived) | Low-confidence / per-meter estimate (bare small numerics). Shown with `تقديري` tag. |
| `owner` | string | G: اسم المالك | |
| `seller` | string | H: البائع | مع المالك / مع وسيط / مكتب عقاري. |
| `phone` | string | I: رقم المالك | Stored as entered; wa.me link built by stripping non-digits and converting leading `0` → `213`. |
| `notes` | string | J: ملاحظات | Long free text. |
| `dateAdded` | string (ISO `YYYY-MM-DD`) | K: تاريخ الإضافة | Excel serial → ISO. Default `todayISO()` for new records. Used for timeline chart + range filter. |
| `saleDate` | string (ISO) \| "" | N: تاريخ البيع | Only for مباع. |
| `coords` | string | O: الإحداثيات | `lat, lng`. Rendered as Google Maps link. |
| `photos` | string[] | (CRM-only) | Array of `/uploads/<file>`. Added via gallery. |
| `createdAt` | string (ISO datetime) | (CRM-only) | Set on first save. |

### 3.2 Client (عميل) — `db.clients[]`
| Field | Type | Notes |
|---|---|---|
| `_rowId` | string | `C<base36>` |
| `id` | string | `CL001`... Display only; not shown prominently. |
| `name` | string | اسم العميل — **required** for save. |
| `phone` | string | Normalized: 9-digit → prepend `0`. wa.me link same rule as properties. |
| `wantedType` | string | النوع المطلوب |
| `location` | string | الموقع المفضل (often multi-location: `التوزوز/اوجرينت/...`) |
| `details` | string | تفاصيل الطلب (often contains budget hints like `950 ماكسيمون` or `بين 350/400مليون`) |
| `status` | string | مهتم / مهتم جدا / بانتظار عرض / غير مهتم / اشترى |
| `regDate` | string (ISO) | تاريخ التسجيل |
| `stage` | string | المرحلة: جديد / عرض عقارات مقترحة / تفاوض على السعر / زيارة مجدولة / قرار نهائي |
| `notes` | string | ملاحظات إضافية |
| `suggestions` | string | مقترحات |
| `saleDate` | string (ISO) \| "" | تاريخ البيع (when client bought) |
| `createdAt` | string | |

### 3.3 Call / Visit (اتصال/زيارة) — `db.calls[]`
| Field | Type | Notes |
|---|---|---|
| `_rowId` | string | `C<base36>` (calls collection also uses C prefix — not to confuse with clients) |
| `date` | string (ISO) | التاريخ |
| `client` | string | اسم العميل (denormalized for display + search). Also `clientRowId` stored for linking. |
| `clientRowId` | string \| "" | Link to `clients._rowId` if client is registered. |
| `propertyId` | string \| "" | معرف العقار (optional link) |
| `interaction` | string | اتصال / زيارة / واتساب / استقبال بالمكتب |
| `result` | string | النتيجة / الملاحظات |
| `employee` | string | الموظف المسؤول (Mahdi / Oussama / custom) |
| `nextFollowUp` | string (ISO) \| "" | تاريخ المتابعة القادم — drives Tasks Center overdue/today alerts. |
| `createdAt` | string | |

### 3.4 Follow-up File (متابعة يومية) — `db.followups[]`
| Field | Type | Notes |
|---|---|---|
| `_rowId` | string | `F<base36>` |
| `client` | string | اسم العميل |
| `employee` | string | البائع |
| `dealStatus` | string | One of 5 Kanban columns: قائمة المتابعة / قيد التفاوض / بانتظار قرار العميل / تم البيع / غير مهتم |
| `lastFollowUp` | string (ISO) \| "" | تاريخ آخر متابعة — tasks center marks >7 days as stale (red border + `متأخر` tag) |
| `notes` | string | ملاحظات المتابعة |
| `createdAt` | string | |

### 3.5 Meta — `db.meta`
```json
{
  "created": "2026-08-24T10:13:49.295Z",
  "sourceFile": "CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx",
  "seededAt": "2026-08-24T10:13:49.295Z",
  "updatedAt": "2026-08-24T12:03:36.232Z",
  "version": 2,
  "audit": [
    { "at": "2026-08-24T12:03:36.232Z", "action": "إضافة", "detail": "properties: H1771002" },
    { "at": "...", "action": "تعديل", "detail": "properties: L960" }
  ]
}
```
`audit` keeps last 400 entries (shown last 50 in Settings).

---

## 4. Excel Source Mapping

### Workbook Sheets (6)
| Sheet (Arabic) | English | Rows (approx) | Used? |
|---|---|---|---|
| لوحة التحكم | Dashboard | — | Not imported (formulas/charts only). Replaced by live dashboard. |
| محرك البحث | Search Engine | 156 | Filter UI (type, keyword, status, max price → results table). Mirrored as **Engine → فلترة العقارات** tab. |
| العقارات | Properties | 1 003 | **Core** → `db.properties` (254 non-empty rows imported). |
| العملاء | Clients | 1 153 | **Core** → `db.clients` (34 clients imported). |
| الاتصالات والزيارات | Calls & Visits | 153 | Empty in source (0 calls). Schema preserved for export; CRM creates calls via UI. |
| المتابعة اليومية | Daily Follow-up | 1 034 | 13 follow-up files imported (7 قيد التفاوض, 2 بانتظار قرار العميل, 4 قائمة المتابعة + 2 employee lists). |

### Column Maps (as written by `buildWorkbook()` in server.js)
**العقارات** (15 cols): `معرف العقار, نوع العقار, حالة العقار, الموقع/العنوان, المساحة (م²), السعر المطلوب, اسم المالك, البائع, رقم المالك, ملاحظات, تاريخ الإضافة, ID_مساعد, تطابق, تاريخ البيع, الإحداثيات` — col widths and `RTL:true` view set.

**العملاء** (12 cols): `اسم العميل, رقم الهاتف, النوع المطلوب, الموقع المفضل, تفاصيل الطلب, حالة العميل, تاريخ التسجيل, ملاحظات إضافية, مقترحات, المرحلة, تطابق, تاريخ البيع`

**الاتصالات والزيارات** (8 cols): `التاريخ, اسم العميل, معرف العقار, معلومات العقار (تلقائي), نوع التفاعل, النتيجة / الملاحظات, الموظف المسؤول, تاريخ المتابعة القادم` — col D auto-filled from property index on export.

**المتابعة اليومية** (5 cols): `اسم العميل, البائع, حالة الصفقة, تاريخ آخر متابعة, ملاحظات المتابعة`

**ملخص** (summary sheet, CRM-only): key-value summary (export date, counts by status).

---

## 5. Server API (server.js)

Base: `http://localhost:5871` · All JSON bodies are `Content-Type: application/json; charset=utf-8` · Responses always JSON except `GET /api/export.xlsx` (binary) and static files.

### `GET /api/state`
Returns the entire DB: `{ meta, properties, clients, calls, followups }`.

### `GET /api/health`
`{ ok:true, version:2, updatedAt:"..." }` — used for readiness checks.

### `POST /api/save`
Upsert one record.
```json
{ "collection": "properties|clients|calls|followups", "record": { "_rowId"?: string, ...fields } }
```
- If `_rowId` present → update (merge). If missing → create (generates `_rowId` + `createdAt`; for properties also auto-generates `id` via `nextPropId(type)` if `id` absent).
- Duplicate-ID guard (properties only): 409 if `id` already exists on another row.
- On success: `200 { ok:true, record: <saved> }` + audit entry.

**Auto-ID prefixes** (`nextPropId`): `أرض→L`, `منزل→H`, `كراج→G`, `محل/محل تجاري→C`, `شقة→A`, `كركاس→K`, else `X`. Number is max existing numeric suffix + 1 per prefix.

### `POST /api/delete`
```json
{ "collection": "...", "rowId": "_rowId" }
```
`200 { ok:true }` or `404`.

### `POST /api/match`
Client→properties OR property→clients. One of:
```json
{ "clientId": "_rowId" }   // → { results: [{ property, score, reasons }] }
{ "propertyRowId": "_rowId" } // → { results: [{ client, score, reasons }] }
```
Scoring: type 35–40 pts + location 35–40 pts + budget 15–20 pts + extras (حالة مهتم جدا, مدخل سيارة). Threshold 35, top 25. See §9.

### `POST /api/bulk`
```json
{ "action": "delete|patch", "collection": "properties", "rowIds": ["_rowId", ...], "patch": { "status": "مباع" } }
```
`patch` merged into each record; if `status` becomes `مباع` then `saleDate` auto-set to today if empty. Returns `{ ok:true, affected: n }`.

### `POST /api/upload-photo`
```json
{ "rowId": "property _rowId", "dataUrl": "data:image/jpeg;base64,..." }
```
Validates `data:image/(png|jpeg|webp)`, max 6 MB decoded. Saves to `uploads/<rowId>-<timestamp>.<ext>`, appends `/uploads/...` to `property.photos[]`. Returns `{ ok:true, photos: [...] }`.

### `POST /api/remove-photo`
```json
{ "rowId": "...", "url": "/uploads/..." }
```
Removes from array and deletes file if under `uploads/`.

### `GET /api/export.xlsx`
Streams `TerraFlow_CRM_YYYY-MM-DD.xlsx` (also saves copy to `CRM_Export/`). 5 sheets as in §4. Dates written as Excel serial numbers via `excelDateNum(iso)`.

### `GET /api/backup.json`
Downloads full `crm-data.json` as `terraflow-backup-YYYY-MM-DD.json` (same JSON as DB file).

### `POST /api/restore`
```json
{ "payload": <full DB JSON or stringified JSON> }
```
Validates `properties/clients/calls/followups` are arrays, replaces `db` entirely (keeps `meta.updatedAt`), writes file. Returns `{ ok:true, counts }`.

### `POST /api/reseed`
No body needed. Re-reads source Excel via `extractFromExcel()`, replaces `db` (with fresh `_rowId`s), saves. Returns `{ ok:true, meta, counts }`.

### `POST /api/import-excel` (alias, rarely used)
Accepts `{ "file": "C:/path/to.xlsx" }` if exists else uses `findExcel()`.

### Persistence
- `loadDb()` on boot: if `crm-data.json` exists → parse + `ensureRowIds()` (migrates old files lacking `_rowId`) → else `seedFromExcel()`.
- `saveDb()` debounced 150 ms, atomic write via `crm-data.json.tmp` + `rename`.
- `audit()` prepends to `meta.audit`, caps at 400.

### Static Serving
Any `GET` not under `/api/` is resolved as `path.join(ROOT, url.pathname)` (with `..` blocked). MIME map covers `.html/.css/.js/.json/.svg/.jpg/.jpeg/.png/.webp`. Directory `/uploads/` therefore works automatically.

---

## 6. Frontend Views (index.html + app.js)

Sidebar nav (8 items, first is default active):
| Nav | View ID | Badge |
|---|---|---|
| ⏰ مهام اليوم | `view-tasks` | `badgeTasks` (red, hidden when 0) |
| 📊 نظرة عامة | `view-overview` | — |
| 🏠 العقارات | `view-properties` | `badgeProps` (all) |
| 👥 العملاء | `view-clients` | `badgeClients` |
| 🔎 محرك البحث | `view-engine` | — |
| 📞 الاتصالات والزيارات | `view-calls` | `badgeCalls` (amber) |
| 📋 المتابعة اليومية | `view-followup` | `badgeFu` (purple) |
| 📈 التقارير والأداء | `view-reports` | — |
| ⚙️ الإعدادات | `view-settings` | — |

Sidebar footer: `＋ إضافة عقار`, `＋ إضافة عميل`, `🔍 بحث شامل Ctrl+K`, connection pulse + `connLabel`, theme toggle (🌙/☀️), `sourceFile`.

All views share `.view { display:none }` / `.view.active { display:block; animation:fadeUp }`. `switchView(name)` toggles `.nav-item.active` + `.view.active` and calls `chart.resize()` for non-overview.

### 6.1 مهام اليوم (`view-tasks`)
Computed by `computeTasks()` → sorted by urgency 0 (overdue) → 1 (today) → 2 (soon).
Sources:
- Calls with `nextFollowUp < today` (overdue) or `=== today` (due today).
- Follow-ups with `lastFollowUp` older than 7 days and status not `تم البيع`/`غير مهتم` (stale).
- `مهتم جدا` clients never appearing in any `calls[].client`.
- Properties with `status === محجوز`.

Grouped into 3 sections (🔴 عاجل, 🟡 اليوم, 🔵 للمتابعة). Each row shows title, body, `task-when` badge, and quick action: `📞 اتصل الآن` / `👤 الملف` / `✓ سجّل متابعة`. Updates on every `renderAll()`.

### 6.2 نظرة عامة (`view-overview`)
- Range filter `select#rangeFilter` (all / 7 / 30 / 90 days) — filters `P` and `C` by `dateAdded`/`regDate` for KPIs + `drawOverviewCharts(P,C)`.
- 7 KPIs (`.kpi` with left color bar): إجمالي العقارات (متوفر count), صفقات نشطة, العملاء (مهتم جدا), تفاعلات مسجلة, مباعة (للإيجار sub), إجمالي المساحات, أسعار مؤكدة.
- 9 charts (Chart.js):
  - `chartTimeline` — bar, `properties` grouped by `dateAdded` (daily counts).
  - `chartTypes` — doughnut, `countBy(type)`.
  - `chartStatus` — doughnut, `countBy(status)` (colors: متوفر green, للإيجار cyan, مباع red, محجوز amber).
  - `chartLocations` — horizontal bar, top 12 locations by first token before `,`.
  - `chartClientStatus` — doughnut.
  - `chartClientTypes` — bar.
  - `chartPrices` — bar histogram: buckets `أقل من 100M, 100–500M, 500M–1B, 1–5B, >5B` (uses `priceNum` only).
  - `chartEmployees` — stacked bar, employees × 5 deal statuses.
  - `chartAreas` — bar, buckets `<80, 80–150, 150–300, 300–600, 600+` m².

### 6.3 العقارات (`view-properties`)
- Filters: `#propSearch` (accent-tolerant `normalize()` on id/type/location/owner/phone/notes), `#propTypeFilter`, `#propStatusFilter`, `#propSort` (select) + clickable `<th class="sortable" data-sort="...">` headers that toggle `propState.sort`.
- Sort keys: `id, type, status, location, area, priceText, dateAdded` plus legacy `date-desc/asc, price-desc/asc, area-desc/asc`.
- Bulk bar (`.bulk-bar`, hidden until `selected.size>0`): shows count, `#bulkStatus` + `تطبيق` (patch) and `🗑️ حذف المحدد` (bulk delete). Select-all checkbox `#propCheckAll` operates on current page only.
- Chips: `النتائج: n / total`.
- Table `#propsTable` (13 cols): checkbox, المعرف (blue tag + `linkish` → `showProp360`), النوع, الحالة (tag), الموقع, م², السعر (+ `تقديري` tag if `priceEstimate`), اسم المالك, البائع (tag), الهاتف (mono), أُضيف (formatted), 📷 thumb (`img.thumb` if `photos.length`), إجراءات (👁️ ملف, ✏️ تعديل, 📞 call log, 🗑️ delete). Page size 20, pager at bottom.
- Clicking المعرف or 👁️ opens **Property 360 modal**.

### 6.4 العملاء (`view-clients`)
- Filters: `#clientSearch`, `#clientStatusFilter`, `#clientTypeFilter` (live).
- Cards grid (`#clientCards`): each `.client-card` shows name + status tag, phone (mono), يطلب + reg date, location (bold), details, notes, stage tag, plus buttons: `👤 الملف` (client 360), `🔎 عقارات مقترحة` → Engine c2p, `📞 اتصال`, `🗑️`.

### 6.5 محرك البحث (`view-engine`)
3 tabs (`.etab`):
- **فلترة العقارات** (`etab-filter`): panel with 6 controls (`engType, engKeyword, engStatus, engMaxPrice, engMinArea, engHasPhoto`). Live filters `properties` on: exact type/status, `priceNum <= maxP`, `area >= minA`, `photos.length` if requested, keyword `normalize()` on id/location/owner/type/notes. Table `#engineTable` (11 cols, first 120 results) with same tags + thumb + 👥 (find interested clients) + ✏️.
- **عميل ← عقارات** (`etab-c2p`): select client (`matchClientSelect` filled once from `S.clients`), `⚡ اقترح عقارات` → `POST /api/match { clientId }`, preview line, results rendered as scored rows (or empty state). `📲 واتساب للعميل` (disabled until results) calls `whatsappMatches()` which builds a message with top 6 results and opens wa.me for the client.
- **عقار ← عملاء** (`etab-p2c`): mirror, `matchPropSelect` + `POST /api/match { propertyRowId }` → client cards with score bars + reasons + `📞 تسجيل اتصال` for that pair.

### 6.6 الاتصالات والزيارات (`view-calls`)
- Filters: `#callSearch`, `#callEmployeeFilter`.
- 3 small KPIs: إجمالي التفاعلات, آخر 7 أيام, متابعات قادمة (nextFollowUp ≥ today).
- Table `#callsTable` (8 cols): التاريخ, العميل (bold), العقار (blue tag or —), النوع (tag), النتيجة (max 340 px, soft-wrap), الموظف (purple tag), المتابعة القادمة (amber if future else red tag), إجراءات (✏️ edit, 🗑️). Sorted by `date` desc.

### 6.7 المتابعة اليومية (`view-followup`)
- Filter: `#fuEmployeeFilter`.
- Board (`#fuBoard`): 5 columns `FU_COLS = [قائمة المتابعة, قيد التفاوض, بانتظار قرار العميل, تم البيع, غير مهتم]`. Each `.board-col[data-col]` shows count tag + cards. Card `.fu-card[draggable]` contains client name, employee tag, lastFollowUp (+ `متأخر` red tag if >7 days and not done/ignored), notes, and footer buttons (✏️ edit follow-up, 📞 log call for that client, 🗑️). Drag & drop: `dragstart` sets `draggedId`, `dragover` adds `drag-over` class, `drop` updates `dealStatus` to target column via `POST /api/save` (or reverts on error).

### 6.8 التقارير والأداء (`view-reports`)
- 4 KPIs (`#reportKpis`): صفقات مكتملة (sold count + total revenue/1e6), متوسط مدة البيع (avg `saleDate - dateAdded` in days), معدل التحويل (% sold vs clients, plus count of `اشترى`), مهام متأخرة (urgency 0 count).
- Charts:
  - `chartFunnel` — horizontal bar, 6 stages: 5 `stage` values from `clients` + `اشترى ✓`.
  - `chartEmpDeals` — stacked bar (same as overview but separate canvas).
  - `chartSupplyDemand` — grouped bar, top 10 area tokens: demand (clients per token) vs supply (available properties per token). Tokenized via `normalize(location)` stripping `ناحية` prefix.
- Tables:
  - `#leaderboardBody` — per employee: ملفات نشطة (not done/ignored), تم بيعها (green tag), تفاعلات مسجلة (calls count).
  - `#gapBody` — `⚠️ الطلب بلا عرض`: tokens where `demand > supply`, showing طلباء (red tag) vs معروض.

### 6.9 الإعدادات (`view-settings`)
Grid `.settings-grid` (4 cards):
1. `📤 التصدير والمشاركة` — links `GET /api/export.xlsx` and `GET /api/backup.json`.
2. `📥 الاستيراد` — file input `#restoreFile` (hidden, label `📂 استعادة نسخة JSON`), `🔄 استيراد من الإكسل (استبدال)` → `POST /api/reseed` + confirm, `➕ دمج من الإكسل` → reseed then re-insert CRM-only records absent from Excel.
3. `💾 قاعدة البيانات` — `#dbUpdated` + `#dbCounts`.
4. `👥 الموظفون` — chips from `employees()` (`Mahdi, Oussama` + `localStorage.tf_employees`) + `＋ إضافة موظف` prompt → `localStorage`.

Below grid: audit log card (`#auditList` — last 50 entries from `meta.audit`, each `.audit-row` with time, action, detail). Empty state if none.

### Modals
- **Generic modal** (`#modalOverlay` + `#modalBox`): used for all forms. `App.showModal(html)` injects + removes `hidden`, adds `m-close` button. Click on overlay (outside modal) closes; `Escape` also closes.
- **Property form** (`openForm('property', rowId?)`): fields (12): id (auto if empty), type (select from distinct types + defaults), status, location, area (number), priceText (free text), owner, seller, phone (ltr), dateAdded/saleDate (date), coords (ltr), notes (textarea full-width). Validation: client name required for client form; property needs no required field except type defaults. On submit: collects `FormData`, trims, converts `area` to float, deletes empty `area`, calls `POST /api/save { collection, record }`, updates `S[collection]` in place, `refreshSelects()`, `renderAll()`, toast.
- **Client form** (`openForm('client', rowId?)`): name*, phone, wantedType, location, details (textarea), status, stage, regDate, notes, suggestions.
- **Follow-up form** (`openForm('followup', rowId?)`): client*, employee (select from `employees()`), dealStatus (select FU_COLS), lastFollowUp (date), notes.
- **Call log** (`openCallLog(clientRowId?, propertyId?, callRowId?, clientName?)`): resolves preset client name (from rowId or name param), shows 2-field client selector (dropdown of known clients + free-text input for unregistered), property selector (first 999 props), date, interaction type (اتصال/زيارة/واتساب/استقبال بالمكتب), employee, nextFollowUp, result textarea, checkbox `أضف لقائمة المتابعة اليومية` (checked for new, unchecked for edit). On submit: resolves client name (dropdown wins if selected), builds payload with `clientRowId`, calls `POST /api/save` for `calls`, optionally upserts follow-up.
- **Property 360** (`showProp360(rowId)`): gallery (grid of `img` + `＋` add button), fields grid (10 fields), notes, linked-calls count + interested-clients hint, action bar: ✏️ تعديل, 📞 call, 📲 واتساب (`whatsappProp`), 👥 clients, 🖨️ print, 🗑️ delete photos. Photo add uses `pickPhoto()` → file input (multiple) → `compressImage()` (canvas resize to 1400 px max, JPEG 0.82) → `POST /api/upload-photo`. Lightbox: clicking a gallery image replaces modal content with `img.lightbox-img`.
- **Client 360** (`openClient360(rowId)`): header + fields grid, timeline (`.timeline` with vertical line): events = calls for that client (sorted desc) + registration event; each `.tl-item` shows date (with next follow-up arrow), icon (🚗 for زيارة else 📞), title, body. Action bar: 📞 call, 🔎 matches, 📲 WhatsApp (`whatsappClient` with greeting), ✏️ edit.

### Other UI Pieces
- **Toasts** (`#toasts`): `App.toast(msg, 'ok'|'err')` appends `.toast.ok/.err`, auto-fades after 3.2 s.
- **Palette** (`#paletteOverlay` + `.palette`): hidden by default. `App.openPalette()` / `Ctrl+K` shows. `collect(q)` searches `normalize()` haystacks for properties/clients/calls (top 14, grouped by kind with `.pal-group`). Arrow keys navigate `.sel`, Enter executes `go()` (opens 360 modal or switches view).
- **Offline banner** (`#offlineBanner`): `hidden` until `fetch /api/state` fails; then shows warning `شغّل start-crm.cmd`. In offline mode, CRUD buttons show `قراءة فقط` and `requireOnline()` guards all mutations with toast.

---

## 7. Feature Catalog

| Feature | Where | How it works |
|---|---|---|
| **Add property** | Sidebar button, Properties header, 360 modal | `openForm('property')` → auto-ID if id empty (`H`/`L`/… + max+1). Saves via `/api/save`. |
| **Edit property** | Table ✏️, 360 modal ✏️ | Same form with `_rowId`, merge via API. |
| **Delete property** | Table 🗑️, bulk delete | `POST /api/delete` + confirm. Bulk uses `/api/bulk`. |
| **Bulk status change** | Properties bulk bar | Select via checkboxes → choose status → `POST /api/bulk { action:'patch', patch:{status} }`. Sold auto-sets saleDate. |
| **Sortable columns** | Properties `<th.sortable>` | Click toggles `propState.sort` (`-asc/-desc` per key). Also `propSort` select. |
| **Pagination** | Properties | 20/page, pager with ellipsis. |
| **Photo upload** | Property 360 gallery `＋` | `pickPhoto()` → canvas compress → `/api/upload-photo` → updates `photos[]` + re-renders. Limit 6 MB. |
| **Photo remove** | Per-image (via gallery) + `🗑️ حذف الصور` | `POST /api/remove-photo`. |
| **WhatsApp offer** | 360 📲, match results 📲, client 360 📲 | `whatsappProp(rowId, phone?)` builds Arabic message (type, area, location, price, notes) → `openWhatsApp(phone, msg)` converts phone 0→213, opens `https://wa.me/<digits>?text=...` + copies to clipboard. `whatsappMatches()` builds top-6 list message for a client. `whatsappClient()` greeting message. |
| **Print flyer** | 360 `🖨️` | `window.print()` — print CSS hides sidebar/toasts/buttons, shows modal full-width. |
| **Add client** | Sidebar, Clients header | `openForm('client')` → requires name. |
| **Client 360 timeline** | Client card 👤, palette 👤, tasks 👤 | Sorted events (calls + registration). |
| **Match: client→props** | Client card 🔎, Engine c2p tab | `POST /api/match { clientId }` → scored table (score bar + reasons + 📞 per row). |
| **Match: prop→clients** | Engine table 👥, 360 👥, Engine p2c tab | `POST /api/match { propertyRowId }` → client cards with scores. |
| **Log call/visit** | Calls header, property/client rows 📞, tasks, 360s, follow-up 📞 | `openCallLog(...)` with prefilled client/property, checkbox to upsert follow-up. |
| **Edit/delete call** | Calls table ✏️/🗑️ | Same `openCallLog` with `callRowId`, or `POST /api/delete`. |
| **Kanban drag-drop** | Follow-up board | `draggable` cards, `dragover`/`drop` updates `dealStatus` via `/api/save` (reverts on error). Stale cards (>7 d) have red border + `متأخر` tag. |
| **Tasks center** | `view-tasks` | Computed overdue/today/stale/never-called/reserved items, grouped by urgency. Quick actions per task. Badge on nav shows total count. |
| **Reports** | `view-reports` | KPIs (sold, avg cycle, conversion %, overdue), funnel bar (client stages), employee deals stacked bar, supply/demand grouped bar (top 10 tokens), leaderboard table, gap table. |
| **Date-range filter** | Overview `#rangeFilter` | Filters KPIs/charts by `dateAdded`/`regDate` ≥ cutoff. |
| **Global search** | `🔍 بحث شامل` button, `Ctrl+K` | Palette overlay searches normalize haystacks across all collections, grouped results, keyboard nav. |
| **Theme toggle** | Sidebar 🌙/☀️ | Toggles `body[data-theme="light"]`, persists `localStorage.tf_theme`. Re-renders charts. |
| **Export Excel** | Sidebar export, overview/range header, reports, settings | `GET /api/export.xlsx` → 5 sheets with RTL views, streamed + saved to `CRM_Export/`. |
| **Backup JSON** | Settings `💾 تحميل نسخة JSON` | `GET /api/backup.json` — full DB dump. |
| **Restore JSON** | Settings file input `📂` | Reads file → `POST /api/restore { payload }` → replaces DB, re-renders. Confirm dialog. |
| **Reseed from Excel** | Settings `🔄` | `POST /api/reseed` → re-extracts from Desktop Excel, replaces DB (requires confirm). |
| **Merge from Excel** | Settings `➕` | Reseeds then re-inserts CRM-only records (those with `createdAt` and absent `id`/`name` in Excel) via `/api/save` loop. |
| **Add employee** | Settings `＋ إضافة موظف` | Prompt → `localStorage.tf_employees` array. Merged with `Mahdi/Oussama` + followup/call employees for all selects. |
| **Audit log** | Settings bottom card | Renders `meta.audit` (last 50, newest first) with time, action, detail. New entries via `audit()` on every save/delete/bulk/upload. |
| **Engine filter “صور فقط”** | Engine `engHasPhoto` | When `مع صور 📷`, filters to `photos.length>0`. |
| **Offline mode** | Banner + `requireOnline()` | If `/api/state` fails, loads `data.js` fallback, shows banner, disables all mutations (toast). |

---

## 8. Price Parsing Logic

Defined in `lib/extract.js` (`parsePriceTokens`, `parsePrice`, `priceConfidence`) and mirrored in `server.js` export.

- **Tokens regex**: `/(\d+(?:[.,]\d+)?)\s*(B|b|مليار)|(\d+(?:[.,]\d+)?)\s*(M|م(?!تر))|(\d+(?:\s?\d+)*)/g`
  - `1.2B` or `1.2 مليار` → `× 1e9`
  - `850M` or `850م` (not `متر`) → `× 1e6`
  - Bare numbers (with spaces as thousands separators) → as-is.
- **Multiple tokens** (e.g. `1B / 70M / 200M` or `35000 - 40000`) → collect all, then **midpoint** `(min+max)/2` rounded.
- **Confidence**:
  - If original contains `B` or `M` → `high` (`priceNum`).
  - If numeric `≥ 100 000` → `high`.
  - Otherwise (small bare numbers like `850`, `15`, `890`) → `low` (`priceEstimate`, tagged `تقديري` in UI, excluded from price histogram/revenue).
- **Display**: `priceText` (raw) always shown; `priceNum` used for histogram buckets & revenue; `priceEstimate` shown with gray tag.

Histogram buckets (overview + reports): `أقل من 100M, 100–500M, 500M–1B, 1–5B, >5B`.

---

## 9. Matching Engine (محرك البحث)

### Location Score `locationScore(clientLoc, propLoc)`
- `normalize()` both (strip diacritics, unify `أ/إ/آ→ا`, `ى→ي`, `ة→ه`).
- Exact substring either way → `1.0`.
- Else tokenize (split on `[\s،,\-\/()]+`, keep tokens `≥3` chars): `hits / clientTokens.length`.
- For supply/demand charts, additionally strips `ناحية` prefix before tokenizing.

### Type Score `typeScore(wanted, actual)`
- Exact normalized equality → `1.0`.
- Empty or `غير محدد` on either side → `0.5`.
- Group synonym check: `['منزل سومي فيني','سومي فيني افونسي','منزل']` and `['محل تجاري','محل','محل + منزل']` and `['كراج','كركاس']` — if both types fall in same group → `0.85`, else `0`.

### Budget Hint `budgetHint(details + notes)`
Regex `/(\d+(?:[.,]\d+)?)\s*(بليون|مليار|B|b)|(\d{2,4})\s*(مليون|M|م\b(?!تر))?/g` — extracts biggest million/billion number mentioned in request details. If no suffix and `n ≤ 3000` then `×1e6`. Used only as soft signal (`withinBudget = price <= budget*1.25`).

### Scored Results
- **Client→Properties** (`matchPropertiesForClient`):
  - Filters to `status !== مباع`.
  - Per property: `score = typeScore*40 + locationScore*40 + (withinBudget?20:0 or 10 if no budget)`.
  - Extra reason if both sides mention `سيارة (داخل|تصل)`.
  - Threshold `≥35`, sorted desc, top 25.
- **Property→Clients** (`matchClientsForProperty`):
  - Filters out `اشترى`/`غير مهتم`.
  - `score = typeScore*35 + locationScore*35 + (مهتم جدا?15:0) + (withinBudget?15:8:0)`.
  - Same threshold/top.

Both return `{ property|client, score (0–100), reasons: string[] }`. Reasons are Arabic short phrases rendered as green tags.

---

## 10. Installation & Daily Usage

### Requirements
- **Windows** (paths are `C:\Users\USER\Desktop\...`).
- **Node.js** ≥ 18 (tested on v24.18.0). Only `xlsx` and `jsdom` are needed (already `npm install`ed).

### First Run
1. Place the source Excel on Desktop as `CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx` (or `1785780680636_...xlsx`).
2. Double-click **`start-crm.cmd`** in `TerraFlow Dashboard/`.
   - It runs `node server.js`, prints `[DB] seeded from ...` on first run, then `[CRM] running at http://localhost:5871` and auto-opens the browser.
   - Keep the black console window open while working.
3. The CRM opens at `http://localhost:5871` with tasks view active. A green pulse `متصل · حفظ تلقائي` appears in the sidebar.

### Daily Workflow
- **Sidebar quick-adds**: `＋ إضافة عقار` / `＋ إضافة عميل` — or use `＋` buttons inside each view.
- **Ctrl+K**: global search — type a name, property code, or phone fragment → jump to its 360 modal.
- **Tasks** (`⏰`): check every morning — overdue calls show in red, due-today in amber. Click `📞` or `✓` to act.
- **Engine** (`🔎`): use *فلترة* for ad-hoc searches, or *مطابقة* tabs to generate ranked shortlists and WhatsApp the client in one click.
- **Calls**: log every phone call/visit immediately (the checkbox auto-creates/updates the follow-up file).
- **Follow-up board** (`📋`): drag cards between columns as deals progress; stale cards (>7 d without update) show a red border.
- **Reports** (`📈`): review funnels, employee leaderboard, and *الطلب بلا عرض* gaps weekly.

### Stopping
Close the browser tab, then close the `start-crm.cmd` console (or `Ctrl+C`). Data is already saved in `crm-data.json` — no extra save step.

### Updating the App
Replace `index.html` / `styles.css` / `app.js` / `server.js` / `lib/extract.js` with new versions, then restart via `start-crm.cmd`. `crm-data.json` is never overwritten unless you explicitly use *استيراد من الإكسل (استبدال)*.

---

## 11. Backup / Restore / Excel Round-Trip

| Action | Trigger | What happens |
|---|---|---|
| **Auto-save (DB)** | Every `POST /api/save`, `/delete`, `/bulk`, `/upload-photo`, etc. | `saveDb()` debounced 150 ms → atomic `crm-data.json.tmp` + rename. `meta.updatedAt` + `audit` entry updated. |
| **Auto-sync (DB → Excel)** | Same triggers, debounced 700 ms via `scheduleExcelSync()` → `writeLiveExcel()` | Rebuilds workbook via `buildWorkbook()` → writes `CRM_Export/TerraFlow_live.xlsx` (always) + mirrors to Desktop source `CRM_GPT_Immobilier...xlsx` with `.backup-YYYY-MM-DD.xlsx` if `mirrorToSource !== false`. Controlled by `GET/POST /api/settings { autoSyncExcel, mirrorToSource }` and Settings card toggles. |
| **Export Excel (manual)** | `GET /api/export.xlsx` (any export link) | Generates workbook with 5 sheets (§4), writes `CRM_Export/TerraFlow_CRM_YYYY-MM-DD.xlsx` and streams download. Dates as Excel serials. |
| **Backup JSON** | `GET /api/backup.json` (Settings) | Downloads `terraflow-backup-YYYY-MM-DD.json` — exact DB JSON. |
| **Restore JSON** | Settings file input `📂` → `POST /api/restore` | Replaces entire `db` (validates arrays exist), sets `updatedAt`, audit entry, saves file. **Confirm dialog.** |
| **Reseed (replace)** | `🔄 استيراد من الإكسل` → `POST /api/reseed` | Re-reads Desktop Excel via `extractFromExcel()`, assigns fresh `_rowId`s, replaces DB. **Confirm dialog — overwrites CRM-only records.** |
| **Merge (additive)** | `➕ دمج من الإكسل` | Reseeds, then loops over CRM-only records (those with `createdAt` and `id`/`name` absent from the new Excel) and re-inserts them via `POST /api/save` per record. Keeps both. |
| **Refresh static fallback** | `node build-data.js` or `refresh-dashboard.cmd` | Regenerates `data.js` from Excel — **does not touch `crm-data.json`**. Only matters for offline fallback. |

**Recommended routine:** Export Excel weekly + Backup JSON monthly. Before any reseed, download a backup JSON.

---

## 12. Keyboard Shortcuts & Theme

| Shortcut | Action |
|---|---|
| `Ctrl+K` / `⌘+K` | Open global search palette (also button `🔍 بحث شامل` in sidebar). Inside palette: `↑`/`↓` navigate, `Enter` open, `Escape` close. |
| `Escape` | Close modal or palette. |
| Sidebar 🌙/☀️ button | Toggle dark ↔ light theme. Persists in `localStorage.tf_theme`. Charts auto-re-render. |
| Table header click | Toggle sort asc/desc for that column (properties table). |

Light theme overrides (`body[data-theme="light"]`): `--bg #f2f5fb`, `--card #ffffff`, `--text #1c2440`, etc. Sidebar becomes white, chart titles turn dark.

Print: `@media print` hides sidebar/toasts/filters/pager, shows modal full-width on white background.

---

## 13. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `⚠️ لا يمكن الوصول... شغّل start-crm.cmd` banner + `غير متصل` | Server not running or port 5871 blocked | Close banner, double-click `start-crm.cmd`; ensure no other app uses 5871 (`netstat -ano \| findstr 5871`); check `server.log`. |
| `EADDRINUSE: address already in use :::5871` in console | Two server instances | `taskkill /F /IM node.exe` then re-run `start-crm.cmd`. |
| Property/client edits not saving (toast `فشل...`) | Server down mid-edit | Restart server; check `crm-data.json` is not read-only; check disk space. |
| `المعرف X مستخدم مسبقاً...` on save | Duplicate-ID guard | Change the `معرف العقار` field to a unique code, or leave empty for auto-generation. |
| Photos not showing / 413 error | File >6 MB or wrong format | Use JPG/PNG/WebP, compress or take a smaller photo; limit 6 MB decoded. |
| `Failed to create chart: can't acquire context` in tests | jsdom has no real canvas | Expected in automated tests only; charts work fine in real browsers. |
| `متصل` but charts blank | Chart.js failed to load | Ensure `chart.umd.min.js` present (206 944 B); hard-refresh `Ctrl+F5`. |
| Excel export has 0 rows | DB empty or corrupted | Restore from a `terraflow-backup-*.json` via Settings, or `POST /api/reseed` from source Excel. |
| `Body has already been read` in test scripts | Test called `response.json()` twice on same response | Fix test to read body only once per response. |
| Arabic shows as `????` in PowerShell tests | `Invoke-RestMethod` in PS 5.1 sends body as Latin-1 | Use Node `fetch` for API tests involving Arabic (as in `.api-test*.js`), or set `-ContentType "application/json; charset=utf-8"` with UTF-8 body. |

---

## 14. Tech Stack & Dependencies

| Layer | Tech | Notes |
|---|---|---|
| **Runtime** | Node.js 24 | Server + extraction; no framework (plain `http` module). |
| **Excel I/O** | `xlsx` (SheetJS) | Read source workbook, write exports. `XLSX.readFile`, `XLSX.utils.sheet_to_json`, `aoa_to_sheet`, `writeFile`, `read` (for Tests). |
| **Charts** | Chart.js 4.4.9 UMD | Bundled as `chart.umd.min.js`; 9 chart types (bar, doughnut, stacked). |
| **Tests** | `jsdom` | DOM simulation for smoke/UI tests (canvas stubbed). |
| **Frontend** | Vanilla JS (no framework) | `const App` object; `fetch` API; CSS variables; drag-drop via HTML5 DnD. |
| **Storage** | `crm-data.json` (file) + `localStorage` (theme `tf_theme`, employees `tf_employees`) | Atomic file writes; no browser DB. |
| **Styling** | Pure CSS | RTL (`dir="rtl"`), Segoe UI / Tahoma font stack, radial gradients, `backdrop-filter: blur`. |

**No build step.** Edit files, restart server, refresh browser.

---

*End of documentation — TerraFlow CRM v2.3 · Generated 2026-08-25 · All 18 tracked files documented.*

---

## 15. Changelog & Maintenance Log

| Date | Version | Change | Files |
|---|---|---|---|
| 2026-08-25 | 2.1 | Initial exhaustive docs covering all 18 files, 5 Excel sheets, 12 API endpoints, 9 views | `DOCS.md` created (47 395 B) |
| 2026-08-25 | 2.1.1 | Added maintenance policy: docs updated after every task | `DOCS.md` header + TOC |
| 2026-08-25 | 2.2 | **DB is truth — auto-sync to Excel:** every mutation debounces (700ms) a rebuild of `CRM_Export/TerraFlow_live.xlsx` + mirror to Desktop source with `.backup-YYYY-MM-DD.xlsx`; **every cell inline-editable** (double-click → input → Enter/Esc) on Properties table; new Settings card for sync toggles + `GET/POST /api/settings` | `server.js:8-12,26-52,74-120,220-280`, `app.js:500-566,568-610`, `index.html:288-320`, `styles.css:242-255`, `DOCS.md` |
| 2026-08-25 | 2.3 | **Every info editable inline:** Properties (location/area/price/owner/phone) + Clients (phone/location/details/notes) via double-click → textarea/input → `POST /api/save`; **Excel drag-drop import** (`POST /api/import-excel-file` base64 → merge); `POST /api/sync-now` force sync; extended `GET/POST /api/settings` + Settings sync card; architecture aligned to `New folder (2)/docs/ARCHITECTURE_PLAN.md` (Standard JSON truth, Excel as output adapter) | `server.js:8-80,230-350`, `app.js:595-650,649-685`, `index.html:296-315`, `styles.css:242-268`, `DOCS.md` |

**Policy going forward:** After any code/task (new view, API endpoint, file added/removed, or behavior change), this doc is updated in the same commit — version bumped (`2.1.x`), date refreshed, changelog row appended, and affected section(s) rewritten.

