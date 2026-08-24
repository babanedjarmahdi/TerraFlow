import { h } from "../ui/dom.js";
import {
  toast, scoreRing, whyList, breakdownBars, attrTable,
  openDrawer, jsonSection, copyText,
} from "../ui/components.js";
import { pickTitle, attrSummary, attrAll, engagementType, scoreBand } from "../core/entity.js";
import { emptyForm, validate } from "../core/request.js";
import { download, toJson } from "../core/format.js";
import { load, save } from "../core/store.js";

const BAND_LABEL = { strong: "Excellent match", good: "Strong match", partial: "Possible match", weak: "Weak match", none: "No real match" };

/**
 * The whole product on ONE page:
 *  1) who are we matching   2) what to look for   3) matches (live)
 * Every change re-runs the engine. Output is always real engine output.
 */
export function renderWorkspace(app) {
  const d = app.descriptor;
  const storeKey = `lab.${app.domain}`;
  const form = Object.assign(emptyForm(), load(storeKey, {}));
  let sources = load(`sources.${app.domain}`, []);
  let selected = null;
  let tracked = new Set();
  let runSeq = 0;
  let rerunTimer = null;

  /* ---------------- step 1 · source picker ---------------- */
  const grid = h("div", { class: "source-grid" });
  const searchInput = h("input", {
    type: "search",
    placeholder: `Search ${d.source_type}s…`,
    "aria-label": `search ${d.source_type}s`,
    oninput: () => paintGrid(),
  });

  function paintGrid() {
    const q = searchInput.value.trim().toLowerCase();
    const items = q ? sources.filter((s) => JSON.stringify(s).toLowerCase().includes(q)) : sources;
    grid.replaceChildren(...(items.length
      ? items.slice(0, 60).map((doc) => {
          const isSelected = selected && selected.id === doc.id;
          const card = h("button", {
            class: `source-card${isSelected ? " selected" : ""}`,
            type: "button",
            onclick: () => selectSource(doc),
          },
            h("div", { class: "sc-title", dir: "auto" }, pickTitle(doc)),
            h("div", { class: "sc-fields" }, attrSummary(doc, 3).map((f) =>
              h("span", { class: "sc-field", dir: "auto", title: `${f.label}: ${f.value}` }, f.value))),
          );
          return card;
        })
      : [h("p", { class: "hint", style: "grid-column:1/-1" },
          sources.length ? "Nothing matches that search." : "Loading list…")]));
  }

  async function ensureSources() {
    if (sources.length) return true;
    try {
      const res = await app.client.entities(d.source_collection, { limit: 500 });
      sources = res.items ?? [];
      save(`sources.${app.domain}`, sources.slice(0, 200));
      paintGrid();
      return true;
    } catch (e) {
      grid.replaceChildren(h("div", { class: "banner-error" }, `Could not load the list: ${e.message}`));
      return false;
    }
  }

  function selectSource(doc) {
    selected = doc;
    app.lastSourceDoc = doc;
    form.sourceMode = "pick";
    form.sourceId = doc.id;
    persist();
    paintGrid();
    scheduleRun(0);
  }

  /* ---------------- step 2 · options ---------------- */
  const kSel = h("select", {
    "aria-label": "number of results",
    onchange: (e) => { form.k = Number(e.target.value); persist(); scheduleRun(); },
  }, [5, 10, 20, 50].map((n) => h("option", { value: String(n), selected: Number(form.k) === n }, `${n} results`)));

  const minLab = h("span", { class: "mono" }, `${form.minScorePct ?? 0}%`);
  const minRange = h("input", {
    type: "range", min: "0", max: "90", step: "5", value: String(form.minScorePct ?? 0),
    "aria-label": "minimum match percent",
    oninput: (e) => { form.minScorePct = Number(e.target.value); minLab.textContent = `${e.target.value}%`; persist(); scheduleRun(); },
  });

  const radioSmart = h("input", {
    type: "radio", name: "rankMode", checked: form.rankMode !== "rules",
    onchange: () => { form.rankMode = "smart"; persist(); scheduleRun(); },
  });
  const radioRules = h("input", {
    type: "radio", name: "rankMode", checked: form.rankMode === "rules",
    onchange: () => { form.rankMode = "rules"; persist(); scheduleRun(); },
  });

  /* ---------------- step 3 · results (live) ---------------- */
  const resHead = h("div", { class: "res-head" });
  const resList = h("div", {});

  function showRunning() {
    resHead.replaceChildren();
    resList.replaceChildren(h("p", { class: "hint" }, h("span", { class: "spin" }), " finding best matches…"));
  }
  function showError(e) {
    resHead.replaceChildren();
    resList.replaceChildren(
      h("div", { class: "banner-error" }, e.message),
      h("button", { class: "ghost sm", onclick: () => scheduleRun(0) }, "Try again"),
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
      if (seq !== runSeq) return; // a newer run superseded this one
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

  /* ---------- results painting ---------- */
  const docCache = new Map();

  function paint(r) {
    const percents = r.items.map((i) => i.percent ?? 0);
    resHead.replaceChildren(
      h("h1", {}, r.items.length ? `${r.items.length} matches found` : "No matches found"),
      h("div", { class: "sub", dir: "auto" },
        `for ${selected ? pickTitle(selected) : "your search"} · `,
        percents.length ? `top score ${Math.max(...percents)}% · ` : "",
        `in ${r.timing_ms}ms`),
    );
    if (!r.items.length) {
      resList.replaceChildren(h("div", { class: "empty" },
        h("div", { class: "big" }, "Nothing cleared your filters."),
        "Lower the minimum match percent."));
      return;
    }
    resList.replaceChildren(h("div", { class: "match-list" }, r.items.map((item, i) => matchCard(item, i))));
    hydrateDocs(r.items);
  }

  async function hydrateDocs(items) {
    await Promise.all(items.map(async (it) => {
      if (docCache.has(it.target_id)) return;
      try { docCache.set(it.target_id, await app.client.entity(d.target_collection, it.target_id)); }
      catch { docCache.set(it.target_id, null); }
    }));
    for (const el of resList.querySelectorAll(".match-card[data-tid]")) {
      const doc = docCache.get(el.dataset.tid);
      if (!doc || el.dataset.done) continue;
      el.dataset.done = "1";
      const t = el.querySelector(".mc-title");
      if (t) t.textContent = pickTitle(doc);
      const f = el.querySelector(".mc-fields");
      if (f) f.replaceChildren(...attrSummary(doc, 4).map((x) =>
        h("span", { class: "sc-field", dir: "auto", title: `${x.label}: ${x.value}` }, x.value)));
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
    const txtRaw = item.explanation?.text;
    const textStr = Array.isArray(txtRaw) ? txtRaw.join("\n") : txtRaw ? String(txtRaw) : "";
    openDrawer(pickTitle(doc ?? { id: item.target_id }), [
      h("div", { class: "drawer-score" }, scoreRing(item.percent ?? 0, 92), h("div", {},
        h("div", { class: "band-line" }, BAND_LABEL[scoreBand(item.percent ?? 0)]),
        h("div", { class: "hint mono" }, `engine score ${item.score?.toFixed?.(4) ?? item.score}`))),
      textStr ? h("div", { class: "drawer-section" },
        h("h4", {}, "Why this matched"),
        h("div", { class: "expl-text", dir: "auto" }, textStr)) : null,
      h("div", { class: "drawer-section" },
        h("h4", {}, "What contributed"),
        breakdownBars(item.breakdown ?? {})),
      whyList(item.tags) ? h("div", { class: "drawer-section" },
        h("h4", {}, "Signals"), whyList(item.tags)) : null,
      h("div", { class: "drawer-section" },
        h("h4", {}, "Details"),
        attrTable(attrAll(doc))),
      jsonSection(item),
    ]);
  }

  function matchCard(item, idx) {
    const band = scoreBand(item.percent ?? 0);
    return h("article", { class: `match-card band-${band}`, dataset: { tid: item.target_id } },
      h("div", { class: "mc-rankcol" },
        h("div", { class: "rank-badge big" }, String(idx + 1)),
        scoreRing(item.percent ?? 0, 74)),
      h("div", { class: "mc-main" },
        h("div", { class: "mc-bandlabel" }, BAND_LABEL[band]),
        h("button", { class: "mc-title linklike", dir: "auto", onclick: () => openItem(item) }, item.target_id),
        h("div", { class: "mc-fields" }),
        whyList(item.tags),
        h("div", { class: "actions-row" },
          h("button", { class: "ghost sm", onclick: () => openItem(item) }, "Why this match?"),
        )),
    );
  }

  function exportCsv() {
    const esc = (v) => {
      const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [["rank", "match %", "title", "signals"]];
    (app.lastResult?.items ?? []).forEach((it, i) => {
      rows.push([i + 1, it.percent, pickTitle(docCache.get(it.target_id) ?? { id: it.target_id }), (it.tags ?? []).join(" | ")]);
    });
    download("matches.csv", "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n"), "text/csv");
  }

  /* ---------------- assemble one page ---------------- */
  const root = h("div", {},
    h("section", { class: "card" },
      stepHead(1, `Who are we matching?`),
      searchInput,
      h("div", { style: "margin-top:10px" }, grid),
    ),
    h("section", { class: "card" },
      stepHead(2, "What are you looking for?"),
      h("div", { class: "options-row" },
        h("label", { class: "opt" }, h("span", {}, "Show"), kSel),
        h("label", { class: "opt" }, h("span", {}, "Only above"), h("span", { class: "range-wrap" }, minRange, minLab)),
        h("label", { class: "opt check" }, radioSmart, h("span", {}, h("b", {}, "Smart ranking"))),
        h("label", { class: "opt check" }, radioRules, h("span", {}, "Classic rules only")),
      ),
    ),
    h("section", { class: "card" },
      h("div", { style: "display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px" },
        stepHead(3, "Matches"),
        h("span", { style: "flex:1" }),
        h("button", { class: "ghost sm", onclick: exportCsv }, "Download CSV"),
        h("button", { class: "ghost sm", onclick: () => copyText(toJson(app.lastRequest ?? {})) }, "Copy search"),
      ),
      resHead,
      resList,
    ),
  );

  /* ---------------- boot this workspace ---------------- */
  (async function init() {
    paintGrid();
    if (!(await ensureSources())) return;
    if (!sources.length) {
      grid.replaceChildren(h("p", { class: "hint", style: "grid-column:1/-1" },
        "The source collection is empty — nothing to match yet."));
      return;
    }
    const saved = sources.find((s) => s.id === form.sourceId);
    selectSource(saved ?? sources[0]); // → first run happens immediately
  })();

  function persist() { save(storeKey, form); }

  return root;
}

function stepHead(n, text) {
  return h("div", { class: "wf-step" },
    h("span", { class: "wf-num" }, String(n)),
    h("h2", { style: "margin:0" }, text));
}
