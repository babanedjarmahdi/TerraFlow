import { h } from "../ui/dom.js";
import {
  toast, scoreRing, whyList, breakdownBars, attrTable,
  openDrawer, closeDrawer, jsonSection, copyText,
} from "../ui/components.js";
import { pickTitle, attrSummary, attrAll, engagementType, scoreBand } from "../core/entity.js";
import { download, toJson } from "../core/format.js";

const BAND_LABEL = { strong: "Excellent match", good: "Strong match", partial: "Possible match", weak: "Weak match", none: "No real match" };

/** Results: the actual engine output, rendered for humans. */
export function renderResults(app) {
  if (!app.client || !app.lastResult) { location.hash = "#/"; return h("div"); }
  const d = app.descriptor;
  const form = app.lastForm; // kept by main on run
  const docCache = new Map();
  const compareSet = new Set();
  let tracked = new Set();

  const root = h("div", { class: "results-page" });
  const listWrap = h("div", {});
  const headerStats = h("div", {});

  /* ---------- tweak bar (changes re-run the engine for real) ---------- */
  const kSel = h("select", { onchange: (e) => { form.k = Number(e.target.value); rerun(); } },
    [5, 10, 20, 50].map((n) => h("option", { value: n, selected: Number(form.k) === n }, n)));
  const modeSel = h("select", { onchange: (e) => { form.rankMode = e.target.value; rerun(); } },
    h("option", { value: "smart", selected: form.rankMode !== "rules" }, "Smart ranking"),
    h("option", { value: "rules", selected: form.rankMode === "rules" }, "Classic rules"));
  const minRange = h("input", { type: "range", min: "0", max: "90", step: "5", value: String(form.minScorePct ?? 0),
    oninput: (e) => { form.minScorePct = Number(e.target.value); minLab.textContent = e.target.value + "%"; clearTimeout(rt); rt = setTimeout(rerun, 450); } });
  let rt = null;
  const minLab = h("span", { class: "mono" }, `${form.minScorePct ?? 0}%`);
  const changeBtn = h("button", { class: "ghost", onclick: () => { location.hash = "#/"; } }, "Change");

  async function rerun() {
    closeDrawer();
    listWrap.replaceChildren(h("p", { class: "hint" }, h("span", { class: "spin" }), " re-running the engine…"));
    try {
      const result = await app.client.match({ domain: app.domain, actor_id: app.actorId, ...validated() });
      app.lastResult = result;
      tracked = new Set(); // new list_id → inspections can log again
      paint(result);
      app.updateLearning(result.alpha);
    } catch (e) {
      listWrap.replaceChildren(h("div", { class: "banner-error" }, `${e.message}`));
    }
  }

  function validated() {
    // reuse last request shape with current tweak values
    const req = { ...app.lastRequest };
    delete req.domain; delete req.actor_id;
    req.k = Math.floor(Number(form.k));
    if ((form.minScorePct ?? 0) > 0) req.min_score = Number(form.minScorePct) / 100;
    else delete req.min_score;
    if (form.rankMode === "rules") req.strategy = { model: "heuristic" };
    else delete req.strategy;
    return req;
  }

  /* ---------- data loading for titles/details ---------- */
  async function loadDocs(items) {
    await Promise.all(items.map(async (it) => {
      if (docCache.has(it.target_id)) return;
      try {
        docCache.set(it.target_id, await app.client.entity(d.target_collection, it.target_id));
      } catch { docCache.set(it.target_id, null); }
    }));
  }

  /* ---------- rendering ---------- */
  function paint(r) {
    const percents = r.items.map((i) => i.percent ?? 0);
    headerStats.replaceChildren(
      h("div", { class: "res-head" },
        h("h1", {}, r.items.length ? `${r.items.length} matches found` : "No matches found"),
        h("div", { class: "sub", dir: "auto" },
          `for ${app.lastSourceDoc ? pickTitle(app.lastSourceDoc) : "your search"} · `,
          `top score ${percents.length ? Math.max(...percents) : 0}% · `,
          `found in ${r.timing_ms}ms`),
      ),
    );
    if (!r.items.length) {
      listWrap.replaceChildren(h("div", { class: "empty" },
        h("div", { class: "big" }, "Nothing cleared your filters."),
        "Lower the minimum match or widen what you're looking for."));
      return;
    }
    listWrap.replaceChildren(h("div", { class: "match-list" },
      r.items.map((item, i) => matchCard(item, i)),
    ));
    loadDocs(r.items).then(() => hydrateTitles());
  }

  function hydrateTitles() {
    for (const el of listWrap.querySelectorAll(".match-card[data-tid]")) {
      const tid = el.dataset.tid;
      const doc = docCache.get(tid);
      if (!doc) continue;
      const t = el.querySelector(".mc-title");
      if (t && !t.dataset.done) {
        t.textContent = pickTitle(doc);
        t.dataset.done = "1";
        const fields = attrSummary(doc, 4);
        el.querySelector(".mc-fields")?.replaceChildren(...fields.map((f) =>
          h("span", { class: "sc-field", dir: "auto" }, f.value)));
      }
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
      context: { list_id: app.lastResult.list_id },
    }]).then(() => { app.interactions++; app.updateLearning(app.lastResult.alpha); }).catch(() => {});
  }

  function matchCard(item, idx) {
    const band = scoreBand(item.percent ?? 0);
    const why = whyList(item.tags);
    const card = h("article", { class: `match-card band-${band}`, dataset: { tid: item.target_id } },
      h("div", { class: "mc-rankcol" },
        h("div", { class: "rank-badge big" }, String(idx + 1)),
        scoreRing(item.percent ?? 0, 74),
      ),
      h("div", { class: "mc-main" },
        h("div", { class: "mc-bandlabel" }, BAND_LABEL[band]),
        h("button", { class: "mc-title linklike", dir: "auto", onclick: () => openItem(item) }, item.target_id),
        h("div", { class: "mc-fields" }),
        why ? why : null,
        h("div", { class: "actions-row" },
          h("button", { class: "ghost sm", onclick: () => openItem(item) }, "Why this match?"),
          h("label", { class: "check sm" },
            h("input", {
              type: "checkbox",
              onchange: (e) => { e.target.checked ? compareSet.add(item) : compareSet.delete(item); updateCompareBar(); },
            }), "compare"),
        ),
      ),
    );
    return card;
  }

  function openItem(item) {
    trackView(item);
    const doc = docCache.get(item.target_id);
    openDrawer(pickTitle(doc ?? { id: item.target_id }), [
      h("div", { class: "drawer-score" }, scoreRing(item.percent ?? 0, 92), h("div", {},
        h("div", { class: "band-line" }, BAND_LABEL[scoreBand(item.percent ?? 0)]),
        h("div", { class: "hint mono" }, `engine score ${item.score?.toFixed?.(4) ?? item.score}`))),
      (() => {
        const txt = item.explanation?.text;
        if (!txt) return null;
        const textStr = Array.isArray(txt) ? txt.join("\n") : String(txt);
        return textStr ? h("div", { class: "drawer-section" },
          h("h4", {}, "Why this matched"),
          h("div", { class: "expl-text", dir: "auto" }, textStr)) : null;
      })(),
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

  /* ---------- compare tray ---------- */
  const compareBar = h("div", { class: "compare-bar", style: "display:none" });
  function updateCompareBar() {
    compareBar.style.display = compareSet.size ? "" : "none";
    compareBar.replaceChildren(
      h("span", { class: "hint" }, `${compareSet.size} selected`),
      h("button", { class: "primary sm", disabled: compareSet.size < 2, onclick: showCompare }, "Compare side-by-side"),
      h("button", { class: "ghost sm", onclick: () => { compareSet.clear(); updateCompareBar(); refreshChecks(); } }, "Clear"),
    );
  }
  function refreshChecks() {
    listWrap.querySelectorAll(".match-card input[type=checkbox]").forEach((cb, i) => {
      cb.checked = [...compareSet].some((x) => x.target_id === app.lastResult.items[i]?.target_id);
    });
  }
  function showCompare() {
    const items = [...compareSet];
    const bdKeys = [...new Set(items.flatMap((i) => Object.keys(i.breakdown ?? {})))];
    openDrawer(`Comparing ${items.length} matches`, [
      h("div", { class: "compare-grid-wrap" },
        h("table", { class: "results compare-table" },
          h("thead", {}, h("tr", {},
            h("th", {}, ""),
            items.map((it) => {
              const doc = docCache.get(it.target_id);
              return h("th", { dir: "auto" }, pickTitle(doc ?? { id: it.target_id }));
            })))),
          h("tbody", {},
            h("tr", {}, h("td", { class: "cmp-rowlab" }, "Match"), items.map((it) => h("td", {}, scoreRing(it.percent ?? 0, 54)))),
            bdKeys.map((k) => h("tr", {},
              h("td", { class: "cmp-rowlab", dir: "auto" }, k),
              items.map((it) => h("td", { class: "mono" }, it.breakdown?.[k] != null ? Math.round(it.breakdown[k] * 100) + "%" : "—")))),
          )),
      ),
      h("div", { class: "actions-row" },
        h("button", { class: "ghost sm", onclick: () => copyText(toJson(items.map(({ target_id, percent, breakdown, tags }) => ({ target_id, percent, breakdown, tags })))) }, "Copy comparison"),
      ),
    ]);
  }

  /* ---------- export ---------- */
  const exportRow = h("div", { class: "actions-row top-actions" },
    h("button", { class: "ghost sm", onclick: () => exportCsv() }, "Download results"),
    h("button", { class: "ghost sm", onclick: () => copyText(toJson(app.lastRequest)) }, "Copy this search"),
  );

  function exportCsv() {
    const esc = (v) => { let s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [["rank", "match %", "title", "signals", "components"]];
    app.lastResult.items.forEach((it, i) => {
      const doc = docCache.get(it.target_id);
      rows.push([i + 1, it.percent, pickTitle(doc ?? { id: it.target_id }), (it.tags ?? []).join(" | "), it.breakdown ?? {}]);
    });
    const csv = "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
    download("matches.csv", csv, "text/csv");
  }

  /* ---------- assemble + initial paint ---------- */
  root.append(
    h("div", { class: "tweakbar" },
      h("span", { class: "tb-label" }, "Adjust and the engine runs again:"),
      kSel,
      h("label", { class: "opt inline" }, h("span", {}, "min"), minRange, minLab),
      modeSel,
      changeBtn,
      h("span", { style: "flex:1" }),
      exportRow,
    ),
    headerStats,
    listWrap,
    compareBar,
  );
  paint(app.lastResult);
  app.updateLearning(app.lastResult.alpha);
  return root;
}
