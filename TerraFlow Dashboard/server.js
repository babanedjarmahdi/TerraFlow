// TerraFlow CRM - local server: static hosting + JSON API + persistence + Excel export/import
const http = require('http');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { extractFromExcel, findExcel } = require('./lib/extract');

const PORT = 5871;
const ROOT = __dirname;
const DB_FILE = path.join(ROOT, 'crm-data.json');
const EXCEL_EXPORT = path.join(ROOT, 'CRM_Export');
const EXCEL_LIVE = path.join(EXCEL_EXPORT, 'TerraFlow_live.xlsx');
const UPLOADS = path.join(ROOT, 'uploads');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'
};

let db = null;
let dbTimer = null;

function ensureRowIds() {
  let added = 0;
  ['properties', 'clients', 'calls', 'followups'].forEach(k => {
    (db[k] || []).forEach(r => {
      if (!r._rowId) {
        r._rowId = k[0].toUpperCase() + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        added++;
      }
    });
  });
  return added;
}

function loadDb() {
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      const n = ensureRowIds();
      if (n) { saveDb(); console.log('[DB] migrated', n, 'records with new _rowIds'); }
      console.log('[DB] loaded crm-data.json —', db.properties.length, 'properties,', db.clients.length, 'clients');
      return;
    } catch (e) {
      console.error('[DB] corrupt file, reseeding:', e.message);
    }
  }
  seedFromExcel();
}

function seedFromExcel() {
  const src = findExcel();
  if (!src) {
    db = { meta: { created: new Date().toISOString(), sourceFile: '(none)' }, properties: [], clients: [], calls: [], followups: [] };
    saveDb();
    return;
  }
  const data = extractFromExcel(src);
  db = {
    meta: { created: new Date().toISOString(), sourceFile: path.basename(data.sourceFile), seededAt: new Date().toISOString() },
    properties: data.properties,
    clients: data.clients,
    calls: data.calls,
    followups: data.followups
  };
  ensureRowIds();
  saveDb();
  console.log('[DB] seeded from', path.basename(src), '—', db.properties.length, 'properties,', db.clients.length, 'clients');
}

function saveDb() {
  clearTimeout(dbTimer);
  dbTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
  }, 150);
}

function audit(action, detail) {
  if (!db.meta.audit) db.meta.audit = [];
  db.meta.audit.unshift({ at: new Date().toISOString(), action, detail });
  if (db.meta.audit.length > 400) db.meta.audit.length = 400;
}

// ── Auto-sync: DB (Standard JSON) → Excel (output adapter) ──
// Architecture per New folder (2)/docs/ARCHITECTURE_PLAN.md:
// Standard JSON (db) is the single source of truth; Excel is a destination.
// Every mutation triggers a debounced rebuild of the live workbook.
let excelTimer = null;
let lastExcelWrite = 0;
function scheduleExcelSync() {
  if (db.meta.autoSyncExcel === false) return; // opt-out via Settings
  clearTimeout(excelTimer);
  excelTimer = setTimeout(() => {
    try { writeLiveExcel(); } catch (e) { console.error('[ExcelSync]', e.message); }
  }, 700);
}
function writeLiveExcel() {
  const wb = buildWorkbook();
  if (!fs.existsSync(EXCEL_EXPORT)) fs.mkdirSync(EXCEL_EXPORT, { recursive: true });
  XLSX.writeFile(wb, EXCEL_LIVE);
  lastExcelWrite = Date.now();
  // Also mirror to the Desktop source workbook (with backup), if it exists
  const src = findExcel();
  if (src && db.meta.mirrorToSource !== false) {
    try {
      const bak = src.replace(/\.xlsx$/i, `.backup-${new Date().toISOString().slice(0, 10)}.xlsx`);
      if (!fs.existsSync(bak)) fs.copyFileSync(src, bak);
      XLSX.writeFile(wb, src);
    } catch (e) { console.warn('[ExcelSync] mirror to source failed:', e.message); }
  }
  console.log('[ExcelSync] live workbook written');
}

