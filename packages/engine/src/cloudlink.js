import fs from 'fs';
import path from 'path';
import { ROOT } from './config.js';

// The cloud link tells the desktop watcher which cloud runtime it belongs to.
// The browser (through the local API) writes it; the desktop daemon reads it
// for heartbeat/licensing. Nothing user-facing here - data only, no HTTP.
export const CLOUD_LINK_FILE = path.join(ROOT, 'output', 'cloud.json');

export function cloudLinkPath(root = ROOT) {
  return path.join(root, 'output', 'cloud.json');
}

export function readCloudLink(root = ROOT) {
  const f = cloudLinkPath(root);
  if (!fs.existsSync(f)) return null;
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

export function writeCloudLink(link, root = ROOT) {
  const f = cloudLinkPath(root);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const next = { ...link, updatedAt: new Date().toISOString() };
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(`${f}.tmp`, f);
  return next;
}

export function clearCloudLink(root = ROOT) {
  const f = cloudLinkPath(root);
  if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  return null;
}