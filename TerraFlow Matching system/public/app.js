"use strict";
const D = window.MATCH_DATA;
const TIERS = [
  { key: "excellent", label: "ممتازة",    min: 80, max: 100, color: "#16a34a" },
  { key: "good",      label: "جيدة جداً", min: 65, max: 79,  color: "#0891b2" },
  { key: "medium",    label: "متوسطة",    min: 50, max: 64,  color: "#d97706" },
  { key: "low",       label: "ضعيفة",     min: 30, max: 49,  color: "#dc2626" },
];
const propByKey = new Map(D.properties.map((p) => [p.id + "#" + p.row, p]));

/* ---------- utils ---------- */
function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
function tierOf(pct) { return TIERS.find((t) => pct >= t.min && pct <= t.max) || TIERS[3]; }
function ring(percent, color, size, stroke) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${(c * percent / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}
function tagClass(tag) {
  if (/✓|ضمن|مطابق|قريب من الطريق/.test(tag)) return "ok";
  if (/قريب من المطلوب|أقل قليلاً|أعلى بنسبة قليلة|نوع قريب|بدون تحديد/.test(tag)) return "warn";
  if (/مختلف|مستبعد|يتجاوز|أعلى من/.test(tag)) return "bad";
  return "";
}
function waLink(phone) {
  let n = String(phone || "").replace(/\D/g, "");
  if (n.startsWith("0")) n = "213" + n.slice(1);
  if (!n.startsWith("213")) n = "213" + n;
  return "https://wa.me/" + n;
}
function mapsLink(p) {
  const c = p.coords && p.coords.includes(",") ? p.coords : (/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(p.loc) ? p.loc : null);
  return c ? "https://www.google.com/maps?q=" + encodeURIComponent(c.replace(/\s/g, "")) : null;
}
function parsePriceNum(p) {
  if (!p.price) return Infinity;
  if (p.price.target != null) return p.price.target;
  if (p.price.min != null) return (p.price.min + (p.price.max ?? p.price.min)) / 2;
  return Infinity;
}

/* ---------- favorites ---------- */
const favs = new Set(JSON.parse(localStorage.getItem("tf_favs") || "[]"));
function saveFavs() { localStorage.setItem("tf_favs", JSON.stringify([...favs])); updateFavCount(); }
function updateFavCount() {
  document.getElementById("favCnt").textContent = favs.size || "";
}

/* ---------- state ---------- */
const state = {
  view: "client", clientFilter: "all", clientSearch: "",
  selected: null, tier: "all", propSearch: "", sort: "percent",
  ovMin: 65, ovSearch: "", favOnly: false,
};

/* ---------- theme ---------- */
const themeBtn = document.getElementById("themeBtn");
themeBtn.onclick = () => {
  const dark = document.documentElement.dataset.theme === "dark";
  document.documentElement.dataset.theme = dark ? "" : "dark";
  themeBtn.textContent = dark ? "🌙" : "☀️";
  localStorage.setItem("tf_theme", dark ? "" : "dark");
};
if (localStorage.getItem("tf_theme")) {
  document.documentElement.dataset.theme = localStorage.getItem("tf_theme");
  themeBtn.textContent = localStorage.getItem("tf_theme") === "dark" ? "☀️" : "🌙";
}

/* ---------- header stats ---------- */
document.getElementById("srcFile").textContent = D.sourceFile;
document.getElementById("stProps").textContent = D.counts.properties;
document.getElementById("stClients").textContent = D.clients.length;
document.getElementById("stExc").textContent =
  D.clients.reduce((s, c) => s + c.matches.filter((m) => m.percent >= 80).length, 0);
document.getElementById("stAvg").textContent =
  Math.round(D.clients.reduce((s, c) => s + c.topPercent, 0) / D.clients.length) + "%";

/* ---------- view switching ---------- */
document.querySelectorAll(".viewtab").forEach((tab) =>
  tab.addEventListener("click", () => {
    document.querySelectorAll(".viewtab").forEach((x) => x.classList.remove("active"));
    tab.classList.add("active");
    state.view = tab.dataset.view;
    document.getElementById("sideCol").style.display = state.view === "client" ? "" : "none";
    document.getElementById("clientView").style.display = state.view === "client" ? "" : "none";
    document.getElementById("overviewView").style.display = state.view === "overview" ? "" : "none";
    document.getElementById("favView").style.display = state.view === "fav" ? "" : "none";
    if (state.view === "overview") renderOverview();
    if (state.view === "fav") renderFavView();
  })
);

/* ---------- client sidebar ---------- */
const clientListEl = document.getElementById("clientList");
function renderClients() {
  const q = state.clientSearch.trim();
  const list = D.clients
    .filter((c) => {
      if (state.clientFilter !== "all") {
        if (["مهتم جدا", "مهتم"].includes(state.clientFilter)) {
          if (c.status !== state.clientFilter) return false;
        } else if (!(c.type || "").includes(state.clientFilter)) return false;
      }
      if (q && !(c.name + " " + c.phone + " " + c.locPref + " " + c.details).includes(q)) return false;
      return true;
    })
    .sort((a, b) => b.topPercent - a.topPercent);

  clientListEl.innerHTML = list.map((c) => {
    const t = tierOf(c.topPercent);
    const exc = c.matches.filter((m) => m.percent >= 80).length;
    return `<button class="client-item ${state.selected === c.row ? "active" : ""}" data-row="${c.row}">
      <div style="position:relative;width:42px;height:42px;flex-shrink:0;color:${t.color}">
        ${ring(c.topPercent, t.color, 42, 4)}
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:900;color:${t.color}">${c.topPercent}%</div>
      </div>
      <div class="ci-info">
        <div class="ci-name">${esc(c.name)}</div>
        <div class="ci-meta">
          <span class="dot" style="background:${c.status === "مهتم جدا" ? "#dc2626" : "#d97706"}"></span>${esc(c.status)}
          <span>•</span>${esc(c.type || "—")}
          ${exc ? `<span style="color:${t.color};font-weight:800">• ${exc} ممتازة</span>` : ""}
        </div>
      </div>
    </button>`;
  }).join("") || '<div class="empty">لا يوجد عملاء مطابقون للبحث</div>';
}

function selectClient(row, scroll) {
  const target = D.clients.find((x) => x.row === row) || D.clients[0];
  if (!target) return;
  state.selected = target.row;
  state.tier = "all";
  state.propSearch = "";
  state.favOnly = false;
  document.getElementById("propSearch").value = "";
  document.getElementById("favOnly").checked = false;
  renderClients();
  renderProfile();
  renderTiers();
  renderProps();
  if (scroll) document.querySelector(".profile").scrollIntoView({ behavior: "smooth", block: "start" });
}

clientListEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".client-item");
  if (!btn) return;
  const row = Number(btn.dataset.row);
  selectClient(Number.isFinite(row) ? row : null, true);
});
document.querySelectorAll(".chip").forEach((ch) =>
  ch.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((x) => x.classList.remove("active"));
    ch.classList.add("active");
    state.clientFilter = ch.dataset.cf;
    renderClients();
  })
);
document.getElementById("clientSearch").addEventListener("input", (e) => {
  state.clientSearch = e.target.value;
  renderClients();
});

