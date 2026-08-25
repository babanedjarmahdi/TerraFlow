/* global Chart */
'use strict';

/* ================= utilities ================= */
const fmt = n => typeof n === 'number' && isFinite(n) ? new Intl.NumberFormat('en-US').format(n) : '—';
const todayISO = () => new Date().toISOString().slice(0, 10);
const dateFmt = d => {
  if (!d) return '—';
  try { return new Intl.DateTimeFormat('ar-DZ', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d)); }
  catch (e) { return d; }
};
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function normalize(s) {
  return String(s || '').toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '');
}
const COLORS = ['#4f7cff', '#22d3ee', '#34d399', '#fbbf24', '#f87171', '#a78bfa', '#f472b6', '#60a5fa', '#2dd4bf', '#fb923c', '#e879f9', '#93c5fd'];

Chart.defaults.color = '#93a0c4';
Chart.defaults.borderColor = 'rgba(147,160,196,.12)';
Chart.defaults.font.family = '"Segoe UI", Tahoma, sans-serif';
Chart.defaults.plugins.legend.labels.boxWidth = 12;
Chart.defaults.plugins.legend.labels.padding = 14;
Chart.defaults.plugins.tooltip.backgroundColor = '#0d1328';
Chart.defaults.plugins.tooltip.borderColor = '#232f5c';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.textDirection = 'rtl';
Chart.defaults.maintainAspectRatio = false;

/* ================= API layer ================= */
async function api(path, opts) {
  const res = await fetch('/api/' + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || ('HTTP ' + res.status));
  return body;
}

