/* Arabic text normalization + DZD price/area parsing.
 * Ported verbatim from legacy/match-engine.mjs — behavior locked by tests/golden-parity.test.ts. */

export const normalize = (s: unknown): string =>
  String(s ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ه\b/g, "ة")
    .toLowerCase();

export const norm = (s: unknown): string =>
  normalize(s).replace(/[^\p{L}\p{N}/., ]/gu, " ").replace(/\s+/g, " ").trim();

export const has = (hay: unknown, needle: unknown): boolean => norm(hay).includes(norm(needle));

export function parseNum(v: unknown): number | null {
  if (v == null) return null;
  const m = String(v).replace(/,/g, ".").match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

/* A number is a PRICE marker when followed by مليون/مليار/ملاين/الاف/ماكس/للمتر/M/B
 * (also swallows a preceding "NN/" range partner, e.g. "500/550مليون" or "40/42للمتر") */
export const PRICE_MARK = /(?:\d{1,4}\s*\/\s*)?\d+(?:[.,]\d+)?\s*(?:مليون|مليار|ملاين|الاف|ماكس|للمتر|في المتر|[mb]\b)/g;

/* JS \b never matches around Arabic letters → use م(?![ا-ي]) instead of م\b */
export const M_SUF = "م(?![ا-ي])|متر|متز|m\\b";

interface Range {
  min: number | null;
  max: number | null;
}
const swap = (r: Range): Range =>
  r.min != null && r.max != null && r.min > r.max ? { min: r.max, max: r.min } : r;

export function parseClientArea(details: string, locText = ""): Range | null {
  const d = " " + norm(details) + " ";
  const s = d.replace(PRICE_MARK, " ");
  void locText;

  const nums: number[] = [];
  let m =
    s.match(new RegExp("(\\d{2,4})\\s*/\\s*(\\d{2,4})\\s*(?:" + M_SUF + ")")) ||
    s.match(new RegExp("(\\d{2,4})\\s*الى\\s*(\\d{2,4})\\s*(?:" + M_SUF + ")?"));
  if (m) {
    return swap({ min: parseFloat(m[1]), max: parseFloat(m[2]) });
  }
  m = s.match(/(\d{2,4})\s*\/\s*(\d{2,4})/);
  if (m) return swap({ min: parseFloat(m[1]), max: parseFloat(m[2]) });

  const re = new RegExp("(\\d{2,4}(?:[.,]\\d{1,2})?)\\s*(?:" + M_SUF + ")", "g");
  while ((m = re.exec(s))) nums.push(parseFloat(m[1].replace(",", ".")));
  if (!nums.length) {
    const re2 = /(\d{2,4})/g;
    while ((m = re2.exec(s))) nums.push(parseFloat(m[1]));
  }
  const valid = nums.filter((n) => n >= 20 && n <= 2000);
  if (!valid.length) return null;
  if (/فوق|اكثر من|أكثر من|او اكثر|و اكثر/.test(s)) return swap({ min: Math.max(...valid), max: null });
  if (!new RegExp(M_SUF).test(s) && /ماكسيمون|ماكسيموم|ماكس|max/.test(s))
    return swap({ min: null, max: Math.max(...valid) });
  if (valid.length === 1) {
    const c = valid[0];
    return { min: c * 0.85, max: c * 1.25 };
  }
  return swap({ min: Math.min(...valid.slice(0, 3)), max: Math.max(...valid.slice(0, 3)) });
}

/* Price parsing (unit: million centimes = M) */
export interface PriceSpec {
  min?: number;
  max?: number;
  target?: number;
  perM?: number;
  any?: boolean;
}

export function parsePriceM(text: string | null | undefined): PriceSpec | null {
  const t = norm(text || "");
  if (!t || /سعر لا يهم|لا يهم/.test(t)) return { any: true };
  const out: PriceSpec = {};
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
  if (m) return { perM: parseFloat(m[1]) };
  m = t.match(/(\d+)\s*ماكس/);
  if (m) return { max: parseFloat(m[1]) };
  return null;
}

export const plausibleM = (v: number | null | undefined): boolean => v != null && v > 0 && v <= 3000;

export function parsePropPriceM(priceRaw: string | null | undefined): PriceSpec | null {
  const t = norm(priceRaw || "");
  let m = t.match(/^(\d+(?:[.-]\d+)?)\s*[-–]\s*(\d+(?:[.-]\d+)?)$/);
  if (m) {
    const min = parseFloat(m[1]), max = parseFloat(m[2]);
    return plausibleM(max) ? { min, max } : null;
  }
  m = t.match(/(\d+(?:[.]\d+)?)\s*m\b/);
  if (m) { const v = parseFloat(m[1]); return plausibleM(v) ? { target: v } : null; }
  m = t.match(/(\d+(?:[.]\d+)?)\s*b\b/);
  if (m) { const v = parseFloat(m[1]) * 100; return plausibleM(v) ? { target: v } : null; }
  m = t.match(/(\d+)\s*مليون/);
  if (m) { const v = parseFloat(m[1]); return plausibleM(v) ? { target: v } : null; }
  m = t.match(/(\d+)\s*مليار/);
  if (m) { const v = parseFloat(m[1]) * 100; return plausibleM(v) ? { target: v } : null; }
  return null;
}

export interface TypeSource {
  id: string;
  type: string | null;
  notes: string;
  loc: string;
}

export function inferType(p: TypeSource): string | null {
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
}

export const WANTS_CENTRAL_RE = /قريب من (المدينة|المرافق)|وسط|الطريق الرئيسي/;
