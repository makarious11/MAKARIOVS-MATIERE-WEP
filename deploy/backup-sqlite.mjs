// ============================================================
// L'VENUS — Online Zero-Downtime SQLite WAL Backup Script (Node 22+)
// Uses SQLite `VACUUM INTO` so backups stay 100% consistent while
// the site is actively taking orders. Prunes backups older than 14 days.
// Cron example (every day at 03:30 AM):
//   30 3 * * * cd /var/www/lvenus && node deploy/backup-sqlite.mjs
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve('frontend/data/lvenus.sqlite');
const backupDir = path.resolve('frontend/data/backups');
const RETENTION_DAYS = 14;

if (!fs.existsSync(dbPath)) {
  console.log('[Backup] No SQLite database found yet at:', dbPath);
  process.exit(0);
}

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destPath = path.join(backupDir, `lvenus-${stamp}.sqlite`);

const db = new DatabaseSync(dbPath);
const escapedDest = destPath.replace(/'/g, "''");
db.exec(`VACUUM INTO '${escapedDest}';`);
db.close();

console.log(`[Backup] Created atomic backup: ${destPath}`);

// Prune backups older than RETENTION_DAYS
const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
for (const name of fs.readdirSync(backupDir)) {
  if (!name.endsWith('.sqlite')) continue;
  const full = path.join(backupDir, name);
  const stat = fs.statSync(full);
  if (stat.mtimeMs < cutoff) {
    fs.unlinkSync(full);
    console.log(`[Backup] Pruned old backup: ${name}`);
  }
}
