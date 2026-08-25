import { h } from "./dom.js";
import { toJson } from "../core/format.js";
import { tagParts, prettifyLabel } from "../core/entity.js";

/* ---------- toast / clipboard ---------- */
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

/* ---------- band palette (TerraFlow tiers) ---------- */
export function tierOf(percent) {
  return percent >= 80 ? "strong" : percent >= 60 ? "good" : percent >= 40 ? "partial" : percent > 0 ? "weak" : "none";
}
const TIER_COLOR = { strong: "var(--success)", good: "var(--accent)", partial: "var(--warning)", weak: "var(--error)", none: "var(--border)" };

/* ---------- score ring ---------- */
export function scoreRing(percent, size = 64) {
  const p = Math.max(0, Math.min(100, Math.round(percent ?? 0)));
  const color = TIER_COLOR[tierOf(p)];
  return h("div", {
    class: "score-ring",
    style: `background:conic-gradient(${color} calc(${p} * 1%), var(--border) 0); border-radius:50%`,
    role: "img",
    "aria-label": `${p}% match`,
  },
    h("div", {
      class: "sr-num",
      style: `position:absolute;inset:5px;background:var(--bg-elevated);border-radius:50%;font-size:${Math.round(size / 4.2)}px`,
    }, String(p)),
  );
}

/* ---------- engine tags as chips ---------- */
export function tagChips(tags) {
  if (!tags || !tags.length) return null;
  return h("div", { class: "badges" }, tags.map((t) => {
    const { kind, text } = tagParts(t);
    const cls = kind === "good" ? "ok" : kind === "partial" ? "warn" : kind === "weak" ? "err" : "";
    return h("span", { class: `badge ${cls}`, dir: "auto" }, text);
  }));
}

/* ---------- component bars ---------- */
export function breakdownBars(breakdown = {}) {
  const entries = Object.entries(breakdown).slice(0, 6);
  if (!entries.length) return h("p", { style: "color:var(--text-3);font-size:12.5px" }, "No component breakdown for this item.");
  return h("div", { class: "mini-bars" }, entries.map(([k, v]) => {
    const pct = Math.max(0, Math.min(100, (Number(v) || 0) * 100));
    const color = TIER_COLOR[tierOf(pct)];
    return h("div", { class: "mb-row" },
      h("label", { dir: "auto", title: k }, prettifyLabel(k)),
      h("div", { class: "mb-track" }, h("div", { class: "mb-fill", style: `width:${pct}%;background:${color}` })),
      h("span", { class: "mb-val" }, `${Math.round(pct)}%`));
  }));
}

export function factorBars(factors = []) {
  if (!factors.length) return null;
  const max = Math.max(...factors.map((f) => Math.abs(f.contribution ?? 0)), 1e-9);
  return h("div", {}, factors.map((f) => {
    const w = (Math.abs(f.contribution ?? 0) / max) * 100;
    const pos = (f.contribution ?? 0) >= 0;
    return h("div", { class: "factor-row" },
      h("span", { class: "factor-name", title: f.feature }, prettifyLabel(String(f.feature).replace(/^.*?_/, ""))),
      h("div", { class: "factor-track" },
        h("div", { class: "factor-bar", style: `width:${w.toFixed(1)}%;background:${pos ? "var(--accent)" : "var(--error)"}` })),
      h("span", { class: "factor-val" }, (f.contribution ?? 0).toFixed(3)),
    );
  }));
}

/* ---------- attribute tiles / table ---------- */
export function fieldTiles(fields) {
  if (!fields.length) return null;
  return h("div", { class: "profile-grid" }, fields.map((f) =>
    h("div", { class: "pf" }, h("b", {}, f.label), h("span", { dir: "auto" }, f.value))));
}

export function attrTable(fields) {
  if (!fields.length) return h("p", { style: "color:var(--text-3);font-size:12.5px" }, "No additional details.");
  return h("dl", { class: "kv" },
    fields.map((f) => [h("dt", { dir: "auto" }, f.label), h("dd", { dir: "auto" }, f.value)]).flat());
}

/* ---------- modal ---------- */
export function closeModal() {
  document.getElementById("modalBack").classList.remove("open");
}

export function openModal(title, sections) {
  const back = document.getElementById("modalBack");
  const box = document.getElementById("modalBox");
  box.replaceChildren(
    h("button", { class: "m-close", onclick: closeModal, "aria-label": "close" }, "\u2715"),
    h("h3", { dir: "auto" }, title),
    ...sections.filter(Boolean),
  );
  back.classList.add("open");
  back.onclick = (e) => { if (e.target === back) closeModal(); };
  document.addEventListener("keydown", function esc(e) {
    if (e.key === "Escape") { closeModal(); document.removeEventListener("keydown", esc); }
  });
}

export function jsonSection(value) {
  return h("details", { class: "preview m-section" },
    h("summary", {}, "Engine data for this match"),
    h("pre", { class: "json" }, toJson(value)));
}
