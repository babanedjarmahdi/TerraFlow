import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { migrateUp, migrateDown, migrateStatus, createMigrationFile, listMigrationFiles } from './migrate.js';
import { backupDatabase, restoreDatabase, DEFAULT_BACKUP_DIR } from './backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config();

function argValue(name) {
  const idx = process.argv.indexOf(name);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const cmd = process.argv[2];
  const env = process.env;

  switch (cmd) {
    case 'migrate':
    case 'migrate:up': {
      const to = argValue('--to');
      const r = await migrateUp({ env, to: to ? Number(to) : Infinity });
      if (r.applied.length) console.log(`Applied ${r.applied.length} migration(s):\n  ${r.applied.join('\n  ')}`);
      else console.log('Database already up to date.');
      console.log(`${r.pending} pending migration(s) remaining.`);
      break;
    }
    case 'migrate:down': {
      const step = Number(argValue('--step') || '1');
      const r = await migrateDown({ env, step });
      if (r.reverted.length) console.log(`Reverted:\n  ${r.reverted.join('\n  ')}`);
      else console.log('No applied migrations to revert.');
      break;
    }
    case 'migrate:status': {
      const s = await migrateStatus({ env });
      console.log(`Migrations (${s.appliedCount} applied, ${s.pendingCount} pending):`);
      for (const m of s.migrations) {
        console.log(`  ${m.applied ? '✔' : '·'} ${m.file}${m.appliedAt ? `  (${m.appliedAt})` : ''}`);
      }
      break;
    }
    case 'migrate:create': {
      const name = process.argv[3];
      if (!name) throw new Error('Usage: migrate:create <name>');
      const r = createMigrationFile(name);
      console.log(`Created ${r.file}`);
      break;
    }
    case 'backup': {
      const outDir = argValue('--out') || DEFAULT_BACKUP_DIR;
      const r = await backupDatabase({ env, outDir });
      console.log(`Database backup written: ${r.file}`);
      console.log(`  ${r.tables} tables, ${r.totalRows} rows, ${(r.sizeBytes / 1024).toFixed(1)} KB`);
      break;
    }
    case 'restore': {
      const file = process.argv[3];
      if (!file) throw new Error('Usage: restore <backup-file.json>');
      if (!fs.existsSync(file)) throw new Error(`Backup file not found: ${file}`);
      const r = await restoreDatabase(path.resolve(file), { env });
      console.log(`Restored ${r.restored.length} table(s): ${r.restored.join(', ')} (${r.totalRows} rows)`);
      break;
    }
    case 'list': {
      const files = listMigrationFiles();
      console.log(files.map((f) => `${f.version} ${f.name}`).join('\n'));
      break;
    }
    default:
      console.log(`TerraFlow DB CLI

Usage: node packages/database/src/cli.js <command>

Commands:
  migrate [--to N]        Apply pending migrations (up).
  migrate:down [--step N] Revert the N most recent migrations (default 1).
  migrate:status          Show applied vs pending migrations.
  migrate:create <name>   Scaffold the next numbered migration file.
  backup [--out DIR]      Dump all public tables to a JSON archive.
  restore <file.json>     Truncate + re-insert tables from a backup archive.
  list                    List migration files.
`);
  }
}

main().catch((e) => {
  console.error(String((e && e.stack) || e));
  process.exit(1);
});