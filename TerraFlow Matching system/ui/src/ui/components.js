import { h } from "./dom.js";
import { toJson, fmtScore } from "../core/format.js";

/* ---------- toast ---------- */
export function toast(message, kind = "") {
  const root = document.getElementById("toast-root");
  const el = h("div", { class: `toast ${kind}` }, message);
  root.append(el);
  setTimeout(() => el.remove(), 4200);
}

/* ---------- meta pills ---------- */
export function pill(label, value, cls = "") {
  return h("span", { class: `pill ${cls}` }, `${label} `, h("b", {}, value));
}

/* ---------- score bar cell ---------- */
export function scoreBar(score) {
  const pct = Math.max(0, Math.min(100, (score ?? 0) * 100));
  return h("div", { class: "bar-wrap" },
    h("div", { class: "bar-track" }, h("div", { class: "bar-fill", style: `width:${pct.toFixed(1)}%` })),
    h("div", { class: "bar-label" }, fmtScore(score)),
  );
}

export function chips(values) {
  return h("div", { class: "chips" }, (values ?? []).map((t) =>
    h("span", { class: "chip", dir: "auto", title: t }, t)));
}

/* ---------- factor bars (signed contributions) ---------- */
export function factorChart(factors = []) {
  if (!factors.length) return h("p", { class: "hint" }, "no factor data (model-served items only)");
  const maxAbs = Math.max(...factors.map((f) => Math.abs(f.contribution)), 1e-9);
  return h("div", {}, factors.map((f) => {
    const frac = Math.abs(f.contribution) / maxAbs;
    const pos = f.contribution >= 0;
    const bar = h("div", {
      class: "factor-bar",
      style: pos
        ? `left:50%;width:${(frac * 50).toFixed(2)}%;background:var(--good)`
        : `right:50%;width:${(frac * 50).toFixed(2)}%;background:var(--bad)`,
    });
    return h("div", { class: "factor-row" },
      h("span", { class: "factor-name", title: f.feature, dir: "auto" }, f.feature),
      h("div", { class: "factor-track" }, h("div", { class: "factor-zero" }), bar),
      h("span", { class: "factor-val" }, f.contribution.toFixed(3)),
    );
  }));
}

/* ---------- breakdown mini bars ---------- */
export function breakdownList(breakdown = {}) {
  const entries = Object.entries(breakdown);
  if (!entries.length) return h("p", { class: "hint" }, "no breakdown provided");
  return h("div", {}, entries.map(([k, v]) => h("div", { class: "factor-row" },
    h("span", { class: "factor-name", dir: "auto", title: k }, k),
    h("div", { class: "factor-track" },
      h("div", { class: "factor-bar", style: `left:0;width:${Math.min(100, Math.max(0, v * 100)).toFixed(1)}%;background:var(--accent)` })),
    h("span", { class: "factor-val" }, typeof v === "number" ? v.toFixed(2) : String(v)),
  )));
}

/* ---------- drawer ---------- */
export function closeDrawer() {
  document.getElementById("drawer-root").replaceChildren();
}

export function openDrawer({ title, sections }) {
  closeDrawer();
  const scrim = h("div", { class: "drawer-scrim", onclick: closeDrawer });
  const drawer = h("aside", { class: "drawer", role: "dialog", "aria-label": title },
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

export function jsonSection(title, value) {
  return h("div", { class: "drawer-section" },
    h("h4", {}, title),
    h("pre", { class: "json" }, toJson(value)),
  );
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied to clipboard", "ok");
  } catch {
    // fallback for non-secure contexts
    const ta = h("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    toast(ok ? "Copied to clipboard" : "Copy failed — select manually", ok ? "ok" : "err");
  }
}
