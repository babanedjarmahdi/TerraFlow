/** Pure formatting + export helpers. No DOM, no fetch. */

export function fmtScore(s) {
  return typeof s === "number" ? s.toFixed(4) : "—";
}

export function fmtPercent(p) {
  return typeof p === "number" ? `${Math.round(p)}%` : "—";
}

export function fmtMs(ms) {
  if (typeof ms !== "number") return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`;
}

export function truncate(text, max = 60) {
  const t = String(text ?? "");
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

export function toJson(value, indent = 2) {
  try { return JSON.stringify(value, null, indent) ?? "null"; } catch { return String(value); }
}

/** CSV with proper quoting; values may contain commas, quotes, newlines, RTL text. */
export function toCsv(rows) {
  const esc = (v) => {
    let s;
    if (v === null || v === undefined) s = "";
    else if (typeof v === "object") s = JSON.stringify(v);
    else s = String(v);
    if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

export function resultsToCsv(result) {
  const header = ["rank", "target_id", "score", "percent", "tags", "breakdown"];
  const lines = result.items.map((it, i) => [
    i + 1,
    it.target_id,
    it.score,
    it.percent,
    (it.tags ?? []).join(" | "),
    it.breakdown ?? {},
  ]);
  return "\uFEFF" + toCsv([header, ...lines]); // BOM keeps Excel UTF-8 happy
}

export function download(filename, text, mime = "application/json") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
