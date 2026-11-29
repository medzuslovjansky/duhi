import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { PrefsStore } from '@interslavic/discord-lib-prefs';
import { migrateStateDb } from './migrate.ts';

test('channels of the old /enable move once; gone ones and left servers are dropped', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'translit-')), 'state.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE channels (server TEXT, channel_id TEXT, enabled INTEGER, updated_at INTEGER);
    INSERT INTO channels VALUES ('g', 'text', 1, 0), ('g', 'thread', 1, 0), ('g', 'off', 0, 0), ('g', 'gone', 1, 0), ('left', 'x', 1, 0);`);
  old.close();

  const store = new PrefsStore(':memory:');
  store.setChannel('g', 'text', 'common', { script: 'cyrl' }); // set since: kept
  const unknown = Object.assign(new Error('Unknown Channel'), { code: 10003 });
  const discord = {
    guilds: { cache: { has: (id: string) => id === 'g' } },
    channels: { fetch: async (id: string) => (id === 'gone' ? Promise.reject(unknown) : { id }) },
  };
  const moved = await migrateStateDb(path, store, discord);

  assert.equal(moved, 2);
  assert.deepEqual(store.channel('g', 'text'), { common: { script: 'cyrl' }, translit: { transliterate: true } });
  // a thread keeps its own setting: /enable there covered the thread, not its whole parent
  assert.deepEqual(store.channel('g', 'thread'), { common: { script: 'latn' }, translit: { transliterate: true } });
  assert.deepEqual(store.channel('g', 'gone'), {});
  assert.deepEqual(store.channels('left'), []);
  assert.ok(!existsSync(path) && existsSync(`${path}.migrated`));
  assert.equal(await migrateStateDb(path, store, discord), undefined);

  // when it cannot tell where a channel is, the old file stays for the next start
  const again = join(mkdtempSync(join(tmpdir(), 'translit-')), 'state.db');
  const db = new DatabaseSync(again);
  db.exec(`CREATE TABLE channels (server TEXT, channel_id TEXT, enabled INTEGER); INSERT INTO channels VALUES ('g', 'c', 1);`);
  db.close();
  const down = { ...discord, channels: { fetch: async () => Promise.reject(new Error('network')) } };
  await assert.rejects(migrateStateDb(again, store, down));
  assert.ok(existsSync(again));
});
