// Shared Excel -> records extractor used by server seeding and build-data.js
const XLSX = require('xlsx');
const fs = require('fs');

const EXCEL_CANDIDATES = [
  'C:/Users/USER/Desktop/CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx',
  'C:/Users/USER/Desktop/1785780680636_CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx'
];

function findExcel() {
  for (const f of EXCEL_CANDIDATES) if (fs.existsSync(f)) return f;
  return null;
}

function clean(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function excelDate(v) {
  if (typeof v !== 'number' || !isFinite(v)) return null;
  const ms = Math.round((v - 25569) * 86400 * 1000);
  const d = new Date(ms);
  if (isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  if (y < 2020 || y > 2035) return null;
  return d.toISOString().slice(0, 10);
}

// "850M" -> 850e6 | "1.2B" -> 1.2e9 | "35000 - 40000" -> midpoint
function parsePriceTokens(s) {
  const out = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(B|b|مليار)|(\d+(?:[.,]\d+)?)\s*(M|م(?!تر))|(\d+(?:\s?\d+)*)/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (m[1] !== undefined) out.push(parseFloat(m[1].replace(',', '.')) * 1e9);
    else if (m[3] !== undefined) out.push(parseFloat(m[3].replace(',', '.')) * 1e6);
    else { const n = parseFloat(m[5].replace(/\s/g, '')); if (isFinite(n)) out.push(n); }
  }
  return out;
}

function parsePrice(v) {
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
  const s = String(v).trim();
  if (!s) return null;
  const vals = parsePriceTokens(s);
  if (!vals.length) return null;
  const mn = Math.min(...vals), mx = Math.max(...vals);
  return Math.round((mn + mx) / 2);
}

function priceConfidence(v) {
  if (typeof v === 'number') return v >= 100000 ? 'high' : 'low';
  const s = String(v).trim();
  if (!s) return null;
  if (/B|M/i.test(s)) return 'high';
  const n = parseFloat(String(v).replace(/[^\d.]/g, ''));
  if (!isFinite(n)) return 'low';
  return n >= 100000 ? 'high' : 'low';
}

function extractFromExcel(file) {
  const src = file || findExcel();
  if (!src) throw new Error('لم يتم العثور على ملف الإكسل المصدر');
  const wb = XLSX.readFile(src);
  const rowsOf = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });

  // ---- Properties ----
  const properties = [];
  const propRows = rowsOf('العقارات');
  for (let i = 3; i < propRows.length; i++) {
    const r = propRows[i];
    if (!r.some(c => clean(c))) continue;
    const id = clean(r[0]);
    if (!id) continue;
    const conf = priceConfidence(r[5]);
    const num = parsePrice(r[5]);
    properties.push({
      id,
      type: clean(r[1]) || 'غير محدد',
      status: clean(r[2]) || 'متوفر',
      location: clean(r[3]),
      area: typeof r[4] === 'number' ? r[4] : (parsePrice(r[4]) || null),
      priceText: clean(r[5]),
      priceNum: conf === 'high' ? num : null,
      priceEstimate: conf === 'low' ? num : null,
      owner: clean(r[6]),
      seller: clean(r[7]) || 'مع المالك',
      phone: clean(r[8]),
      notes: clean(r[9]),
      dateAdded: excelDate(r[10]) || new Date().toISOString().slice(0, 10),
      saleDate: excelDate(r[13]) || '',
      coords: clean(r[14])
    });
  }

  // ---- Clients ----
  const clients = [];
  const clRows = rowsOf('العملاء');
  for (let i = 3; i < clRows.length; i++) {
    const r = clRows[i];
    if (!r.some(c => clean(c))) continue;
    const name = clean(r[0]);
    if (!name) continue;
    let phone = clean(r[1]);
    if (/^\d{9}$/.test(phone)) phone = '0' + phone;
    clients.push({
      id: 'CL' + String(clients.length + 1).padStart(3, '0'),
      name,
      phone,
      wantedType: clean(r[2]) || 'غير محدد',
      location: clean(r[3]),
      details: clean(r[4]),
      status: clean(r[5]) || 'مهتم',
      regDate: excelDate(r[6]) || new Date().toISOString().slice(0, 10),
      notes: clean(r[7]),
      suggestions: clean(r[8]),
      stage: clean(r[9]) || 'جديد',
      saleDate: excelDate(r[11]) || ''
    });
  }

  // ---- Calls & visits ----
  const calls = [];
  const callRows = rowsOf('الاتصالات والزيارات');
  for (let i = 3; i < callRows.length; i++) {
    const r = callRows[i];
    if (!r.some(c => clean(c))) continue;
    const client = clean(r[1]);
    if (!client) continue;
    calls.push({
      id: 'CAL' + Date.now() + '_' + calls.length,
      date: excelDate(r[0]) || new Date().toISOString().slice(0, 10),
      client,
      propertyId: clean(r[2]),
      interaction: clean(r[4]) || 'اتصال',
      result: clean(r[5]),
      employee: clean(r[6]) || '',
      nextFollowUp: excelDate(r[7]) || ''
    });
  }

  // ---- Daily follow-up ----
  const followups = [];
  const fuRows = rowsOf('المتابعة اليومية');
  const seenFu = new Set();
  for (let i = 4; i < fuRows.length; i++) {
    const r = fuRows[i];
    if (!r.some(c => clean(c))) continue;
    const name = clean(r[0]);
    if (!name || seenFu.has(name)) continue;
    seenFu.add(name);
    followups.push({
      id: 'FU' + Date.now() + '_' + followups.length,
      client: name,
      employee: clean(r[1]) || '',
      dealStatus: clean(r[2]) || 'قيد التفاوض',
      lastFollowUp: excelDate(r[3]) || '',
      notes: clean(r[4])
    });
  }
  const listCol = (col, emp) => {
    for (let i = 4; i < fuRows.length; i++) {
      const v = clean(fuRows[i][col]);
      if (v && !seenFu.has(v)) {
        seenFu.add(v);
        followups.push({ id: 'FU' + Date.now() + '_' + followups.length, client: v, employee: emp, dealStatus: 'قائمة المتابعة', lastFollowUp: '', notes: '' });
      }
    }
  };
  listCol(6, 'Mahdi');
  listCol(8, 'Oussama');

  return { sourceFile: src, properties, clients, calls, followups };
}

module.exports = { extractFromExcel, findExcel };
