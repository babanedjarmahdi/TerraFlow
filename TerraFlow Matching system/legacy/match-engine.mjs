// Match engine: reads CRM Excel (العقارات + العملاء), scores every
// property against every client, and emits data.js for the website.
let ExcelJS;
try {
  ExcelJS = (await import(
    "file:///C:/Users/USER/Desktop/CRM_PRO/New%20folder%20(2)/node_modules/exceljs/lib/exceljs.nodejs.js"
  )).default;
} catch {
  ExcelJS = (await import("exceljs")).default;
}
import { writeFileSync } from "fs";
import path from "path";

const XLSX = process.argv[2] || "C:/Users/USER/Desktop/CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx";
const OUT = process.argv[3] || path.join(process.cwd(), "data.js");

/* ---------------- Arabic text utils ---------------- */
const normalize = (s) =>
  String(s ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "") // diacritics + tatweel
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ه\b/g, "ة") // unify word-final ه/ة both ways via next line
    .toLowerCase();

const norm = (s) => normalize(s).replace(/[^\p{L}\p{N}/., ]/gu, " ").replace(/\s+/g, " ").trim();
const has = (hay, needle) => norm(hay).includes(norm(needle));

/* ---------------- Place gazetteer ---------------- */
// canonical -> alias patterns (normalized)
const PLACES = {
  "صالوحة": ["صالوحة"],
  "شعبة بكة": ["شعبه بکه", "شعبة بكة", "شعبه بكة", "شعبة بكه"],
  "عبازة": ["عبازة", "عبازه"],
  "لازون": ["لازون", "لزون", "لازون عبازة"],
  "التوزوز": ["التوزوز", "توزوز", "التونزوز", "تونزوز", "التزوز"],
  "أوجرينت": ["اوجرينت", "اوجرينت"],
  "بوشمجان": ["بوشمجان", "بوشكجان"],
  "اتجامن": ["اتجامن", "اجامن"],
  "الشواهين": ["الشواهين", "شواهين"],
  "عوقبة": ["عوقبة", "عقبة"],
  "عطروش": ["عطروش"],
  "قاردباش": ["قاردباش", "غاردباش"],
  "اغوزة": ["اغوزة", "غوزة"],
  "بابانشاشة": ["بابانشاشة", "باب انشاشة"],
  "الأحباس": ["احباس", "الاحباس"],
  "بابسعد": ["بابسعد", "باب سعد"],
  "بين جبلين": ["بن جبلين", "بين جبلين", "بينجبلين"],
  "توغريفت": ["توغريفت", "توغريفت التوزوز"],
  "لشبور": ["لشبور"],
  "بايزي": ["بايزي"],
  "اخلخال": ["اخلخال", "اخلال"],
  "الغفران": ["الغفران", "غفران"],
  "أت نوح": ["ات نوح", "اتنوح"],
  "كركورة": ["كركورة", "كركاسه"],
  "معراض": ["معراض"],
  "الحمرية": ["الحمرية", "حمرية"],
  "أغرم": ["اغرم"],
  "بلغنم": ["بلغنم"],
  "إيولاولن": ["ايولاولن"],
  "توريرت": ["توريرت"],
  "الواد": ["الواد", "مطله علي الواد", "فوق الواد"],
  "وسط المدينة": ["وسط المدينة", "المدينة", "هنا"],
};

function findPlaces(text, excluded = new Set()) {
  const t = " " + norm(text) + " ";
  const found = [];
  for (const [canon, aliases] of Object.entries(PLACES)) {
    if ([...excluded].some((e) => e === canon)) continue;
    if (aliases.some((a) => t.includes(" " + norm(a)) || t.includes(norm(a)))) found.push(canon);
  }
  return found;
}

// client may say "ماعدى شعبة بكة" => excluded areas
function findExcluded(text) {
  const ex = new Set();
  const m = norm(text).match(/ماعد[يى]\s+(.*)/);
  if (!m) return ex;
  for (const [canon, aliases] of Object.entries(PLACES)) {
    if (aliases.some((a) => m[1].includes(norm(a)))) ex.add(canon);
  }
  return ex;
}

/* ---------------- Area parsing ---------------- */
// A number is a PRICE marker when followed by مليون/مليار/ملاين/الاف/ماكس/للمتر/M/B
// (also swallows a preceding "NN/" range partner, e.g. "500/550مليون" or "40/42للمتر")
const PRICE_MARK = /(?:\d{1,4}\s*\/\s*)?\d+(?:[.,]\d+)?\s*(?:مليون|مليار|ملاين|الاف|ماكس|للمتر|في المتر|[mb]\b)/g;

