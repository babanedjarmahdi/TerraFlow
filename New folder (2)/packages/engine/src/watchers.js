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
  });
  if (w.history.length > HISTORY_CAP) w.history = w.history.slice(-HISTORY_CAP);
  w.updatedAt = new Date().toISOString();
  persist(workspaceId);
  return w;
}
