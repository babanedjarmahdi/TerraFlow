import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { ROOT } from './config.js';

const WORKSPACES_DIR = path.join(ROOT, 'output', 'workspaces');
const ACTIVE_FILE = path.join(WORKSPACES_DIR, '.active');
const INDEX_FILE = path.join(WORKSPACES_DIR, 'index.json');
const DEFAULT_ID = 'default';
const HISTORY_CAP = 50;

let index = null;

function readIndex() {
  if (index) return index;
  index = { nextId: 2, workspaces: [{ id: DEFAULT_ID, name: 'Default', description: 'Default workspace', createdAt: '2026-08-04T00:00:00.000Z', updatedAt: '2026-08-04T00:00:00.000Z' }] };
  try {
    if (fs.existsSync(INDEX_FILE)) {
      const raw = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
      if (!raw.workspaces.find((w) => w.id === DEFAULT_ID)) {
        raw.workspaces.unshift({ id: DEFAULT_ID, name: 'Default', description: 'Default workspace', createdAt: '2026-08-04T00:00:00.000Z', updatedAt: '2026-08-04T00:00:00.000Z' });
      }
      index = raw;
    }
  } catch {
    // keep default
  }
  return index;
}

function writeIndex() {
  fs.mkdirSync(WORKSPACES_DIR, { recursive: true });
  fs.writeFileSync(`${INDEX_FILE}.tmp`, JSON.stringify(index, null, 2), 'utf8');
  fs.renameSync(`${INDEX_FILE}.tmp`, INDEX_FILE);
}

function readActive() {
  try {
    if (fs.existsSync(ACTIVE_FILE)) {
      return fs.readFileSync(ACTIVE_FILE, 'utf8').trim() || DEFAULT_ID;
    }
  } catch { /* ignore */ }
  return DEFAULT_ID;
}

function writeActive(id) {
  fs.mkdirSync(WORKSPACES_DIR, { recursive: true });
  fs.writeFileSync(ACTIVE_FILE, id, 'utf8');
}

export function isDefaultWorkspace(id) {
  return id === DEFAULT_ID || !id;
}

export function workspaceDir(id) {
  if (isDefaultWorkspace(id)) return ROOT;
  return path.join(WORKSPACES_DIR, id);
}

export function getActiveWorkspaceId() {
  return readActive();
}

export function setActiveWorkspaceId(id) {
  const s = readIndex();
  if (!s.workspaces.find((w) => w.id === id)) throw new Error(`Workspace not found: ${id}`);
  writeActive(id);
  return id;
}

export function getActiveWorkspace() {
  const id = getActiveWorkspaceId();
  const s = readIndex();
  return s.workspaces.find((w) => w.id === id) || s.workspaces.find((w) => w.id === DEFAULT_ID);
}

