import { renderConnect } from "./views/connect.js";
import { renderMatch } from "./views/match.js";
import { renderSchema } from "./views/schema.js";
import { load } from "./core/store.js";

/* Global app state — deliberately tiny; views own their local state.
 * Views mutate `app` directly (single shared object) and re-render via hash navigation. */
const app = {
  client: null,
  baseUrl: null,
  apiKey: null,
  domains: [],
  domain: null,
  descriptor: null,
  health: null,
};

const routes = {
  connect: () => renderConnect(app),
  match: () => renderMatch(app),
  schema: () => renderSchema(app),
};

function currentRoute() {
  const name = (location.hash || "#/connect").replace(/^#\/?/, "").split("/")[0];
  return routes[name] ? name : "connect";
}

function setConnPill() {
  const online = !!app.client;
  const pillEl = document.getElementById("conn-pill");
  pillEl.classList.toggle("online", online);
  document.getElementById("conn-label").textContent = online ? app.baseUrl : "offline";
}

async function render() {
  const route = currentRoute();
  document.querySelectorAll("#nav a").forEach((a) =>
    a.classList.toggle("active", a.dataset.nav === route));
  document.getElementById("drawer-root").replaceChildren();
  const main = document.getElementById("app");
  try {
    const out = routes[route]();
    main.replaceChildren(out instanceof Node ? out : await out);
  } catch (e) {
    const err = document.createElement("div");
    err.className = "banner-error";
    err.textContent = `render failed: ${e.message}`;
    main.replaceChildren(err);
  }
}

window.addEventListener("hashchange", render);
document.getElementById("conn-pill").addEventListener("click", () => { location.hash = "#/connect"; });

/* Boot: restore last endpoint, auto-connect silently so the console is usable immediately. */
(async function boot() {
  app.baseUrl = load("baseUrl", null);
  app.apiKey = load("apiKey", "") || null;
  if (!app.baseUrl) { await render(); return; }

  try {
    const { EngineClient } = await import("./api/client.js");
    const client = new EngineClient({ baseUrl: app.baseUrl, apiKey: app.apiKey });
    const health = await client.health();
    Object.assign(app, { client, health });
    const { domains } = await client.listDomains();
    app.domains = domains;
    let domain = load("lastDomain", null);
    if (!domains.includes(domain)) domain = domains[0] ?? null;
    if (domain) {
      app.domain = domain;
      app.descriptor = await client.domainDescriptor(domain);
    }
  } catch { /* stay offline — Connection view handles retry */ }
  setConnPill();
  render();
})();
