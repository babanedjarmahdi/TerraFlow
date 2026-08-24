import { renderHome } from "./views/home.js";
import { renderResults } from "./views/results.js";
import { h } from "./ui/dom.js";
import { toast } from "./ui/components.js";
import { load, save } from "./core/store.js";
import { EngineClient } from "./api/client.js";

/* Shared app state — deliberately tiny. */
const app = {
  client: null,
  baseUrl: null,
  apiKey: null,
  domains: [],
  domain: null,
  descriptor: null,
  actorId: null,
  interactions: 0,
  lastResult: null,
  lastRequest: null,
  lastForm: null,

  /** header learning indicator, driven by real engine alphas */
  updateLearning(alpha) {
    const pill = document.getElementById("learning-pill");
    if (!pill) return;
    const pct = Math.round((alpha ?? 0) * 100);
    pill.style.display = "";
    pill.querySelector(".lp-fill").style.width = `${pct}%`;
    pill.querySelector(".lp-label").textContent =
      pct === 0 ? "Learning your preferences…"
        : pct >= 100 ? "Fully personalized"
          : `Personalized ${pct}%`;
    if (app.interactions > 0) {
      pill.title = `${app.interactions} signal${app.interactions === 1 ? "" : "s"} from you so far`;
    }
  },
};

function currentRoute() {
  const name = (location.hash || "#/").replace(/^#\/?/, "").split("/")[0];
  return name === "results" ? "results" : "home";
}

async function render() {
  document.getElementById("drawer-root").replaceChildren();
  const main = document.getElementById("app");
  try {
    const out = currentRoute() === "results" ? renderResults(app) : renderHome(app);
    main.replaceChildren(out instanceof Node ? out : await out);
  } catch (e) {
    const err = document.createElement("div");
    err.className = "banner-error";
    err.textContent = `render failed: ${e.message}`;
    main.replaceChildren(err);
  }
}

window.addEventListener("hashchange", render);

/* settings popover */
function buildSettings() {
  const pop = h("div", { class: "gear-pop", style: "display:none" });
  const input = h("input", { type: "text", value: app.baseUrl ?? "", spellcheck: "false" });
  const status = h("span", { class: "hint" }, "");
  async function reconnect(urlOverride) {
    if (urlOverride) input.value = urlOverride;
    const url = (urlOverride ?? input.value).trim().replace(/\/+$/, "");
    if (!url) return;
    try {
      const c = new EngineClient({ baseUrl: url, apiKey: app.apiKey });
      const health = await c.health();
      const { domains } = await c.listDomains();
      Object.assign(app, { client: c, baseUrl: url, apiKey: app.apiKey, health, domains });
      app.domain = domains.includes(app.domain) ? app.domain : domains[0] ?? null;
      if (app.domain) {
        app.descriptor = await c.domainDescriptor(app.domain);
        save("domain", app.domain);
      }
      save("baseUrl", url);
      status.textContent = "connected ✓";
      status.className = "hint ok";
      toast("Engine connected", "ok");
      render();
    } catch (e) {
      status.textContent = e.message;
      status.className = "hint err";
    }
  }
  pop.append(
    h("div", { class: "field" }, h("label", {}, "Engine address"), input),
    h("div", { class: "actions-row" },
      h("button", { class: "primary sm", onclick: reconnect }, "Reconnect"),
      status),
  );
  return { pop, reconnect };
}
const settings = buildSettings();
document.getElementById("gear-btn").addEventListener("click", () => {
  const pop = settings.pop;
  const open = pop.style.display !== "none";
  pop.style.display = open ? "none" : "";
  if (!open) {
    const bar = document.querySelector(".topbar");
    if (!pop.isConnected) bar.append(pop);
    const r = document.getElementById("gear-btn").getBoundingClientRect();
    pop.style.top = `${r.bottom + 8}px`;
    pop.style.right = `${window.innerWidth - r.right}px`;
  }
});

/* boot: restore endpoint + session actor, silently connect */
(async function boot() {
  app.actorId = load("actorId", null) ?? (() => {
    const id = `visitor-${crypto.randomUUID().slice(0, 8)}`;
    save("actorId", id);
    return id;
  })();
  app.baseUrl = load("baseUrl", null);
  app.apiKey = load("apiKey", "") || null;
  let domainPref = load("domain", null);

  if (app.baseUrl) {
    try {
      const client = new EngineClient({ baseUrl: app.baseUrl, apiKey: app.apiKey });
      await client.health();
      Object.assign(app, { client });
      const { domains } = await client.listDomains();
      app.domains = domains;
      if (!domains.includes(domainPref)) domainPref = domains[0] ?? null;
      if (domainPref) {
        app.domain = domainPref;
        app.descriptor = await client.domainDescriptor(domainPref);
      }
    } catch {
      /* offline; settings gear shows the error on manual reconnect */
    }
  } else {
    // first run: default local engine
    app.baseUrl = "http://127.0.0.1:8791";
    save("baseUrl", app.baseUrl);
    await settings.reconnect(app.baseUrl);
  }

  if (app.client && !app.descriptor && app.domains.length) {
    try {
      app.domain = app.domains[0];
      app.descriptor = await app.client.domainDescriptor(app.domain);
    } catch { /* handled in views */ }
  }
  render();
})();