export function createWorkspace({ name, description = '' } = {}) {
  if (!name || typeof name !== 'string') throw new Error('name is required');
  const s = readIndex();
  const id = `ws${s.nextId++}`;
  const now = new Date().toISOString();
  const ws = { id, name: name.trim(), description: (description || '').trim(), createdAt: now, updatedAt: now };
  s.workspaces.push(ws);
  writeIndex();
  const dir = workspaceDir(id);
  fs.mkdirSync(path.join(dir, 'output', 'jobs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'output', 'templates'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'output', 'settings'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'output', 'mappings'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'output', 'jobs', 'jobs.json'), JSON.stringify({ nextId: 1, jobs: [] }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'output', 'jobs', 'workflows.json'), JSON.stringify({ nextId: 1, workflows: [] }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'output', 'jobs', 'watchers.json'), JSON.stringify({ nextId: 1, watchers: [] }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'output', 'templates', 'index.json'), JSON.stringify({ nextId: 1, templates: [] }, null, 2), 'utf8');
  return ws;
}

export function listWorkspaces() {
  const s = readIndex();
  return [...s.workspaces];
}

export function getWorkspace(id) {
  const s = readIndex();
  return s.workspaces.find((w) => w.id === id) || null;
}

export function updateWorkspace(id, patch = {}) {
  const s = readIndex();
  const ws = s.workspaces.find((w) => w.id === id);
  if (!ws) throw new Error(`Workspace not found: ${id}`);
  if (id === DEFAULT_ID) throw new Error('Cannot rename the default workspace');
  if (patch.name !== undefined) ws.name = patch.name.trim();
  if (patch.description !== undefined) ws.description = patch.description.trim();
  ws.updatedAt = new Date().toISOString();
  writeIndex();
  return ws;
}

export function deleteWorkspace(id) {
  if (isDefaultWorkspace(id)) throw new Error('Cannot delete the default workspace');
  const s = readIndex();
  const i = s.workspaces.findIndex((w) => w.id === id);
  if (i === -1) throw new Error(`Workspace not found: ${id}`);
  const active = readActive();
  if (active === id) throw new Error('Cannot delete the active workspace — switch first');
  const [ws] = s.workspaces.splice(i, 1);
  writeIndex();
  try {
    const dir = workspaceDir(id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch { /* best-effort */ }
  return { ok: true, id, name: ws.name };
}

export function backupWorkspace(id) {
  const s = readIndex();
  const ws = s.workspaces.find((w) => w.id === id);
  if (!ws) throw new Error(`Workspace not found: ${id}`);
  const dir = workspaceDir(id);
  if (!fs.existsSync(dir)) throw new Error('Workspace directory not found');
  const backupDir = path.join(ROOT, 'output', 'workspace-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const archiveName = `${id}_${ts}`;
  const archivePath = path.join(backupDir, `${archiveName}.tar.gz`);
  try {
    execSync(`tar -czf "${archivePath}" -C "${path.dirname(dir)}" "${path.basename(dir)}"`, { stdio: 'pipe' });
  } catch {
    try {
      const zipPath = path.join(backupDir, `${archiveName}.zip`);
      execSync(`powershell -Command "Compress-Archive -Path '${dir}' -DestinationPath '${zipPath}' -Force"`, { stdio: 'pipe' });
      return { path: zipPath, name: `${archiveName}.zip`, size: fs.statSync(zipPath).size, workspace: ws };
    } catch {
      throw new Error('Backup failed: no tar or powershell available');
    }
  }
  return { path: archivePath, name: `${archiveName}.tar.gz`, size: fs.statSync(archivePath).size, workspace: ws };
}

export function restoreWorkspace(archivePath, { name } = {}) {
  if (!archivePath || !fs.existsSync(archivePath)) throw new Error('Archive not found');
  const s = readIndex();
  const id = `ws${s.nextId++}`;
  const now = new Date().toISOString();
  const dir = workspaceDir(id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    if (archivePath.endsWith('.tar.gz')) {
      execSync(`tar -xzf "${archivePath}" -C "${path.dirname(dir)}"`, { stdio: 'pipe' });
    } else {
      execSync(`powershell -Command "Expand-Archive -Path '${archivePath}' -DestinationPath '${dir}' -Force"`, { stdio: 'pipe' });
    }
  } catch (err) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    throw new Error(`Restore failed: ${err.message}`);
  }
  const innerName = fs.readdirSync(dir)[0];
  const innerDir = path.join(dir, innerName);
  if (innerName && innerDir !== dir && fs.statSync(innerDir).isDirectory()) {
    for (const entry of fs.readdirSync(innerDir)) {
      fs.renameSync(path.join(innerDir, entry), path.join(dir, entry));
    }
    fs.rmSync(innerDir, { recursive: true, force: true });
  }
  const ws = { id, name: name || `Restored ${id}`, description: '', createdAt: now, updatedAt: now };
  s.workspaces.push(ws);
  writeIndex();
  return ws;
}

export function workspaceStats(id) {
  const dir = workspaceDir(id);
  const jobsFile = isDefaultWorkspace(id) ? path.join(ROOT, 'output', 'jobs', 'jobs.json') : path.join(dir, 'output', 'jobs', 'jobs.json');
  const workflowsFile = isDefaultWorkspace(id) ? path.join(ROOT, 'output', 'jobs', 'workflows.json') : path.join(dir, 'output', 'jobs', 'workflows.json');
  const watchersFile = isDefaultWorkspace(id) ? path.join(ROOT, 'output', 'jobs', 'watchers.json') : path.join(dir, 'output', 'jobs', 'watchers.json');
  let jobs = 0, workflows = 0, watchers = 0;
  try { if (fs.existsSync(jobsFile)) jobs = JSON.parse(fs.readFileSync(jobsFile, 'utf8')).jobs?.length || 0; } catch { /* ignore */ }
  try { if (fs.existsSync(workflowsFile)) workflows = JSON.parse(fs.readFileSync(workflowsFile, 'utf8')).workflows?.length || 0; } catch { /* ignore */ }
  try { if (fs.existsSync(watchersFile)) watchers = JSON.parse(fs.readFileSync(watchersFile, 'utf8')).watchers?.length || 0; } catch { /* ignore */ }
  return { jobs, workflows, watchers };
}
