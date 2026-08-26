import fs from 'fs';
import path from 'path';
import { SETTINGS_DIR } from './config.js';

const USER_FILE = path.join(SETTINGS_DIR, 'user.json');

const USER_DEFAULTS = {
  id: '',
  displayName: '',
  initials: '',
  theme: 'dark',
  mode: 'basic',
  createdAt: '',
  lastLoginAt: '',
  lastWorkspaceId: '',
};

export function loadUser() {
  if (!fs.existsSync(USER_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(USER_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export function getUser() {
  const saved = loadUser();
  if (!saved) return null;
  return { ...USER_DEFAULTS, ...saved };
}

export function saveUser(patch = {}) {
  fs.mkdirSync(SETTINGS_DIR, { recursive: true });
  const current = loadUser() || {};
  const now = new Date().toISOString();
  const next = { ...USER_DEFAULTS, ...current };
  for (const k of Object.keys(patch)) {
    if (patch[k] === undefined) continue;
    next[k] = patch[k];
  }
  if (!next.id) next.id = `user-${Date.now()}`;
  if (!next.createdAt) next.createdAt = now;
  next.lastLoginAt = now;
  // Auto-generate initials from displayName if not explicitly set
  if (patch.displayName && !patch.initials) {
    const parts = patch.displayName.trim().split(/\s+/);
    next.initials = parts.length >= 2
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : patch.displayName.slice(0, 2).toUpperCase();
  }
  next.updatedAt = now;
  fs.writeFileSync(`${USER_FILE}.tmp`, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(`${USER_FILE}.tmp`, USER_FILE);
  return next;
}

export function deleteUser() {
  if (fs.existsSync(USER_FILE)) {
    fs.unlinkSync(USER_FILE);
  }
  return { ok: true };
}
