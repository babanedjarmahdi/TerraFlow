import { h } from "./ui/dom.js";
import { toast } from "./ui/components.js";
import { load, save } from "./core/store.js";
import { EngineClient } from "./api/client.js";
import { renderWorkspace } from "./views/workspace.js";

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
  lastSourceDoc: null,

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

function fatal(msg) {
  const el = document.getElementById("fatal");
  if (!el) return;
  el.style.display = "";
  el.textContent = `Something went wrong: ${msg}`;
}
window.addEventListener("error", (e) => fatal(e.message));
window.addEventListener("unhandledrejection", (e) => fatal(e.reason?.message ?? String(e.reason)));

/* settings popover (engine address) */
function buildSettings() {
  const pop = h("div", { class: "gear-pop", style: "display:none" });
  const input = h("input", { type: "text", value: "", spellcheck: "false" });
  const status = h("span", { class: "hint" }, "");
  async function reconnect(urlOverride) {
    if (urlOverride) input.value = urlOverride;
    const url = (urlOverride ?? input.value).trim().replace(/\/+$/, "");
    if (!url) return;
    try {
      const c = new EngineClient({ baseUrl: url, apiKey: app.apiKey });
      await c.health();
      const { domains } = await c.listDomains();
      Object.assign(app, { client: c, baseUrl: url, domains });
      app.domain = domains.includes(app.domain) ? app.domain : domains[0] ?? null;
      if (app.domain) {
        app.descriptor = await c.domainDescriptor(app.domain);
        save("domain", app.domain);
      }
      save("baseUrl", url);
      status.textContent = "connected ✓";
      status.className = "hint ok";
      toast("Engine connected", "ok");
      mount();
    } catch (e) {
      status.textContent = e.message;
      status.className = "hint err";
    }
  }
  pop.append(
    h("div", { class: "field" }, h("label", {}, "Engine address"), input),
    h("div", { class: "actions-row" },
      h("button", { class: "primary sm", onclick: () => reconnect() }, "Reconnect"),
      status),
  );
  return { pop, reconnect };
}
const settings = buildSettings();
document.getElementById("gear-btn").addEventListener("click", () => {
  const pop = settings.pop;
  const open = pop.style.display !== "none";
  pop.style.display = open ? "none" : "";
  if (!open && !pop.isConnected) document.body.append(pop);
  const r = document.getElementById("gear-btn").getBoundingClientRect();
  pop.style.top = `${r.bottom + 8}px`;
  pop.style.right = `${window.innerWidth - r.right}px`;
});

function mount() {
  if (!app.client || !app.descriptor) return;
  document.getElementById("app").replaceChildren(renderWorkspace(app));
}

/* boot */
(async function boot() {
  app.actorId = load("actorId", null) ?? (() => {
    const id = `visitor-${crypto.randomUUID().slice(0, 8)}`;
    save("actorId", id);
    return id;
  })();
  app.baseUrl = load("baseUrl", null) ?? "http://127.0.0.1:8791";
  app.apiKey = load("apiKey", "") || null;

  try {
    const client = new EngineClient({ baseUrl: app.baseUrl, apiKey: app.apiKey });
    await client.health();
    app.client = client;
    const { domains } = await client.listDomains();
    app.domains = domains;
    let domainPref = load("domain", null);
    if (!domains.includes(domainPref)) domainPref = domains[0] ?? null;
    if (domainPref) {
      app.domain = domainPref;
      app.descriptor = await client.domainDescriptor(domainPref);
    }
    mount();
  } catch (e) {
    // engine unreachable — show a human message with a retry button
    document.getElementById("app").replaceChildren(
      h("div", { class: "empty" },
        h("div", { class: "big" }, "The matching engine is not reachable."),
        h("p", { class: "hint" }, `Tried ${app.baseUrl} — start it with: node server.ts`),
        h("button", { class: "primary", onclick: () => location.reload() }, "Retry")),
    );
  }
})();
