import { existsSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { stillThere, type Discord, type PrefsStore } from '@interslavic/discord-lib-prefs';

/**
 * Channels enabled with the old /enable (state.db of Duh Latinice) become channels with automatic
 * transliteration into Latin. Settings made since are kept. The old file is renamed afterwards,
 * so this runs once; on an error it stays, and the next start tries again.
 * Returns how many channels moved, or undefined when there was nothing to move.
 */
export async function migrateStateDb(path: string, store: PrefsStore, discord: Discord): Promise<number | undefined> {
  if (!existsSync(path)) return undefined;
  const db = new DatabaseSync(path, { readOnly: true });
  const rows = db.prepare('SELECT server, channel_id FROM channels WHERE enabled = 1').all() as { server: string; channel_id: string }[];
  db.close();

  let moved = 0;
  for (const row of rows) {
    // a thread keeps its own setting, as with /enable: it covered that thread, not its whole parent
    if (!(await stillThere(discord, row.server, row.channel_id))) continue;
    store.addChannel(row.server, row.channel_id, { common: { script: 'latn' }, translit: { transliterate: true } });
    moved++;
  }
  renameSync(path, `${path}.migrated`);
  return moved;
}
