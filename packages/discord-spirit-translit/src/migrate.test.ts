import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { PrefsStore } from '@interslavic/discord-lib-prefs';
import { migrateStateDb } from './migrate.ts';

test('channels of the old /enable move once: threads to their parent, gone ones dropped', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'translit-')), 'state.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE channels (server TEXT, channel_id TEXT, enabled INTEGER, updated_at INTEGER);
    INSERT INTO channels VALUES ('g', 'text', 1, 0), ('g', 'thread', 1, 0), ('g', 'off', 0, 0), ('g', 'gone', 1, 0), ('left', 'x', 1, 0);`);
  old.close();

  const store = new PrefsStore(':memory:');
  store.setChannel('g', 'text', 'common', { script: 'cyrl' }); // set since: kept
  const where = { text: 'text', thread: 'parent' } as Record<string, string>;
  const moved = await migrateStateDb(path, store, async (guild, channel) => (guild === 'g' ? where[channel] : undefined));

  assert.equal(moved, 2);
  assert.deepEqual(store.channel('g', 'text'), { common: { script: 'cyrl' }, translit: { transliterate: true } });
  assert.deepEqual(store.channel('g', 'parent'), { common: { script: 'latn' }, translit: { transliterate: true } });
  assert.deepEqual(store.channels('left'), []);
  assert.ok(!existsSync(path) && existsSync(`${path}.migrated`));
  assert.equal(await migrateStateDb(path, store, async () => 'x'), undefined);

  // when it cannot tell where a channel is, the old file stays for the next start
  const again = join(mkdtempSync(join(tmpdir(), 'translit-')), 'state.db');
  const db = new DatabaseSync(again);
  db.exec(`CREATE TABLE channels (server TEXT, channel_id TEXT, enabled INTEGER); INSERT INTO channels VALUES ('g', 'c', 1);`);
  db.close();
  await assert.rejects(migrateStateDb(again, store, async () => Promise.reject(new Error('network'))));
  assert.ok(existsSync(again));
});
