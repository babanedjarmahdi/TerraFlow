import fs from 'fs';
import path from 'path';
import os from 'os';
import ExcelJS from 'exceljs';
import { SHEET_NAME } from './mapping.js';
import { computeCopyRows, computeInPlaceRows, computeInPlaceSyncRows, excelDateSerial, findStartRow } from './rows.js';

export { excelDateSerial, findStartRow };

// ---- Safe Excel write (prevents 0-byte corruption) ------------------------
// ExcelJS.writeFile() calls fs.createWriteStream() which TRUNCATES the target
// to 0 bytes the instant the stream opens. If anything fails after that point
// (Excel lock, process kill, I/O error), the file is left at 0 bytes.
// This wrapper writes to a temp file first, validates it, then replaces the
// original — so the original is never truncated unless the new content is valid.
async function safeWriteExcel(workbook, targetPath, { backupPath } = {}) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.~tf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.xlsx`);
  try {
    await workbook.xlsx.writeFile(tmpPath);
    // Sanity check: a valid .xlsx is a ZIP and should be > 1KB even for an empty sheet
    const stat = fs.statSync(tmpPath);
    if (stat.size < 500) {
      throw new Error(`Written file suspiciously small (${stat.size} bytes) — aborting to protect the original`);
    }
    // Atomically replace the original (rename is atomic on the same filesystem)
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    // Clean up the temp file on failure
    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    // Auto-restore from backup if the original was destroyed (0 bytes)
    const originalExists = fs.existsSync(targetPath);
    const originalSize = originalExists ? fs.statSync(targetPath).size : 0;
    if (backupPath && fs.existsSync(backupPath) && (!originalExists || originalSize === 0)) {
      fs.copyFileSync(backupPath, targetPath);
      console.error(`[RECOVERY] Restored ${path.basename(targetPath)} from backup ${path.basename(backupPath)}`);
    }
    throw err;
  }
}

// exceljs consolidates consecutive identical formulas into shared-formula ranges
// (a master cell + clones). Clearing a master without fixing its clones makes
// save fail with "Shared Formula master must exist above and or left of clone".
// Before clearing a cell that is a shared-formula master, promote its clones to
// standalone formulas so the workbook still saves. Output is unchanged for new
// rows (blank) and template rows below keep their formula.
function clearCellForFill(ws, row, col) {
  const cell = ws.getCell(`${col}${row}`);
  const v = cell.value;
  if (v && typeof v === 'object' && v.formula && v.ref && v.ref.includes(':')) {
    const [top, bottom] = v.ref.split(':');
    const topRow = parseInt(top.replace(/\D/g, ''), 10);
    const bottomRow = parseInt(bottom.replace(/\D/g, ''), 10);
    const colLetters = top.replace(/\d+/g, '');
    for (let r = topRow; r <= bottomRow; r++) {
      if (r === row) continue;
      const c = ws.getCell(`${colLetters}${r}`);
      const cv = c.value;
      if (cv && typeof cv === 'object' && cv.sharedFormula) {
        c.value = { formula: c.formula };
      }
    }
  }
  cell.value = null;
}

// Deleting rows via worksheet.spliceRows moves shared-formula cells around but
// does NOT fix their master/clone references, so saving fails with "Shared
// Formula master must exist above and or left of clone". Promote every shared
// formula (masters and clones alike) to a standalone formula before splicing.
function unshareSharedFormulas(ws) {
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      const v = cell.value;
      if (v && typeof v === 'object' && v.formula && (v.ref || v.sharedFormula)) {
        cell.value = { formula: cell.formula };
      }
    });
  });
}

const BODY_COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'];

export function captureBodyStyle(ws, refRow = 4) {
  const ref = ws.getRow(refRow);
  const styles = {};
  for (const col of BODY_COLS) {
    const s = ref.getCell(col).style;
    if (s && typeof s === 'object' && Object.keys(s).length) styles[col] = JSON.parse(JSON.stringify(s));
  }
  return { height: ref.height || null, styles };
}

export function applyBodyStyle(ws, fromRow, toRow, snapshot) {
  if (!snapshot || toRow < fromRow) return;
  const { height, styles } = snapshot;
  for (let r = fromRow; r <= toRow; r++) {
    const row = ws.getRow(r);
    if (height) row.height = height;
    for (const col of BODY_COLS) {
      const s = styles[col];
      if (!s) continue;
      try { ws.getCell(`${col}${r}`).style = JSON.parse(JSON.stringify(s)); } catch { /* ignore */ }
    }
  }
}

function openSheet(templatePath) {
  const workbook = new ExcelJS.Workbook();
  return workbook.xlsx.readFile(templatePath).then(() => {
    const ws = workbook.getWorksheet(SHEET_NAME);
    if (!ws) throw new Error(`${SHEET_NAME} sheet not found in ${templatePath}`);
    return { workbook, ws };
  });
}

// Create missing header columns on the data sheet (auto-create support).
function ensureHeaders(ws, autoCreate) {
  if (!autoCreate || !autoCreate.length) return 0;
  const startRow = findStartRow(ws);
  const headerRow = startRow > 3 ? 3 : 1;
  let created = 0;
  for (const { column, header } of autoCreate) {
    const cell = ws.getCell(`${column}${headerRow}`);
    if (!cell.text.trim()) { cell.value = header; created++; }
  }
  return created;
}

function writeRows(ws, computed) {
  for (const { row, cells } of computed.rows) {
    for (const col of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'N', 'O']) {
      ws.getCell(`${col}${row}`).value = cells[col];
    }
    clearCellForFill(ws, row, 'M');
  }
}

// Sync writer: updates/adopted rows keep their existing id (A) and added-on
// date (K); appended rows get a fresh id + today's date.
function writeSyncRows(ws, rows) {
  for (const { row, keepId, id, cells } of rows) {
    if (!keepId) ws.getCell(`A${row}`).value = id;
    const cols = keepId
      ? ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'L', 'N', 'O']
      : ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'N', 'O'];
    for (const col of cols) ws.getCell(`${col}${row}`).value = cells[col];
    clearCellForFill(ws, row, 'M');
  }
}

// ---- Copy-based fill (creates a NEW output file, never touches the template) ----
export async function fillCopy({ templatePath, outputPath, records, autoCreate }) {
  if (!fs.existsSync(templatePath)) throw new Error(`Template not found: ${templatePath}`);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const { workbook, ws } = await openSheet(templatePath);
  const createdHeaders = ensureHeaders(ws, autoCreate);
  const bodyStyle = captureBodyStyle(ws, 4);
  const computed = computeCopyRows(ws, records);
  writeRows(ws, computed);
  applyBodyStyle(ws, computed.startRow, computed.lastRow, bodyStyle);
  await safeWriteExcel(workbook, outputPath);
  return { outputPath, rows: records.length, startRow: computed.startRow, lastRow: computed.lastRow, createdHeaders };
}

// ---- In-place fill (writes as-written prices into the ORIGINAL file, with forced backup) ----
export async function fillInPlace({ originalPath, records, backupDir, autoCreate }) {
  if (!fs.existsSync(originalPath)) throw new Error(`Original not found: ${originalPath}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const backup = path.join(backupDir, `${path.basename(originalPath, '.xlsx')}_before_fill.xlsx`);
  fs.copyFileSync(originalPath, backup);
  const { workbook, ws } = await openSheet(originalPath);
  const createdHeaders = ensureHeaders(ws, autoCreate);
  const bodyStyle = captureBodyStyle(ws, 4);
  const computed = computeInPlaceRows(ws, records);
  writeRows(ws, computed);
  applyBodyStyle(ws, computed.startRow, computed.lastRow, bodyStyle);
  await safeWriteExcel(workbook, originalPath, { backupPath: backup });
  return { outputPath: originalPath, backup, rows: records.length, startRow: computed.startRow, lastRow: computed.lastRow, createdHeaders };
}

