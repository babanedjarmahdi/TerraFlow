import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createDb } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

const MIGRATIONS_TABLE = 'schema_migrations';
// Every migration file may carry an optional reversible section after this marker.
const DOWN_MARKER = '-- ==== DOWN ====';

export function splitSql(raw) {
  const idx = raw.indexOf(DOWN_MARKER);
  if (idx === -1) return [raw.trim(), ''];
  return [raw.slice(0, idx).trim(), raw.slice(idx + DOWN_MARKER.length).trim()];
}

// Reads packages/database/migrations/NNN_name.sql files, sorted by version.
// Each entry: { version, name, file, up, down }.
export function listMigrationFiles(dir = MIGRATIONS_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => /^\d+_[^.]+\.sql$/.test(f))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f) => {
      const m = f.match(/^(\d+)_(.+)\.sql$/);
      const raw = fs.readFileSync(path.join(dir, f), 'utf8');
      const [up, down] = splitSql(raw);
      return { version: Number(m[1]), name: m[2], file: f, up, down };
    });
}

export async function ensureMigrationsTable(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
    version    INT         PRIMARY KEY,
    name       TEXT        NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
}

export async function appliedVersions(client) {
  const { rows } = await client.query(
    `SELECT version, name, applied_at FROM ${MIGRATIONS_TABLE} ORDER BY version`
  );
  return rows;
}

async function withTx(client, fn) {
  try {
    await client.query('BEGIN');
    const result = await fn();
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

// Applies all pending migrations in version order, each inside a transaction.
// Returns { applied, pending } where applied lists the names just applied.
export async function migrateUp({ dir = MIGRATIONS_DIR, env = process.env, client: injected, to = Infinity } = {}) {
  const client = injected || createDb(env);
  const needsEnd = !injected;
  try {
    if (needsEnd) await client.connect();
    await ensureMigrationsTable(client);
    const applied = new Set((await appliedVersions(client)).map((r) => r.version));
    const pending = listMigrationFiles(dir).filter((m) => !applied.has(m.version) && m.version <= to);
    const appliedList = [];
    for (const m of pending) {
      await withTx(client, async () => {
        await client.query(m.up);
        await client.query(`INSERT INTO ${MIGRATIONS_TABLE} (version, name) VALUES ($1, $2)`, [m.version, m.name]);
      });
      appliedList.push(`${m.version}_${m.name}`);
    }
    const remaining = listMigrationFiles(dir).filter((m) => !applied.has(m.version) && !pending.some((p) => p.version === m.version));
    return { applied: appliedList, pending: remaining.length };
  } finally {
    if (needsEnd) await client.end().catch(() => {});
  }
}

// Reverts the most recent `step` migrations (uses each file's DOWN section;
// files without one are untracked only). Returns { reverted }.
export async function migrateDown({ step = 1, dir = MIGRATIONS_DIR, env = process.env, client: injected } = {}) {
  const client = injected || createDb(env);
  const needsEnd = !injected;
  try {
    if (needsEnd) await client.connect();
    await ensureMigrationsTable(client);
    const applied = await appliedVersions(client);
    const files = listMigrationFiles(dir);
    const targets = [...applied].reverse().slice(0, step);
    const reverted = [];
    for (const t of targets) {
      const m = files.find((f) => f.version === t.version);
      if (m && m.down) {
        await withTx(client, async () => {
          await client.query(m.down);
          await client.query(`DELETE FROM ${MIGRATIONS_TABLE} WHERE version = $1`, [t.version]);
        });
      } else {
        await client.query(`DELETE FROM ${MIGRATIONS_TABLE} WHERE version = $1`, [t.version]);
      }
      reverted.push(`${t.version}_${(m && m.name) || t.name}`);
    }
    return { reverted };
  } finally {
    if (needsEnd) await client.end().catch(() => {});
  }
}

// Status report: every known migration with applied flag + applied_at.
export async function migrateStatus({ dir = MIGRATIONS_DIR, env = process.env, client: injected } = {}) {
  const client = injected || createDb(env);
  const needsEnd = !injected;
  try {
    if (needsEnd) await client.connect();
    await ensureMigrationsTable(client);
    const applied = await appliedVersions(client);
    const rows = listMigrationFiles(dir).map((m) => {
      const a = applied.find((r) => r.version === m.version);
      return { version: m.version, name: m.name, file: m.file, applied: !!a, appliedAt: a ? a.applied_at : null };
    });
    return { migrations: rows, appliedCount: rows.filter((r) => r.applied).length, pendingCount: rows.filter((r) => !r.applied).length };
  } finally {
    if (needsEnd) await client.end().catch(() => {});
  }
}

// Scaffolds the next numbered migration file. Returns its path + version.
export function createMigrationFile(name, { dir = MIGRATIONS_DIR } = {}) {
  const next = listMigrationFiles(dir).reduce((mx, m) => Math.max(mx, m.version), 0) + 1;
  const safe = String(name || 'migration').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const file = `${String(next).padStart(3, '0')}_${safe}.sql`;
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, file);
  fs.writeFileSync(p, `-- ${safe}\n\n-- Up:\n\n\n-- ==== DOWN ====\n\n`, 'utf8');
  return { file, version: next, path: p };
}