/* ---------- profile ---------- */
function renderProfile() {
  const c = D.clients.find((x) => x.row === state.selected);
  const el = document.getElementById("profile");
  if (!c) { el.innerHTML = ""; return; }

  const counts = {};
  TIERS.forEach((t) => counts[t.key] = c.matches.filter((m) => m.percent >= t.min && m.percent <= t.max).length);
  const totalM = Math.max(1, c.matches.length);
  const distHtml = TIERS.map((t) =>
    `<div style="width:${(counts[t.key] / totalM * 100).toFixed(1)}%;background:${t.color}"></div>`).join("");
  const legend = TIERS.map((t) =>
    `<span><i style="background:${t.color}"></i>${t.label}: <b>${counts[t.key]}</b></span>`).join("");

  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;align-items:flex-start">
      <h2>👤 ${esc(c.name)}</h2>
      <div class="act-row">
        <a class="contact-btn" href="tel:${esc(c.phone)}">📞 <span dir="ltr">${esc(c.phone)}</span></a>
        <a class="contact-btn wa-btn" href="${waLink(c.phone)}" target="_blank">💬 واتساب</a>
      </div>
    </div>
    <div class="p-badges">
      <span class="badge ${c.status === "مهتم جدا" ? "hot" : "norm"}">${c.status === "مهتم جدا" ? "🔥 مهتم جداً" : "مهتم"}</span>
      <span class="badge type">🏷 ${esc(c.type || "—")}</span>
      ${c.areaReqLabel ? `<span class="badge loc">📐 ${esc(c.areaReqLabel)}</span>` : ""}
      <span class="badge norm">${c.matches.length} عقار مطابق</span>
    </div>
    <div class="profile-grid">
      <div class="p-field"><b>الموقع المفضل</b>${esc(c.locPref) || "—"}</div>
      <div class="p-field"><b>تفاصيل الطلب</b>${esc(c.details) || "—"}</div>
      <div class="p-field"><b>ملاحظات إضافية</b>${esc(c.extraNotes) || "—"}</div>
      <div class="p-field"><b>تاريخ التسجيل</b><span dir="ltr">${esc(c.dateReg)}</span></div>
    </div>
    <div class="dist">
      <div class="dist-title">توزيع المطابقات حسب التصنيف</div>
      <div class="dist-bar">${distHtml}</div>
      <div class="dist-legend">${legend}</div>
    </div>`;
}

/* ---------- tier tabs ---------- */
function renderTiers() {
  const c = D.clients.find((x) => x.row === state.selected);
  const el = document.getElementById("tierTabs");
  if (!c) { el.innerHTML = ""; return; }
  const counts = { all: c.matches.length };
  TIERS.forEach((t) => counts[t.key] = c.matches.filter((m) => m.percent >= t.min && m.percent <= t.max).length);

  el.innerHTML = [
    `<button class="tier-tab ${state.tier === "all" ? "active" : ""}" data-tier="all"
       style="${state.tier === "all" ? "background:#2563eb" : ""}">الكل <span class="cnt">${counts.all}</span></button>`,
    ...TIERS.map((t) =>
      `<button class="tier-tab ${state.tier === t.key ? "active" : ""}" data-tier="${t.key}"
         style="${state.tier === t.key ? `background:${t.color}` : `color:${t.color}`}">
         ${t.label} (${t.min}+) <span class="cnt">${counts[t.key]}</span></button>`),
  ].join("");
}
document.getElementById("tierTabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tier-tab");
  if (!btn) return;
  state.tier = btn.dataset.tier;
  renderTiers();
  renderProps();
});
/* ---------- property cards ---------- */
function barsHtml(b) {
  const rows = [
    ["النوع", b.type, "#6366f1"],
    ["الموقع", b.loc, "#0ea5e9"],
    ["المساحة", b.area, "#16a34a"],
    ["السعر", b.price, "#d97706"],
  ];
  return `<div class="bars">${rows.map(([label, v, color]) =>
    `<div class="brow"><label>${label}</label>
      <div class="track"><div class="fill" style="width:${Math.round(v * 100)}%;background:${color}"></div></div>
      <span class="bval">${Math.round(v * 100)}</span></div>`).join("")}</div>`;
}
function cardHtml(m, i, cName) {
  const p = propByKey.get(m.key);
  const t = tierOf(m.percent);
  const notes = p.notes && p.notes.length > 4;
  const faved = favs.has(m.key);
  const ml = mapsLink(p);
  return `<article class="prop ${faved ? "faved" : ""}" id="card-${CSS.escape(m.key)}" style="animation-delay:${Math.min(i * 25, 350)}ms">
    <button class="star-btn ${faved ? "on" : ""}" data-k="${esc(m.key)}" title="مفضلة">⭐</button>
    <div class="prop-head">
      <div class="score-wrap" style="color:${t.color}">
        ${ring(m.percent, t.color, 64, 6)}
        <div class="score-num" style="color:${t.color}">${m.percent}%</div>
      </div>
      <div style="flex:1;min-width:0;padding-left:26px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="prop-id" style="cursor:pointer" data-open="${esc(m.key)}">${esc(p.id)}</span>
          ${p.status ? `<span class="tag ok">${esc(p.status)}</span>` : ""}
        </div>
        <div class="prop-loc">📍 ${esc(p.loc) || "—"}</div>
      </div>
    </div>
    <div class="tags">${m.tags.map((tg) => `<span class="tag ${tagClass(tg)}">${esc(tg)}</span>`).join("")}</div>
    ${barsHtml(m.breakdown)}
    <div class="prop-grid">
      <div><b>النوع</b>${esc(p.typeResolved || "غير محدد")}</div>
      <div><b>المساحة</b>${p.area != null ? p.area + " م²" : "—"}</div>
      <div><b>السعر</b><span dir="rtl">${esc(p.priceRaw || "—")}</span></div>
      <div><b>أضيف في</b><span dir="ltr">${esc(p.dateAdded)}</span></div>
    </div>
    ${notes ? `<button class="notes-toggle" data-k="${esc(m.key)}">📋 الملاحظات والتفاصيل ▾</button>
      <div class="notes" data-notes="${esc(m.key)}">${esc(p.notes)}</div>` : ""}
    <div class="owner-row">
      <span><b style="color:var(--muted)">المالك:</b> ${esc(p.owner) || "—"}</span>
      <div class="act-row">
        ${p.phone ? `<a class="icon-btn" href="tel:${esc(p.phone)}" title="اتصال">📞</a>
        <a class="icon-btn" href="${waLink(p.phone)}" target="_blank" title="واتساب">💬</a>` : ""}
        ${ml ? `<a class="icon-btn" href="${ml}" target="_blank" title="الموقع على الخريطة">🗺️</a>` : ""}
        <button class="icon-btn" data-open="${esc(m.key)}" title="التفاصيل الكاملة">ℹ️</button>
      </div>
    </div>
  </article>`;
}

