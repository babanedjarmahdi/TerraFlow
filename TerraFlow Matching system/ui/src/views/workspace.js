import { h } from "../ui/dom.js";
import {
  toast, scoreRing, tagChips, breakdownBars, factorBars,
  fieldTiles, attrTable, openModal, jsonSection, copyText, tierOf,
} from "../ui/components.js";
import { pickTitle, attrSummary, attrAll, engagementType } from "../core/entity.js";
import { emptyForm, validate } from "../core/request.js";
import { download, toJson } from "../core/format.js";
import { load, save } from "../core/store.js";

const TIER_LABEL = { strong: "Excellent", good: "Strong", partial: "Possible", weak: "Weak", none: "Weak" };

/**
 * One-page workflow driven entirely by the domain descriptor:
 *   sidebar ① pick a source entry · profile + toolbar ② what to look for · results grid ③ live.
 * Works for ANY domain — no real-estate knowledge lives here.
 */
export function renderWorkspace(app) {
  const d = app.descriptor;
  document.getElementById("sideTitle").textContent =
    `Pick ${d.source_type}`.replace(/^\w/, (c) => c.toUpperCase());
  document.getElementById("sideSearch").placeholder = `Search ${d.source_type}s…`;

  const storeKey = `lab.${app.domain}`;
  const form = Object.assign(emptyForm(), load(storeKey, {}));
  let sources = load(`sources.${app.domain}`, []);
  let selected = null;
  let tracked = new Set();
  let runSeq = 0;
  let rerunTimer = null;

  /* ================= sidebar list ================= */
  const listEl = document.getElementById("sideList");
  const searchEl = document.getElementById("sideSearch");
  searchEl.oninput = () => paintList();

  function paintList() {
    const q = searchEl.value.trim().toLowerCase();
    const items = q ? sources.filter((s) => JSON.stringify(s).toLowerCase().includes(q)) : sources;
    listEl.replaceChildren(...(items.length
      ? items.slice(0, 80).map((doc) => h("button", {
          class: `nav-item${selected && selected.id === doc.id ? " active" : ""}`,
          type: "button",
          onclick: () => selectSource(doc),
        },
          h("div", { class: "ni-info" },
            h("div", { class: "ni-name", dir: "auto" }, pickTitle(doc)),
            h("div", { class: "ni-meta" }, attrSummary(doc, 2).map((f) =>
              h("span", { dir: "auto" }, f.value)))),
        ))
      : [h("p", { style: "color:var(--text-3);padding:14px;font-size:12.5px" },
          sources.length ? "Nothing matches that search." : "Loading…")]));
  }

  async function ensureSources() {
    if (sources.length) return true;
    try {
      const res = await app.client.entities(d.source_collection, { limit: 500 });
      sources = res.items ?? [];
      save(`sources.${app.domain}`, sources.slice(0, 200));
      paintList();
      app.stat("sources", sources.length);
      return true;
    } catch (e) {
      listEl.replaceChildren(h("div", { class: "error-banner", style: "margin:8px" }, `Could not load the list: ${e.message}`));
      return false;
    }
  }

  function selectSource(doc) {
    selected = doc;
    form.sourceMode = "pick";
    form.sourceId = doc.id;
    persist();
    paintList();
    paintProfile();
    scheduleRun(0);
  }

  /* ================= profile panel (who) ================= */
  const profileBox = h("div");

  function paintProfile() {
    if (!selected) { profileBox.replaceChildren(); return; }
    profileBox.replaceChildren(
      h("div", { class: "profile-card" },
        h("h2", { dir: "auto" }, pickTitle(selected)),
        h("div", { class: "pc-sub", dir: "auto" }, `${d.source_type} · ${d.name} domain`),
        fieldTiles(attrSummary(selected, 8))),
    );
  }

  /* ================= toolbar (what) ================= */
  const kSel = h("select", {
    "aria-label": "number of results",
    onchange: (e) => { form.k = Number(e.target.value); persist(); scheduleRun(); },
  }, [5, 10, 20, 50].map((n) => h("option", { value: String(n), selected: Number(form.k) === n }, `Top ${n}`)));

  const minLab = h("span", { class: "mono" }, `${form.minScorePct ?? 0}%`);
  const minRange = h("input", {
    type: "range", min: "0", max: "90", step: "5", value: String(form.minScorePct ?? 0),
    "aria-label": "minimum match percent",
    oninput: (e) => { form.minScorePct = Number(e.target.value); minLab.textContent = `${e.target.value}%`; persist(); scheduleRun(); },
  });

  const segSmart = h("button", {
    type: "button", class: form.rankMode !== "rules" ? "on" : "",
    onclick: () => setMode("smart"),
  }, "Smart ranking");
  const segRules = h("button", {
    type: "button", class: form.rankMode === "rules" ? "on" : "",
    onclick: () => setMode("rules"),
  }, "Classic rules");
  function setMode(m) {
    form.rankMode = m;
    persist();
    segSmart.classList.toggle("on", m === "smart");
    segRules.classList.toggle("on", m === "rules");
    scheduleRun();
  }

  /* ================= results (live) ================= */
  const resHead = h("div", { class: "section-header" });
  const resBox = h("div", {});

  function showRunning() {
    resHead.replaceChildren(h("span", { class: "step-num" }, "3"), h("b", {}, "Matches"));
    resBox.replaceChildren(h("p", { class: "hint" },
      h("span", { class: "spin" }), " finding best matches…"));
  }
  function showError(e) {
    resBox.replaceChildren(
      h("div", { class: "error-banner" }, e.message),
      h("div", { style: "margin-top:10px" },
        h("button", { class: "btn ghost sm", onclick: () => scheduleRun(0) }, "Try again")),
    );
  }

  async function run() {
    if (!selected) return;
    const v = validate(form);
    if (!v.ok) return;
    const seq = ++runSeq;
    showRunning();
    try {
      const request = { domain: app.domain, actor_id: app.actorId, ...v.request };
      const result = await app.client.match(request);
      if (seq !== runSeq) return;
      app.lastRequest = request;
      app.lastResult = result;
      tracked = new Set();
      paint(result);
      app.updateLearning(result.alpha);
    } catch (e) {
      if (seq === runSeq) showError(e);
    }
  }
  function scheduleRun(delay = 350) {
    clearTimeout(rerunTimer);
    rerunTimer = setTimeout(run, delay);
  }

  /* ---------- painting ---------- */
  const docCache = new Map();

  function paint(r) {
    const percents = r.items.map((i) => i.percent ?? 0);
    const excellent = percents.filter((p) => p >= 80).length;
    resHead.replaceChildren(
      h("span", { class: "step-num" }, "3"),
      h("b", {}, r.items.length ? `${r.items.length} matches` : "No matches"),
      excellent ? h("span", { class: "badge ok" }, `${excellent} \u2265 80%`) : null,
      percents.length ? h("span", { class: "meta" }, `top ${Math.max(...percents)}% \u00b7 ${r.timing_ms}ms`) : null,
    );
    app.stat("matches", String(r.items.length));
    if (!r.items.length) {
      resBox.replaceChildren(h("div", { class: "empty" },
        h("div", { class: "big" }, "Nothing cleared your filters."),
        "Lower the minimum match percent."));
      return;
    }
    resBox.replaceChildren(h("div", { class: "results-grid" }, r.items.map((item, i) => matchCard(item, i))));
    hydrateDocs(r.items);
  }

  async function hydrateDocs(items) {
    await Promise.all(items.map(async (it) => {
      if (docCache.has(it.target_id)) return;
      try { docCache.set(it.target_id, await app.client.entity(d.target_collection, it.target_id)); }
      catch { docCache.set(it.target_id, null); }
    }));
    for (const el of resBox.querySelectorAll(".mc[data-tid]")) {
      const doc = docCache.get(el.dataset.tid);
      if (!doc || el.dataset.done) continue;
      el.dataset.done = "1";
      const t = el.querySelector(".mc-title");
      if (t) t.textContent = pickTitle(doc);
      const g = el.querySelector(".mc-attrs");
      if (g) g.replaceChildren(...attrSummary(doc, 4).map((f) =>
        h("div", {}, h("b", {}, f.label), h("span", { dir: "auto" }, f.value))));
    }
  }

  function trackView(item) {
    const et = engagementType(d.event_taxonomy);
    if (!et || tracked.has(item.target_id)) return;
    tracked.add(item.target_id);
    app.client.track([{
      event_id: crypto.randomUUID(),
      occurred_at: new Date().toISOString(),
      schema_version: 1,
      domain: app.domain,
      actor_id: app.actorId,
      target_id: item.target_id,
      event_type: et,
      context: { list_id: app.lastResult?.list_id },
    }]).then(() => { app.interactions++; }).catch(() => {});
  }

  function openItem(item) {
    trackView(item);
    const doc = docCache.get(item.target_id);
    const raw = item.explanation?.text;
    const textStr = Array.isArray(raw) ? raw.join("\n") : raw ? String(raw) : "";
    const chips = tagChips(item.tags);
    openModal(pickTitle(doc ?? { id: item.target_id }), [
      h("div", { class: "m-score" },
        scoreRing(item.percent ?? 0, 84),
        h("div", {},
          h("div", { class: "m-band" }, `${TIER_LABEL[tierOf(item.percent ?? 0)]} match`),
          h("div", { class: "m-hint" }, `engine score ${item.score?.toFixed?.(4) ?? item.score}`))),
      chips || null,
      textStr ? h("div", { class: "m-section" }, h("h4", {}, "Why this matched"),
        h("div", { class: "expl-text", dir: "auto" }, textStr)) : null,
      h("div", { class: "m-section" }, h("h4", {}, "Match components"), breakdownBars(item.breakdown ?? {})),
      (() => {
        const fb = factorBars(item.explanation?.factors ?? []);
        return fb ? h("div", { class: "m-section" }, h("h4", {}, "Model factors (signed contributions)"), fb) : null;
      })(),
      h("div", { class: "m-section" }, h("h4", {}, "Details"), attrTable(attrAll(doc))),
      jsonSection(item),
    ]);
  }

  function matchCard(item, idx) {
    const tier = tierOf(item.percent ?? 0);
    const bd = Object.entries(item.breakdown ?? {}).slice(0, 4);
    return h("article", { class: `mc tier-${tier}`, dataset: { tid: item.target_id } },
      h("div", { class: "mc-head" },
        h("div", { style: "position:relative;width:64px;height:64px;flex-shrink:0" },
          h("span", { class: "rank" }, String(idx + 1)),
          scoreRing(item.percent ?? 0, 64)),
        h("div", { class: "mc-info" },
          h("div", { class: "mc-tier" }, TIER_LABEL[tier]),
          h("button", { class: "mc-title", dir: "auto", onclick: () => openItem(item) }, item.target_id),
          h("div", { class: "mc-attrs", style: "margin-top:7px" }))),
      tagChips(item.tags),
      bd.length
        ? h("div", { class: "mini-bars" }, bd.map(([k, v]) => {
            const pct = Math.max(0, Math.min(100, (Number(v) || 0) * 100));
            return h("div", { class: "mb-row" },
              h("label", { dir: "auto", title: k }, prettify(k)),
              h("div", { class: "mb-track" },
                h("div", { class: "mb-fill", style: `width:${pct}%;background:${tierColor(pct)}` })),
              h("span", { class: "mb-val" }, `${Math.round(pct)}%`));
          }))
        : null,
      h("div", { class: "mc-footer" },
        h("span", { class: "meta" }, `rank #${idx + 1}`),
        h("button", { class: "btn ghost sm", onclick: () => openItem(item) }, "Why this match?")),
    );
  }

  function prettify(k) { return k.replace(/[_\-\s]+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase()); }
  function tierColor(p) { return tierOf(p) === "strong" ? "var(--success)" : tierOf(p) === "good" ? "var(--accent)" : tierOf(p) === "partial" ? "var(--warning)" : "var(--error)"; }

  function exportCsv() {
    const esc = (v) => {
      const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [["rank", "match %", "title", "signals"]];
    (app.lastResult?.items ?? []).forEach((it, i) => {
      rows.push([i + 1, it.percent, pickTitle(docCache.get(it.target_id) ?? { id: it.target_id }), (it.tags ?? []).join(" | ")]);
    });
    download(`${app.domain}-matches.csv`, "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n"), "text/csv");
  }

  /* ================= assemble ================= */
  const root = h("div", {},
    profileBox,
    h("div", { class: "toolbar" },
      h("span", { class: "step-label" }, h("span", { class: "step-num" }, "2"), h("b", {}, "Looking for:")),
      kSel,
      h("span", { class: "range-pill" }, minRange, minLab),
      h("span", { class: "segmented" }, segSmart, segRules),
      h("span", { style: "flex:1" }),
      h("button", { class: "btn ghost sm", onclick: exportCsv }, "CSV"),
      h("button", { class: "btn ghost sm", onclick: () => copyText(toJson(app.lastRequest ?? {})) }, "Copy search"),
    ),
    resHead,
    resBox,
  );

  paintProfile();
  showRunning();

  (async function init() {
    paintList();
    if (!(await ensureSources())) return;
    if (!sources.length) {
      listEl.replaceChildren(h("p", { style: "color:var(--text-3);padding:14px;font-size:12.5px" },
        "The source collection is empty \u2014 nothing to match yet."));
      resBox.replaceChildren(h("div", { class: "empty" },
        h("div", { class: "big" }, "No entries to match."),
        `Add data to "${d.source_collection}" and reload.`));
      return;
    }
    const saved = sources.find((s) => s.id === form.sourceId);
    selectSource(saved ?? sources[0]);
  })();

  function persist() { save(storeKey, form); }
  return root;
}
