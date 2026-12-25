import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { log } from './log.js';

const DEFAULT_DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

let db = null;
let upsertGuild = null;

export function getDataDir() {
  return process.env.BOBBY_DATA_DIR ? path.resolve(process.env.BOBBY_DATA_DIR) : DEFAULT_DATA_DIR;
}

const dbPath = () => path.join(getDataDir(), 'bobby.db');
const backupPath = () => path.join(getDataDir(), 'bobby.backup.db');

function open(file) {
  const handle = new DatabaseSync(file);
  try {
    handle.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA cache_size = -1024;
      CREATE TABLE IF NOT EXISTS guilds (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS unreadable_guilds (id TEXT, data TEXT, found_at INTEGER);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    `);
    const check = handle.prepare('PRAGMA quick_check(1)').get();
    if (Object.values(check)[0] !== 'ok') {
      throw Object.assign(new Error('integrity check failed'), { errcode: SQLITE_CORRUPT });
    }
    return handle;
  } catch (err) {
    handle.close();
    throw err;
  }
}

/** Move a damaged database aside (never delete it) and fall back to the last backup. */
function recover(err) {
  const file = dbPath();
  const aside = `${file}.corrupt-${Date.now()}`;
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, aside + suffix);
  }
  log.error('storage', `Database is damaged (${err.message}). Kept it as ${path.basename(aside)}.`);
  if (fs.existsSync(backupPath())) {
    fs.copyFileSync(backupPath(), file);
    try {
      const restored = open(file);
      log.warn('storage', 'Restored settings from bobby.backup.db.');
      return restored;
    } catch (backupErr) {
      log.error('storage', `Backup is unusable too: ${backupErr.message}`);
      fs.rmSync(file, { force: true });
    }
  }
  return open(file);
}

/** One-time import of the old settings.json. The file itself is left untouched. */
function migrateLegacyJson() {
  const file = path.join(getDataDir(), 'settings.json');
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'json_migrated'").get()) return;
  if (!fs.existsSync(file)) return;
  let legacy;
  try {
    legacy = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    log.error('storage', `settings.json is not valid JSON, so nothing was imported. Fix it and restart to import it. (${err.message})`);
    return;
  }
  // Real guild IDs are snowflakes; anything else is leftover test data.
  const guilds = Object.entries(legacy || {}).filter(([id, cfg]) => /^\d{17,20}$/.test(id) && cfg && typeof cfg === 'object');
  const insert = db.prepare('INSERT OR IGNORE INTO guilds (id, data) VALUES (?, ?)');
  db.exec('BEGIN');
  try {
    for (const [id, cfg] of guilds) insert.run(id, JSON.stringify(cfg));
    db.prepare("INSERT INTO meta (key, value) VALUES ('json_migrated', ?)").run(new Date().toISOString());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  log.info('storage', `Imported ${guilds.length} server(s) from settings.json.`);
}

function writeBackup() {
  const tmp = `${backupPath()}.tmp`;
  try {
    fs.rmSync(tmp, { force: true });
    db.prepare('VACUUM INTO ?').run(tmp);
    fs.renameSync(tmp, backupPath());
  } catch (err) {
    log.warn('storage', `Could not write the startup backup: ${err.message}`);
  }
}

/** Open the database (once) and return every stored guild config keyed by guild ID. */
export function loadAllGuilds() {
  fs.mkdirSync(getDataDir(), { recursive: true });
  try {
    db = open(dbPath());
  } catch (err) {
    if (err.errcode !== SQLITE_CORRUPT && err.errcode !== SQLITE_NOTADB) throw err;
    db = recover(err);
  }
  migrateLegacyJson();

  const guilds = {};
  for (const { id, data } of db.prepare('SELECT id, data FROM guilds').all()) {
    try {
      guilds[id] = JSON.parse(data);
    } catch (err) {
      db.prepare('INSERT INTO unreadable_guilds VALUES (?, ?, ?)').run(id, data, Date.now());
      db.prepare('DELETE FROM guilds WHERE id = ?').run(id);
      log.error('storage', `Settings for server ${id} were unreadable and moved to unreadable_guilds: ${err.message}`);
    }
  }
  writeBackup();
  upsertGuild = db.prepare(
    'INSERT INTO guilds (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'
  );
  return guilds;
}

export function saveGuild(guildId, config) {
  try {
    upsertGuild.run(String(guildId), JSON.stringify(config));
  } catch (err) {
    log.error('storage', `Failed to save settings for server ${guildId}: ${err.message}`);
  }
}

export function closeDatabase() {
  db?.close();
  db = null;
  upsertGuild = null;
}