function filteredMatches() {
  const c = D.clients.find((x) => x.row === state.selected);
  if (!c) return { c, list: [] };
  let list = c.matches.slice();
  if (state.tier !== "all") {
    const t = TIERS.find((x) => x.key === state.tier);
    list = list.filter((m) => m.percent >= t.min && m.percent <= t.max);
  }
  if (state.favOnly) list = list.filter((m) => favs.has(m.key));
  const q = state.propSearch.trim();
  if (q) {
    list = list.filter((m) => {
      const p = propByKey.get(m.key);
      return (p.loc + " " + p.owner + " " + p.notes + " " + p.id + " " + (p.typeResolved || "")).includes(q);
    });
  }
  if (state.sort === "area") list.sort((a, b) => (propByKey.get(b.key).area ?? -1) - (propByKey.get(a.key).area ?? -1));
  else if (state.sort === "price") list.sort((a, b) => parsePriceNum(propByKey.get(a.key)) - parsePriceNum(propByKey.get(b.key)));
  return { c, list };
}

function renderProps() {
  const el = document.getElementById("props");
  const { c, list } = filteredMatches();
  el.innerHTML = !c
    ? '<div class="empty">اختر عميلاً من القائمة لعرض العقارات المقترحة 👈</div>'
    : list.map((m, i) => cardHtml(m, i)).join("")
      || '<div class="empty">لا توجد عقارات ضمن هذا التصنيف 🔍</div>';
}

