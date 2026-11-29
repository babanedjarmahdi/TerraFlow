import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createDb } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// monorepo root: packages/database/src -> up 3
export const REPO_ROOT = path.resolve(__dirname, '../../..');
export const DEFAULT_BACKUP_DIR = path.join(REPO_ROOT, 'output', 'backup', 'db');

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

async function listUserTables(client) {
  const { rows } = await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  return rows.map((r) => r.tablename);
}

// Reads every public table into a portable JSON archive: one file per table's
// data plus a metadata header. No pg_dump binary needed — the DB is the source.
export async function backupDatabase({ outDir = DEFAULT_BACKUP_DIR, env = process.env, client: injected } = {}) {
  const client = injected || createDb(env);
  const needsEnd = !injected;
  try {
    if (needsEnd) await client.connect();
    const tables = await listUserTables(client);
    const archive = {
      format: 'terraflow-db-backup',
      exportedAt: new Date().toISOString(),
      database: `${env.PGDATABASE || 'terraflow'}`,
      tables: {},
    };
    let totalRows = 0;
    for (const table of tables) {
      const { rows } = await client.query(`SELECT * FROM ${quoteIdent(table)}`);
      const columns = rows.length ? Object.keys(rows[0]) : [];
      archive.tables[table] = { columns, count: rows.length, rows };
      totalRows += rows.length;
    }
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, `db-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(archive, null, 2), 'utf8');
    fs.renameSync(`${file}.tmp`, file);
    return {
      file,
      tables: Object.keys(archive.tables).length,
      totalRows,
      sizeBytes: fs.statSync(file).size,
    };
  } finally {
    if (needsEnd) await client.end().catch(() => {});
  }
}

// Truncates the archived public tables and re-inserts the saved rows in one
// transaction. `tables` (optional) limits which tables are restored.
export async function restoreDatabase(file, { env = process.env, client: injected, tables = null } = {}) {
  const archive = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (archive.format !== 'terraflow-db-backup') {
    throw new Error('Not a TerraFlow DB backup file');
  }
  const client = injected || createDb(env);
  const needsEnd = !injected;
  try {
    if (needsEnd) await client.connect();
    const names = Object.keys(archive.tables).filter((t) => !tables || tables.includes(t));
    await withTx(client, async () => {
      for (const table of names) {
        const data = archive.tables[table];
        await client.query(`TRUNCATE ${quoteIdent(table)}`);
        if (!data.rows.length) continue;
        const cols = data.columns.map(quoteIdent).join(', ');
        const placeholders = data.columns.map((_, i) => `$${i + 1}`).join(', ');
        const stmt = `INSERT INTO ${quoteIdent(table)} (${cols}) VALUES (${placeholders})`;
        for (const row of data.rows) {
          await client.query(stmt, data.columns.map((c) => row[c] ?? null));
        }
      }
    });
    return { restored: names, totalRows: names.reduce((n, t) => n + (archive.tables[t]?.rows?.length || 0), 0) };
  } finally {
    if (needsEnd) await client.end().catch(() => {});
  }
}

async function withTx(client, fn) {
  try {
    await client.query('BEGIN');
    const r = await fn();
    await client.query('COMMIT');
    return r;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
}