function parseClientArea(details, locText = "") {
  const d = " " + norm(details) + " ";
  // blank out price-marked numbers so they can't pollute area detection
  const s = d.replace(PRICE_MARK, " ");

  const nums = [];
  const swap = (r) => (r.min != null && r.max != null && r.min > r.max ? { min: r.max, max: r.min } : r);
  // NOTE: JS \b never matches around Arabic letters → use م(?![ا-ي]) instead of م\b
  const M_SUF = "م(?![ا-ي])|متر|متز|m\\b";
  // 1) explicit range "بين 80/150م" or "90الى 120م"
  let m = s.match(new RegExp("(\\d{2,4})\\s*/\\s*(\\d{2,4})\\s*(?:" + M_SUF + ")"))
        || s.match(new RegExp("(\\d{2,4})\\s*الى\\s*(\\d{2,4})\\s*(?:" + M_SUF + ")?"));
  if (m) {
    return swap({ min: parseFloat(m[1]), max: parseFloat(m[2]) });
  }
  // 2) bare slash range "100/150" or "550/600" (price-marked ones already blanked)
  m = s.match(/(\d{2,4})\s*\/\s*(\d{2,4})/);
  if (m) return swap({ min: parseFloat(m[1]), max: parseFloat(m[2]) });
  // 3) explicit "90م" / "200 متر"
  const re = new RegExp("(\\d{2,4}(?:[.,]\\d{1,2})?)\\s*(?:" + M_SUF + ")", "g");
  while ((m = re.exec(s))) nums.push(parseFloat(m[1].replace(",", ".")));
  // 4) bare number fallback "120" (only if no م-marked number found)
  if (!nums.length) {
    const re2 = /(\d{2,4})/g;
    while ((m = re2.exec(s))) nums.push(parseFloat(m[1]));
  }
  const valid = nums.filter((n) => n >= 20 && n <= 2000);
  if (!valid.length) return null;
  if (/فوق|اكثر من|أكثر من|او اكثر|و اكثر/.test(s)) return swap({ min: Math.max(...valid), max: null });
  if (!new RegExp(M_SUF).test(s) && /ماكسيمون|ماكسيموم|ماكس|max/.test(s))
    return swap({ min: null, max: Math.max(...valid) }); // ماكس only when no explicit م-number exists
  if (valid.length === 1) {
    const c = valid[0];
    return { min: c * 0.85, max: c * 1.25 };
  }
  return swap({ min: Math.min(...valid.slice(0, 3)), max: Math.max(...valid.slice(0, 3)) });
}