document.getElementById("props").addEventListener("click", (e) => {
  const star = e.target.closest(".star-btn");
  if (star) {
    const k = star.dataset.k;
    favs.has(k) ? favs.delete(k) : favs.add(k);
    saveFavs();
    star.classList.toggle("on");
    star.closest(".prop").classList.toggle("faved");
    return;
  }
  const nt = e.target.closest(".notes-toggle");
  if (nt) {
    const n = document.querySelector(`[data-notes="${CSS.escape(nt.dataset.k)}"]`);
    if (n) n.classList.toggle("open");
    return;
  }
  const open = e.target.closest("[data-open]");
  if (open) openModal(open.dataset.open);
});
document.getElementById("propSearch").addEventListener("input", (e) => {
  state.propSearch = e.target.value;
  renderProps();
});
document.getElementById("sortSel").addEventListener("change", (e) => {
  state.sort = e.target.value;
  renderProps();
});
document.getElementById("favOnly").addEventListener("change", (e) => {
  state.favOnly = e.target.checked;
  renderProps();
});
document.getElementById("printBtn").onclick = () => window.print();

/* ---------- CSV export ---------- */
document.getElementById("csvBtn").onclick = () => {
  const c = D.clients.find((x) => x.row === state.selected);
  if (!c) return;
  const { list } = filteredMatches();
  const head = ["النسبة%", "معرف العقار", "النوع", "الحالة", "الموقع", "المساحة", "السعر", "المالك", "هاتف المالك", "أسباب المطابقة"];
  const lines = [head.join(",")].concat(list.map((m) => {
    const p = propByKey.get(m.key);
    return [m.percent, p.id, p.typeResolved || "", p.status || "", p.loc, p.area ?? "", p.priceRaw, p.owner, p.phone,
      m.tags.join(" | ")].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",");
  }));
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `مطابقات_${c.name.replace(/\s+/g, "_")}.csv`;
  a.click();
};

