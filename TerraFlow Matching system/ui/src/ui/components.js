import { h } from "./dom.js";
import { toJson } from "../core/format.js";
import { tagParts } from "../core/entity.js";

/* ---------- toast ---------- */
export function toast(message, kind = "") {
  const root = document.getElementById("toast-root");
  const el = h("div", { class: `toast ${kind}` }, message);
  root.append(el);
  setTimeout(() => el.remove(), 4200);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied", "ok");
  } catch {
    const ta = h("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/* ---------- score ring ---------- */
const BAND_COLOR = { strong: "var(--good)", good: "#7bc86c", partial: "var(--warn)", weak: "var(--text-faint)", none: "var(--line)" };
export function scoreRing(percent, size = 64) {
  const p = Math.max(0, Math.min(100, percent ?? 0));
  const color = BAND_COLOR[percent >= 80 ? "strong" : percent >= 60 ? "good" : percent >= 40 ? "partial" : percent > 0 ? "weak" : "none"];
  return h("div", {
    class: "score-ring",
    style: `--pct:${p};--ring:${color};width:${size}px;height:${size}px;font-size:${Math.round(size / 4)}px`,
    role: "img",
    "aria-label": `${Math.round(p)}% match`,
  }, h("span", {}, `${Math.round(p)}%`));
}

/* ---------- why-list from real engine tags ---------- */
export function whyList(tags) {
  if (!tags || !tags.length) return null;
  return h("ul", { class: "why-list" }, tags.map((t) => {
    const { kind, text } = tagParts(t);
    const icon = kind === "good" ? "✓" : kind === "partial" ? "~" : kind === "weak" ? "✕" : "•";
    return h("li", { class: `why-${kind}`, dir: "auto" }, h("span", { class: "why-icon" }, icon), h("span", {}, text));
  }));
}

/* ---------- component bars (labels come from engine response keys) ---------- */
import { prettifyLabel } from "../core/entity.js";
export function breakdownBars(breakdown = {}) {
  const entries = Object.entries(breakdown);
  if (!entries.length) return h("p", { class: "hint" }, "The engine did not provide a component breakdown for this item.");
  return h("div", { class: "bd-list" }, entries.map(([k, v]) =>
    h("div", { class: "factor-row" },
      h("span", { class: "factor-name", dir: "auto", title: k }, prettifyLabel(k)),
      h("div", { class: "factor-track" },
        h("div", { class: "factor-bar", style: `left:0;width:${Math.min(100, Math.max(0, v * 100)).toFixed(1)}%;background:${BAND_COLOR[v >= .8 ? "strong" : v >= .6 ? "good" : v >= .4 ? "partial" : "weak"]}` })),
      h("span", { class: "factor-val" }, typeof v === "number" ? Math.round(v * 100) + "%" : String(v)),
    )));
}

/* ---------- attribute table ---------- */
export function attrTable(fields) {
  if (!fields.length) return h("p", { class: "hint" }, "No additional details available.");
  return h("dl", { class: "kv" },
    fields.map((f) => [h("dt", { dir: "auto" }, f.label), h("dd", { dir: "auto" }, f.value)]).flat());
}

/* ---------- drawer ---------- */
export function closeDrawer() {
  document.getElementById("drawer-root").replaceChildren();
}

export function openDrawer(title, sections) {
  closeDrawer();
  const scrim = h("div", { class: "drawer-scrim", onclick: closeDrawer });
  const drawer = h("aside", { class: "drawer", role: "dialog", "aria-label": String(title) },
    h("div", { class: "drawer-head" },
      h("h3", { dir: "auto" }, title),
      h("button", { class: "ghost", onclick: closeDrawer }, "Close"),
    ),
    h("div", { class: "drawer-body" }, sections),
  );
  document.getElementById("drawer-root").append(scrim, drawer);
  document.addEventListener("keydown", function esc(e) {
    if (e.key === "Escape") { closeDrawer(); document.removeEventListener("keydown", esc); }
  });
}

export function jsonSection(value) {
  return h("details", { class: "preview" },
    h("summary", {}, "engine data for this item"),
    h("pre", { class: "json", style: "margin-top:8px" }, toJson(value)));
}
