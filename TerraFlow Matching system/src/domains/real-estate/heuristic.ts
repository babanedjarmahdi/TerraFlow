/* Deterministic heuristic scorer — the mandatory cold-start ranker of this domain.
 * Ported verbatim from legacy/match-engine.mjs (weights 20/35/30/15 + hot-client bonus).
 * Locked byte-for-byte by tests/golden-parity.test.ts against the legacy data.js snapshot. */
import { norm, parseClientArea, parsePriceM, parsePropPriceM, inferType, WANTS_CENTRAL_RE } from "./text.ts";
import type { PriceSpec } from "./text.ts";
import { findExcluded, findPlaces } from "./gazetteer.ts";

export const WEIGHTS = { type: 20, loc: 35, area: 30, price: 15 };
export const HOT_STATUS = "مهتم جدا";
const COORD_RE = /^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/;

export interface ClientShape {
  type: string | null;
  status: string;
  locPref: string;
  details: string;
  places: Set<string>;
  excluded: Set<string>;
  wantsCentral: boolean;
  area: { min: number | null; max: number | null } | null;
  price: PriceSpec | null;
}

export interface PropShape {
  id: string;
  notes: string;
  loc: string;
  typeResolved: string | null;
  isCentral: boolean;
  places: Set<string>;
  area: number | null;
  price: PriceSpec | null;
}

export function buildPropShape(a: Record<string, unknown>): PropShape {
  const id = String(a.id ?? "");
  const notes = String(a.notes ?? "");
  const loc = String(a.loc ?? "");
  const type = a.type ? String(a.type) : null;
  const typeResolved = a.typeResolved ? String(a.typeResolved) : inferType({ id, type, notes, loc });
  const isCentral = typeof a.isCentral === "boolean" ? a.isCentral : COORD_RE.test(loc);
  const places =
    Array.isArray(a.places) && a.places.length > 0
      ? new Set(a.places.map(String))
      : findPlaces([loc, notes, typeResolved].filter(Boolean).join(" "));
  return {
    id,
    notes,
    loc,
    typeResolved,
    isCentral,
    places,
    area: a.area == null ? null : Number(a.area),
    price: (a.price as PriceSpec | undefined) ?? parsePropPriceM(String(a.priceRaw ?? "")),
  };
}

export function buildClientShape(a: Record<string, unknown>): ClientShape {
  const locPref = String(a.locPref ?? "");
  const details = String(a.details ?? "");
  const excluded = Array.isArray(a.excluded) ? new Set(a.excluded.map(String)) : findExcluded(locPref + " " + details);
  const allWanted = Array.isArray(a.places) && a.places.length > 0 ? new Set(a.places.map(String)) : findPlaces(locPref + " " + details);
  const places = new Set([...allWanted].filter((pl) => !excluded.has(pl)));
  return {
    type: a.type ? String(a.type) : null,
    status: String(a.status ?? "مهتم"),
    locPref,
    details,
    places,
    excluded,
    wantsCentral: WANTS_CENTRAL_RE.test(norm(locPref + " " + details)),
    area: (a.area as ClientShape["area"] | undefined) ?? parseClientArea(details, locPref),
    price: (a.price as PriceSpec | undefined) ?? parsePriceM(details),
  };
}

export function typeScore(clientType: string | null, propType: string | null): number {
  if (!clientType || !propType) return 0.55;
  const S = (a: string, b: string) => norm(a).includes(norm(b)) || norm(b).includes(norm(a));
  if (S(clientType, propType) || S(propType, clientType)) return 1;
  const ct = norm(clientType), pt = norm(propType);
  const table: Record<string, Record<string, number>> = {
    "منزل": { "منزل سومي فيني": 0.6, "سومي فيني افونسي": 0.6, "كركاس": 0.55, "محل + منزل": 0.45, "شقة": 0.6 },
    "منزل سومي فيني": { "منزل": 0.5, "كركاس": 0.7, "سومي فيني افونسي": 1 },
    "أرض": { "كركاس": 0.45 },
    "كراج": { "محل": 0.8, "محل تجاري": 0.85, "محل + منزل": 0.6 },
  };
  return (table[ct]?.[pt]) ?? (table[pt]?.[ct]) ?? 0.08;
}

