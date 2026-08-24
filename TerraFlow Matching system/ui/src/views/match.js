import { h } from "../ui/dom.js";
import {
  pill, toast, scoreBar, chips, factorChart, breakdownList,
  openDrawer, closeDrawer, jsonSection, copyText,
} from "../ui/components.js";
import { formFromDescriptor, validate } from "../core/request.js";
import { fmtPercent, fmtMs, truncate, toJson, resultsToCsv, download } from "../core/format.js";
import { load, save, pushRecent } from "../core/store.js";

export function renderMatch(app) {
  if (!app.client || !app.descriptor) {
    location.hash = "#/connect";
    return h("div");
  }
  const d = app.descriptor;
  const storeKey = `form.${app.domain}`;
  const form = Object.assign(formFromDescriptor(d), load(storeKey, {}));
  let lastResult = null;
  let lastRequest = null;

  /* ---------- builders ---------- */
  const field = (labelText, control, hint) => h("div", { class: "field" },
    h("label", {}, labelText), control, hint ? h("p", { class: "hint" }, hint) : null);

  const bindNum = (key, attrs = {}) => h("input", {
    type: "number", value: form[key],
    oninput: (e) => { form[key] = e.target.value === "" ? "" : Number(e.target.value); persist(); },
    ...attrs,
  });
  const bindText = (key, attrs = {}) => h("input", {
    type: "text", value: form[key], spellcheck: "false",
    oninput: (e) => { form[key] = e.target.value; persist(); }, ...attrs,
  });
  const bindCheck = (key, labelText) => h("label", { class: "check" },
    h("input", { type: "checkbox", checked: !!form[key], onchange: (e) => { form[key] = e.target.checked; persist(); rerunStrategyDeps(); } }),
    labelText,
  );
  function persist() { save(storeKey, form); }

  /* ---------- source card ---------- */
  const modeSeg = h("div", { class: "seg", role: "tablist" },
    h("button", { class: form.sourceMode !== "inline" ? "on" : "", onclick: () => setMode("id") }, "Existing entity"),
    h("button", { class: form.sourceMode === "inline" ? "on" : "", onclick: () => setMode("inline") }, "Inline attributes"),
  );
  const recentIds = load(`recent.${app.domain}`, []);
  const idInput = h("input", {
    type: "text", value: form.sourceId, list: "recent-sources", spellcheck: "false",
    placeholder: `${d.source_type} id — exact key`,
    oninput: (e) => { form.sourceId = e.target.value; persist(); },
  });
  const datalist = h("datalist", { id: "recent-sources" },
    recentIds.map((r) => h("option", { value: r })));
  const inlineArea = h("textarea", {
    spellcheck: "false",
    placeholder: `{ "any": "attributes the domain understands" }`,
    oninput: (e) => { form.inlineText = e.target.value; persist(); },
  });
  inlineArea.value = form.inlineText;

  function setMode(m) {
    form.sourceMode = m; persist();
    [...modeSeg.children].forEach((b, i) => b.classList.toggle("on", i === (m === "inline" ? 1 : 0)));
    sourceBody.replaceChildren(
      ...(m === "id"
        ? [field(`${d.source_type} id`, idInput, recentIds.length ? "recent ids are suggested below" : `stored in collection ${d.source_collection}`), datalist]
        : [field("Attributes JSON", inlineArea, `passed to the domain's normalizer as-is`)]),
    );
  }
  const sourceBody = h("div", {});

  /* ---------- parameters card ---------- */
  const paramsCard = h("div", { class: "card" },
    h("h2", {}, "Request parameters"),
    h("div", { class: "row" },
      field("k (results)", bindNum("k", { min: 1 })),
      field("min score (0..1)", h("input", {
        type: "number", step: "0.05", min: 0, max: 1, value: form.minScore,
        oninput: (e) => { form.minScore = e.target.value === "" ? "" : Number(e.target.value); persist(); },
      })),
    ),
    field("actor id (optional)",
      bindText("actorId"),
      "identifies who receives this ranking — drives the trust curve and exposure logging"),
    field("placement (optional)", bindText("placement"), "free-form label stamped into logged exposures"),
  );

  /* ---------- strategy card ---------- */
  const modelSelect = h("select", {
    onchange: (e) => { form.strategyModel = e.target.value; persist(); strategyDeps(); },
  },
    h("option", { value: "active", selected: form.strategyModel === "active" }, "Engine default (active model → heuristic)"),
    h("option", { value: "heuristic", selected: form.strategyModel === "heuristic" }, "Force deterministic scorer"),
    h("option", { value: "explicit", selected: form.strategyModel === "explicit" }, "Explicit artifact…"),
  );
  const explicitWrap = h("div", {},
    h("div", { class: "row" },
      field("model id", bindText("explicitModelId")),
      field("version", bindNum("explicitModelVersion", { min: 1 })),
    ),
  );
  const divWrap = h("div", {},
    h("div", { class: "row" },
      field("attribute", bindText("diversityAttribute"), "target attribute to space out")),
  );
  function strategyDeps() {
    explicitWrap.style.display = form.strategyModel === "explicit" ? "" : "none";
  }
  function rerunStrategyDeps() {
    divWrap.style.display = form.diversityEnabled ? "" : "none";
    explicitWrap.style.display = form.strategyModel === "explicit" ? "" : "none";
  }

  const strategyCard = h("div", { class: "card" },
    h("h2", {}, "Scoring strategy"),
    field("ranking source", modelSelect),
    explicitWrap,
    d.retrievers.length > 0
      ? field("retrieval", h("select", { onchange: (e) => { form.retrieval = e.target.value; persist(); } },
          ["default", ...d.retrievers.filter((r) => r !== "default")].map((r) =>
            h("option", { value: r, selected: r === form.retrieval }, r))))
      : null,
    h("div", { class: "field" },
      bindCheck("diversityEnabled", "enforce result diversity"),
      divWrap,
    ),
    h("div", { class: "row" },
      h("div", {}, bindCheck("explain", "explanations")),
      h("div", {}, bindCheck("logPrediction", "log exposures (learning data)")),
    ),
  );

  /* ---------- constraints card ---------- */
  let constraintsCard;
  if (d.constraints.length) {
    const rows = d.constraints.map((c) => {
      const st = form.constraints[c.name] ?? { enabled: false, valueText: "" };
      return h("div", { class: "field" },
        h("label", { class: "check" },
          h("input", {
            type: "checkbox", checked: st.enabled,
            onchange: (e) => { form.constraints[c.name] = { ...st, enabled: e.target.checked }; persist(); refreshPreview(); },
          }),
          c.name,
        ),
        h("input", {
          type: "text", value: st.valueText, spellcheck: "false", dir: "auto",
          placeholder: "value — JSON or bare text",
          oninput: (e) => { form.constraints[c.name] = { ...form.constraints[c.name], enabled: true, valueText: e.target.value }; persist(); refreshPreview(); },
        }),
        c.doc ? h("p", { class: "hint" }, c.doc) : null,
      );
    });
    constraintsCard = h("div", { class: "card" }, h("h2", {}, "Constraints"), ...rows);
  } else {
    constraintsCard = h("div", { class: "card" }, h("h2", {}, "Constraints"),
      h("p", { class: "hint" }, "this domain declares no constraints"));
  }

  /* ---------- request preview + run ---------- */
  const previewPre = h("pre", { class: "json", style: "max-height:180px" });
  function buildRequest() {
    const v = validate(form);
    if (!v.ok) return v;
    return { ok: true, errors: [], request: { domain: app.domain, ...v.request } };
  }
  function refreshPreview() {
    const v = buildRequest();
    previewPre.textContent = v.ok ? toJson(v.request) : toJson({ errors: v.errors.map((e) => e.message) });
  }

  const runBtn = h("button", { class: "primary", style: "width:100%" }, "Run matching request");
  runBtn.addEventListener("click", () => run());

  const errorBox = h("div", {});
  const resultsBox = h("div", {});
  const previewDetails = h("details", { class: "preview" },
    h("summary", {}, "exact request payload"),
    h("div", { style: "margin-top:8px" }, previewPre));

  async function run() {
    const v = buildRequest();
    if (!v.ok) {
      errorBox.replaceChildren(h("div", { class: "banner-error" },
        v.errors.map((e) => h("div", {}, `${e.field}: ${e.message}`))));
      return;
    }
    errorBox.replaceChildren();
    runBtn.disabled = true;
    runBtn.replaceChildren(h("span", { class: "spin" }), " running…");
    try {
      lastResult = await app.client.match(v.request);
      lastRequest = v.request;
      if (v.request.source?.id) pushRecent(`recent.${app.domain}`, v.request.source.id);
      renderResults(lastResult);
      refreshPreview();
    } catch (e) {
      errorBox.replaceChildren(h("div", { class: "banner-error" },
        h("b", {}, e.code ?? "error"), ` — ${e.message}`,
        e.details ? h("pre", { class: "json", style: "margin-top:8px" }, toJson(e.details)) : null));
      resultsBox.replaceChildren();
    } finally {
      runBtn.disabled = false;
      runBtn.replaceChildren("Run matching request");
    }
  }

  /* ---------- results rendering ---------- */
  function renderResults(r) {
    const fallbackCls = r.fallback === "heuristic" && r.model ? "warn" : "";
    const meta = h("div", { class: "meta-strip" },
      pill("alpha", String(r.alpha), r.alpha > 0 ? "good" : ""),
      pill("served by", r.fallback, fallbackCls),
      pill("model", r.model ? `${r.model.model_id}@${r.model.version}` : "none"),
      pill("considered", String(r.considered)),
      pill("excluded by constraints", String(r.excluded_by_constraints)),
      pill("timing", fmtMs(r.timing_ms)),
      r.list_id ? pill("list", truncate(r.list_id, 10)) : null,
    );
    const actions = h("div", { class: "actions-row" },
      h("button", { class: "ghost", onclick: () => download(`matches-${(r.list_id ?? "result").slice(0, 8)}.csv`, resultsToCsv(r), "text/csv") }, "Export CSV"),
      h("button", { class: "ghost", onclick: () => download(`matches-${(r.list_id ?? "result").slice(0, 8)}.json`, toJson(r)) }, "Export JSON"),
      lastRequest ? h("button", { class: "ghost", onclick: () => copyText(app.client.curlFor(lastRequest)) }, "Copy as curl") : null,
      h("button", { class: "ghost", onclick: () => copyText(toJson(r)) }, "Copy response"),
    );

    const rows = r.items.map((it, i) => {
      const tr = h("tr", {
        onclick: () => openItem(it, tr),
      },
        h("td", {}, h("span", { class: `rank-badge${i === 0 ? " top" : ""}` }, String(i + 1))),
        h("td", { class: "mono", dir: "auto" }, it.target_id),
        h("td", {}, scoreBar(it.score)),
        h("td", { class: "mono" }, fmtPercent(it.percent)),
        h("td", {}, chips(it.tags)),
      );
      return tr;
    });

    const table = h("table", { class: "results" },
      h("thead", {}, h("tr", {},
        h("th", { style: "width:40px" }, "#"),
        h("th", {}, `${d.target_type} id`),
        h("th", { style: "width:150px" }, "score"),
        h("th", { style: "width:70px" }, "match"),
        h("th", {}, "signals"),
      )),
      h("tbody", {}, rows),
    );

    resultsBox.replaceChildren(
      meta, actions,
      rows.length
        ? table
        : h("div", { class: "empty" },
            h("div", { class: "big" }, "No candidates passed this request"),
            "try raising k tolerance via min score 0, removing constraints, or checking that entities exist in the target collection."),
    );
  }

  function openItem(item, tr) {
    document.querySelectorAll("tr.selected").forEach((x) => x.classList.remove("selected"));
    tr.classList.add("selected");
    openDrawer({
      title: item.target_id,
      sections: [
        item.explanation?.text
          ? h("div", { class: "drawer-section" },
              h("h4", {}, "Explanation"),
              h("div", { dir: "auto", style: "font-size:13.5px;line-height:1.7" }, item.explanation.text))
          : null,
        h("div", { class: "drawer-section" },
          h("h4", {}, "Model factors (signed contribution)"),
          factorChart(item.explanation?.factors ?? [])),
        h("div", { class: "drawer-section" },
          h("h4", {}, "Heuristic breakdown"),
          breakdownList(item.breakdown ?? {})),
        item.tags?.length
          ? h("div", { class: "drawer-section" }, h("h4", {}, "Tags"), chips(item.tags))
          : null,
        jsonSection("Raw item", item),
        lastRequest ? jsonSection("Request that produced this", lastRequest) : null,
      ].filter(Boolean),
    });
  }

  /* ---------- assemble ---------- */
  const left = h("div", {},
    h("div", { class: "card" },
      h("h2", {}, `Source entity (${d.source_type})`),
      modeSeg,
      h("div", { style: "margin-top:12px" }, sourceBody),
    ),
    paramsCard,
    strategyCard,
    constraintsCard,
    h("div", { class: "card" }, runBtn, h("div", { style: "margin-top:12px" }, previewDetails)),
  );
  const right = h("div", {}, errorBox, resultsBox);

  // init dynamic bits
  setMode(form.sourceMode === "inline" ? "inline" : "id");
  strategyDeps();
  divWrap.style.display = form.diversityEnabled ? "" : "none";
  refreshPreview();

  return h("div", {},
    h("div", { class: "page-head" },
      h("h1", {}, `Request & Results — `, h("span", { class: "mono" }, app.domain)),
      h("div", { class: "sub" },
        `features v${d.feature_schema.version} · schema ${d.feature_schema.hash} · ${d.feature_schema.names.length} features · `,
        `targets from ${d.target_collection}`),
    ),
    h("div", { class: "grid-2" }, left, right),
  );
}