/* ================= App ================= */
const App = {
  S: null,               // state {properties, clients, calls, followups, meta}
  online: false,
  propPage: 1,
  propState: { q: '', type: '', status: '', sort: 'date-desc' },
  charts: [],
  selected: new Set(),
  lastMatches: null,

  async init() {
    this.applySavedTheme();
    try {
      this.S = await api('state');
      this.online = true;
    } catch (e) {
      this.online = false;
      document.getElementById('offlineBanner').classList.remove('hidden');
      document.getElementById('connLabel').textContent = 'غير متصل';
      document.getElementById('connPulse').style.background = '#f87171';
      await this.loadStaticFallback();
    }
    this.bindNav();
    this.bindFilters();
    this.bindPalette();
    this.bindRestore();
    this.bindExcelDrop();
    this.renderAll();
  },

  async loadStaticFallback() {
    return new Promise(resolve => {
      const sc = document.createElement('script');
      sc.src = 'data.js';
      sc.onload = () => {
        const D = window.DASHBOARD_DATA;
        if (!D) return resolve();
        ['properties', 'clients', 'calls', 'followups'].forEach(k => {
          (D[k] || []).forEach(r => { r._rowId = r._rowId || ('S' + Math.random()); });
        });
        this.S = { meta: { sourceFile: D.sourceFile }, ...D };
        resolve();
      };
      sc.onerror = () => resolve();
      document.head.appendChild(sc);
    });
  },

  requireOnline() {
    if (!this.online) { this.toast('النظام في وضع القراءة فقط — شغّل start-crm.cmd للتعديل', 'err'); return false; }
    return true;
  },

  /* ---------- rendering root ---------- */
  renderAll() {
    this.updateBadges();
    this.renderTasks();
    this.renderOverview();
    this.renderPropsTable();
    this.renderClients();
    this.renderEngine();
    this.renderCalls();
    this.renderFollowup();
    this.renderReports();
    this.renderSettings();
  },

  updateBadges() {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('badgeProps', this.S.properties.length);
    set('badgeClients', this.S.clients.length);
    set('badgeCalls', this.S.calls.length);
    set('badgeFu', this.S.followups.length);
    if (this.S.meta.sourceFile) document.getElementById('sourceFile').textContent = this.S.meta.sourceFile;
    if (this.online) {
      document.getElementById('connLabel').textContent = 'متصل · حفظ تلقائي';
      document.getElementById('dbUpdated').textContent = this.S.meta.updatedAt ? new Date(this.S.meta.updatedAt).toLocaleString('en-GB') : 'لا تعديلات بعد';
      document.getElementById('dbCounts').textContent =
        `${this.S.properties.length} عقار · ${this.S.clients.length} عميل · ${this.S.calls.length} تفاعل · ${this.S.followups.length} متابعة`;
      const al = document.getElementById('auditList');
      if (al) al.innerHTML = (this.S.meta.audit || []).slice(0, 50).map(a =>
        `<div class="audit-row"><span class="a-time">${new Date(a.at).toLocaleString('en-GB')}</span><span class="a-action">${esc(a.action)}</span><span>${esc(a.detail || '')}</span></div>`
      ).join('') || '<p style="color:var(--muted);font-size:12.5px">لا نشاط مسجل بعد</p>';
    }
  },

  /* ================= THEME ================= */
  applySavedTheme() {
    const t = localStorage.getItem('tf_theme');
    if (t === 'light') { document.body.dataset.theme = 'light'; }
    const btn = document.querySelector('.sidebar-footer .icon-btn[title*="الوضع"]');
    if (btn) btn.textContent = t === 'light' ? '☀️' : '🌙';
  },

  toggleTheme() {
    const light = document.body.dataset.theme === 'light';
    document.body.dataset.theme = light ? '' : 'light';
    localStorage.setItem('tf_theme', light ? 'dark' : 'light');
    this.applySavedTheme();
    this.renderOverview();
    this.renderReports();
  },

  /* ================= TASKS CENTER ================= */
  computeTasks() {
    const tasks = [];
    const today = todayISO();

    // overdue / due-today call follow-ups
    this.S.calls.forEach(c => {
      if (!c.nextFollowUp) return;
      if (c.nextFollowUp < today) tasks.push({
        type: 'call', color: '#f87171', urgency: 0,
        title: `متابعة متأخرة: ${c.client}`,
        body: `${c.interaction} بتاريخ ${dateFmt(c.date)} · ${c.result || 'بدون نتيجة مسجلة'}`,
        when: `متأخر منذ ${Math.round((new Date(today) - new Date(c.nextFollowUp)) / 864e5)} يوم`,
        rowId: c._rowId, clientRowId: c.clientRowId || '', propertyId: c.propertyId || ''
      });
      else if (c.nextFollowUp === today) tasks.push({
        type: 'call', color: '#fbbf24', urgency: 1,
        title: `متابعة اليوم: ${c.client}`,
        body: `${(c.result || '').slice(0, 80)}`,
        when: 'اليوم', rowId: c._rowId, clientRowId: c.clientRowId || '', propertyId: c.propertyId || ''
      });
    });

    // stale followup files (active but untouched >7 days)
    const weekAgo = Date.now() - 7 * 864e5;
    this.S.followups.forEach(f => {
      if (/تم البيع|غير مهتم/.test(f.dealStatus)) return;
      const last = f.lastFollowUp ? +new Date(f.lastFollowUp) : 0;
      if (last && last < weekAgo) tasks.push({
        type: 'fu', color: '#f87171', urgency: 0,
        title: `ملف بلا متابعة منذ ${(Math.round((Date.now() - last) / 864e5))} يوم: ${f.client}`,
        body: `${f.dealStatus} · ${f.employee} · ${f.notes || ''}`.slice(0, 90),
        when: dateFmt(f.lastFollowUp), rowId: f._rowId
      });
    });

    // very-interested clients never called
    const calledClients = new Set(this.S.calls.map(c => c.client));
    this.S.clients.filter(c => c.status === 'مهتم جدا' && !calledClients.has(c.name)).forEach(c => {
      tasks.push({
        type: 'client', color: '#4f7cff', urgency: 2,
        title: `مهتم جداً لم يُتواصل معه: ${c.name}`,
        body: `يطلب ${c.wantedType} · ${c.location || 'موقع غير محدد'}`,
        when: `سُجّل ${dateFmt(c.regDate)}`, rowId: c._rowId
      });
    });

    // reserved properties (need follow-up on reservation)
    this.S.properties.filter(p => p.status === 'محجوز').forEach(p => {
      tasks.push({
        type: 'prop', color: '#a78bfa', urgency: 2,
        title: `عقار محجوز بحاجة لقرار: ${p.id}`,
        body: `${p.type} ${p.area || ''}م² · ${p.location} · ${p.owner || p.phone || ''}`,
        when: `أُضيف ${dateFmt(p.dateAdded)}`, rowId: p._rowId
      });
    });

    return tasks.sort((a, b) => a.urgency - b.urgency);
  },

  renderTasks() {
    const el = document.getElementById('tasksContent');
    if (!el) return;
    const tasks = this.computeTasks();
    const badge = document.getElementById('badgeTasks');
    if (badge) {
      badge.textContent = tasks.length;
      badge.classList.toggle('hidden', tasks.length === 0);
    }

    if (!tasks.length) {
      el.innerHTML = '<div class="card empty-state" style="padding:60px"><div style="font-size:44px;margin-bottom:14px">🎉</div><h3>لا مهام معلقة</h3><p style="color:var(--muted);font-size:13px;margin-top:6px">كل المتابعات محدثة — عمل رائع!</p></div>';
      return;
    }

    const groups = [
      ['🔴 عاجل — متأخر', t => t.urgency === 0],
      ['🟡 اليوم', t => t.urgency === 1],
      ['🔵 للمتابعة قريباً', t => t.urgency === 2]
    ];

    el.innerHTML = groups.map(([label, pred]) => {
      const items = tasks.filter(pred);
      if (!items.length) return '';
      return `<div class="task-group"><h3>${label} <span class="tag t-gray">${items.length}</span></h3>
        ${items.map(t => `
          <div class="task-item" style="--tc:${t.color}">
            <div class="t-body">
              <h4>${esc(t.title)}</h4>
              <p>${esc(t.body)}</p>
            </div>
            <span class="task-when ${t.urgency === 0 ? 'overdue' : t.urgency === 1 ? 'due-today' : ''}">${esc(t.when)}</span>
            ${t.type === 'client'
              ? `<button class="btn sm primary" onclick='App.openCallLog("${esc(t.rowId)}")'>📞 اتصل الآن</button>
                 <button class="btn sm ghost" onclick="App.openClient360('${esc(t.rowId)}')">👤 الملف</button>`
              : t.type === 'fu'
              ? `<button class="btn sm primary" onclick="App.markFuContacted('${esc(t.rowId)}')">✓ سجّل متابعة</button>`
              : `<button class="btn sm primary" onclick='App.openCallLog(null,"${esc(t.propertyId || '')}")'>📞 تسجيل اتصال</button>`}
          </div>`).join('')}
      </div>`;
    }).join('');
  },

  async markFuContacted(rowId) {
    const rec = this.S.followups.find(f => f._rowId === rowId);
    if (!rec) return;
    try {
      await api('save', { method: 'POST', body: JSON.stringify({ collection: 'followups', record: Object.assign({}, rec, { lastFollowUp: todayISO() }) }) });
      rec.lastFollowUp = todayISO();
      this.renderAll();
      this.toast('تم تحديث آخر متابعة ✓', 'ok');
    } catch (e) { this.toast(e.message, 'err'); }
  },

  /* ================= REPORTS ================= */
  renderReports() {
    if (!document.getElementById('reportKpis')) return;
    const P = this.S.properties, C = this.S.clients;

    const sold = P.filter(p => p.status === 'مباع');
    const cycles = sold.filter(p => p.saleDate && p.dateAdded)
      .map(p => Math.round((new Date(p.saleDate) - new Date(p.dateAdded)) / 864e5)).filter(d => d >= 0);
    const avgCycle = cycles.length ? Math.round(cycles.reduce((a, b) => a + b, 0) / cycles.length) : null;
    const revenue = sold.reduce((s, p) => s + (p.priceNum || 0), 0);

    document.getElementById('reportKpis').innerHTML = [
      { label: 'صفقات مكتملة', val: fmt(sold.length), color: '#34d399', sub: `بقيمة تقديرية ${fmt(Math.round(revenue / 1e6))} مليون دج` },
      { label: 'متوسط مدة البيع', val: avgCycle != null ? fmt(avgCycle) : '—', color: '#22d3ee', sub: 'يوم من الإضافة للبيع' },
      { label: 'معدل التحويل للعميل', val: C.length ? Math.round(P.length && sold.length ? sold.length / Math.max(C.length, 1) * 100 : 0) + '%' : '—', color: '#a78bfa', sub: `${fmt(C.filter(c=>/اشترى/.test(c.status)).length)} عميل اشترى` },
      { label: 'مهام متأخرة', val: fmt(this.computeTasks().filter(t => t.urgency === 0).length), color: '#f87171', sub: 'تحتاج إجراء فوري' }
    ].map(k => `
      <div class="kpi" style="--kc:${k.color}">
        <div class="k-top"><span class="k-label">${k.label}</span></div>
        <div class="k-value">${k.val}</div>
        <div class="k-sub">${k.sub}</div>
      </div>`).join('');

    // funnel
    const stages = ['جديد', 'عرض عقارات مقترحة', 'تفاوض على السعر', 'زيارة مجدولة', 'قرار نهائي'];
    const stageCounts = stages.map(s => C.filter(c => c.stage === s).length);
    const bought = C.filter(c => /اشترى/.test(c.status)).length;
    mkChart.call(this, 'chartFunnel', {
      type: 'bar',
      data: {
        labels: [...stages, 'اشترى ✓'],
        datasets: [{ data: [...stageCounts, bought], backgroundColor: ['#4f7cff', '#60a5fa', '#22d3ee', '#2dd4bf', '#a78bfa', '#34d399'], borderRadius: 6 }]
      },
      options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } } }
    });

    // employees deals stacked
    const emps = this.employees();
    const stKeys = ['قائمة المتابعة', 'قيد التفاوض', 'بانتظار قرار العميل', 'تم البيع', 'غير مهتم'];
    mkChart.call(this, 'chartEmpDeals', {
      type: 'bar',
      data: {
        labels: emps,
        datasets: stKeys.map((s, i) => ({
          label: s,
          data: emps.map(e => this.S.followups.filter(f => f.employee === e && f.dealStatus === s).length),
          backgroundColor: ['#4f7cff', '#fbbf24', '#a78bfa', '#34d399', '#f87171'][i], borderRadius: 5
        }))
      },
      options: { plugins: { legend: { position: 'bottom', labels: { font: { size: 10 } } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } }
    });

    // supply vs demand by area token
    const demand = new Map(), supply = new Map();
    const normLoc = l => normalize(l).replace(/^ناحية\s+/, '').split(/[\s\/،,-]+/).filter(t => t.length >= 3);
    C.forEach(c => normLoc(c.location).forEach(t => demand.set(t, (demand.get(t) || 0) + 1)));
    P.filter(p => p.status !== 'مباع').forEach(p => normLoc(p.location).forEach(t => supply.set(t, (supply.get(t) || 0) + 1)));
    const areasUnion = [...new Set([...demand.keys(), ...supply.keys()])]
      .map(t => ({ t, d: demand.get(t) || 0, s: supply.get(t) || 0 }))
      .sort((a, b) => (b.d - b.s) - (a.d - a.s)).slice(0, 10);
    mkChart.call(this, 'chartSupplyDemand', {
      type: 'bar',
      data: {
        labels: areasUnion.map(a => a.t),
        datasets: [
          { label: 'الطلب (عملاء)', data: areasUnion.map(a => a.d), backgroundColor: 'rgba(244,114,182,.65)', borderRadius: 5 },
          { label: 'العرض (عقارات متاحة)', data: areasUnion.map(a => a.s), backgroundColor: 'rgba(52,211,153,.65)', borderRadius: 5 }
        ]
      },
      options: { plugins: { legend: { position: 'bottom', labels: { font: { size: 11 } } } }, scales: { x: { grid: { display: false }, ticks: { font: { size: 10.5 } } }, y: { beginAtZero: true, ticks: { precision: 0 } } } }
    });

    function mkChart(id, cfg) {
      const prev = this.charts.findIndex(c => c.canvas && c.canvas.id === id);
      if (prev >= 0) { this.charts[prev].destroy(); this.charts.splice(prev, 1); }
      const el = document.getElementById(id);
      if (el) this.charts.push(new Chart(el.getContext('2d'), cfg));
    }

    // leaderboard
    document.getElementById('leaderboardBody').innerHTML = emps.map(e => {
      const active = this.S.followups.filter(f => f.employee === e && !/تم البيع|غير مهتم/.test(f.dealStatus)).length;
      const done = this.S.followups.filter(f => f.employee === e && f.dealStatus === 'تم البيع').length;
      const callsN = this.S.calls.filter(c => c.employee === e).length;
      return `<tr><td><b>${esc(e)}</b></td><td>${active}</td><td><span class="tag t-green">${done}</span></td><td>${callsN}</td></tr>`;
    }).join('');

    // gaps
    document.getElementById('gapBody').innerHTML = (() => {
      const rows = areasUnion.filter(a => a.d > a.s);
      if (!rows.length) return '<tr><td colspan="3" style="text-align:center;color:var(--muted)">لا فجوات واضحة حالياً</td></tr>';
      return rows.map(a =>
        `<tr><td><b>${esc(a.t)}</b></td><td><span class="tag t-red">${a.d}</span></td><td>${a.s}</td></tr>`).join('');
    })();
  },

  /* ================= OVERVIEW ================= */
  countBy(arr, keyFn) {
    const m = new Map();
    arr.forEach(x => { const k = keyFn(x); m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  },

  renderOverview() {
    const rangeEl = document.getElementById('rangeFilter');
    const days = rangeEl ? parseInt(rangeEl.value, 10) : 0;
    const cutoff = days ? new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) : null;

    let P = this.S.properties;
    if (cutoff) P = P.filter(p => !p.dateAdded || p.dateAdded >= cutoff);
    const C = this.S.clients.filter(c => !cutoff || !c.regDate || c.regDate >= cutoff);
    const available = P.filter(p => p.status === 'متوفر').length;
    const hot = C.filter(c => c.status === 'مهتم جدا').length;
    const neg = this.S.followups.filter(f => f.dealStatus === 'قيد التفاوض').length;
    const totalArea = P.reduce((s, p) => s + (+p.area || 0), 0);

    document.getElementById('kpiGrid').innerHTML = [
      { label: 'إجمالي العقارات', val: fmt(P.length), ico: '🏠', color: '#4f7cff', sub: `<b class="up">${fmt(available)}</b> متوفر` },
      { label: 'صفقات نشطة', val: fmt(neg), ico: '🤝', color: '#a78bfa', sub: `${fmt(this.S.followups.filter(f=>f.dealStatus==='بانتظار قرار العميل').length)} بانتظار قرار` },
      { label: 'العملاء', val: fmt(C.length), ico: '👥', color: '#34d399', sub: `<b class="up">${fmt(hot)}</b> مهتم جداً` },
      { label: 'تفاعلات مسجلة', val: fmt(this.S.calls.length), ico: '📞', color: '#22d3ee', sub: 'مكالمات وزيارات' },
      { label: 'مباعة', val: fmt(P.filter(p => p.status === 'مباع').length), ico: '✅', color: '#fbbf24', sub: `${fmt(P.filter(p=>p.status==='للإيجار').length)} للإيجار` },
      { label: 'إجمالي المساحات', val: fmt(totalArea), ico: '📐', color: '#2dd4bf', sub: 'م² تراكمي' },
      { label: 'أسعار مؤكدة', val: fmt(P.filter(p => p.priceNum).length), ico: '💰', color: '#f472b6', sub: `<b>${fmt(P.filter(p=>p.priceEstimate).length)}</b> تقديرية` }
    ].map(k => `
      <div class="kpi" style="--kc:${k.color}">
        <div class="k-top"><span class="k-label">${k.label}</span><span class="k-ico">${k.ico}</span></div>
        <div class="k-value">${k.val}</div>
        <div class="k-sub">${k.sub}</div>
      </div>`).join('');

    this.drawOverviewCharts(P, C);
  },

  drawOverviewCharts(P, C) {
    this.charts.forEach(c => c.destroy());
    this.charts = [];
    const mk = (id, cfg) => {
      const el = document.getElementById(id);
      if (el) this.charts.push(new Chart(el.getContext('2d'), cfg));
    };
    P = P || this.S.properties;
    C = C || this.S.clients;

    const byDay = new Map();
    P.forEach(p => { if (p.dateAdded) byDay.set(p.dateAdded, (byDay.get(p.dateAdded) || 0) + 1); });
    const days = [...byDay.keys()].sort();
    mk('chartTimeline', {
      type: 'bar',
      data: { labels: days.map(d => dateFmt(d)), datasets: [{ data: days.map(d => byDay.get(d)), backgroundColor: 'rgba(79,124,255,.65)', hoverBackgroundColor: '#4f7cff', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } } }
    });

    const doughnut = (id, entries, colors) => mk(id, {
      type: 'doughnut',
      data: { labels: entries.map(t => t[0]), datasets: [{ data: entries.map(t => t[1]), backgroundColor: colors || COLORS, borderWidth: 0, hoverOffset: 8 }] },
      options: { cutout: '62%', plugins: { legend: { position: 'left' } } }
    });

    doughnut('chartTypes', this.countBy(P, p => p.type));
    doughnut('chartStatus', this.countBy(P, p => p.status), ['#34d399', '#22d3ee', '#f87171', '#fbbf24']);

    const locMap = new Map();
    P.forEach(p => { const l = (p.location.split(/[,،]/)[0] || '').trim(); if (l) locMap.set(l, (locMap.get(l) || 0) + 1); });
    const locs = [...locMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
    mk('chartLocations', {
      type: 'bar',
      data: { labels: locs.map(l => l[0]), datasets: [{ data: locs.map(l => l[1]), backgroundColor: 'rgba(34,211,238,.6)', hoverBackgroundColor: '#22d3ee', borderRadius: 6 }] },
      options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { ticks: { font: { size: 11 } } } } }
    });

    doughnut('chartClientStatus', this.countBy(C, c => c.status), ['#4f7cff', '#fbbf24', '#93c5fd', '#f87171']);

    const ct = this.countBy(C, c => c.wantedType);
    mk('chartClientTypes', {
      type: 'bar',
      data: { labels: ct.map(t => t[0]), datasets: [{ data: ct.map(t => t[1]), backgroundColor: 'rgba(167,139,250,.6)', hoverBackgroundColor: '#a78bfa', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } } }
    });

    const buckets = [['أقل من 100 مليون', 0, 1e8], ['100 – 500 مليون', 1e8, 5e8], ['500 مليون – 1 مليار', 5e8, 1e9], ['1 – 5 مليار', 1e9, 5e9], ['أكثر من 5 مليار', 5e9, Infinity]];
    const bc = buckets.map(b => P.filter(p => p.priceNum >= b[1] && p.priceNum < b[2]).length);
    mk('chartPrices', {
      type: 'bar',
      data: { labels: buckets.map(b => b[0]), datasets: [{ data: bc, backgroundColor: 'rgba(244,114,182,.6)', hoverBackgroundColor: '#f472b6', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false }, ticks: { font: { size: 10.5 } } } } }
    });

    const emps = this.employees();
    const stKeys = ['قائمة المتابعة', 'قيد التفاوض', 'بانتظار قرار العميل', 'تم البيع', 'غير مهتم'];
    mk('chartEmployees', {
      type: 'bar',
      data: {
        labels: emps,
        datasets: stKeys.map((s, i) => ({
          label: s,
          data: emps.map(e => this.S.followups.filter(f => f.employee === e && f.dealStatus === s).length),
          backgroundColor: ['#4f7cff', '#fbbf24', '#a78bfa', '#34d399', '#f87171'][i], borderRadius: 5
        }))
      },
      options: { plugins: { legend: { position: 'bottom', labels: { font: { size: 10 } } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } }
    });

    const ab = [['أقل من 80', 80], ['80–150', 150], ['150–300', 300], ['300–600', 600], ['600+', Infinity]];
    const ac = [0, 0, 0, 0, 0];
    P.forEach(p => { const a = +p.area; if (!isFinite(a)) return; const i = ab.findIndex(b => a < b[1]); ac[i < 0 ? 4 : i]++; });
    mk('chartAreas', {
      type: 'bar',
      data: { labels: ab.map(b => b[0] + ' م²'), datasets: [{ data: ac, backgroundColor: 'rgba(52,211,153,.55)', hoverBackgroundColor: '#34d399', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } } }
    });
  },

  /* ================= PROPERTIES ================= */
  filteredProps() {
    let list = this.S.properties;
    const st = this.propState;
    if (st.q) {
      const q = normalize(st.q);
      list = list.filter(p => normalize([p.id, p.type, p.location, p.owner, p.phone, p.notes].join(' ')).includes(q));
    }
    if (st.type) list = list.filter(p => p.type === st.type);
    if (st.status) list = list.filter(p => p.status === st.status);
    const priceOf = p => p.priceNum ?? p.priceEstimate;
    const strCmp = k => (a, b) => String(a[k] || '').localeCompare(String(b[k] || ''), 'ar');
    const cmpMap = {
      'date-desc': (a, b) => (b.dateAdded || '').localeCompare(a.dateAdded || ''),
      'date-asc': (a, b) => (a.dateAdded || '9').localeCompare(b.dateAdded || '9'),
      'price-desc': (a, b) => (priceOf(b) || -1) - (priceOf(a) || -1),
      'price-asc': (a, b) => (priceOf(a) ?? 9e15) - (priceOf(b) ?? 9e15),
      'area-desc': (a, b) => (+b.area || 0) - (+a.area || 0),
      'area-asc': (a, b) => ((+a.area ?? 9e15)) - ((+b.area ?? 9e15)),
      'id-asc': strCmp('id'), 'id-desc': (a, b) => strCmp('id')(b, a),
      'type-asc': strCmp('type'), 'type-desc': (a, b) => strCmp('type')(b, a),
      'status-asc': strCmp('status'), 'status-desc': (a, b) => strCmp('status')(b, a),
      'location-asc': strCmp('location'), 'location-desc': (a, b) => strCmp('location')(b, a)
    };
    return [...list].sort(cmpMap[this.propState.sort] || cmpMap['date-desc']);
  },

  renderPropsTable() {
    const PAGE_SIZE = 20;
    let list = this.filteredProps();

    // header sort indicators
    document.querySelectorAll('#propsTable th.sortable').forEach(th => {
      th.classList.remove('sorted-asc', 'sorted-desc');
      if (th.dataset.sort === this.propState.sort) th.classList.add('sorted-desc');
      else if (th.dataset.sort + '-asc' === this.propState.sort) th.classList.add('sorted-asc');
    });

    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (this.propPage > pages) this.propPage = pages;
    const slice = list.slice((this.propPage - 1) * PAGE_SIZE, this.propPage * PAGE_SIZE);
    const canEdit = this.online;

    document.querySelector('#propsTable tbody').innerHTML = slice.map(p => `
      <tr>
        <td><input type="checkbox" class="row-check" data-rowid="${esc(p._rowId)}" ${this.selected.has(p._rowId) ? 'checked' : ''}></td>
        <td><span class="mono tag t-blue linkish" data-open="${esc(p._rowId)}">${esc(p.id)}</span></td>
        <td>${esc(p.type)}</td>
        <td>${statusTag(p.status)}</td>
        <td class="editable" data-collection="properties" data-field="location" data-rowid="${esc(p._rowId)}" title="انقر مرتين للتعديل">${esc(p.location || '—')}</td>
        <td class="editable num" data-collection="properties" data-field="area" data-rowid="${esc(p._rowId)}" title="انقر مرتين للتعديل">${p.area != null && p.area !== '' ? fmt(+p.area) : '—'}</td>
        <td class="editable" data-collection="properties" data-field="priceText" data-rowid="${esc(p._rowId)}" title="انقر مرتين للتعديل">${esc(p.priceText || (p.priceNum ? fmt(p.priceNum) : '')) || '—'}${p.priceEstimate ? ' <span class="tag t-gray">تقديري</span>' : ''}</td>
        <td class="editable" data-collection="properties" data-field="owner" data-rowid="${esc(p._rowId)}" title="انقر مرتين للتعديل">${esc(p.owner || '—')}</td>
        <td>${statusTag(p.seller)}</td>
        <td class="editable" data-collection="properties" data-field="phone" data-rowid="${esc(p._rowId)}" title="انقر مرتين للتعديل"><span class="mono">${esc(p.phone || '—')}</span></td>
        <td>${dateFmt(p.dateAdded)}</td>
        <td>${(p.photos && p.photos.length) ? `<img class="thumb" src="${esc(p.photos[0])}" onclick="App.showProp360('${esc(p._rowId)}')">` : '<span style="opacity:.3">—</span>'}</td>
        <td style="white-space:nowrap">
          ${canEdit ? `
            <button class="icon-btn" title="ملف العقار" onclick="App.showProp360('${esc(p._rowId)}')">👁️</button>
            <button class="icon-btn" title="تعديل" onclick="App.openForm('property','${esc(p._rowId)}')">✏️</button>
            <button class="icon-btn" title="تسجيل مكالمة" onclick="App.openCallLog(null,'${esc(p.id)}')">📞</button>
            <button class="icon-btn del" title="حذف" onclick="App.delRecord('properties','${esc(p._rowId)}','${esc(p.id)}')">🗑️</button>`
          : `<button class="icon-btn" title="ملف العقار" onclick="App.showProp360('${esc(p._rowId)}')">👁️</button>`}
        </td>
      </tr>`).join('');

    // bulk bar
    const bar = document.getElementById('bulkBar');
    bar.classList.toggle('hidden', this.selected.size === 0);
    document.getElementById('bulkCount').textContent = this.selected.size;

    document.getElementById('propChips').innerHTML = `<span class="chip">النتائج: <b>${list.length}</b> / ${this.S.properties.length}</span>`;
    document.getElementById('propsSub').textContent = `عرض ${slice.length} من أصل ${list.length} · انقر على معرف العقار لفتح ملفه الكامل`;
    document.getElementById('propsEmpty').classList.toggle('hidden', list.length > 0);
    document.getElementById('propsTable').style.display = list.length ? '' : 'none';

    let html = '';
    if (pages > 1) {
      html += `<button ${this.propPage === 1 ? 'disabled' : ''} data-pg="prev">‹</button>`;
      let prev = 0;
      for (let i = 1; i <= pages; i++) {
        if (!(i === 1 || i === pages || Math.abs(i - this.propPage) <= 2)) continue;
        if (i - prev > 1) html += '<button disabled>…</button>';
        html += `<button class="${i === this.propPage ? 'on' : ''}" data-pg="${i}">${i}</button>`;
        prev = i;
      }
      html += `<button ${this.propPage === pages ? 'disabled' : ''} data-pg="next">›</button>`;
    }
    document.getElementById('propsPager').innerHTML = html;

    // wire checkboxes
    document.querySelectorAll('.row-check').forEach(cb => cb.addEventListener('change', () => {
      cb.checked ? this.selected.add(cb.dataset.rowid) : this.selected.delete(cb.dataset.rowid);
      this.renderPropsTable();
    }));
    this.bindInlineEditors();
  },

  clearSelection() {
    this.selected.clear();
    const all = document.getElementById('propCheckAll');
    if (all) all.checked = false;
    this.renderPropsTable();
  },

  async bulkApply(action) {
    if (!this.requireOnline() || !this.selected.size) return;
    if (action === 'delete') {
      if (!confirm(`حذف ${this.selected.size} عقار نهائياً؟ لا يمكن التراجع!`)) return;
      await api('bulk', { method: 'POST', body: JSON.stringify({ action, collection: 'properties', rowIds: [...this.selected] }) });
      this.S.properties = this.S.properties.filter(p => !this.selected.has(p._rowId));
      this.toast(`تم حذف ${this.selected.size} عقار`, 'ok');
    } else {
      const status = document.getElementById('bulkStatus').value;
      if (!status) return this.toast('اختر الحالة الجديدة', 'err');
      await api('bulk', { method: 'POST', body: JSON.stringify({ action, collection: 'properties', rowIds: [...this.selected], patch: { status } }) });
      this.S.properties.forEach(p => { if (this.selected.has(p._rowId)) { p.status = status; if (status === 'مباع' && !p.saleDate) p.saleDate = todayISO(); } });
      this.toast(`تم تحديث حالة ${this.selected.size} عقار إلى «${status}»`, 'ok');
    }
    this.clearSelection();
    this.refreshSelects();
    this.renderAll();
  },

  bindInlineEditors() {
    if (!this.online) return;
    document.querySelectorAll('.editable').forEach(el => {
      if (el.dataset.bound) return;
      el.dataset.bound = '1';
      el.addEventListener('dblclick', async () => {
        if (el.classList.contains('editing')) return;
        const field = el.dataset.field;
        const rowId = el.dataset.rowid;
        const col = el.dataset.collection || 'properties';
        const rec = this.S[col].find(r => r._rowId === rowId);
        if (!rec) return;
        const raw = rec[field] ?? '';
        const cur = String(raw);
        el.classList.add('editing');
        const isNum = field === 'area';
        const isLong = ['details','notes','result','suggestions'].includes(field);
        if (isLong) el.innerHTML = `<textarea class="inline-textarea">${esc(cur)}</textarea>`;
        else el.innerHTML = `<input class="${isNum?'inline-input':'inline-input'}" value="${esc(cur)}" ${isNum ? 'type="number" min="0"' : ''}>`;
        const inp = el.querySelector('input,textarea');
        inp.focus(); try { inp.select(); } catch {}
        let done = false;
        const rerender = () => {
          if (col === 'properties') { this.renderPropsTable(); this.renderOverview(); }
          else if (col === 'clients') this.renderClients();
          else if (col === 'calls') this.renderCalls();
          else if (col === 'followups') this.renderFollowup();
          else this.renderAll();
        };
        const finish = async (save) => {
          if (done) return; done = true;
          const val = inp.value.trim();
          el.classList.remove('editing');
          if (!save || val === cur) { rerender(); return; }
          const patch = {};
          patch[field] = isNum ? (val === '' ? null : parseFloat(val)) : val;
          if (isNum && patch[field] !== null && !isFinite(patch[field])) { this.toast('قيمة رقمية غير صالحة', 'err'); rerender(); return; }
          try {
            const { record: saved } = await api('save', { method: 'POST', body: JSON.stringify({ collection: col, record: Object.assign({ _rowId: rowId }, patch) }) });
            Object.assign(rec, saved);
            this.toast('تم الحفظ ✓', 'ok');
            rerender();
          } catch (e) { this.toast(e.message, 'err'); rerender(); }
        };
        inp.addEventListener('blur', () => finish(true));
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !isLong) { e.preventDefault(); finish(true); }
          if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
      });
    });
  },

  /* ================= CLIENTS ================= */
  renderClients() {
    const qEl = document.getElementById('clientSearch');
    const stEl = document.getElementById('clientStatusFilter');
    const tpEl = document.getElementById('clientTypeFilter');
    let list = this.S.clients;
    const q = normalize((qEl ? qEl.value : '').trim());
    const st = stEl ? stEl.value : '';
    const tp = tpEl ? tpEl.value : '';
    if (q) list = list.filter(c => normalize([c.name, c.phone, c.location, c.details, c.notes].join(' ')).includes(q));
    if (st) list = list.filter(c => c.status === st);
    if (tp) list = list.filter(c => c.wantedType === tp);

    document.getElementById('clientsSub').textContent = `${this.S.clients.length} عميل — عرض ${list.length}`;
    document.getElementById('clientsEmpty').classList.toggle('hidden', list.length > 0);

    document.getElementById('clientCards').innerHTML = list.map(c => `
      <article class="client-card">
        <div class="cc-head">
          <h4>${esc(c.name)}</h4>
          ${statusTag(c.status)}
        </div>
        <div class="cc-row editable" data-collection="clients" data-field="phone" data-rowid="${esc(c._rowId)}" title="انقر مرتين للتعديل">📞 <b class="mono">${esc(c.phone || '—')}</b></div>
        <div class="cc-row">🎯 يطلب: <b>${esc(c.wantedType)}</b> · سُجّل: ${dateFmt(c.regDate)}</div>
        <div class="cc-row editable" data-collection="clients" data-field="location" data-rowid="${esc(c._rowId)}" title="انقر مرتين للتعديل">📍 <b>${esc(c.location || 'غير محدد')}</b></div>
        ${`<div class="cc-row editable" data-collection="clients" data-field="details" data-rowid="${esc(c._rowId)}" title="انقر مرتين للتعديل">📝 ${esc(c.details || '— (انقر للتعديل)')}</div>`}
        ${c.notes ? `<div class="cc-row editable" data-collection="clients" data-field="notes" data-rowid="${esc(c._rowId)}" title="انقر مرتين للتعديل">🗒️ ${esc(c.notes)}</div>` : `<div class="cc-row editable" data-collection="clients" data-field="notes" data-rowid="${esc(c._rowId)}" title="انقر مرتين للتعديل" style="opacity:.5">🗒️ — (انقر لإضافة ملاحظة)</div>`}
        <div class="cc-tags">
          <span class="tag ${c.stage !== 'جديد' ? 't-cyan' : 't-gray'}">${esc(c.stage)}</span>
          ${this.online ? `
            <button class="btn sm primary" onclick="App.openClient360('${esc(c._rowId)}')">👤 الملف</button>
            <button class="btn sm ghost" onclick="App.findMatches('${esc(c._rowId)}')">🔎 عقارات مقترحة</button>
            <button class="btn sm ghost" onclick="App.openCallLog('${esc(c._rowId)}')">📞 اتصال</button>
            <button class="btn sm danger" onclick="App.delRecord('clients','${esc(c._rowId)}','${esc(c.name)}')">🗑️</button>`
          : ''}
        </div>
      </article>`).join('');
    this.bindInlineEditors();
  },

  /* ================= ENGINE ================= */
  renderEngine() {
    // populate selects once
    const fillOnce = (id, values, current) => {
      const sel = document.getElementById(id);
      if (!sel || sel.dataset.filled) return;
      sel.innerHTML = '<option value="">— اختر —</option>' + values.map(v =>
        `<option value="${esc(v.v)}">${esc(v.t)}</option>`).join('');
      sel.dataset.filled = '1';
    };
    fillOnce('matchClientSelect', this.S.clients.map(c => ({ v: c._rowId, t: `${c.name} (${c.status})` })));
    fillOnce('matchPropSelect', this.S.properties.filter(p => p.status !== 'مباع').map(p => ({ v: p._rowId, t: `${p.id} — ${p.type} ${p.area || ''}م ${p.location}` })));

    // live filter table
    const type = document.getElementById('engType').value;
    const kw = normalize(document.getElementById('engKeyword').value.trim());
    const status = document.getElementById('engStatus').value;
    const maxP = parseFloat(document.getElementById('engMaxPrice').value) || Infinity;
    const minA = parseFloat(document.getElementById('engMinArea').value) || 0;
    const hasPhoto = document.getElementById('engHasPhoto') ? document.getElementById('engHasPhoto').value === '1' : false;

    let list = this.S.properties.filter(p =>
      (!type || p.type === type) &&
      (!status || p.status === status) &&
      (p.priceNum == null || p.priceNum <= maxP) &&
      ((+p.area || 0) >= minA) &&
      (!hasPhoto || (p.photos && p.photos.length))
    );
    if (kw) list = list.filter(p => normalize([p.id, p.location, p.owner, p.type, p.notes].join(' ')).includes(kw));

    document.getElementById('engineChips').innerHTML = `<span class="chip">نتائج الفلتر: <b>${list.length}</b> عقار</span>`;

    document.querySelector('#engineTable tbody').innerHTML = list.slice(0, 120).map(p => `
      <tr>
        <td><span class="mono tag t-blue">${esc(p.id)}</span></td>
        <td>${esc(p.type)}</td>
        <td>${statusTag(p.status)}</td>
        <td title="${esc(p.location)}">${esc(p.location || '—')}</td>
        <td>${p.area != null && p.area !== '' ? fmt(+p.area) : '—'}</td>
        <td>${esc(p.priceText || (p.priceNum ? fmt(p.priceNum) : '')) || '—'}</td>
        <td>${esc(p.seller)}</td>
        <td><span class="mono">${esc(p.phone || '—')}</span></td>
        <td title="${esc(p.notes)}" style="max-width:260px">${esc((p.notes || '—').slice(0, 60))}${(p.notes || '').length > 60 ? '…' : ''}</td>
        <td>
          ${this.online ? `
            <button class="icon-btn" title="عملاء مهتمون" onclick="App.findMatchesForProp('${esc(p._rowId)}')">👥</button>
            <button class="icon-btn" title="تعديل" onclick="App.openForm('property','${esc(p._rowId)}')">✏️</button>`
          : ''}
        </td>
      </tr>`).join('');
    document.getElementById('engineEmpty').classList.toggle('hidden', list.length > 0);
  },

  async runMatch(kind) {
    if (!this.requireOnline()) return;
    try {
      if (kind === 'c2p') {
        const rowId = document.getElementById('matchClientSelect').value;
        if (!rowId) return this.toast('اختر عميلاً أولاً', 'err');
        const c = this.S.clients.find(x => x._rowId === rowId);
        document.getElementById('matchClientPreview').innerHTML =
          `<b>${esc(c.name)}</b> · يطلب: <b>${esc(c.wantedType)}</b> · الموقع: <b>${esc(c.location || '?')}</b>${c.details ? ' · ' + esc(c.details.slice(0, 90)) : ''}`;
        const { results } = await api('match', { method: 'POST', body: JSON.stringify({ clientId: rowId }) });
        document.getElementById('matchResultsC2P').innerHTML = results.length ? `
          <div class="card table-wrap"><table class="data-table">
            <thead><tr><th>التقييم</th><th>المعرف</th><th>النوع</th><th>الحالة</th><th>الموقع</th><th>م²</th><th>السعر</th><th>أسباب المطابقة</th><th></th></tr></thead>
            <tbody>${results.map(r => matchRowProp(r)).join('')}</tbody>
          </table></div>` : emptyMatch('لا توجد عقارات مطابقة لطلب هذا العميل — جرّب توسيع البحث يدوياً من تبويب «فلترة العقارات»');
      } else {
        const rowId = document.getElementById('matchPropSelect').value;
        if (!rowId) return this.toast('اختر عقاراً أولاً', 'err');
        const p = this.S.properties.find(x => x._rowId === rowId);
        document.getElementById('matchPropPreview').innerHTML =
          `<b>${esc(p.id)}</b> · ${esc(p.type)} ${p.area ? esc(p.area) + 'م²' : ''} · ${esc(p.location)} · السعر: <b>${esc(p.priceText || fmt(p.priceNum) || '?')}</b>`;
        const { results } = await api('match', { method: 'POST', body: JSON.stringify({ propertyRowId: rowId }) });
        document.getElementById('matchResultsP2C').innerHTML = results.length ? `
          <div class="cards-grid">${results.map(r => `
            <article class="client-card">
              <div class="cc-head"><h4>${esc(r.client.name)}</h4>
                <span class="score-bar"><span class="track"><span class="fill" style="width:${Math.min(100, r.score)}%"></span></span><b>${r.score}%</b></span>
              </div>
              <div class="cc-row">📞 <b class="mono">${esc(r.client.phone || '—')}</b> · ${statusTag(r.client.status)}</div>
              <div class="cc-row">📍 ${esc(r.client.location || '؟')}</div>
              ${r.client.details ? `<div class="cc-row">📝 ${esc(r.client.details.slice(0, 110))}</div>` : ''}
              <div class="reasons">${r.reasons.map(x => `<span class="tag t-green">${esc(x)}</span>`).join('')}</div>
              <div class="cc-tags">
                <button class="btn sm primary" onclick='App.openCallLog("${esc(r.client._rowId)}","${esc(r.propertyId)}")'>📞 تسجيل اتصال</button>
              </div>
            </article>`).join('')}</div>`
          : emptyMatch('لا يوجد عملاء مطابقون لهذا العقار حالياً');
      }
    } catch (e) { this.toast(e.message, 'err'); }

    function matchRowProp(r) {
      return `<tr>
        <td><span class="score-bar"><span class="track"><span class="fill" style="width:${Math.min(100, r.score)}%"></span></span><b>${r.score}%</b></span></td>
        <td><span class="mono tag t-blue">${esc(r.property.id)}</span></td>
        <td>${esc(r.property.type)}</td>
        <td>${statusTag(r.property.status)}</td>
        <td>${esc(r.property.location)}</td>
        <td>${r.property.area != null ? fmt(+r.property.area) : '—'}</td>
        <td>${esc(r.property.priceText || (r.property.priceNum ? fmt(r.property.priceNum) : '—'))}</td>
        <td><div class="reasons">${r.reasons.map(x => `<span class="tag t-green">${esc(x)}</span>`).join('')}</div></td>
        <td><button class="icon-btn" title="تسجيل مكالمة بهذا العقار" onclick='App.openCallLog("${esc(r.clientRowId)}","${esc(r.property.id)}")'>📞</button></td>
      </tr>`;
    }
    function emptyMatch(msg) { return `<div class="card empty-state">${msg}</div>`; }
  },

  findMatches(clientRowId) {
    switchView('engine');
    document.querySelectorAll('.etab').forEach(t => t.classList.toggle('active', t.dataset.etab === 'c2p'));
    document.querySelectorAll('.etab-pane').forEach(p => p.classList.toggle('active', p.id === 'etab-c2p'));
    const sel = document.getElementById('matchClientSelect');
    sel.value = clientRowId;
    this.runMatch('c2p');
  },

  findMatchesForProp(propRowId) {
    switchView('engine');
    document.querySelectorAll('.etab').forEach(t => t.classList.toggle('active', t.dataset.etab === 'p2c'));
    document.querySelectorAll('.etab-pane').forEach(p => p.classList.toggle('active', p.id === 'etab-p2c'));
    document.getElementById('matchPropSelect').value = propRowId;
    this.runMatch('p2c');
  },

  /* ================= CALLS ================= */
  employees() {
    const set = new Set(['Mahdi', 'Oussama']);
    this.S.followups.forEach(f => f.employee && set.add(f.employee));
    this.S.calls.forEach(c => c.employee && set.add(c.employee));
    try { JSON.parse(localStorage.getItem('tf_employees') || '[]').forEach(e => set.add(e)); } catch (e) {}
    return [...set];
  },

  renderCalls() {
    const q = normalize(document.getElementById('callSearch') ? document.getElementById('callSearch').value.trim() : '');
    const emp = document.getElementById('callEmployeeFilter') ? document.getElementById('callEmployeeFilter').value : '';
    let list = [...this.S.calls].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (q) list = list.filter(c => normalize([c.client, c.result, c.propertyId].join(' ')).includes(q));
    if (emp) list = list.filter(c => c.employee === emp);

    const weekAgo = Date.now() - 7 * 864e5;
    document.getElementById('callKpis').innerHTML = [
      { l: 'إجمالي التفاعلات', v: this.S.calls.length },
      { l: 'آخر 7 أيام', v: this.S.calls.filter(c => c.date && +new Date(c.date) >= weekAgo).length },
      { l: 'متابعات قادمة', v: this.S.calls.filter(c => c.nextFollowUp && +new Date(c.nextFollowUp) >= Date.now()).length }
    ].map(k => `<div class="kpi" style="--kc:#22d3ee"><div class="k-top"><span class="k-label">${k.l}</span></div><div class="k-value">${fmt(k.v)}</div></div>`).join('');

    document.getElementById('callsSub').textContent = `${this.S.calls.length} سجل`;
    document.getElementById('callsEmpty').classList.toggle('hidden', list.length > 0);
    document.getElementById('callsTable').style.display = list.length ? '' : 'none';

    document.querySelector('#callsTable tbody').innerHTML = list.map(c => `
      <tr>
        <td>${dateFmt(c.date)}</td>
        <td><b>${esc(c.client)}</b></td>
        <td>${c.propertyId ? `<span class="mono tag t-blue">${esc(c.propertyId)}</span>` : '—'}</td>
        <td>${interactionTag(c.interaction)}</td>
        <td title="${esc(c.result)}" style="max-width:340px;white-space:normal">${esc(c.result || '—')}</td>
        <td>${c.employee ? `<span class="tag t-purple">${esc(c.employee)}</span>` : '—'}</td>
        <td>${c.nextFollowUp ? `<span class="tag ${new Date(c.nextFollowUp) >= new Date(todayISO()) ? 't-amber' : 't-red'}">${dateFmt(c.nextFollowUp)}</span>` : '—'}</td>
        <td>
          ${this.online ? `
            <button class="icon-btn" title="تعديل" onclick="App.openCallLog('${esc(c.clientRowId || '')}','${esc(c.propertyId || '')}','${esc(c._rowId)}')">✏️</button>
            <button class="icon-btn del" title="حذف" onclick="App.delRecord('calls','${esc(c._rowId)}','سجل ${esc(c.date)}')">🗑️</button>`
          : ''}
        </td>
      </tr>`).join('');
  },

  /* ================= FOLLOWUP BOARD ================= */
  FU_COLS: ['قائمة المتابعة', 'قيد التفاوض', 'بانتظار قرار العميل', 'تم البيع', 'غير مهتم'],

  renderFollowup() {
    const emp = document.getElementById('fuEmployeeFilter') ? document.getElementById('fuEmployeeFilter').value : '';
    let items = this.S.followups;
    if (emp) items = items.filter(f => f.employee === emp);

    document.getElementById('fuBoard').innerHTML = this.FU_COLS.map(col => {
      const colItems = items.filter(f => (f.dealStatus || 'قائمة المتابعة') === col);
      const weekAgo = Date.now() - 7 * 864e5;
      return `
      <section class="board-col" data-col="${esc(col)}">
        <h3>${esc(col)} <span class="tag t-blue">${colItems.length}</span></h3>
        ${colItems.map(f => {
          const stale = f.lastFollowUp && +new Date(f.lastFollowUp) < weekAgo && !/تم البيع|غير مهتم/.test(f.dealStatus);
          return `
          <div class="fu-card${stale ? ' stale' : ''}" draggable="${this.online}" data-rowid="${esc(f._rowId)}">
            <h5>${esc(f.client)}</h5>
            ${f.employee ? `<p><span class="tag t-purple">${esc(f.employee)}</span></p>` : ''}
            ${f.lastFollowUp ? `<p>🕒 آخر متابعة: ${dateFmt(f.lastFollowUp)}${stale ? ' <span class="tag t-red">متأخر</span>' : ''}</p>` : ''}
            ${f.notes ? `<p>${esc(f.notes)}</p>` : ''}
            <div class="fu-meta">
              ${this.online ? `
                <button class="btn sm ghost" onclick="App.openForm('followup','${esc(f._rowId)}')">✏️</button>
                <button class="btn sm ghost" onclick="App.openCallLog(null,null,null,'${esc(f.client)}')">📞</button>
                <button class="btn sm danger" onclick="App.delRecord('followups','${esc(f._rowId)}','${esc(f.client)}')">🗑️</button>`
              : ''}
            </div>
          </div>`;
        }).join('') || '<p style="color:var(--muted);font-size:12px;text-align:center;padding:10px 0">— فارغ —</p>'}
      </section>`;
    }).join('');

    if (this.online) this.bindDnd();
  },

  bindDnd() {
    let draggedId = null;
    document.querySelectorAll('.fu-card[draggable="true"]').forEach(card => {
      card.addEventListener('dragstart', e => {
        draggedId = card.dataset.rowid;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
    });
    document.querySelectorAll('.board-col').forEach(colEl => {
      colEl.addEventListener('dragover', e => { e.preventDefault(); colEl.classList.add('drag-over'); });
      colEl.addEventListener('dragleave', () => colEl.classList.remove('drag-over'));
      colEl.addEventListener('drop', async e => {
        e.preventDefault();
        colEl.classList.remove('drag-over');
        const col = colEl.dataset.col;
        const rec = this.S.followups.find(f => f._rowId === draggedId);
        if (!rec || !draggedId || rec.dealStatus === col) return;
        const old = rec.dealStatus;
        rec.dealStatus = col;
        this.renderFollowup();
        try {
          await api('save', { method: 'POST', body: JSON.stringify({ collection: 'followups', record: rec }) });
          this.toast(`«${rec.client}» ← ${col}`, 'ok');
          this.renderOverview();
        } catch (err) {
          rec.dealStatus = old;
          this.renderFollowup();
          this.toast(err.message, 'err');
        }
      });
    });
  },

  /* ================= SETTINGS ================= */
  async renderSettings() {
    const el = document.getElementById('employeesList');
    if (el) el.innerHTML = this.employees().map(e => `<span class="chip"><b>${esc(e)}</b></span>`).join('');
    // sync toggles (DB is truth → Excel is output)
    try {
      const s = await api('settings');
      const a = document.getElementById('syncExcelToggle');
      const b = document.getElementById('mirrorSourceToggle');
      if (a) { a.checked = s.autoSyncExcel; if (!a.dataset.bound) { a.dataset.bound='1'; a.addEventListener('change', async () => { await api('settings', { method:'POST', body: JSON.stringify({ autoSyncExcel: a.checked }) }); this.toast('تم حفظ إعدادات المزامنة ✓','ok'); }); } }
      if (b) { b.checked = s.mirrorToSource; if (!b.dataset.bound) { b.dataset.bound='1'; b.addEventListener('change', async () => { await api('settings', { method:'POST', body: JSON.stringify({ mirrorToSource: b.checked }) }); this.toast('تم حفظ إعدادات المزامنة ✓','ok'); }); } }
      const ls = document.getElementById('lastSync');
      if (ls) ls.textContent = s.lastExcelWrite ? new Date(s.lastExcelWrite).toLocaleString('en-GB') : '—';
      const lp = document.getElementById('livePath');
      if (lp) lp.textContent = s.livePath || '—';
    } catch {}
  },

  async forceSync() {
    try {
      this.toast('جاري المزامنة...','ok');
      const r = await api('sync-now', { method:'POST', body: '{}' });
      const ls = document.getElementById('lastSync');
      if (ls) ls.textContent = new Date(r.at).toLocaleString('en-GB');
      this.toast('تمت المزامنة ✓ — ' + (r.at ? new Date(r.at).toLocaleString('en-GB') : ''), 'ok');
    } catch(e) { this.toast(e.message,'err'); }
  },

  addEmployee() {
    const name = prompt('اسم الموظف الجديد:');
    if (!name || !name.trim()) return;
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem('tf_employees') || '[]'); } catch (e) {}
    arr.push(name.trim());
    localStorage.setItem('tf_employees', JSON.stringify(arr));
    this.renderSettings();
    this.toast('تمت إضافة الموظف', 'ok');
  },

  async reseed() {
    if (!confirm('سيتم استبدال كل البيانات الحالية ببيانات ملف الإكسل. متابعة؟')) return;
    try {
      const r = await api('reseed', { method: 'POST', body: '{}' });
      this.S = await api('state');
      this.refreshSelects();
      this.renderAll();
      this.toast(`تم الاستيراد: ${r.counts.properties} عقار`, 'ok');
    } catch (e) { this.toast(e.message, 'err'); }
  },

  async mergeExcel() {
    try {
      this.toast('جاري الدمج...', 'ok');
      const snapshot = JSON.stringify([this.S.properties, this.S.clients]);
      const r = await api('reseed', { method: 'POST', body: '{}' });
      this.S = await api('state');
      // naive merge: keep local records whose ids/names are absent in excel seed
      const [oldP, oldC] = JSON.parse(snapshot);
      const exIds = new Set(this.S.properties.map(p => normalize(p.id)));
      const exNames = new Set(this.S.clients.map(c => normalize(c.name)));
      let added = 0;
      for (const p of oldP) {
        if (!p.createdAt || exIds.has(normalize(p.id))) continue;   // only CRM-created records not present in excel
        if (!this.S.properties.some(x => x.id === p.id)) { delete p._rowId; added++; await api('save', { method: 'POST', body: JSON.stringify({ collection: 'properties', record: p }) }); }
      }
      for (const c of oldC) {
        if (!c.createdAt || exNames.has(normalize(c.name))) continue;
        if (!this.S.clients.some(x => normalize(x.name) === normalize(c.name))) { delete c._rowId; added++; await api('save', { method: 'POST', body: JSON.stringify({ collection: 'clients', record: c }) }); }
      }
      this.S = await api('state');
      this.refreshSelects();
      this.renderAll();
      this.toast(`تم الدمج: أُضيف ${added} سجل محلي غير موجود بالإكسل`, 'ok');
    } catch (e) { this.toast(e.message, 'err'); }
  },

  refreshSelects() {
    ['matchClientSelect', 'matchPropSelect'].forEach(id => { const s = document.getElementById(id); if (s) delete s.dataset.filled; });
    this.fillFilterOptions();
  },

  fillFilterOptions() {
    const uniq = arr => [...new Set(arr)].filter(Boolean).sort((a, b) => String(a).localeCompare(String(b), 'ar'));
    const fill = (id, values, keepFirst) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const cur = sel.value;
      sel.innerHTML = (keepFirst || '') + values.map(v => `<option>${esc(v)}</option>`).join('');
      if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    };
    fill('propTypeFilter', uniq(this.S.properties.map(p => p.type)), '<option value="">كل الأنواع</option>');
    fill('propStatusFilter', uniq([...this.S.properties.map(p => p.status), 'محجوز']), '<option value="">كل الحالات</option>');
    fill('clientStatusFilter', uniq(this.S.clients.map(c => c.status)), '<option value="">كل الحالات</option>');
    fill('clientTypeFilter', uniq(this.S.clients.map(c => c.wantedType)), '<option value="">كل الأنواع</option>');
    fill('engType', uniq(this.S.properties.map(p => p.type)), '<option value="">الكل</option>');
    fill('callEmployeeFilter', this.employees(), '<option value="">كل الموظفين</option>');
    fill('fuEmployeeFilter', this.employees(), '<option value="">كل الموظفين</option>');
  },

  /* ================= FORMS ================= */
  openForm(kind, rowId) {
    if (!this.requireOnline()) return;
    const isEdit = !!rowId;
    let rec = {};
    if (isEdit) {
      const coll = kind === 'property' ? 'properties' : kind === 'client' ? 'clients' : 'followups';
      rec = this.S[coll].find(x => x._rowId === rowId) || {};
    }

    const fields = [];
    const F = (label, inner, full) => `<div class="f-group${full ? ' full' : ''}"><label>${label}</label>${inner}</div>`;
    const input = (key, val, attrs, type) => `<input name="${key}" type="${type || 'text'}" value="${esc(val == null ? '' : val)}" ${attrs || ''}>`;
    const select = (key, val, opts) => `<select name="${key}">${opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;

    if (kind === 'property') {
      const types = [...new Set(this.S.properties.map(p => p.type).concat(['منزل', 'أرض', 'كركاس', 'كراج', 'محل', 'محل تجاري', 'شقة', 'منزل سومي فيني', 'سومي فيني افونسي']))];
      fields.push(
        F('معرف العقار' + (isEdit ? '' : ' (اتركه فارغاً للتوليد التلقائي)'), input('id', isEdit ? rec.id : '', isEdit ? '' : 'placeholder="مثال: H1050"')),
        F('نوع العقار', select('type', rec.type, types)),
        F('حالة العقار', select('status', rec.status || 'متوفر', ['متوفر', 'محجوز', 'للإيجار', 'مباع'])),
        F('الموقع / العنوان', input('location', rec.location, 'placeholder="مثال: ناحية الشعبة"')),
        F('المساحة (م²)', input('area', rec.area, 'type="number" min="0" step="1"', 'number')),
        F('السعر المطلوب (نص حر: 850M أو 35000 - 40000)', input('priceText', rec.priceText || '', 'placeholder="850M / 1.2B / 4500000"')),
        F('اسم المالك', input('owner', rec.owner)),
        F('البائع / الصفة', select('seller', rec.seller || 'مع المالك', ['مع المالك', 'مع وسيط', 'مكتب عقاري'])),
        F('رقم الهاتف', input('phone', rec.phone, 'dir="ltr" placeholder="06xxxxxxxx"')),
        F('تاريخ الإضافة', input('dateAdded', rec.dateAdded || todayISO(), 'type="date"', 'date')),
        F('تاريخ البيع (إن وجد)', input('saleDate', rec.saleDate || '', 'type="date"', 'date')),
        F('الإحداثيات (خطأ, عرض)', input('coords', rec.coords, 'dir="ltr" placeholder="32.4913, 3.6582"')),
        F('ملاحظات', `<textarea name="notes">${esc(rec.notes || '')}</textarea>`, true)
      );
    }

    if (kind === 'client') {
      const types = [...new Set(this.S.clients.map(c => c.wantedType).concat(['منزل', 'أرض', 'كركاس', 'كراج', 'شقة']))];
      fields.push(
        F('اسم العميل', input('name', rec.name), true),
        F('رقم الهاتف', input('phone', rec.phone, 'dir="ltr" placeholder="05xxxxxxxx"')),
        F('النوع المطلوب', select('wantedType', rec.wantedType || 'منزل', types)),
        F('الموقع المفضل', input('location', rec.location, 'placeholder="مثال: الغابة/ اوجرينت/ بوشمجان"')),
        F('تفاصيل الطلب', `<textarea name="details">${esc(rec.details || '')}</textarea>`, true),
        F('حالة العميل', select('status', rec.status || 'مهتم', ['مهتم', 'مهتم جدا', 'بانتظار عرض', 'غير مهتم', 'اشترى'])),
        F('المرحلة', select('stage', rec.stage || 'جديد', ['جديد', 'عرض عقارات مقترحة', 'تفاوض على السعر', 'زيارة مجدولة', 'قرار نهائي'])),
        F('تاريخ التسجيل', input('regDate', rec.regDate || todayISO(), 'type="date"', 'date')),
        F('ملاحظات إضافية', `<textarea name="notes">${esc(rec.notes || '')}</textarea>`, true),
        F('مقترحات', input('suggestions', rec.suggestions))
      );
    }

    if (kind === 'followup') {
      fields.push(
        F('اسم العميل', input('client', rec.client), true),
        F('الموظف المسؤول', select('employee', rec.employee || 'Mahdi', this.employees())),
        F('حالة الصفقة', select('dealStatus', rec.dealStatus || 'قيد التفاوض', this.FU_COLS)),
        F('تاريخ آخر متابعة', input('lastFollowUp', rec.lastFollowUp || todayISO(), 'type="date"', 'date')),
        F('ملاحظات المتابعة', `<textarea name="notes">${esc(rec.notes || '')}</textarea>`, true)
      );
    }

    this.showModal(`
      <h3>${isEdit ? 'تعديل' : 'إضافة'} ${{ property: 'عقار', client: 'عميل', followup: 'ملف متابعة' }[kind]}</h3>
      <form id="entityForm">
        <div class="form-grid">${fields.join('')}</div>
        <div class="form-error" id="formError"></div>
        <div class="form-actions">
          <button type="submit" class="btn primary">💾 حفظ</button>
          <button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button>
        </div>
      </form>
    `);

    document.getElementById('entityForm').addEventListener('submit', async e => {
      e.preventDefault();
      const data = {};
      new FormData(e.target).forEach((v, k) => { data[k] = typeof v === 'string' ? v.trim() : v; });
      if (kind === 'property') {
        if (!data.id && !isEdit) delete data.id;
        if (data.area === '') delete data.area;
        else data.area = parseFloat(data.area);
      }
      if (kind === 'client' && !data.name) return document.getElementById('formError').textContent = 'اسم العميل مطلوب';
      if (kind === 'followup' && !data.client) return document.getElementById('formError').textContent = 'اسم العميل مطلوب';

      const collection = kind === 'property' ? 'properties' : kind === 'client' ? 'clients' : 'followups';
      if (isEdit) data._rowId = rowId;
      try {
        const { record } = await api('save', { method: 'POST', body: JSON.stringify({ collection, record: data }) });
        const idx = this.S[collection].findIndex(x => x._rowId === record._rowId);
        if (idx >= 0) this.S[collection][idx] = record; else this.S[collection].push(record);
        closeModal();
        this.refreshSelects();
        this.renderAll();
        this.toast(isEdit ? 'تم حفظ التعديلات ✓' : 'تمت الإضافة ✓', 'ok');
      } catch (err) {
        document.getElementById('formError').textContent = err.message;
      }
    });
  },

  openCallLog(clientRowId, propertyId, callRowId, clientName) {
    if (!this.requireOnline()) return;
    const isEdit = !!callRowId;
    const rec = isEdit ? (this.S.calls.find(c => c._rowId === callRowId) || {}) : {};

    // resolve which client should be preselected
    let presetName = rec.client || null;
    if (!isEdit && clientRowId) {
      const c0 = this.S.clients.find(c => c._rowId === clientRowId);
      if (c0) presetName = c0.name;
    } else if (!isEdit && !presetName) {
      presetName = clientName || null;
    }
    const presetKnown = presetName && this.S.clients.find(c => c.name === presetName);

    const clientOpts = this.S.clients.map(c =>
      `<option value="${esc(c._rowId)}" ${presetKnown && c.name === presetName ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    const propOpts = this.S.properties.slice(0, 999).map(p =>
      `<option value="${esc(p.id)}" ${rec.propertyId === p.id || propertyId === p.id ? 'selected' : ''}>${esc(p.id)} — ${esc(p.type)} ${p.area || ''}م ${esc((p.location || '').slice(0, 30))}</option>`).join('');

    this.showModal(`
      <h3>${isEdit ? 'تعديل تفاعل' : 'تسجيل مكالمة / زيارة'}</h3>
      <form id="callForm">
        <div class="form-grid">
          <div class="f-group full"><label>العميل *</label>
            <select name="clientSelect"><option value="">— عميل غير مسجل (اكتب الاسم أدناه) —</option>${clientOpts}</select>
            <input name="client" placeholder="اسم عميل غير مسجل (اختياري)" value="${esc(presetKnown ? '' : (presetName || ''))}">
          </div>
          <div class="f-group full"><label>العقار المرتبط (اختياري)</label>
            <select name="propertyId"><option value="">— بدون —</option>${propOpts}</select>
          </div>
          <div class="f-group"><label>التاريخ</label><input type="date" name="date" value="${esc(rec.date || todayISO())}"></div>
          <div class="f-group"><label>نوع التفاعل</label>
            <select name="interaction">${['اتصال', 'زيارة', 'واتساب', 'استقبال بالمكتب'].map(o => `<option ${o === (rec.interaction || 'اتصال') ? 'selected' : ''}>${o}</option>`).join('')}</select>
          </div>
          <div class="f-group"><label>الموظف المسؤول</label>
            <select name="employee">${this.employees().map(o => `<option ${o === rec.employee ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
          </div>
          <div class="f-group"><label>المتابعة القادمة (اختياري)</label><input type="date" name="nextFollowUp" value="${esc(rec.nextFollowUp || '')}"></div>
          <div class="f-group full"><label>النتيجة / الملاحظات</label><textarea name="result">${esc(rec.result || '')}</textarea></div>
          <label class="f-check full"><input type="checkbox" name="addToFu" ${!isEdit ? 'checked' : ''}> إضافة/تحديث العميل في قائمة المتابعة اليومية</label>
        </div>
        <div class="form-error" id="formError"></div>
        <div class="form-actions">
          <button type="submit" class="btn primary">💾 حفظ السجل</button>
          <button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button>
        </div>
      </form>
    `);

    document.getElementById('callForm').addEventListener('submit', async e => {
      e.preventDefault();
      const fd = {};
      new FormData(e.target).forEach((v, k) => { fd[k] = typeof v === 'string' ? v.trim() : v; });
      const clientRec = fd.clientSelect ? this.S.clients.find(c => c._rowId === fd.clientSelect) : null;
      const clientNameFinal = clientRec ? clientRec.name : fd.client;
      if (!clientNameFinal) return document.getElementById('formError').textContent = 'حدد عميلاً أو اكتب اسمه';

      const payload = {
        date: fd.date, client: clientNameFinal,
        clientRowId: clientRec ? clientRec._rowId : '',
        propertyId: fd.propertyId || '', interaction: fd.interaction,
        employee: fd.employee, nextFollowUp: fd.nextFollowUp || '',
        result: fd.result || ''
      };
      if (isEdit) payload._rowId = callRowId;

      try {
        const { record } = await api('save', { method: 'POST', body: JSON.stringify({ collection: 'calls', record: payload }) });
        const idx = this.S.calls.findIndex(x => x._rowId === record._rowId);
        if (idx >= 0) this.S.calls[idx] = record; else this.S.calls.push(record);

        if (fd.addToFu) {
          const fu = this.S.followups.find(f => f.client === clientNameFinal);
          const fuPayload = fu
            ? { ...fu, lastFollowUp: fd.date, employee: fd.employee || fu.employee }
            : { client: clientNameFinal, employee: fd.employee, dealStatus: 'قائمة المتابعة', lastFollowUp: fd.date, notes: fd.result || '' };
          if (fu) fuPayload._rowId = fu._rowId;
          const savedFu = await api('save', { method: 'POST', body: JSON.stringify({ collection: 'followups', record: fuPayload }) });
          const fi = this.S.followups.findIndex(x => x._rowId === savedFu.record._rowId);
          if (fi >= 0) this.S.followups[fi] = savedFu.record; else this.S.followups.push(savedFu.record);
        }

        closeModal();
        this.refreshSelects();
        this.renderAll();
        this.toast('تم تسجيل التفاعل ✓', 'ok');
      } catch (err) { document.getElementById('formError').textContent = err.message; }
    });
  },

  async delRecord(collection, rowId, label) {
    if (!this.requireOnline()) return;
    if (!confirm(`تأكيد حذف: ${label}؟ لا يمكن التراجع.`)) return;
    try {
      await api('delete', { method: 'POST', body: JSON.stringify({ collection, rowId }) });
      this.S[collection] = this.S[collection].filter(x => x._rowId !== rowId);
      this.refreshSelects();
      this.renderAll();
      this.toast('تم الحذف', 'ok');
    } catch (e) { this.toast(e.message, 'err'); }
  },

  /* ================= PROPERTY 360 ================= */
  showProp360(rowId) {
    const p = this.S.properties.find(x => x._rowId === rowId);
    if (!p) return;
    const photos = p.photos || [];
    const fields = [
      ['النوع', esc(p.type)], ['الحالة', statusTag(p.status)],
      ['الموقع / العنوان', esc(p.location || '—')],
      ['المساحة', p.area != null && p.area !== '' ? `${fmt(+p.area)} م²` : '—'],
      ['السعر المطلوب', esc(p.priceText || (p.priceNum ? fmt(p.priceNum) : '')) || '—' + (p.priceEstimate ? ' <span class="tag t-gray">تقديري</span>' : '')],
      ['اسم المالك', esc(p.owner || '—')],
      ['البائع', statusTag(p.seller)],
      ['رقم المالك', p.phone ? `<a href="tel:${esc(p.phone)}" style="color:#8faaff"><span class="mono">${esc(p.phone)}</span></a>` : '—'],
      ['تاريخ الإضافة', dateFmt(p.dateAdded)],
      ['تاريخ البيع', p.saleDate ? dateFmt(p.saleDate) : '—'],
      ['الإحداثيات', p.coords ? `<a target="_blank" rel="noopener" style="color:#8faaff" href="https://www.google.com/maps?q=${encodeURIComponent(p.coords)}"><span class="mono">${esc(p.coords)}</span></a>` : '—']
    ];
    const linkedCalls = this.S.calls.filter(c => c.propertyId === p.id).length;
    const interested = this.S.clients.filter(c => c.status !== 'غير مهتم' && c.status !== 'اشترى').length;

    this.showModal(`
      <div class="no-print">
        <h3>عقار <span class="mono" style="color:#8faaff">${esc(p.id)}</span>
          <span style="margin-inline-start:8px">${statusTag(p.status)}</span></h3>
        <div class="m-sub">${esc(p.type)} · ${esc(p.location || 'بدون موقع')}
          ${linkedCalls ? ` · ${linkedCalls} تفاعل مسجل` : ''}</div>

        ${photos.length ? `
          <div class="gallery">
            ${photos.map(u => `<img src="${esc(u)}" onclick="App.viewPhoto('${esc(u)}')">`).join('')}
            ${this.online ? `<div class="g-add" onclick="App.pickPhoto('${esc(rowId)}')" title="إضافة صورة">＋</div>` : ''}
          </div>`
        : this.online ? `
          <div class="gallery"><div class="g-add" onclick="App.pickPhoto('${esc(rowId)}')">📷 أضف صوراً للعقار</div></div>` : ''}

        <div class="m-grid" style="margin-top:14px">
          ${fields.map(f => `<div class="m-field"><label>${f[0]}</label><div>${f[1]}</div></div>`).join('')}
          <div class="m-field full"><label>ملاحظات</label><div>${esc(p.notes || 'لا توجد ملاحظات')}</div></div>
        </div>

        ${this.online ? `
        <div class="form-actions" style="flex-wrap:wrap">
          <button class="btn primary" onclick="App.openForm('property','${esc(rowId)}')">✏️ تعديل</button>
          <button class="btn ghost" onclick='App.openCallLog(null,"${esc(p.id)}")'>📞 تسجيل مكالمة</button>
          <button class="btn ghost" onclick="App.whatsappProp('${esc(rowId)}')">📲 إرسال واتساب</button>
          <button class="btn ghost" onclick="App.findMatchesForProp('${esc(rowId)}')">👥 عملاء مطابقون</button>
          <button class="btn ghost no-print" onclick="window.print()">🖨️ طباعة</button>
          ${photos.length && this.online ? `<button class="btn warn sm" onclick="App.removeAllPhotos('${esc(rowId)}')">🗑️ حذف الصور</button>` : ''}
        </div>` : ''}
      </div>
    `);

    // rebind overlay click-to-close conflicts with lightbox
  },

  pickPhoto(rowId) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.multiple = true;
    inp.onchange = async () => {
      for (const file of inp.files) {
        try {
          const dataUrl = await this.compressImage(file);
          const r = await api('upload-photo', { method: 'POST', body: JSON.stringify({ rowId, dataUrl }) });
          const p = this.S.properties.find(x => x._rowId === rowId);
          if (p) p.photos = r.photos;
        } catch (e) { this.toast(e.message, 'err'); }
      }
      this.toast('تمت إضافة الصور ✓', 'ok');
      this.renderPropsTable();
      this.showProp360(rowId);
    };
    inp.click();
  },

  compressImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const MAX = 1400;
          let { width, height } = img;
          if (width > MAX || height > MAX) {
            const k = MAX / Math.max(width, height);
            width = Math.round(width * k); height = Math.round(height * k);
          }
          const cv = document.createElement('canvas');
          cv.width = width; cv.height = height;
          cv.getContext('2d').drawImage(img, 0, 0, width, height);
          resolve(cv.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  },

  async removePhoto(rowId, url) {
    try {
      const r = await api('remove-photo', { method: 'POST', body: JSON.stringify({ rowId, url }) });
      const p = this.S.properties.find(x => x._rowId === rowId);
      if (p) p.photos = r.photos;
      this.showProp360(rowId);
      this.renderPropsTable();
    } catch (e) { this.toast(e.message, 'err'); }
  },

  async removeAllPhotos(rowId) {
    if (!confirm('حذف كل صور هذا العقار؟')) return;
    const p = this.S.properties.find(x => x._rowId === rowId);
    if (!p) return;
    for (const url of [...(p.photos || [])]) await this.removePhoto(rowId, url);
  },

  viewPhoto(url) {
    document.getElementById('modalBox').innerHTML = `
      <button class="m-close" onclick="closeModal()">✕</button>
      <div style="text-align:center"><img class="lightbox-img" src="${esc(url)}"></div>`;
  },

  whatsappProp(rowId, phoneOverride) {
    const p = this.S.properties.find(x => x._rowId === rowId);
    if (!p) return;
    const price = p.priceText || (p.priceNum ? fmt(p.priceNum) + ' دج' : '');
    const msg =
`🏠 *عرض عقاري*

▪️ النوع: ${p.type}
▪️ المساحة: ${p.area ? p.area + ' م²' : '—'}
▪️ الموقع: ${p.location || '—'}
▪️ السعر: ${price || 'قابل للتفاوض'}
${p.notes ? '\n📝 ' + p.notes.slice(0, 200) : ''}

للاستفسار والزيارة تواصلوا معنا 📞`;
    this.openWhatsApp(phoneOverride || p.phone, msg);
  },

  openWhatsApp(phone, msg) {
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('0')) digits = '213' + digits.slice(1);
    const useNumber = digits.length >= 9;
    const url = useNumber
      ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener');
    navigator.clipboard && navigator.clipboard.writeText(msg).catch(() => {});
    if (!useNumber) this.toast('لم يُعثر على رقم — انسخ الرسالة من الحافظة وأرسلها يدوياً', 'ok');
    else this.toast('نُسخت الرسالة للحافظة أيضاً — أكمل الإرسال في واتساب', 'ok');
  },

  whatsappMatches() {
    if (!this.lastMatches || !this.lastMatches.clientName) return;
    const c = this.S.clients.find(x => x._rowId === this.lastMatches.clientRowId);
    const lines = this.lastMatches.results.slice(0, 6).map(r =>
      `▪️ ${r.property.id}: ${r.property.type} ${r.property.area || '?'}م² - ${r.property.location} - ${r.property.priceText || fmt(r.property.priceNum) + ' دج'}`);
    const msg =
`مرحباً ${this.lastMatches.clientName} 👋

بخصوص طلبكم (${c ? c.wantedType : ''})، وجدنا لك هذه العروض:

${lines.join('\n')}

أخبرني أي واحد يعجبك لنرتب لك زيارة 🏡`;
    this.openWhatsApp(c ? c.phone : '', msg);
  },

  /* ================= CLIENT 360 ================= */
  openClient360(rowId) {
    const c = this.S.clients.find(x => x._rowId === rowId);
    if (!c) return;
    const calls = this.S.calls.filter(x => x.client === c.name || x.clientRowId === rowId)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const fu = this.S.followups.find(f => f.client === c.name);
    const events = [
      ...calls.map(x => ({ d: x.date, icon: x.interaction === 'زيارة' ? '🚗' : '📞', title: `${x.interaction} — ${x.employee || 'موظف'}`, body: x.result || '', next: x.nextFollowUp })),
      ...(c.regDate ? [{ d: c.regDate, icon: '🆕', title: 'تسجيل العميل', body: `يطلب ${c.wantedType}` }] : [])
    ].sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')));

    this.showModal(`
      <h3>${esc(c.name)} <span style="margin-inline-start:8px">${statusTag(c.status)}</span></h3>
      <div class="m-sub">سُجّل ${dateFmt(c.regDate)} · المرحلة: ${esc(c.stage)}${fu ? ' · ملف متابعة: ' + esc(fu.dealStatus) : ''}</div>

      <div class="m-grid">
        <div class="m-field"><label>الهاتف</label><div>${c.phone ? `<a href="tel:${esc(c.phone)}" style="color:#8faaff"><span class="mono">${esc(c.phone)}</span></a>` : '—'}</div></div>
        <div class="m-field"><label>النوع المطلوب</label><div>${esc(c.wantedType)}</div></div>
        <div class="m-field full"><label>الموقع المفضل</label><div>${esc(c.location || '—')}</div></div>
        <div class="m-field full"><label>تفاصيل الطلب</label><div>${esc(c.details || '—')}</div></div>
        ${c.notes ? `<div class="m-field full"><label>ملاحظات إضافية</label><div>${esc(c.notes)}</div></div>` : ''}
        ${c.suggestions ? `<div class="m-field full"><label>مقترحات سابقة</label><div>${esc(c.suggestions)}</div></div>` : ''}
      </div>

      ${events.length ? `
      <h4 style="margin-top:18px;font-size:13.5px">🕘 سجل التفاعلات (${calls.length})</h4>
      <div class="timeline">
        ${events.map(ev => `
          <div class="tl-item">
            <div class="tl-date">${ev.d ? dateFmt(ev.d) : ''}${ev.next ? ' ← متابعة: ' + dateFmt(ev.next) : ''}</div>
            <h5>${ev.icon} ${esc(ev.title)}</h5>
            ${ev.body ? `<p style="font-size:12.5px;color:var(--muted)">${esc(ev.body)}</p>` : ''}
          </div>`).join('')}
      </div>` : '<p style="margin-top:16px;color:var(--muted);font-size:13px">لا توجد تفاعلات مسجلة مع هذا العميل بعد.</p>'}

      ${this.online ? `
      <div class="form-actions" style="flex-wrap:wrap">
        <button class="btn primary" onclick='App.openCallLog("${esc(rowId)}")'>📞 تسجيل اتصال</button>
        <button class="btn ghost" onclick="App.findMatches('${esc(rowId)}')">🔎 عقارات مقترحة</button>
        <button class="btn ghost" onclick="App.whatsappClient('${esc(rowId)}')">📲 واتساب</button>
        <button class="btn ghost" onclick="App.openForm('client','${esc(rowId)}')">✏️ تعديل</button>
      </div>` : ''}
    `);
  },

  whatsappClient(rowId) {
    const c = this.S.clients.find(x => x._rowId === rowId);
    if (!c) return;
    const msg = `مرحباً ${c.name} 👋\nمعك فريق TerraFlow العقاري.\nهل ما زلت مهتماً بـ${c.wantedType}${c.location ? ' في منطقة ' + c.location : ''}؟ لدينا عروض جديدة قد تناسبك 🏡`;
    this.openWhatsApp(c.phone, msg);
  },

  /* ================= Ctrl+K PALETTE ================= */
  bindPalette() {
    const overlay = document.getElementById('paletteOverlay');
    if (!overlay) return;
    const input = document.getElementById('paletteInput');
    const box = document.getElementById('paletteResults');
    let selIdx = 0;

    const close = () => { overlay.classList.add('hidden'); input.value = ''; };

    function collect(q) {
      q = normalize(q);
      if (!q) return [];
      const out = [];
      App.S.properties.forEach(p => {
        const hay = normalize([p.id, p.type, p.location, p.owner, p.phone].join(' '));
        if (hay.includes(q)) out.push({ kind: 'عقار', icon: '🏠', label: `${p.id} — ${p.type} ${p.area || ''}م² ${p.location || ''}`, sub: p.status, go: () => { close(); switchView('properties'); App.showProp360(p._rowId); } });
      });
      App.S.clients.forEach(c => {
        if (normalize([c.name, c.phone].join(' ')).includes(q)) out.push({ kind: 'عميل', icon: '👤', label: c.name, sub: `${c.status} · ${c.wantedType}`, go: () => { close(); switchView('clients'); App.openClient360(c._rowId); } });
      });
      App.S.calls.forEach(x => {
        if (q.length >= 3 && normalize([x.client, x.result].join(' ')).includes(q)) out.push({ kind: 'تفاعل', icon: '📞', label: `${x.client} — ${x.interaction} ${dateFmt(x.date)}`, sub: (x.result || '').slice(0, 40), go: () => { close(); switchView('calls'); } });
      });
      return out.slice(0, 14);
    }

    let items = [];
    function renderResults(q) {
      items = collect(q);
      selIdx = 0;
      if (!q) { box.innerHTML = '<div class="pal-empty">اكتب للبحث في كل السجلات…</div>'; return; }
      if (!items.length) { box.innerHTML = '<div class="pal-empty">لا نتائج مطابقة</div>'; return; }
      let lastKind = '';
      box.innerHTML = items.map((it, i) => {
        const head = it.kind !== lastKind ? `<div class="pal-group">${it.kind}</div>` : '';
        lastKind = it.kind;
        return head + `<div class="pal-item ${i === selIdx ? 'sel' : ''}" data-i="${i}">
          <span>${it.icon} ${esc(it.label)}</span><small>${esc(it.sub || '')}</small></div>`;
      }).join('');
      box.querySelectorAll('.pal-item').forEach(el =>
        el.addEventListener('click', () => items[+el.dataset.i].go()));
    }

    input.addEventListener('input', () => renderResults(input.value.trim()));
    input.addEventListener('keydown', e => {
      const els = box.querySelectorAll('.pal-item');
      if (e.key === 'ArrowDown') { e.preventDefault(); selIdx = Math.min(selIdx + 1, els.length - 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); selIdx = Math.max(selIdx - 1, 0); }
      else if (e.key === 'Enter' && items[selIdx]) { e.preventDefault(); items[selIdx].go(); return; }
      else if (e.key === 'Escape') { close(); return; }
      else return;
      els.forEach((el, i) => el.classList.toggle('sel', i === selIdx));
      els[selIdx] && els[selIdx].scrollIntoView({ block: 'nearest' });
    });
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

    const openFn = () => {
      overlay.classList.remove('hidden');
      input.value = '';
      renderResults('');
      setTimeout(() => input.focus(), 30);
    };
    this.openPaletteFn = openFn;
  },

  openPalette() { this.openPaletteFn ? this.openPaletteFn() : this.toast('البحث الشامل متاح فقط مع التشغيل عبر start-crm.cmd', 'err'); },

  /* ================= RESTORE ================= */
  bindRestore() {
    const inp = document.getElementById('restoreFile');
    if (!inp) return;
    inp.addEventListener('change', async () => {
      const file = inp.files[0];
      inp.value = '';
      if (!file) return;
      if (!confirm('الاستعادة ستستبدل كل البيانات الحالية. متابعة؟')) return;
      try {
        const payload = JSON.parse(await file.text());
        await api('restore', { method: 'POST', body: JSON.stringify({ payload }) });
        this.S = await api('state');
        this.refreshSelects();
        this.renderAll();
        this.toast('تمت الاستعادة ✓', 'ok');
      } catch (e) { this.toast('فشل الاستعادة: ' + e.message, 'err'); }
    });
  },

  bindExcelDrop() {
    const drop = document.getElementById('excelDrop');
    const inp = document.getElementById('excelUpload');
    if (!drop || !inp) return;
    const handle = async (file) => {
      if (!file) return;
      if (!file.name.match(/\.xlsx?$/i)) return this.toast('الملف يجب أن يكون Excel (.xlsx)', 'err');
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          this.toast('جاري استيراد Excel...', 'ok');
          const res = await api('import-excel-file', { method: 'POST', body: JSON.stringify({ dataUrl: reader.result }) });
          this.S = await api('state');
          this.refreshSelects(); this.renderAll();
          this.toast(`تم الاستيراد: +${res.added.properties} عقار +${res.added.clients} عميل ✓`, 'ok');
        } catch (e) { this.toast(e.message, 'err'); }
      };
      reader.readAsDataURL(file);
    };
    inp.addEventListener('change', () => { handle(inp.files[0]); inp.value=''; });
    ;['dragenter','dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.style.borderColor='var(--accent)'; }));
    ;['dragleave','drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.style.borderColor=''; }));
    drop.addEventListener('drop', e => { e.preventDefault(); handle(e.dataTransfer.files[0]); });
  },

  showModal(html) {
    document.getElementById('modalBox').innerHTML = `<button class="m-close" onclick="closeModal()">✕</button>` + html;
    document.getElementById('modalOverlay').classList.remove('hidden');
  },

  toast(msg, type) {
    const box = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 3200);
  },

  /* ================= nav & wiring ================= */
  bindNav() {
    document.querySelectorAll('.nav-item').forEach(btn =>
      btn.addEventListener('click', () => switchView(btn.dataset.view)));

    document.querySelectorAll('.etab').forEach(t => t.addEventListener('click', () => {
      document.querySelectorAll('.etab').forEach(x => x.classList.toggle('active', x === t));
      document.querySelectorAll('.etab-pane').forEach(p => p.classList.toggle('active', p.id === 'etab-' + t.dataset.etab));
    }));

    const pager = document.getElementById('propsPager');
    pager.addEventListener('click', e => {
      const b = e.target.closest('button[data-pg]');
      if (!b || b.disabled) return;
      const pages = Math.max(1, Math.ceil(this.filteredProps().length / 20));
      if (b.dataset.pg === 'prev') this.propPage = Math.max(1, this.propPage - 1);
      else if (b.dataset.pg === 'next') this.propPage = Math.min(pages, this.propPage + 1);
      else this.propPage = +b.dataset.pg;
      this.renderPropsTable();
    });
  },

  bindFilters() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };

    on('propSearch', 'input', () => { this.propState.q = document.getElementById('propSearch').value; this.propPage = 1; this.renderPropsTable(); });
    on('propTypeFilter', 'change', () => { this.propState.type = document.getElementById('propTypeFilter').value; this.propPage = 1; this.renderPropsTable(); });
    on('propStatusFilter', 'change', () => { this.propState.status = document.getElementById('propStatusFilter').value; this.propPage = 1; this.renderPropsTable(); });
    on('propSort', 'change', () => { this.propState.sort = document.getElementById('propSort').value; this.renderPropsTable(); });

    ['clientSearch', 'clientStatusFilter', 'clientTypeFilter'].forEach(id =>
      on(id, id === 'clientSearch' ? 'input' : 'change', () => this.renderClients()));

    ['engType', 'engKeyword', 'engMaxPrice', 'engMinArea'].forEach(id =>
      on(id, 'input', () => this.renderEngine()));
    ['engType', 'engStatus', 'engHasPhoto'].forEach(id =>
      on(id, 'change', () => this.renderEngine()));

    on('callSearch', 'input', () => this.renderCalls());
    on('callEmployeeFilter', 'change', () => this.renderCalls());
    on('fuEmployeeFilter', 'change', () => this.renderFollowup());

    // sortable headers
    document.querySelectorAll('#propsTable th.sortable').forEach(th =>
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        const cur = this.propState.sort;
        this.propState.sort = cur === key + '-asc' ? key + '-desc'
          : cur === key + '-desc' ? key + '-asc'
          : (['area', 'priceText'].includes(key) ? key + '-desc' : key + '-asc');
        this.renderPropsTable();
      }));

    // select all checkbox
    const all = document.getElementById('propCheckAll');
    if (all) all.addEventListener('change', () => {
      [...document.querySelectorAll('.row-check')].forEach(cb =>
        all.checked ? this.selected.add(cb.dataset.rowid) : this.selected.delete(cb.dataset.rowid));
      this.renderPropsTable();
    });

    // overview range filter
    on('rangeFilter', 'change', () => this.renderOverview());

    // palette shortcut + modal close
    document.getElementById('modalOverlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(); });
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.openPalette(); }
      if (e.key === 'Escape') closeModal();
    });
  }
};

function statusTag(s) {
  const map = {
    'متوفر': 't-green', 'للإيجار': 't-cyan', 'محجوز': 't-amber', 'مباع': 't-red',
    'مهتم جدا': 't-amber', 'مهتم': 't-blue', 'بانتظار عرض': 't-cyan',
    'اشترى': 't-green', 'غير مهتم': 't-gray',
    'مع المالك': 't-green', 'مع وسيط': 't-purple', 'مكتب عقاري': 't-cyan'
  };
  return `<span class="tag ${map[s] || 't-gray'}">${s || '—'}</span>`;
}

function interactionTag(t) {
  const map = { 'اتصال': 't-blue', 'زيارة': 't-green', 'واتساب': 't-cyan', 'استقبال بالمكتب': 't-purple' };
  return `<span class="tag ${map[t] || 't-gray'}">${t}</span>`;
}

function closeModal() {
  document.getElementById('modalOverlay').classList.add('hidden');
}
window.closeModal = closeModal;

function switchView(name) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  if (name !== 'overview') App.charts.forEach(c => c.resize());
}
window.switchView = switchView;
window.App = App;

document.addEventListener('DOMContentLoaded', () => App.init());