/* ---------- helpers ---------- */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', c => { buf += c; if (buf.length > 5e6) reject(new Error('too large')); });
    req.on('end', () => { try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function nextPropId(type) {
  const prefixMap = { 'أرض': 'L', 'منزل': 'H', 'كراج': 'G', 'محل': 'C', 'محل تجاري': 'C', 'شقة': 'A', 'كركاس': 'K' };
  const prefix = prefixMap[type] || 'X';
  let max = 0;
  db.properties.forEach(p => {
    const m = new RegExp('^' + prefix + '(\\d+)', 'i').exec(p.id);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return prefix + (max + 1);
}

function nextId(collection, prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function normalizeAr(s) {
  return String(s || '').toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '').trim();
}

/* ---------- Excel export (same sheet structure as source workbook) ---------- */
const PROP_COLS = ['معرف العقار', 'نوع العقار', 'حالة العقار', 'الموقع/العنوان', 'المساحة (م²)', 'السعر المطلوب', 'اسم المالك', 'البائع', 'رقم المالك', 'ملاحظات', 'تاريخ الإضافة', 'ID_مساعد', 'تطابق', 'تاريخ البيع', 'الإحداثيات'];
const CLIENT_COLS = ['اسم العميل', 'رقم الهاتف', 'النوع المطلوب', 'الموقع المفضل', 'تفاصيل الطلب', 'حالة العميل', 'تاريخ التسجيل', 'ملاحظات إضافية', 'مقترحات', 'المرحلة', 'تطابق', 'تاريخ البيع'];
const CALL_COLS = ['التاريخ', 'اسم العميل', 'معرف العقار', 'معلومات العقار (تلقائي)', 'نوع التفاعل', 'النتيجة / الملاحظات', 'الموظف المسؤول', 'تاريخ المتابعة القادم'];
const FU_COLS = ['اسم العميل', 'البائع', 'حالة الصفقة', 'تاريخ آخر متابعة', 'ملاحظات المتابعة'];

function excelDateNum(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return Math.round(d.getTime() / 86400000 + 25569);
}

function buildWorkbook() {
  const wb = XLSX.utils.book_new();

  const propRows = db.properties.map(p => [
    p.id, p.type, p.status, p.location, p.area ?? '', p.priceText || (p.priceNum ? String(p.priceNum) : ''),
    p.owner, p.seller, p.phone, p.notes, excelDateNum(p.dateAdded), '', '', p.saleDate ? excelDateNum(p.saleDate) : '', p.coords
  ]);
  const wsP = XLSX.utils.aoa_to_sheet([PROP_COLS, ...propRows]);
  wsP['!cols'] = PROP_COLS.map((h, i) => ({ wch: [14, 14, 10, 24, 11, 16, 18, 11, 14, 60, 12, 9, 8, 12, 18][i] }));
  wsP['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsP, 'العقارات');

  const clRows = db.clients.map(c => [
    c.name, c.phone, c.wantedType, c.location, c.details, c.status,
    excelDateNum(c.regDate), c.notes, c.suggestions, c.stage, '', c.saleDate ? excelDateNum(c.saleDate) : ''
  ]);
  const wsC = XLSX.utils.aoa_to_sheet([CLIENT_COLS, ...clRows]);
  wsC['!cols'] = CLIENT_COLS.map((h, i) => ({ wch: [20, 14, 13, 22, 45, 11, 12, 40, 30, 16, 8, 12][i] }));
  wsC['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsC, 'العملاء');

  const propIndex = new Map(db.properties.map(p => [p.id.toLowerCase(), p]));
  const callRows = db.calls.map(c => {
    const p = propIndex.get(String(c.propertyId).toLowerCase());
    const info = p ? `${p.type} ${p.area || ''}م ${p.location} - ${(p.priceText || p.priceNum || '')}` : '';
    return [excelDateNum(c.date), c.client, c.propertyId, info, c.interaction, c.result, c.employee, excelDateNum(c.nextFollowUp)];
  });
  const wsV = XLSX.utils.aoa_to_sheet([CALL_COLS, ...callRows]);
  wsV['!cols'] = CALL_COLS.map((h, i) => ({ wch: [12, 20, 12, 40, 12, 50, 15, 16][i] }));
  wsV['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsV, 'الاتصالات والزيارات');

  const fuRows = db.followups.map(f => [f.client, f.employee, f.dealStatus, excelDateNum(f.lastFollowUp), f.notes]);
  const wsF = XLSX.utils.aoa_to_sheet([FU_COLS, ...fuRows]);
  wsF['!cols'] = FU_COLS.map(h => ({ wch: 24 }));
  wsF['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsF, 'المتابعة اليومية');

  // summary sheet
  const sum = [
    ['التقرير', 'القيمة'],
    ['تاريخ التصدير', new Date().toLocaleString('en-GB')],
    ['عدد العقارات', db.properties.length],
    ['عقارات متوفرة', db.properties.filter(p => p.status === 'متوفر').length],
    ['عقارات مباعة/للإيجار', db.properties.filter(p => p.status !== 'متوفر').length],
    ['عدد العملاء', db.clients.length],
    ['عملاء مهتمون جداً', db.clients.filter(c => c.status === 'مهتم جدا').length],
    ['سجلات الاتصال', db.calls.length],
    ['ملفات المتابعة', db.followups.length]
  ];
  const wsS = XLSX.utils.aoa_to_sheet(sum);
  wsS['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, wsS, 'ملخص');

  return wb;
}

/* ---------- API ---------- */
async function handleApi(req, res, url) {
  const route = url.pathname;

  if (req.method === 'GET' && route === '/api/state') {
    return json(res, 200, db);
  }

  if (req.method === 'POST' && route === '/api/reseed') {
    seedFromExcel(); scheduleExcelSync();
    return json(res, 200, { ok: true, meta: db.meta, counts: { properties: db.properties.length, clients: db.clients.length } });
  }

  if (req.method === 'POST' && route === '/api/import-excel') {
    try {
      const body = await readBody(req);
      const src = body.file && fs.existsSync(body.file) ? body.file : null;
      if (!src && !findExcel()) throw new Error('لا يوجد ملف إكسل معروف');
      const before = db.properties.length;
      seedFromExcel();
      return json(res, 200, { ok: true, imported: db.properties.length - before });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }

  if (req.method === 'GET' && route === '/api/export.xlsx') {
    const wb = buildWorkbook();
    if (!fs.existsSync(EXCEL_EXPORT)) fs.mkdirSync(EXCEL_EXPORT);
    const fname = 'TerraFlow_CRM_' + new Date().toISOString().slice(0, 10) + '.xlsx';
    const fpath = path.join(EXCEL_EXPORT, fname);
    XLSX.writeFile(wb, fpath);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fname}"`,
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(fpath).pipe(res);
    return;
  }

  if (req.method === 'POST' && route === '/api/save') {
    try {
      const { collection, record } = await readBody(req);
      if (!db[collection]) return json(res, 400, { error: 'مجموعة غير معروفة' });
      if (!record || typeof record !== 'object') return json(res, 400, { error: 'بيانات ناقصة' });

      // duplicate-ID guard for properties
      if (collection === 'properties') {
        const dup = db.properties.find(p =>
          normalizeAr(p.id) === normalizeAr(record.id) && p._rowId !== record._rowId);
        if (dup) return json(res, 409, { error: `المعرف ${record.id} مستخدم مسبقاً لعقار آخر (${dup.location || 'بدون موقع'})` });
        if (!record._rowId) record.id = record.id || nextPropId(record.type);
      }

      let saved;
      if (record._rowId) {
        const i = db[collection].findIndex(x => x._rowId === record._rowId);
        if (i < 0) return json(res, 404, { error: 'السجل غير موجود' });
        saved = Object.assign({}, db[collection][i], record);
        db[collection][i] = saved;
      } else {
        record._rowId = nextId(collection, collection === 'properties' ? 'P' : collection[0].toUpperCase());
        record.createdAt = new Date().toISOString();
        if (collection === 'properties' && !record.id) record.id = nextPropId(record.type);
        db[collection].push(record);
        saved = record;
      }
      db.meta.updatedAt = new Date().toISOString();
      audit(record._rowId ? 'تعديل' : 'إضافة', `${collection}: ${record.name || record.client || record.id || ''}`);
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true, record: saved });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (req.method === 'POST' && route === '/api/delete') {
    try {
      const { collection, rowId } = await readBody(req);
      if (!db[collection]) return json(res, 400, { error: 'مجموعة غير معروفة' });
      const n = db[collection].length;
      db[collection] = db[collection].filter(x => x._rowId !== rowId);
      if (db[collection].length === n) return json(res, 404, { error: 'غير موجود' });
      db.meta.updatedAt = new Date().toISOString();
      audit('حذف', `${collection}: ${rowId}`);
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (req.method === 'POST' && route === '/api/match') {
    try {
      const { clientId, propertyRowId } = await readBody(req);
      if (clientId) {
        const client = db.clients.find(c => c._rowId === clientId);
        if (!client) return json(res, 404, { error: 'العميل غير موجود' });
        return json(res, 200, { results: matchPropertiesForClient(client) });
      }
      if (propertyRowId) {
        const prop = db.properties.find(p => p._rowId === propertyRowId);
        if (!prop) return json(res, 404, { error: 'العقار غير موجود' });
        return json(res, 200, { results: matchClientsForProperty(prop) });
      }
      return json(res, 400, { error: 'حدد عميلاً أو عقاراً' });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (req.method === 'POST' && route === '/api/upload-photo') {
    try {
      const { rowId, dataUrl } = await readBody(req);
      if (!rowId || !/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || ''))
        return json(res, 400, { error: 'صيغة صورة غير صالحة' });
      const prop = db.properties.find(p => p._rowId === rowId);
      if (!prop) return json(res, 404, { error: 'العقار غير موجود' });
      if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS);
      const ext = dataUrl.slice(11, dataUrl.indexOf(';')).replace('jpeg', 'jpg');
      const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
      if (buf.length > 6 * 1024 * 1024) return json(res, 413, { error: 'الصورة أكبر من 6 ميغابايت' });
      const fname = `${rowId}-${Date.now()}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS, fname), buf);
      prop.photos = prop.photos || [];
      prop.photos.push('/uploads/' + fname);
      audit('صورة', `عقار ${prop.id}`);
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true, photos: prop.photos });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (req.method === 'POST' && route === '/api/remove-photo') {
    try {
      const { rowId, url } = await readBody(req);
      const prop = db.properties.find(p => p._rowId === rowId);
      if (!prop) return json(res, 404, { error: 'غير موجود' });
      prop.photos = (prop.photos || []).filter(u => u !== url);
      const f = path.join(UPLOADS, path.basename(url));
      if (url.startsWith('/uploads/') && fs.existsSync(f)) fs.unlinkSync(f);
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true, photos: prop.photos });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (req.method === 'GET' && route === '/api/backup.json') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="terraflow-backup-${new Date().toISOString().slice(0, 10)}.json"`
    });
    return res.end(JSON.stringify(db));
  }

  if (req.method === 'POST' && route === '/api/restore') {
    try {
      const { payload } = await readBody(req);
      const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
      for (const k of ['properties', 'clients', 'calls', 'followups'])
        if (!Array.isArray(parsed[k])) throw new Error('ملف نسخة احتياطية غير صالح');
      // keep _rowIds intact
      db = Object.assign({ meta: parsed.meta || {} }, parsed);
      db.meta.updatedAt = new Date().toISOString();
      audit('استعادة نسخة احتياطية', '');
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true, counts: { properties: db.properties.length, clients: db.clients.length } });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }

  if (req.method === 'POST' && route === '/api/bulk') {
    try {
      const { action, collection, rowIds, patch } = await readBody(req);
      if (!Array.isArray(rowIds) || !rowIds.length) return json(res, 400, { error: 'لم يتم تحديد سجلات' });
      let n = 0;
      if (action === 'delete') {
        db[collection] = db[collection].filter(x => !rowIds.includes(x._rowId));
        n = rowIds.length;
      } else if (action === 'patch') {
        db[collection].forEach(x => {
          if (rowIds.includes(x._rowId)) { Object.assign(x, patch); n++; }
        });
        if (patch.status === 'مباع') {
          db[collection].forEach(x => {
            if (rowIds.includes(x._rowId) && !x.saleDate) x.saleDate = new Date().toISOString().slice(0, 10);
          });
        }
      }
      audit('إجراء جماعي', `${action} على ${n} سجل`);
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true, affected: n });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (route === '/api/settings') {
    if (req.method === 'GET') {
      return json(res, 200, {
        autoSyncExcel: db.meta.autoSyncExcel !== false,
        mirrorToSource: db.meta.mirrorToSource !== false,
        lastExcelWrite: lastExcelWrite ? new Date(lastExcelWrite).toISOString() : null,
        livePath: EXCEL_LIVE,
        sourcePath: findExcel() || null
      });
    }
    if (req.method === 'POST') {
      try {
        const body = await readBody(req);
        if ('autoSyncExcel' in body) db.meta.autoSyncExcel = !!body.autoSyncExcel;
        if ('mirrorToSource' in body) db.meta.mirrorToSource = !!body.mirrorToSource;
        db.meta.updatedAt = new Date().toISOString();
        saveDb();
        if (db.meta.autoSyncExcel) scheduleExcelSync();
        return json(res, 200, { ok: true, autoSyncExcel: db.meta.autoSyncExcel !== false, mirrorToSource: db.meta.mirrorToSource !== false });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
  }

  if (req.method === 'POST' && route === '/api/import-excel-file') {
    try {
      const { dataUrl } = await readBody(req);
      if (!dataUrl || !dataUrl.startsWith('data:')) return json(res, 400, { error: 'ملف غير صالح' });
      const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 10 * 1024 * 1024) return json(res, 413, { error: 'الملف أكبر من 10MB' });
      const tmp = path.join(ROOT, '_upload_tmp.xlsx');
      fs.writeFileSync(tmp, buf);
      const data = extractFromExcel(tmp);
      try { fs.unlinkSync(tmp); } catch {}
      // merge: add only records not already present (by id for props, by name for clients)
      const existingPropIds = new Set(db.properties.map(p => normalizeAr(p.id)));
      const existingClientNames = new Set(db.clients.map(c => normalizeAr(c.name)));
      let addedProps = 0, addedClients = 0;
      for (const p of data.properties) {
        if (!existingPropIds.has(normalizeAr(p.id))) { p._rowId = 'P' + Date.now().toString(36) + Math.random().toString(36).slice(2,8); p.createdAt = new Date().toISOString(); db.properties.push(p); addedProps++; }
      }
      for (const c of data.clients) {
        if (!existingClientNames.has(normalizeAr(c.name))) { c._rowId = 'C' + Date.now().toString(36) + Math.random().toString(36).slice(2,8); c.createdAt = new Date().toISOString(); db.clients.push(c); addedClients++; }
      }
      // calls & followups: append all if not duplicate (by client+date)
      const callKeys = new Set(db.calls.map(x => x.client + '|' + x.date));
      for (const x of data.calls) {
        const k = x.client + '|' + x.date;
        if (!callKeys.has(k)) { x._rowId = 'C' + Date.now().toString(36) + Math.random().toString(36).slice(2,8); db.calls.push(x); }
      }
      db.meta.updatedAt = new Date().toISOString();
      audit('استيراد Excel (رفع)', `+${addedProps} عقار +${addedClients} عميل`);
      saveDb(); scheduleExcelSync();
      return json(res, 200, { ok: true, added: { properties: addedProps, clients: addedClients }, total: { properties: db.properties.length, clients: db.clients.length } });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }

  if (req.method === 'POST' && route === '/api/sync-now') {
    writeLiveExcel();
    return json(res, 200, { ok: true, at: new Date(lastExcelWrite).toISOString() });
  }

  if (req.method === 'GET' && route === '/api/health') {
    return json(res, 200, { ok: true, version: db.meta.version || 2, updatedAt: db.meta.updatedAt || null, autoSyncExcel: db.meta.autoSyncExcel !== false });
  }

  return json(res, 404, { error: 'route not found' });
}

/* ---------- matching engine (mirrors محرك البحث) ---------- */
function tokens(s) {
  return normalizeAr(s).split(/[\s،,\-\/()]+/).filter(t => t.length >= 3);
}

function locationScore(clientLoc, propLoc) {
  if (!clientLoc || !propLoc) return 0;
  const cl = normalizeAr(clientLoc), pl = normalizeAr(propLoc);
  if (pl.includes(cl) || cl.includes(pl)) return 1;
  const ct = tokens(clientLoc), pt = tokens(propLoc);
  if (!ct.length || !pt.length) return 0;
  const hits = ct.filter(t => pt.some(q => q.includes(t) || t.includes(q))).length;
  return hits / ct.length;
}

function typeScore(wanted, actual) {
  const w = normalizeAr(wanted), a = normalizeAr(actual);
  if (!w || !a || a === 'غير محدد' || w === 'غير محدد') return 0.5;
  if (a === w) return 1;
  const groups = [
    ['منزل سومي فيني', 'سومي فيني افونسي', 'منزل'],
    ['محل تجاري', 'محل', 'محل + منزل'],
    ['كراج', 'كركاس']
  ];
  for (const g of groups) {
    if (g.some(x => w.includes(normalizeAr(x))) && g.some(x => a.includes(normalizeAr(x)))) return 0.85;
  }
  return 0;
}

function budgetHint(details) {
  // pull biggest million-ish number mentioned in the request details
  const nums = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(بليون|مليار|B|b)|(\d{2,4})\s*(مليون|M|م\b(?!تر))?/g;
  let m;
  while ((m = re.exec(String(details || ''))) !== null) {
    if (m[1]) nums.push(parseFloat(m[1].replace(',', '.')) * 1e9);
    else {
      let n = parseFloat(m[3]);
      if (!isFinite(n)) continue;
      if (m[4] || n <= 3000) n *= 1e6;
      nums.push(n);
    }
  }
  return nums.length ? Math.max(...nums) : null;
}

function matchPropertiesForClient(client) {
  const budget = budgetHint(client.details + ' ' + client.notes);
  const scored = db.properties
    .filter(p => p.status !== 'مباع')
    .map(p => {
      const reasons = [];
      const ts = typeScore(client.wantedType, p.type);
      const ls = locationScore(client.location, p.location);
      const price = p.priceNum || null;
      const withinBudget = price && budget ? price <= budget * 1.25 : null;

      if (ts === 1) reasons.push('النوع مطابق تماماً');
      else if (ts > 0) reasons.push('النوع قريب');
      if (ls >= 0.99) reasons.push('الموقع مطابق');
      else if (ls > 0) reasons.push('قرب الموقع');
      if (withinBudget != null && withinBudget) reasons.push('ضمن الميزانية التقديرية');
      if ((client.details || '').match(/سيارة تصل|السيارة داخل/) && (p.notes || '').match(/سيارة (داخل|تصل)/)) reasons.push('مدخل سيارة ✓');

      const score = ts * 40 + ls * 40 + (withinBudget == null ? 10 : withinBudget ? 20 : 0);
      return { property: p, score: Math.round(score), reasons };
    })
    .filter(r => r.score >= 35)
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);
  return scored;
}

function matchClientsForProperty(prop) {
  const price = prop.priceNum || null;
  return db.clients
    .filter(c => !/اشترى|غير مهتم/.test(c.status))
    .map(c => {
      const reasons = [];
      const ts = typeScore(c.wantedType, prop.type);
      const ls = locationScore(c.location, prop.location);
      const budget = budgetHint(c.details + ' ' + c.notes);
      const withinBudget = price && budget ? price <= budget * 1.25 : null;
      if (ts === 1) reasons.push('يطلب هذا النوع');
      else if (ts > 0) reasons.push('نوع قريب لطلبه');
      if (ls >= 0.99) reasons.push('موقعه المفضل');
      else if (ls > 0) reasons.push('قرب موقعه المفضل');
      if (c.status === 'مهتم جدا') reasons.push('مهتم جداً');
      if (withinBudget != null && withinBudget) reasons.push('ضمن ميزانيته');
      const score = ts * 35 + ls * 35 + (c.status === 'مهتم جدا' ? 15 : 0) + (withinBudget ? 15 : withinBudget == null ? 8 : 0);
      return { client: c, score: Math.round(score), reasons };
    })
    .filter(r => r.score >= 35)
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);
}

/* ---------- static server ---------- */
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

loadDb();
// defaults for new settings (DB is truth — Excel is output)
if (db.meta.autoSyncExcel === undefined) db.meta.autoSyncExcel = true;
if (db.meta.mirrorToSource === undefined) db.meta.mirrorToSource = true;
// ensure live workbook exists on first boot
if (db.meta.autoSyncExcel && !fs.existsSync(EXCEL_LIVE)) scheduleExcelSync();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:' + PORT);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    json(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  const addr = 'http://localhost:' + PORT;
  console.log('[CRM] running at', addr);
  if (process.platform === 'win32') require('child_process').exec(`start "" "${addr}"`);
});