// ---- In-place SYNC fill (watch mode): add/update/remove rows to mirror the folder ----
// Reconciles the ORIGINAL workbook against the current folder contents using a
// persisted { [sourceFile@placemarkIndex]: row } state. Rows whose KMZ was
// deleted are spliced out, existing rows are updated in place (keeping their
// id + added-on date), and new records are appended with fresh ids. The new
// state is persisted so the next sync knows which rows belong to which file.
export async function fillInPlaceSync({ originalPath, records, backupDir, autoCreate, statePath, dryRun = false } = {}) {
  if (!fs.existsSync(originalPath)) throw new Error(`Original not found: ${originalPath}`);
  let prevState = {};
  if (statePath && fs.existsSync(statePath)) {
    try { prevState = JSON.parse(fs.readFileSync(statePath, 'utf8')) || {}; } catch { prevState = {}; }
  }
  const { workbook, ws } = await openSheet(originalPath);
  const viewsBefore = ws.views ? JSON.parse(JSON.stringify(ws.views)) : null;
  const createdHeaders = ensureHeaders(ws, autoCreate);
  const bodyStyle = captureBodyStyle(ws, 4);
  const computed = computeInPlaceSyncRows(ws, records, prevState);
  if (dryRun) {
    return {
      dryRun: true,
      outputPath: originalPath,
      statePath,
      rows: computed.rows.length,
      updated: computed.updated,
      removed: computed.removed,
      appended: computed.appended,
      lastRow: computed.lastRow,
      createdHeaders,
      deletions: computed.deletions,
    };
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(backupDir, `${path.basename(originalPath, '.xlsx')}_before_fill_${stamp}.xlsx`);
  fs.copyFileSync(originalPath, backup);
  if (computed.deletions.length) unshareSharedFormulas(ws);
  for (const row of [...computed.deletions].sort((a, b) => b - a)) ws.spliceRows(row, 1);
  writeSyncRows(ws, computed.rows);
  // Re-apply the template body style to every data row afterwards so appended
  // rows render with the same fill/borders/height as the template region
  // (prevents the "two different tables in one sheet" look).
  applyBodyStyle(ws, 4, computed.lastRow, bodyStyle);
  // Preserve the sheet views (RTL direction, panes, freeze) exactly as read in.
  if (viewsBefore) ws.views = viewsBefore;
  // Write via safe wrapper: temp file → validate → atomic rename.
  // Never truncates the original unless the new content is valid.
  await safeWriteExcel(workbook, originalPath, { backupPath: backup });
  if (statePath) {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(computed.state, null, 2), 'utf8');
  }
  return {
    outputPath: originalPath, backup, statePath,
    rows: computed.rows.length, updated: computed.updated, removed: computed.removed,
    appended: computed.appended, lastRow: computed.lastRow, createdHeaders,
  };
}