function parseNum(v) {
  if (v == null) return null;
  const m = String(v).replace(/,/g, ".").match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

/* ---------------- Price parsing (unit: million centimes = M) ---------------- */
function parsePriceM(text) {
  const t = norm(text || "");
  if (!t || /سعر لا يهم|لا يهم/.test(t)) return { any: true };
  const out = {};
  let m = t.match(/(\d+[./]?\d*)\s*\/\s*(\d+[./]?\d*)\s*(مليون|مليار|ملیون)?/);
  if (m && /(مليون|مليار|ملیون|m\b)/.test(t)) {
    out.min = parseFloat(m[1].replace(".", ""));
    out.max = parseFloat(m[2].replace(".", ""));
    if (/مليار/.test(m[3] || t)) { out.min *= 100; out.max *= 100; }
    return out;
  }
  m = t.match(/(\d+[./]\d+|\d+)\s*(مليون|مليار|ملیون|m\b|b\b)/);
  if (m) {
    let v = parseFloat(m[1].replace(".", ""));
    if (/مليار|b\b/.test(m[2])) v *= 100;
    if (/ماكس/.test(t)) { out.max = v; } else { out.target = v; }
    return out;
  }
  m = t.match(/(\d+)\s*ملاين\s*للمتر/) || t.match(/(\d+)\s*الاف\s*للمتر/);
  if (m) return { perM: parseFloat(m[1]) }; // million centimes per m²
  m = t.match(/(\d+)\s*ماكس/); // "950 ماكسيمون" (no مليون word)
  if (m) return { max: parseFloat(m[1]) };
  return null;
}

const plausibleM = (v) => (v != null && v > 0 && v <= 3000); // max ~3B centimes

function propPriceM(p) {
  const raw = p.priceRaw || "";
  const t = norm(raw);
  let m = t.match(/^(\d+(?:[.-]\d+)?)\s*[-–]\s*(\d+(?:[.-]\d+)?)$/);
  if (m) {
    const min = parseFloat(m[1]), max = parseFloat(m[2]);
    return plausibleM(max) ? { min, max } : null; // "35000 - 40000" is garbage → ignore
  }
  m = t.match(/(\d+(?:[.]\d+)?)\s*m\b/);
  if (m) { const v = parseFloat(m[1]); return plausibleM(v) ? { target: v } : null; }
  m = t.match(/(\d+(?:[.]\d+)?)\s*b\b/);
  if (m) { const v = parseFloat(m[1]) * 100; return plausibleM(v) ? { target: v } : null; }
  m = t.match(/(\d+)\s*مليون/);
  if (m) { const v = parseFloat(m[1]); return plausibleM(v) ? { target: v } : null; }
  m = t.match(/(\d+)\s*مليار/);
  if (m) { const v = parseFloat(m[1]) * 100; return plausibleM(v) ? { target: v } : null; }
  return null; // unparseable
}

/* ---------------- Type handling ---------------- */
const inferType = (p) => {
  if (p.type) return p.type;
  const blob = norm(p.id + " " + p.notes + " " + p.loc);
  if (/سومي فيني|افونسي/.test(blob)) return "منزل سومي فيني";
  if (/قراج|كراج/.test(blob)) return "كراج";
  if (/محل تجاري/.test(blob)) return "محل تجاري";
  if (/محل/.test(blob)) return "محل";
  if (/شقه|شقة/.test(blob)) return "شقة";
  if (/^h/i.test(p.id)) return "منزل";
  if (/^l/i.test(p.id)) return "أرض";
  if (/^k/i.test(p.id)) return "كركاس";
  if (/ارض|غابة|مشجرة|احراش/.test(blob)) return "أرض";
  if (/منزل|دار |غرف|دور|طابق|اكاف/.test(blob)) return "منزل";
  return null;
};

function typeScore(clientType, propType) {
  if (!clientType || !propType) return 0.55; // unknown → neutral
  const S = (a, b) => norm(a).includes(norm(b)) || norm(b).includes(norm(a));
  if (S(clientType, propType) || S(propType, clientType)) return 1;
  const ct = norm(clientType), pt = norm(propType);
  const table = {
    "منزل": { "منزل سومي فيني": 0.6, "سومي فيني افونسي": 0.6, "كركاس": 0.55, "محل + منزل": 0.45, "شقة": 0.6 },
    "منزل سومي فيني": { "منزل": 0.5, "كركاس": 0.7, "سومي فيني افونسي": 1 },
    "أرض": { "كركاس": 0.45 },
    "كراج": { "محل": 0.8, "محل تجاري": 0.85, "محل + منزل": 0.6 },
  };
  return (table[ct] && table[ct][pt]) || (table[pt] && table[pt][ct]) || 0.08;
}

/* ---------------- Scoring ---------------- */
const WEIGHTS = { type: 20, loc: 35, area: 30, price: 15 };

function scoreMatch(client, prop) {
  const reasons = [];

  // TYPE
  const ts = typeScore(client.type, prop.typeResolved);

  // LOCATION
  let ls = 0.35, lp = [];
  if (client.places.size === 0) {
    if (client.wantsCentral) {
      const nearRoad = /طريق|رئيسي|شارع/.test(norm(prop.loc + " " + prop.notes)) || prop.isCentral;
      ls = nearRoad ? 0.85 : 0.4;
      if (nearRoad) lp.push("قريب من الطريق");
    } else { ls = 0.55; lp.push("بدون تحديد موقع"); }
  } else {
    const inter = [...client.places].filter((x) => prop.places.has(x));
    const bad = [...client.excluded].filter((x) => prop.places.has(x));
    if (bad.length && inter.length === 0) { ls = 0.05; lp.push("موقع مستبعد: " + bad.join("، ")); }
    else if (inter.length) {
      ls = 1 - Math.min(0.15, 0.05 * (client.places.size - inter.length));
      lp.push(inter.join("، "));
      if (inter.length > 1) ls = Math.min(1, ls + 0.05);
    } else if (prop.isCentral && client.wantsCentral) { ls = 0.7; lp.push("قريب من المدينة"); }
    else if ([...client.places].includes("وسط المدينة") && prop.isCentral) { ls = 0.75; lp.push("وسط المدينة / إحداثيات"); }
    else ls = 0.05;
  }

  // AREA
  let as_ = 0.7, ap = "";
  if (client.area && prop.area != null) {
    const { min, max } = client.area;
    const a = prop.area;
    const lo = min ?? 0, hi = max ?? Infinity;
    if (a >= lo && a <= hi) { as_ = 1; ap = `${Math.round(lo)}–${isFinite(hi) ? Math.round(hi) : "+"} م² ✓`; }
    else if (min == null && a <= hi * 1.35) { as_ = 0.8; ap = `أقل قليلاً من الحد الأقصى ${Math.round(hi)} م²`; }
    else if (max == null && a >= lo * 0.8) { as_ = 0.8; ap = `قريبة من المطلوب ${Math.round(min)} م²+`; }
    else {
      const mid = isFinite(hi) ? (lo + hi) / 2 : lo;
      const dev = Math.abs(a - mid) / mid;
      as_ = dev <= 0.35 ? 0.55 : dev <= 0.75 ? 0.3 : 0.08;
      ap = `المطلوب ${Math.round(lo)}${isFinite(hi) ? "–" + Math.round(hi) : "+"} م² / المتوفر ${a} م²`;
    }
  } else if (!client.area) { as_ = 0.7; }

  // PRICE
  let ps = 0.7, pp = "";
  if (client.price?.any || prop.price == null) ps = 0.7;
  else if (client.price?.perM && prop.price != null && prop.area) {
    const perM = prop.price.target != null ? prop.price.target / prop.area : null;
    const range = client.price.perM;
    if (perM == null) ps = 0.6;
    else if (perM <= range * 1.15) { ps = 1; pp = `${Math.round(perM)}M/م² ضمن الميزانية (${range}M/م²)`; }
    else if (perM <= range * 1.5) { ps = 0.5; pp = "أعلى قليلاً من الميزانية"; }
    else { ps = 0.1; pp = "يتجاوز الميزانية"; }
  } else if (client.price && prop.price) {
    const c = client.price, v = prop.price.target ?? ((prop.price.min + prop.price.max) / 2);
    const cMid = c.target ?? ((c.min ?? c.target) + (c.max ?? c.target)) / 2;
    if (cMid == null || v == null) ps = 0.6;
    else {
      const r = v / cMid;
      if (r <= 1.05) { ps = 1; pp = "ضمن الميزانية ✓"; }
      else if (r <= 1.25) { ps = 0.65; pp = "أعلى بنسبة قليلة"; }
      else if (r <= 1.6) { ps = 0.35; pp = "أعلى من الميزانية"; }
      else { ps = 0.08; pp = "يتجاوز الميزانية"; }
    }
  }

  const total =
    ts * WEIGHTS.type + ls * WEIGHTS.loc + as_ * WEIGHTS.area + ps * WEIGHTS.price +
    (client.status === "مهتم جدا" ? 2 : 0);

  return {
    percent: Math.round(Math.max(0, Math.min(100, total))),
    breakdown: { type: ts, loc: ls, area: as_, price: ps },
    tags: [
      ts >= 0.95 ? "النوع مطابق" : ts >= 0.5 ? "نوع قريب" : "نوع مختلف",
      ...lp,
      ap,
      pp,
    ].filter(Boolean),
  };
}

/* ---------------- Main ---------------- */
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(XLSX);

const wsP = wb.getWorksheet("العقارات");
const wsC = wb.getWorksheet("العملاء");

const properties = [];
for (let r = 4; r <= wsP.rowCount; r++) {
  const row = wsP.getRow(r);
  const id = row.getCell(1).value;
  if (id == null || String(id).trim() === "") continue;
  const p = {
    id: String(id).trim(),
    type: row.getCell(2).value ? String(row.getCell(2).value).trim() : null,
    status: row.getCell(3).value ? String(row.getCell(3).value).trim() : "",
    loc: row.getCell(4).value ? String(row.getCell(4).value).trim() : "",
    area: parseNum(row.getCell(5).value),
    priceRaw: row.getCell(6).value ? String(row.getCell(6).value).trim() : "",
    owner: row.getCell(7).value ? String(row.getCell(7).value).trim() : "",
    seller: row.getCell(8).value ? String(row.getCell(8).value).trim() : "",
    phone: row.getCell(9).value ? String(row.getCell(9).value).trim() : "",
    notes: row.getCell(10).value ? String(row.getCell(10).value).trim() : "",
    dateAdded: row.getCell(11).value ? String(row.getCell(11).value).slice(0, 15) : "",
    coords: row.getCell(15).value ? String(row.getCell(15).value).trim() : "",
    row: r,
  };
  if (!p.notes && !p.loc && !p.owner && p.id === "?0") continue; // empty filler rows
  p.typeResolved = inferType(p);
  const coordMatch = /^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(p.loc);
  p.isCentral = coordMatch;
  p.places = new Set(findPlaces([p.loc, p.notes, p.typeResolved].join(" ")));
  p.price = propPriceM(p);
  p.searchBlob = norm([p.id, p.type, p.loc, p.owner, p.notes, p.priceRaw].join(" "));
  properties.push(p);
}

const clients = [];
for (let r = 4; r <= wsC.rowCount; r++) {
  const row = wsC.getRow(r);
  const name = row.getCell(1).value;
  if (name == null || String(name).trim() === "") continue;
  const locPref = row.getCell(4).value ? String(row.getCell(4).value).trim() : "";
  const details = row.getCell(5).value ? String(row.getCell(5).value).trim() : "";
  const excluded = findExcluded(locPref + " " + details);
  const placesRaw = findPlaces(locPref + " " + details);
  const wantsCentral = /قريب من (المدينة|المرافق)|وسط|الطريق الرئيسي/.test(norm(locPref + " " + details));
  const c = {
    name: String(name).trim(),
    phone: row.getCell(2).value ? String(row.getCell(2).value).trim() : "",
    type: row.getCell(3).value ? String(row.getCell(3).value).trim() : null,
    locPref,
    details,
    status: row.getCell(6).value ? String(row.getCell(6).value).trim() : "مهتم",
    dateReg: row.getCell(7).value ? String(row.getCell(7).value).slice(0, 15) : "",
    extraNotes: row.getCell(8).value ? String(row.getCell(8).value).trim() : "",
    row: r,
    places: new Set(placesRaw.filter((pl) => !excluded.has(pl))), // "ماعدى X" must not count as a positive match
    excluded,
    excluded,
    wantsCentral,
    area: parseClientArea(details, locPref),
    price: parsePriceM(details),
    searchBlob: norm(name + " " + locPref + " " + details),
  };
  c.areaReqLabel = c.area
    ? `${c.area.min != null ? Math.round(c.area.min) : "؟"} – ${c.area.max != null ? Math.round(c.area.max) : "+"} م²`
    : null;
  clients.push(c);
}

// Score every pair
const results = clients.map((c) => {
  const matches = properties
    .map((p) => ({ prop: p, ...scoreMatch(c, p) }))
    .filter((m) => m.percent >= 30)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 80)
    .map((m) => ({
      key: m.prop.id + "#" + m.prop.row,
      id: m.prop.id, row: m.prop.row, percent: m.percent,
      breakdown: m.breakdown, tags: m.tags,
    }));
  const byId = new Map(matches.map((m) => [m.key, m]));
  return {
    name: c.name, phone: c.phone, type: c.type, locPref: c.locPref,
    details: c.details, status: c.status, dateReg: c.dateReg,
    extraNotes: c.extraNotes, row: c.row, areaReqLabel: c.areaReqLabel,
    matches, topPercent: matches.length ? matches[0].percent : 0,
  };
});

