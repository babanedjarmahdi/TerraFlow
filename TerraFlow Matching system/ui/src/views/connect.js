import { h } from "../ui/dom.js";
import { pill, toast } from "../ui/components.js";
import { EngineClient } from "../api/client.js";
import { load, save } from "../core/store.js";

export function renderConnect(app) {
  const savedBase = app.baseUrl ?? load("baseUrl", "http://127.0.0.1:8791");
  const savedKey = app.apiKey ?? load("apiKey", "");

  const baseInput = h("input", { type: "text", value: savedBase, placeholder: "http://127.0.0.1:8791", spellcheck: "false" });
  const keyInput = h("input", { type: "text", value: savedKey, placeholder: "only if the engine requires x-api-key", spellcheck: "false" });

  const statusBox = h("div", {});

  async function connect(silent = false) {
    const baseUrl = baseInput.value.trim().replace(/\/+$/, "");
    if (!baseUrl) { toast("Engine URL required", "err"); return; }
    const apiKey = keyInput.value.trim() || null;
    if (!silent) statusBox.replaceChildren(h("p", { class: "hint" }, h("span", { class: "spin" }), " connecting…"));

    try {
      const client = new EngineClient({ baseUrl, apiKey });
      const health = await client.health();
      const { domains } = await client.listDomains();

      Object.assign(app, { client, baseUrl, apiKey, health, domains });
      app.domain = domains.includes(app.domain) ? app.domain : null;
      if (!app.domain && domains.length === 1) await selectDomain(domains[0]);

      save("baseUrl", baseUrl);
      save("apiKey", keyInput.value.trim());
      setOnline(true);
      renderStatus();
      if (!silent) toast(`Connected — ${domains.length} domain(s) available`, "ok");
    } catch (e) {
      Object.assign(app, { client: null, health: null, domains: [] });
      setOnline(false);
      statusBox.replaceChildren(
        h("div", { class: "banner-error" },
          h("b", {}, e.code ?? "error"), ` — ${e.message}`,
        ),
      );
    }
  }

  async function selectDomain(name) {
    try {
      app.descriptor = await app.client.domainDescriptor(name);
      app.domain = name;
      save("lastDomain", name);
      renderStatus();
    } catch (e) {
      toast(`Descriptor failed: ${e.message}`, "err");
    }
  }

  function setOnline(on) {
    const p = document.getElementById("conn-pill");
    p.classList.toggle("online", on);
    document.getElementById("conn-label").textContent = on ? app.baseUrl : "offline";
  }

  function renderStatus() {
    const kids = [];
    if (app.health) {
      kids.push(h("div", { class: "meta-strip" },
        pill("engine", app.health.node ?? "?"),
        pill("uptime", `${Math.round(app.health.uptime_s ?? 0)}s`),
        pill("events logged", String(app.health.events_total ?? 0)),
      ));
    }
    if (app.domains?.length) {
      kids.push(h("div", { class: "field" }, h("label", {}, "Active domain"),
        h("select", {
          onchange: (e) => selectDomain(e.target.value),
        }, app.domains.map((d) => h("option", { value: d, selected: d === app.domain }, d))),
        h("p", { class: "hint", style: "margin-top:6px" },
          "The console is generic — everything below this point adapts to what this domain declares."),
      ));

      const counts = [];
      for (const [k, v] of Object.entries(app.health.collections ?? {})) counts.push(pill(k, String(v)));
      if (counts.length) kids.push(h("div", { class: "meta-strip", style: "margin-top:10px" }, counts));
    }
    if (app.domain) {
      kids.push(h("div", { class: "actions-row" },
        h("a", { href: "#/match", class: "ghost", style: "text-decoration:none;padding:8px 16px;border:1px solid var(--line);border-radius:8px;color:var(--text)" }, "Open Request Builder →"),
      ));
    }
    statusBox.replaceChildren(...kids);
  }

  return h("div", {},
    h("div", { class: "page-head" },
      h("h1", {}, "Connection"),
      h("div", { class: "sub" },
        "Point the console at a Matching Engine deployment. It discovers domains, feature schemas, ",
        "constraints and model state at runtime — no domain knowledge is built into this UI.",
      ),
    ),
    h("div", { class: "card" },
      h("h2", {}, "Engine endpoint"),
      h("div", { class: "field" }, h("label", {}, "Base URL"), baseInput),
      h("div", { class: "field" }, h("label", {}, "API key (optional)"), keyInput),
      h("div", { class: "actions-row" },
        h("button", { class: "primary", onclick: () => connect(false) }, "Connect"),
      ),
      h("p", { class: "hint", style: "margin-top:10px" },
        "CORS must be enabled on the engine (it is by default). The key travels as ",
        h("code", {}, "x-api-key"), " on every call except health.",
      ),
    ),
    statusBox,
  );
}
