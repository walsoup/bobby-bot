import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const REAL = '111111111111111111';

/** Load a fresh copy of the db module against its own folder. */
let copies = 0;
async function withDataDir(prepare, run) {
  const previous = process.env.BOBBY_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bobby-db-'));
  process.env.BOBBY_DATA_DIR = dir;
  const db = await import(`../src/util/db.js?copy=${copies++}`);
  try {
    await prepare(dir, db);
    await run(dir, db);
  } finally {
    db.closeDatabase();
    process.env.BOBBY_DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('imports settings.json once, skips test guilds and leaves the file alone', async () => {
  const json = JSON.stringify({ [REAL]: { persona: 'pirate' }, fake_guild: { persona: 'vro' } });
  await withDataDir((dir) => fs.writeFileSync(path.join(dir, 'settings.json'), json), (dir, db) => {
    assert.deepEqual(db.loadAllGuilds(), { [REAL]: { persona: 'pirate' } });
    db.saveGuild(REAL, { persona: 'serious' });
    db.closeDatabase();
    assert.equal(db.loadAllGuilds()[REAL].persona, 'serious', 'a second start must not re-import');
    assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), json);
  });
});

test('invalid settings.json is imported after it is fixed', async () => {
  await withDataDir((dir) => fs.writeFileSync(path.join(dir, 'settings.json'), '{oops'), (dir, db) => {
    assert.deepEqual(db.loadAllGuilds(), {});
    db.closeDatabase();
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ [REAL]: { a: 1 } }));
    assert.deepEqual(db.loadAllGuilds(), { [REAL]: { a: 1 } });
  });
});

test('a corrupt database is kept aside and restored from the backup', async () => {
  await withDataDir((dir, db) => {
    db.loadAllGuilds();
    db.saveGuild(REAL, { a: 1 });
    db.closeDatabase();
    db.loadAllGuilds(); // writes the startup backup
    db.closeDatabase();
    for (const suffix of ['-wal', '-shm']) fs.rmSync(path.join(dir, `bobby.db${suffix}`), { force: true });
    fs.writeFileSync(path.join(dir, 'bobby.db'), 'this is not a database'.repeat(100));
  }, (dir, db) => {
    assert.deepEqual(db.loadAllGuilds(), { [REAL]: { a: 1 } });
    assert.ok(fs.readdirSync(dir).some((name) => name.includes('.corrupt-')));
  });
});

test('one unreadable row does not take the others down', async () => {
  await withDataDir((dir, db) => {
    db.loadAllGuilds();
    db.saveGuild(REAL, { a: 1 });
    db.closeDatabase();
    const raw = new DatabaseSync(path.join(dir, 'bobby.db'));
    raw.prepare('INSERT INTO guilds VALUES (?, ?)').run('222222222222222222', '{broken');
    raw.close();
  }, (dir, db) => {
    assert.deepEqual(db.loadAllGuilds(), { [REAL]: { a: 1 } });
    db.closeDatabase();
    const raw = new DatabaseSync(path.join(dir, 'bobby.db'));
    assert.equal(raw.prepare('SELECT data FROM unreadable_guilds').get().data, '{broken');
    raw.close();
  });
});