/* ---------- modal ---------- */
const modalBack = document.getElementById("modalBack");
function openModal(key) {
  const m = D.clients.find((c) => c.row === state.selected)?.matches.find((x) => x.key === key)
    || D.clients.flatMap((c) => c.matches).find((x) => x.key === key);
  const ownerC = D.clients.find((c) => c.matches.some((x) => x.key === key));
  const p = propByKey.get(key);
  if (!p) return;
  document.getElementById("modalBox").innerHTML = `
    <button class="m-close" onclick="document.getElementById('modalBack').classList.remove('open')">✕</button>
    <h3><span class="prop-id">${esc(p.id)}</span>
      <span class="badge type">${esc(p.typeResolved || "غير محدد")}</span></h3>
    <div style="font-size:13px;color:var(--muted);line-height:1.7">📍 ${esc(p.loc) || "—"}</div>
    <div class="m-grid">
      <div class="p-field"><b>الحالة</b>${esc(p.status) || "—"}</div>
      <div class="p-field"><b>المساحة</b>${p.area != null ? p.area + " م²" : "—"}</div>
      <div class="p-field"><b>السعر المطلوب</b>${esc(p.priceRaw) || "—"}</div>
      <div class="p-field"><b>تاريخ الإضافة</b><span dir="ltr">${esc(p.dateAdded)}</span></div>
      <div class="p-field"><b>اسم المالك</b>${esc(p.owner) || "—"}</div>
      <div class="p-field"><b>رقم المالك</b><span dir="ltr">${esc(p.phone) || "—"}</span></div>
    </div>
    ${p.notes ? `<div class="p-field" style="white-space:pre-line;max-height:180px;overflow-y:auto"><b>الملاحظات الكاملة</b>${esc(p.notes)}</div>` : ""}
    ${ownerC && ownerC.row === state.selected && m ? `
      <div class="dist" style="margin-top:12px">
        <div class="dist-title">تفصيل نقاط المطابقة مع ${esc(ownerC.name)} (${m.percent}%)</div>
        ${barsHtml(m.breakdown)}
        <div class="tags" style="margin-top:9px">${m.tags.map((tg) => `<span class="tag ${tagClass(tg)}">${esc(tg)}</span>`).join("")}</div>
      </div>` : ""}
    <div class="m-actions">
      ${p.phone ? `<a class="contact-btn" href="tel:${esc(p.phone)}">📞 اتصال</a>
        <a class="contact-btn wa-btn" href="${waLink(p.phone)}" target="_blank">💬 واتساب</a>` : ""}
      ${mapsLink(p) ? `<a class="contact-btn" style="background:var(--primary)" href="${mapsLink(p)}" target="_blank">🗺️ فتح في الخرائط</a>` : ""}
    </div>`;
  modalBack.classList.add("open");
}
modalBack.addEventListener("click", (e) => { if (e.target === modalBack) modalBack.classList.remove("open"); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") modalBack.classList.remove("open"); });

/* ---------- overview view ---------- */
function renderOverview() {
  const q = state.ovSearch.trim();
  let rows = [];
  for (const c of D.clients) {
    for (const m of c.matches) {
      if (m.percent < state.ovMin) break;
      const p = propByKey.get(m.key);
      if (q && !(c.name + " " + p.id + " " + p.loc + " " + p.owner + " " + (p.typeResolved || "")).includes(q)) continue;
      rows.push({ c, m, p });
    }
  }
  rows.sort((a, b) => b.m.percent - a.m.percent);
  document.getElementById("ovList").innerHTML = rows.slice(0, 200).map(({ c, m, p }) => {
    const t = tierOf(m.percent);
    return `<div class="ov-row" data-row="${c.row}" data-key="${esc(m.key)}">
      <div class="ov-pct" style="background:${t.color}">${m.percent}%</div>
      <div><div class="ov-client">${c.status === "مهتم جدا" ? "🔥 " : ""}${esc(c.name)}</div>
        <div class="ov-sub">${esc(c.type || "")} • ${esc(c.status)}</div></div>
      <div class="ov-prop"><b>${esc(p.id)}</b> — 📍 ${esc(p.loc) || "—"}<br>
        <span style="color:var(--muted)">${p.area != null ? p.area + " م²" : ""} ${p.priceRaw ? "• " + esc(p.priceRaw) : ""} • ${esc(p.owner) || ""}</span></div>
      <div class="ov-sub">${esc(c.locPref).slice(0, 40)}</div>
      <div class="act-row">${p.phone ? `<a class="icon-btn" href="${waLink(p.phone)}" target="_blank">💬</a>` : ""}</div>
    </div>`;
  }).join("") || '<div class="empty">لا توجد مطابقات بهذه المعايير</div>';
}
document.getElementById("ovList").addEventListener("click", (e) => {
  const row = e.target.closest(".ov-row");
  if (!row) return;
  document.querySelector('[data-view="client"]').click();
  selectClient(Number(row.dataset.row), true);
});
document.getElementById("ovSearch").addEventListener("input", (e) => { state.ovSearch = e.target.value; renderOverview(); });
document.getElementById("ovMin").addEventListener("change", (e) => { state.ovMin = Number(e.target.value); renderOverview(); });

/* ---------- favorites view ---------- */
function renderFavView() {
  const el = document.getElementById("favProps");
  let items = [];
  for (const c of D.clients) {
    for (const m of c.matches) {
      if (favs.has(m.key)) items.push({ c, m });
    }
  }
  items.sort((a, b) => b.m.percent - a.m.percent);
  el.innerHTML = items.length
    ? items.map(({ c, m }, i) => cardHtml(m, i, c.name)).join("")
    : '<div class="empty">لم تقم بإضافة أي عقار للمفضلة بعد ⭐<br>اضغط النجمة على أي بطاقة عقار لإضافتها هنا</div>';
}

/* ---------- init: auto-select the hottest client so results show immediately ---------- */
updateFavCount();
renderClients();
const best = [...D.clients].sort((a, b) =>
  (b.status === "مهتم جدا") - (a.status === "مهتم جدا") || b.topPercent - a.topPercent)[0];
selectClient(best.row, false);