export function locComponent(c: ClientShape, p: PropShape): { ls: number; lp: string[] } {
  let ls = 0.35;
  const lp: string[] = [];
  if (c.places.size === 0) {
    if (c.wantsCentral) {
      const nearRoad = /طريق|رئيسي|شارع/.test(norm(p.loc + " " + p.notes)) || p.isCentral;
      ls = nearRoad ? 0.85 : 0.4;
      if (nearRoad) lp.push("قريب من الطريق");
    } else { ls = 0.55; lp.push("بدون تحديد موقع"); }
  } else {
    const inter = [...c.places].filter((x) => p.places.has(x));
    const bad = [...c.excluded].filter((x) => p.places.has(x));
    if (bad.length && inter.length === 0) { ls = 0.05; lp.push("موقع مستبعد: " + bad.join("، ")); }
    else if (inter.length) {
      ls = 1 - Math.min(0.15, 0.05 * (c.places.size - inter.length));
      lp.push(inter.join("، "));
      if (inter.length > 1) ls = Math.min(1, ls + 0.05);
    } else if (p.isCentral && c.wantsCentral) { ls = 0.7; lp.push("قريب من المدينة"); }
    else if ([...c.places].includes("وسط المدينة") && p.isCentral) { ls = 0.75; lp.push("وسط المدينة / إحداثيات"); }
    else ls = 0.05;
  }
  return { ls, lp };
}

export function areaComponent(c: ClientShape, p: PropShape): { as: number; ap: string } {
  let as = 0.7, ap = "";
  if (c.area && p.area != null) {
    const { min, max } = c.area;
    const a = p.area;
    const lo = min ?? 0, hi = max ?? Infinity;
    if (a >= lo && a <= hi) { as = 1; ap = `${Math.round(lo)}–${isFinite(hi) ? Math.round(hi) : "+"} م² ✓`; }
    else if (min == null && a <= hi * 1.35) { as = 0.8; ap = `أقل قليلاً من الحد الأقصى ${Math.round(hi)} م²`; }
    else if (max == null && a >= lo * 0.8) { as = 0.8; ap = `قريبة من المطلوب ${Math.round(min)} م²+`; }
    else {
      const mid = isFinite(hi) ? (lo + hi) / 2 : lo;
      const dev = Math.abs(a - mid) / mid;
      as = dev <= 0.35 ? 0.55 : dev <= 0.75 ? 0.3 : 0.08;
      ap = `المطلوب ${Math.round(lo)}${isFinite(hi) ? "–" + Math.round(hi) : "+"} م² / المتوفر ${a} م²`;
    }
  } else if (!c.area) { as = 0.7; }
  return { as, ap };
}

export function priceComponent(c: ClientShape, p: PropShape): { ps: number; pp: string } {
  let ps = 0.7, pp = "";
  if ((c.price as PriceSpec | null)?.any || p.price == null) ps = 0.7;
  else if (c.price?.perM && p.price != null && p.area) {
    const perM = p.price.target != null ? p.price.target / p.area : null;
    const range = c.price.perM;
    if (perM == null) ps = 0.6;
    else if (perM <= range * 1.15) { ps = 1; pp = `${Math.round(perM)}M/م² ضمن الميزانية (${range}M/م²)`; }
    else if (perM <= range * 1.5) { ps = 0.5; pp = "أعلى قليلاً من الميزانية"; }
    else { ps = 0.1; pp = "يتجاوز الميزانية"; }
  } else if (c.price && p.price) {
    const v = p.price.target ?? (Number(p.price.min ?? NaN) + Number(p.price.max ?? NaN)) / 2;
    const cMid =
      c.price.target ??
      (Number(c.price.min ?? c.price.target ?? NaN) + Number(c.price.max ?? c.price.target ?? NaN)) / 2;
    if (cMid == null || v == null) ps = 0.6;
    else {
      const r = v / cMid;
      if (r <= 1.05) { ps = 1; pp = "ضمن الميزانية ✓"; }
      else if (r <= 1.25) { ps = 0.65; pp = "أعلى بنسبة قليلة"; }
      else if (r <= 1.6) { ps = 0.35; pp = "أعلى من الميزانية"; }
      else { ps = 0.08; pp = "يتجاوز الميزانية"; }
    }
  }
  return { ps, pp };
}

export interface HeuristicOut {
  percent: number;
  score: number;
  breakdown: { type: number; loc: number; area: number; price: number };
  tags: string[];
}

export function scoreMatch(c: ClientShape, p: PropShape): HeuristicOut {
  const ts = typeScore(c.type, p.typeResolved);
  const { ls, lp } = locComponent(c, p);
  const { as, ap } = areaComponent(c, p);
  const { ps, pp } = priceComponent(c, p);

  const total =
    ts * WEIGHTS.type + ls * WEIGHTS.loc + as * WEIGHTS.area + ps * WEIGHTS.price +
    (c.status === HOT_STATUS ? 2 : 0);

  const percent = Math.round(Math.max(0, Math.min(100, total)));
  return {
    percent,
    score: percent / 100,
    breakdown: { type: ts, loc: ls, area: as, price: ps },
    tags: [
      ts >= 0.95 ? "النوع مطابق" : ts >= 0.5 ? "نوع قريب" : "نوع مختلف",
      ...lp,
      ap,
      pp,
    ].filter(Boolean),
  };
}
