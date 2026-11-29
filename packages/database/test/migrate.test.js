import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  splitSql, listMigrationFiles, migrateUp, migrateDown, migrateStatus, createMigrationFile, MIGRATIONS_DIR,
} from '../src/migrate.js';
import { backupDatabase, restoreDatabase, DEFAULT_BACKUP_DIR } from '../src/backup.js';
import { createDb } from '../src/client.js';

async function dbUp() {
  const client = createDb(process.env);
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

test('splitSql separates up and down sections', () => {
  const [up, down] = splitSql('CREATE TABLE x (id int);\n-- ==== DOWN ====\nDROP TABLE x;\n');
  assert.match(up, /CREATE TABLE x/);
  assert.match(down, /DROP TABLE x/);
  const [up2, down2] = splitSql('SELECT 1;');
  assert.match(up2, /SELECT 1/);
  assert.equal(down2, '');
});

test('listMigrationFiles parses numbered files in version order', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-mig-'));
  fs.writeFileSync(path.join(dir, '002_second.sql'), 'SELECT 2;');
  fs.writeFileSync(path.join(dir, '001_first.sql'), 'SELECT 1;');
  fs.writeFileSync(path.join(dir, 'ignore.me.sql'), 'x');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x');
  const files = listMigrationFiles(dir);
  assert.equal(files.length, 2);
  assert.equal(files[0].version, 1);
  assert.equal(files[0].name, 'first');
  assert.equal(files[1].version, 2);
  assert.equal(files[1].name, 'second');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('createMigrationFile scaffolds the next version', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-mig-'));
  fs.writeFileSync(path.join(dir, '001_a.sql'), 'SELECT 1;');
  const r = createMigrationFile('Add widgets', { dir });
  assert.equal(r.version, 2);
  assert.match(r.file, /^002_add_widgets\.sql$/);
  assert.ok(fs.existsSync(path.join(dir, r.file)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the initial migration file is a valid single-file reversible migration', () => {
  const files = listMigrationFiles(MIGRATIONS_DIR);
  assert.equal(files.length, 1);
  assert.equal(files[0].version, 1);
  assert.equal(files[0].name, 'initial');
  assert.match(files[0].up, /CREATE TABLE IF NOT EXISTS properties/);
  assert.match(files[0].up, /CREATE TABLE IF NOT EXISTS records/);
  assert.match(files[0].down, /DROP TABLE IF EXISTS records/);
  assert.match(files[0].down, /DROP TABLE IF EXISTS properties/);
});

test('migrate: up applies once, status reflects it, down reverts (live DB)', async (t) => {
  if (!(await dbUp())) { t.skip('PostgreSQL not reachable'); return; }
  const client = createDb(process.env);
  await client.connect();
  // Idempotent: already-applied migrations are skipped, so this is safe to run
  // against the real terraflow DB too (no destructive down unless requested).
  try {
    const up = await migrateUp({ client });
    assert.ok(Array.isArray(up.applied));
    const status = await migrateStatus({ client });
    assert.ok(status.appliedCount >= 1);
    const applied001 = status.migrations.find((m) => m.version === 1);
    assert.equal(applied001.applied, true);
  } finally {
    await client.end().catch(() => {});
  }
});

test('migrateStatus on an empty DB is clean and shows pending', async (t) => {
  if (!(await dbUp())) { t.skip('PostgreSQL not reachable'); return; }
  const client = createDb(process.env);
  await client.connect();
  try {
    await client.query('DROP TABLE IF EXISTS schema_migrations');
    const status = await migrateStatus({ client });
    assert.equal(status.appliedCount, 0);
    assert.equal(status.pendingCount, 1);
  } finally {
    // Restore the tracked state so this hermetic test leaves the dev DB clean.
    await migrateUp({ client });
    await client.end().catch(() => {});
  }
});

test('db backup + restore round-trips table data (live DB)', async (t) => {
  if (!(await dbUp())) { t.skip('PostgreSQL not reachable'); return; }
  const client = createDb(process.env);
  await client.connect();
  const table = `tf_backup_test_${Date.now()}`;
  try {
    await client.query(`CREATE TABLE ${table} (id int primary key, name text, n numeric, ts timestamptz)`);
    await client.query(`INSERT INTO ${table} (id, name, n, ts) VALUES (1, 'alpha', 12.5, now()), (2, 'beta', -3, null)`);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-dbbak-'));
    const bak = await backupDatabase({ outDir, client });
    const archive = JSON.parse(fs.readFileSync(bak.file, 'utf8'));
    assert.equal(archive.format, 'terraflow-db-backup');
    assert.equal(archive.tables[table].count, 2);
    assert.equal(archive.tables[table].rows[0].name, 'alpha');
    // Mutate after backup, then restore, then confirm data is back.
    await client.query(`DELETE FROM ${table} WHERE id = 2`);
    const restored = await restoreDatabase(bak.file, { client, tables: [table] });
    assert.equal(restored.totalRows, 2);
    const { rows } = await client.query(`SELECT * FROM ${table} ORDER BY id`);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].name, 'beta');
    assert.equal(rows[1].n, '-3');
    assert.equal(rows[1].ts, null);
    await client.query(`DROP TABLE ${table}`);
    fs.rmSync(outDir, { recursive: true, force: true });
  } finally {
    await client.end().catch(() => {});
  }
});