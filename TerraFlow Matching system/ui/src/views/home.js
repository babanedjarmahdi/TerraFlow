import { h } from "../ui/dom.js";
import { toast } from "../ui/components.js";
import { pickTitle, attrSummary } from "../core/entity.js";
import { emptyForm, validate } from "../core/request.js";
import { load, save } from "../core/store.js";

/** Home: choose what to match + what you're looking for, then run the engine. */
export function renderHome(app) {
  if (!app.client || !app.descriptor) {
    location.hash = "#/";
    return h("div");
  }
  const d = app.descriptor;
  const storeKey = `lab.${app.domain}`;
  const form = Object.assign(emptyForm(), load(storeKey, {}));

  let sources = load(`sources.${app.domain}`, []);
  const grid = h("div", { class: "source-grid" });
  const searchInput = h("input", {
    type: "search",
    placeholder: `Search ${d.source_collection.replace(/^.*_/g, "")}…`,
    "aria-label": "search",
    oninput: () => renderGrid(),
  });

  function persist() { save(storeKey, form); }

  async function loadSources(silent = false) {
    try {
      const res = await app.client.entities(d.source_collection, { limit: 500 });
      sources = res.items ?? [];
      save(`sources.${app.domain}`, sources.slice(0, 200));
      renderGrid();
    } catch (e) {
      if (!silent) toast(`Could not load list: ${e.message}`, "err");
      renderGrid();
    }
  }

  function sourceCard(doc) {
    const title = pickTitle(doc);
    const fields = attrSummary(doc, 3);
    const selected = form.sourceMode === "pick" && form.sourceId === doc.id;
    const card = h("button", {
      class: `source-card${selected ? " selected" : ""}`,
      type: "button",
      onclick: () => {
        form.sourceMode = "pick";
        form.sourceId = doc.id;
        app.lastSourceDoc = doc;
        persist();
        document.querySelectorAll(".source-card").forEach((c) => c.classList.remove("selected"));
        card.classList.add("selected");
        updateCta();
      },
    },
      h("div", { class: "sc-title", dir: "auto" }, title),
      h("div", { class: "sc-fields" }, fields.map((f) =>
        h("span", { class: "sc-field", dir: "auto", title: `${f.label}: ${f.value}` }, f.value))),
    );
    return card;
  }

  function filteredSources() {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter((s) => JSON.stringify(s).toLowerCase().includes(q));
  }

  function renderGrid() {
    const items = filteredSources();
    grid.replaceChildren(
      ...(items.length
        ? items.map((s) => sourceCard(s))
        : [h("p", { class: "hint", style: "grid-column:1/-1" }, sources.length ? `Nothing matches “${searchInput.value}”.` : `No entries available.`)]),
    );
  }

  /* ---- custom description mode ---- */
  const customArea = h("textarea", {
    spellcheck: "false",
    placeholder: '{\n  "…": "describe the profile in this domain\'s own attribute vocabulary"\n}',
    oninput: (e) => { form.inlineText = e.target.value; form.sourceMode = "custom"; persist(); updateCta(); },
  });
  customArea.value = form.inlineText;

  const modeSeg = h("div", { class: "seg" },
    h("button", {
      type: "button", class: form.sourceMode !== "custom" ? "on" : "",
      onclick: (e) => { form.sourceMode = "pick"; persist(); syncMode(); },
    }, `Choose from ${d.source_type}s`),
    h("button", {
      type: "button", class: form.sourceMode === "custom" ? "on" : "",
      onclick: () => { form.sourceMode = "custom"; persist(); syncMode(); },
    }, "Describe manually"),
  );

  function syncMode() {
    [...modeSeg.children].forEach((b, i) => b.classList.toggle("on", i === (form.sourceMode === "custom" ? 1 : 0)));
    pickerWrap.style.display = form.sourceMode === "custom" ? "none" : "";
    customWrap.style.display = form.sourceMode === "custom" ? "" : "none";
    updateCta();
  }

  /* ---- options row ---- */
  const kSelect = h("select", {
    "aria-label": "number of results",
    onchange: (e) => { form.k = Number(e.target.value); persist(); },
  }, [5, 10, 20, 50].map((n) => h("option", { value: n, selected: Number(form.k) === n }, `${n} results`)));

  const minPctRange = h("input", {
    type: "range", min: "0", max: "90", step: "5", value: String(form.minScorePct ?? 0),
    oninput: (e) => { form.minScorePct = Number(e.target.value); persist(); minLabel.textContent = e.target.value + "%"; },
  });
  const minLabel = h("span", { class: "mono" }, `${form.minScorePct ?? 0}%`);

  /* ---- CTA ---- */
  const cta = h("button", { class: "primary cta" }, "Find matches");
  cta.addEventListener("click", run);
  function updateCta() {
    const v = validate(form);
    cta.disabled = !v.ok;
  }

  async function run() {
    const v = validate(form);
    if (!v.ok) { toast(v.errors[0]?.message ?? "check your choices", "err"); return; }
    cta.disabled = true;
    cta.replaceChildren(h("span", { class: "spin" }), " Finding…");
    try {
      const result = await app.client.match({ domain: app.domain, actor_id: app.actorId, ...v.request });
      app.lastRequest = { domain: app.domain, actor_id: app.actorId, ...v.request };
      app.lastResult = result;
      const { k, minScorePct, rankMode } = form;
      app.lastForm = { k, minScorePct, rankMode };
      location.hash = "#/results";
    } catch (e) {
      toast(e.message, "err");
    } finally {
      cta.disabled = false;
      cta.replaceChildren("Find matches");
    }
  }
  form.k = Number(form.k);

  /* ---- assemble ---- */
  const pickerWrap = h("div", {},
    h("div", { class: "field" }, searchInput),
    grid,
  );
  const customWrap = h("div", {}, customArea);

  return h("div", { class: "home" },
    h("section", { class: "hero" },
      h("h1", {}, "What are we matching today?"),
      h("p", { class: "sub" },
        `Pick a ${d.source_type} and the engine will find and rank the best-fitting ${d.target_type}s — with the reasons for every match.`),
    ),
    h("section", { class: "card" },
      h("h2", {}, `1 · Who are we matching?`),
      modeSeg,
      h("div", { style: "margin-top:12px" }, pickerWrap, customWrap),
    ),
    h("section", { class: "card" },
      h("h2", {}, "2 · What are you looking for?"),
      h("div", { class: "options-row" },
        h("label", { class: "opt" }, h("span", {}, "Show"), kSelect),
        h("label", { class: "opt" }, h("span", {}, "Only matches above"), h("div", { class: "range-wrap" }, minPctRange, minLabel)),
      ),
      h("details", { class: "adv" },
        h("summary", {}, "How should it rank?"),
        h("div", { class: "radio-row" },
          h("label", { class: "check" }, h("input", {
            type: "radio", name: "rankMode", checked: form.rankMode !== "rules",
            onchange: () => { form.rankMode = "smart"; persist(); },
          }), h("span", {}, h("b", {}, "Smart"), " — combines the rule-based scorer with everything the system has learned")),
          h("label", { class: "check" }, h("input", {
            type: "radio", name: "rankMode", checked: form.rankMode === "rules",
            onchange: () => { form.rankMode = "rules"; persist(); },
          }), h("span", {}, h("b", {}, "Classic rules only"), " — the original deterministic scoring")),
        ),
      ),
    ),
    h("section", { class: "run-row" }, cta),
  );
}
