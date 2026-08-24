/** Tiny localStorage wrapper — user preferences and history only, never source data of record. */

const PREFIX = "mc.";

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* private mode etc. */ }
}

export function pushRecent(key, entry, cap = 8) {
  const list = load(key, []).filter((x) => x !== entry);
  list.unshift(entry);
  save(key, list.slice(0, cap));
}