const propIndex = Object.fromEntries(properties.map((p) => [p.id, p]));

const payload = {
  generatedAt: new Date().toISOString(),
  sourceFile: path.basename(XLSX),
  counts: { properties: properties.length, clients: clients.length },
  tiers: [
    { key: "excellent", label: "مطابقة ممتازة", min: 80, max: 100, color: "#16a34a" },
    { key: "good", label: "مطابقة جيدة جداً", min: 65, max: 79, color: "#0891b2" },
    { key: "medium", label: "مطابقة متوسطة", min: 50, max: 64, color: "#d97706" },
    { key: "low", label: "مطابقة ضعيفة", min: 30, max: 49, color: "#dc2626" },
  ],
  clients: results.map(({ matchMap, ...rest }) => rest),
  properties,
};

writeFileSync(
  OUT,
  "// Auto-generated by match-engine.mjs — do not edit\nwindow.MATCH_DATA = " +
    JSON.stringify(payload) +
    ";",
  "utf8"
);

console.log(`Properties: ${properties.length} | Clients: ${clients.length}`);
results.forEach((c) =>
  console.log(
    `${c.name.padEnd(24)} top=${String(c.topPercent).padStart(3)}% matches=${c.matches.length} (${c.matches.filter(m=>m.percent>=80).length} excellent)`
  )
);