// Dry-run of the watch-mode reconcile: compute exactly what would be written
// (added/updated/removed rows) WITHOUT touching the workbook or its state file.
// Callers show this as a preview and only call fillInPlaceSync after approval.
export async function previewInPlaceSync({ originalPath, records, statePath, autoCreate }) {
  return fillInPlaceSync({ originalPath, records, backupDir: null, autoCreate, statePath, dryRun: true });
}

// Clear data rows (fromRow..toRow) in place. Promotes shared formulas first so
// the workbook still saves. Used when the original workbook must be emptied
// before a full rewrite (template === original).
export async function clearDataRows({ workbookPath, sheetName = SHEET_NAME, fromRow = 4, toRow = null, backupDir = null } = {}) {
  if (!fs.existsSync(workbookPath)) throw new Error(`Workbook not found: ${workbookPath}`);
  let backup = null;
  if (backupDir) {
    fs.mkdirSync(backupDir, { recursive: true });
    backup = path.join(backupDir, `${path.basename(workbookPath, '.xlsx')}_before_clear_${new Date().toISOString().replace(/[:.]/g, '-')}.xlsx`);
    fs.copyFileSync(workbookPath, backup);
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(workbookPath);
  const ws = workbook.getWorksheet(sheetName);
  if (!ws) throw new Error(`${sheetName} sheet not found in ${workbookPath}`);
  unshareSharedFormulas(ws);
  const last = toRow ?? ws.rowCount;
  let cleared = 0;
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'];
  for (let r = fromRow; r <= last; r++) {
    for (const col of cols) {
      const cell = ws.getCell(`${col}${r}`);
      if (cell.value != null) {
        cell.value = null;
        cleared++;
      }
    }
  }
  await safeWriteExcel(workbook, workbookPath, { backupPath: backup || undefined });
  return { cleared, fromRow, toRow: last, backup, outputPath: workbookPath };
}

// ---- Draft preview: compute the exact rows that would be written, without writing ----
export async function previewRows({ templatePath, records, mode = 'copy', autoCreate }) {
  if (!fs.existsSync(templatePath)) throw new Error(`Template not found: ${templatePath}`);
  const { ws } = await openSheet(templatePath);
  const computed = mode === 'original' ? computeInPlaceRows(ws, records) : computeCopyRows(ws, records);
  return { mode, templatePath, startRow: computed.startRow, lastRow: computed.lastRow, rows: computed.rows, autoCreate: autoCreate || [] };
}
