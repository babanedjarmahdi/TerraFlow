/** Pure entity-presentation helpers — decide how to display arbitrary documents
 * without knowing any domain semantics. No DOM, fully testable. */

const NOISE_KEY = /^(id|row|key|#|_.*|search.*|.*blob.*|.*(notes|note|comment|memo|description).*)$/i;
const TITLE_KEY = /(^|[_\s])(name|title|label|nom|fullname|full_name)$/i;

export function isNoiseKey(key) {
  return NOISE_KEY.test(String(key));
}

export function prettifyLabel(key) {
  return String(key)
    .replace(/[_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Choose the most human title available in an arbitrary document. */
export function pickTitle(doc) {
  if (!doc || typeof doc !== "object") return String(doc ?? "");
  const attrs = doc.attributes && typeof doc.attributes === "object" ? doc.attributes : doc;
  // 1st pass: explicit title-ish keys
  for (const [k, v] of Object.entries(attrs)) {
    if (TITLE_KEY.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  // 2nd pass: any reasonably short string value on a non-noise key
  for (const [k, v] of Object.entries(attrs)) {
    if (!isNoiseKey(k) && typeof v === "string" && v.trim().length >= 2 && v.length <= 90) return v.trim();
  }
  return doc.id ? String(doc.id) : "";
}

/** Compact attribute summary for cards: informative fields only, capped. */
export function attrSummary(doc, cap = 4) {
  if (!doc || typeof doc !== "object") return [];
  const attrs = doc.attributes && typeof doc.attributes === "object" ? doc.attributes : doc;
  const out = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (isNoiseKey(k)) continue;
    if (v === null || v === undefined || v === "" ) continue;
    let value;
    if (typeof v === "number" && Number.isFinite(v)) value = fmtNum(v);
    else if (typeof v === "string") {
      const t = v.trim();
      if (!t) continue;
      if (t.length > 40) continue; // long prose stays out of summaries
      value = t;
    } else if (Array.isArray(v)) {
      if (!v.length || v.length > 6) continue;
      value = v.map((x) => String(x)).join(" · ");
    } else continue;
    out.push({ key: k, label: prettifyLabel(k), value });
    if (out.length >= cap) break;
  }
  return out;
}

function fmtNum(n) {
  if (Number.isInteger(n)) return compact(n);
  return n.toFixed(2).replace(/\.?0+$/, "");
}
function compact(n) {
  const abs = Math.abs(n);
  if (abs >= 1e9) return trimZeros(n / 1e9) + "B";
  if (abs >= 1e6) return trimZeros(n / 1e6) + "M";
  if (abs >= 1e4) return trimZeros(n / 1e3) + "K"; // keep 1,000-style numbers literal
  return String(n);
}
function trimZeros(x) {
  return String(Number(x.toFixed(1))).replace(/\.0$/, "");
}

export function attrAll(doc) {
  if (!doc || typeof doc !== "object") return [];
  const attrs = doc.attributes && typeof doc.attributes === "object" ? doc.attributes : doc;
  return Object.entries(attrs)
    .filter(([k]) => !isNoiseKey(k))
    .map(([k, v]) => ({
      key: k,
      label: prettifyLabel(k),
      value: Array.isArray(v) ? v.join(" · ") : typeof v === "object" && v ? JSON.stringify(v) : String(v ?? ""),
    }));
}

/** Classify engine-provided tags by leading OR trailing symbol into good/partial/weak. */
export function tagParts(tag) {
  const t = String(tag ?? "");
  const lead = t.match(/^\s*(✓|\+|✔|~|-|–|✕|x|×)\s*(.*)$/i);
  if (lead) {
    const sym = lead[1].toLowerCase();
    const text = lead[2].trim() || t.trim();
    if (["✓", "+", "✔"].includes(sym)) return { kind: "good", text };
    if (sym === "~") return { kind: "partial", text };
    return { kind: "weak", text };
  }
  const tail = t.trim();
  const last = tail.slice(-1);
  if (last === "✓" || last === "✔") return { kind: "good", text: tail.slice(0, -1).trim() || tail };
  if (last === "✕" || last === "×") return { kind: "weak", text: tail.slice(0, -1).trim() || tail };
  return { kind: "neutral", text: t };
}

/** First engagement-type declared by a taxonomy (used to log real inspection events). */
export function engagementType(taxonomy = []) {
  const hit = taxonomy.find((t) => t.kind === "engagement");
  return hit ? hit.type : null;
}

export function scoreBand(percent) {
  if (percent >= 80) return "strong";
  if (percent >= 60) return "good";
  if (percent >= 40) return "partial";
  if (percent > 0) return "weak";
  return "none";
}
