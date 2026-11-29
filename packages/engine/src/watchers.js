import fs from 'fs';
import path from 'path';
import { JOBS_DIR, workspaceJobsDir } from './config.js';

const stores = {};
const HISTORY_CAP = 20;

function watchersDir(wsId) { return wsId ? workspaceJobsDir(wsId) : JOBS_DIR; }
function watchersFile(wsId) { return path.join(watchersDir(wsId), 'watchers.json'); }

function load(wsId) {
  const key = wsId || '__default__';
  if (stores[key]) return stores[key];
  const s = { nextId: 1, watchers: [] };
  try {
    if (fs.existsSync(watchersFile(wsId))) {
      const raw = JSON.parse(fs.readFileSync(watchersFile(wsId), 'utf8'));
      s.nextId = raw.nextId || 1;
      s.watchers = raw.watchers || [];
    }
  } catch {
    // keep empty
  }
  stores[key] = s;
  return s;
}

function persist(wsId) {
  const key = wsId || '__default__';
  const s = stores[key];
  if (!s) return;
  const dir = watchersDir(wsId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(watchersFile(wsId), JSON.stringify(s, null, 2), 'utf8');
}

export function invalidateWatchersStore(wsId) {
  delete stores[wsId || '__default__'];
}

export function createWatcher({ name = null, type = 'folder', path: watchPath = null, debounceMs = 1500, runOnStartup = false, autoApply = true, steps = null, templateId = null, targetPath = null, mode = 'copy', ai = null, workspaceId = null } = {}) {
  const s = load(workspaceId);
  const id = s.nextId++;
  const now = new Date().toISOString();
  const watcher = {
    id,
    workspaceId: workspaceId || 'default',
    name: name || `Watcher ${id}`,
    type: type === 'file' ? 'file' : 'folder',
    path: watchPath || null,
    debounceMs: Number(debounceMs) || 1500,
    runOnStartup: !!runOnStartup,
    autoApply: !!autoApply,
    steps: Array.isArray(steps) && steps.length ? steps : ['extract', 'ai', 'db'],
    templateId: templateId || null,
    targetPath: targetPath || null,
    mode: mode === 'original' ? 'original' : 'copy',
    ai: ai || null,
    history: [],
    createdAt: now,
    updatedAt: now,
  };
  s.watchers.push(watcher);
  persist(workspaceId);
  return watcher;
}

export function getWatcher(id, workspaceId) {
  const s = load(workspaceId);
  return s.watchers.find((w) => w.id === Number(id)) || null;
}

export function listWatchers(workspaceId) {
  const s = load(workspaceId);
  return [...s.watchers].reverse();
}

export function updateWatcher(id, patch, workspaceId) {
  const s = load(workspaceId);
  const w = s.watchers.find((x) => x.id === Number(id));
  if (!w) return null;
  if (patch.name !== undefined) w.name = patch.name;
  if (patch.type !== undefined) w.type = patch.type === 'file' ? 'file' : 'folder';
  if (patch.path !== undefined) w.path = patch.path;
  if (patch.debounceMs !== undefined) w.debounceMs = Number(patch.debounceMs) || 1500;
  if (patch.runOnStartup !== undefined) w.runOnStartup = !!patch.runOnStartup;
  if (patch.autoApply !== undefined) w.autoApply = !!patch.autoApply;
  if (patch.steps !== undefined && Array.isArray(patch.steps) && patch.steps.length) w.steps = patch.steps;
  if (patch.templateId !== undefined) w.templateId = patch.templateId;
  if (patch.targetPath !== undefined) w.targetPath = patch.targetPath;
  if (patch.mode !== undefined) w.mode = patch.mode === 'original' ? 'original' : 'copy';
  if (patch.ai !== undefined) w.ai = patch.ai;
  w.updatedAt = new Date().toISOString();
  persist(workspaceId);
  return w;
}

export function deleteWatcher(id, workspaceId) {
  const s = load(workspaceId);
  const before = s.watchers.length;
  s.watchers = s.watchers.filter((w) => w.id !== Number(id));
  if (s.watchers.length === before) return false;
  persist(workspaceId);
  return true;
}

export function clearWatcherHistory(id, workspaceId) {
  const s = load(workspaceId);
  const w = s.watchers.find((x) => x.id === Number(id));
  if (!w) return false;
  w.history = [];
  w.updatedAt = new Date().toISOString();
  persist(workspaceId);
  return true;
}

export function pushWatcherHistory(id, entry, workspaceId) {
  const s = load(workspaceId);
  const w = s.watchers.find((x) => x.id === Number(id));
  if (!w) return null;
  w.history.push({
    startedAt: entry.startedAt,
    finishedAt: entry.finishedAt,
    jobId: entry.jobId,
    status: entry.status,
    reason: entry.reason,
    records: entry.records,
    files: entry.files,
    // Optional human-readable explanation for a misleading entry:
    // "completed" + 0/0 (no .kmz in folder, fill skipped, interrupted, ...).
    note: entry.note ?? null,
  });
  if (w.history.length > HISTORY_CAP) w.history = w.history.slice(-HISTORY_CAP);
  w.updatedAt = new Date().toISOString();
  persist(workspaceId);
  return w;
}

// Fill in missing History notes (boot self-heal). `resolveNote(entry)` returns
// a note string or null. Rows that already have a note are left alone so a
// hand-written or previously recovered explanation is never overwritten.
export function applyHistoryNotes(resolveNote, workspaceId) {
  const s = load(workspaceId);
  let changed = 0;
  for (const w of s.watchers) {
    if (!Array.isArray(w.history)) continue;
    for (const h of w.history) {
      if (h.note) continue;
      if (h.jobId == null) continue;
      let note = null;
      try { note = resolveNote(h); } catch { note = null; }
      if (note) { h.note = note; changed += 1; }
    }
  }
  if (changed) persist(workspaceId);
  return changed;
}
