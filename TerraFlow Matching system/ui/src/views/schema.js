import { h } from "../ui/dom.js";
import { pill, chips } from "../ui/components.js";
import { toJson, truncate } from "../core/format.js";

export async function renderSchema(app) {
  if (!app.client || !app.descriptor) {
    location.hash = "#/connect";
    return h("div");
  }
  const d = app.descriptor;

  let models = null;
  let stats = null;
  try { [models, stats] = await Promise.all([app.client.models(), app.client.stats()]); }
  catch { /* optional panels degrade silently */ }

  const kv = (pairs) => h("dl", { class: "kv" },
    pairs.map(([k, v]) => [h("dt", {}, k), h("dd", { dir: "auto" }, v)]).flat());

  const descriptorCard = h("div", { class: "card" },
    h("h2", {}, "Capability descriptor"),
    kv([
      ["domain", d.name],
      ["source type → collection", `${d.source_type} → ${d.source_collection}`],
      ["target type → collection", `${d.target_type} → ${d.target_collection}`],
      ["inline source supported", String(d.inline_source_supported)],
      ["explanations rendered by domain", String(d.explanations)],
      ["feature schema", `v${d.feature_schema.version} · hash ${d.feature_schema.hash} · ${d.feature_schema.names.length} features`],
    ]),
  );

  const featuresCard = h("div", { class: "card" },
    h("h2", {}, "Feature schema"),
    chips(d.feature_schema.names),
    h("p", { class: "hint", style: "margin-top:8px" },
      "Vectors are positional in this order; the hash is the compatibility key — artifacts trained on a different hash can never be activated."),
  );

  const constraintsCard = h("div", { class: "card" },
    h("h2", {}, "Constraints"),
    d.constraints.length
      ? h("table", { class: "results" },
          h("thead", {}, h("tr", {}, h("th", {}, "name"), h("th", {}, "description"))),
          h("tbody", {}, d.constraints.map((c) => h("tr", {},
            h("td", { class: "mono" }, c.name),
            h("td", { dir: "auto" }, c.doc ?? "—"))))
        )
      : h("p", { class: "hint" }, "none declared"),
  );

  const taxonomyCard = h("div", { class: "card" },
    h("h2", {}, "Event taxonomy"),
    h("table", { class: "results" },
      h("thead", {}, h("tr", {}, h("th", {}, "event type"), h("th", {}, "kind"))),
      h("tbody", {}, d.event_taxonomy.map((t) => h("tr", {},
        h("td", { class: "mono", dir: "auto" }, t.type),
        h("td", {}, t.kind))))
    ),
    h("p", { class: "hint", style: "margin-top:6px" },
      "engagement + outcome kinds feed the per-actor trust curve; exposure events carry the logged feature vectors."),
  );

  const retrieverCard = h("div", { class: "card" },
    h("h2", {}, "Retrievers"),
    chips(d.retrievers.length ? d.retrievers : ["default (all-scan fallback)"]),
  );

  let registryCard = null;
  if (models) {
    const stateRows = [];
    for (const [name, st] of Object.entries(models.state ?? {})) {
      stateRows.push(h("tr", {},
        h("td", { class: "mono", dir: "auto" }, name),
        h("td", { class: "mono" }, st.active ? `${st.active.model_id}@${st.active.version}` : "—"),
        h("td", { class: "mono" }, st.shadow ? `${st.shadow.model_id}@${st.shadow.version}` : "—"),
        h("td", { class: "mono" }, st.prev ? `${st.prev.model_id}@${st.prev.version}` : "—"),
      ));
    }
    registryCard = h("div", { class: "card" },
      h("h2", {}, "Model registry"),
      stateRows.length
        ? h("table", { class: "results" },
            h("thead", {}, h("tr", {},
              h("th", {}, "domain"), h("th", {}, "active"), h("th", {}, "shadow"), h("th", {}, "previous"))),
            h("tbody", {}, stateRows))
        : h("p", { class: "hint" }, toJson(models).slice(0, 400)),
    );
  }

  let statsCard = null;
  if (stats?.domains) {
    const rows = Object.entries(stats.domains).map(([name, s]) => h("tr", {},
      h("td", { class: "mono", dir: "auto" }, name),
      h("td", { class: "mono" }, String(s.sources ?? "—")),
      h("td", { class: "mono" }, String(s.targets ?? "—")),
      h("td", { class: "mono" }, s.feature_schema ? `${s.feature_schema.hash} (v${s.feature_schema.version})` : "—"),
    ));
    statsCard = h("div", { class: "card" },
      h("h2", {}, `Engine inventory · ${stats.events_total ?? "?"} events`),
      h("table", { class: "results" },
        h("thead", {}, h("tr", {},
          h("th", {}, "domain"), h("th", {}, "sources"), h("th", {}, "targets"), h("th", {}, "schema"))),
        h("tbody", {}, rows)),
    );
  }

  return h("div", {},
    h("div", { class: "page-head" },
      h("h1", {}, "Domain Metadata"),
      h("div", { class: "sub" },
        "Everything this console knows about the active domain comes from these descriptors. ",
        "A new domain adapter appears here automatically with zero UI changes."),
    ),
    descriptorCard,
    featuresCard,
    constraintsCard,
    taxonomyCard,
    retrieverCard,
    statsCard,
    registryCard,
  );
}
