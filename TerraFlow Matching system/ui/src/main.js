import { h } from "./ui/dom.js";
import { toast, closeModal } from "./ui/components.js";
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
    const pct = Math.round((alpha ?? 0) * 100);
    const pill = document.getElementById("learnPill");
    if (!pill) return;
    if (pct === 0 && app.interactions === 0) {
      pill.style.display = "none";
      return;
    }
    pill.style.display = "";
    pill.lastChild.textContent = pct === 0 ? "learning…" : `${pct}% personalized`;
    pill.title =
      pct === 0 ? "not enough signals yet" : `\u03B1=${alpha?.toFixed?.(3) ?? alpha} \u00b7 ${app.interactions} of your interactions`;
  },

  stat(key, value) {
    if (key === "matches") setStat("stMatches", value);
    else if (key === "sources") setStat("stSources", value);
  },
};

/* status bar helpers */
function setSb(msg, tone) {
  const el = document.getElementById("sbMsg");
  const dot = document.getElementById("sbDot");
  if (el) el.textContent = msg;
  if (dot) { dot.className = "dot"; if (tone) dot.classList.add(tone); }
}
function setSbMeta(text) {
  const el = document.getElementById("sbMeta");
  if (el) el.textContent = text;
}

function setStat(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value ?? "\u2014");
}

function fatal(msg) {
  const el = document.getElementById("fatal");
  if (!el) return;
  el.style.display = "";
  el.textContent = `Something went wrong: ${msg}`;
}
window.addEventListener("error", (e) => fatal(e.message));
window.addEventListener("unhandledrejection", (e) => fatal(e.reason?.message ?? String(e.reason)));

/* ---------- theme ---------- */
const themeBtn = document.getElementById("themeBtn");
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  themeBtn.textContent = t === "dark" ? "\u2600\uFE0F" : "\uD83C\uDF19";
  save("theme", t);
}
applyTheme(load("theme", "dark"));
themeBtn.addEventListener("click", () =>
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));

/* ---------- gear popover (engine address) ---------- */
const pop = h("div", { class: "gear-pop", style: "display:none" });
const urlInput = h("input", { type: "text", spellcheck: "false" });
const gearStatus = h("span", { style: "font-size:12px;color:var(--text-3)" }, "");
document.body.append(pop);

async function reconnect(urlOverride) {
  if (urlOverride) urlInput.value = urlOverride;
  const url = (urlOverride ?? urlInput.value).trim().replace(/\/+$/, "");
  if (!url) return false;
  setSb("connecting\u2026", "warn");
  try {
    const c = new EngineClient({ baseUrl: url, apiKey: app.apiKey });
    await c.health();
    Object.assign(app, { client: c, baseUrl: url });
    const { domains } = await c.listDomains();
    app.domains = domains;
    fillDomainSelect();
    save("baseUrl", url);
    gearStatus.textContent = "connected \u2713";
    gearStatus.style.color = "var(--success)";
    setSb("connected", "");
    setSbMeta(url);
    toast("Engine connected", "ok");
    await loadDomain(load("domain", null));
    return true;
  } catch (e) {
    gearStatus.textContent = e.message;
    gearStatus.style.color = "var(--error)";
    setSb("disconnected", "err");
    setSbMeta(url);
    return false;
  }
}

pop.append(
  h("div", { style: "margin-bottom:10px" }, h("label", {}, "Engine address"), urlInput),
  h("div", { class: "actions-row" },
    h("button", { class: "btn primary sm", onclick: () => reconnect() }, "Reconnect"),
    gearStatus),
);

document.getElementById("gear-btn").addEventListener("click", () => {
  const open = pop.style.display !== "none";
  pop.style.display = open ? "none" : "";
  if (!open) {
    urlInput.value = app.baseUrl ?? "";
    const r = document.getElementById("gear-btn").getBoundingClientRect();
    pop.style.top = `${r.bottom + 8}px`;
    pop.style.right = `${window.innerWidth - r.right}px`;
  }
});

/* ---------- domain selector ---------- */
const domainSel = document.getElementById("domainSel");
function fillDomainSelect() {
  if (!app.domains.length) { domainSel.style.display = "none"; return; }
  domainSel.style.display = "";
  domainSel.replaceChildren(...app.domains.map((name) =>
    h("option", { value: name, selected: name === app.domain }, name)));
}
domainSel.addEventListener("change", async () => {
  save("domain", domainSel.value);
  closeModal();
  await loadDomain(domainSel.value);
});

async function loadDomain(name) {
  if (!app.client) return;
  if (!name || !app.domains.includes(name)) [name] = app.domains; // first run / stale pref
  if (!name) return;
  try {
    app.domain = name;
    app.descriptor = await app.client.domainDescriptor(name);
    fillDomainSelect();
    // header labels from the descriptor — generic by construction
    document.getElementById("sideCol").style.display = "";
    document.getElementById("page").replaceChildren(renderWorkspace(app));
    // catalog count for status bar
    try {
      const t = await app.client.entities(app.descriptor.target_collection, { limit: 1 });
      setSbMeta(`${app.domain} \u00b7 ${t.total ?? "?"} targets`);
    } catch { setSbMeta(app.domain); }
  } catch (e) {
    fatal(`domain "${name}": ${e.message}`);
  }
}

/* ---------- boot ---------- */
(async function boot() {
  app.actorId = load("actorId", null) ?? (() => {
    const id = `visitor-${crypto.randomUUID().slice(0, 8)}`;
    save("actorId", id);
    return id;
  })();
  app.baseUrl = load("baseUrl", null) ?? "http://127.0.0.1:8791";
  app.apiKey = load("apiKey", "") || null;

  const ok = await reconnect(app.baseUrl);
  if (!ok) {
    document.getElementById("page").replaceChildren(
      h("div", { class: "empty" },
        h("div", { class: "big" }, "The matching engine is not reachable."),
        h("p", { class: "meta", style: "justify-content:center" }, `Tried ${app.baseUrl}`),
        h("p", {}, h("code", {}, "node server.ts")),
        h("button", { class: "btn ghost", onclick: () => location.reload() }, "Retry")),
    );
  }
})();
