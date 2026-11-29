import { existsSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { PrefsStore } from '@interslavic/discord-lib-prefs';

/**
 * Where an old channel's settings go now: its parent, for a thread; undefined for a server the bot
 * has left or a channel that is gone. Throws when it cannot tell, so the move is tried again on next start.
 */
export type Place = (guildId: string, channelId: string) => Promise<string | undefined>;

/**
 * Channels enabled with the old /enable (state.db of Duh Latinice) become channels with automatic
 * transliteration into Latin. Settings made since are kept. The old file is renamed afterwards,
 * so this runs once; on an error it stays, and the next start tries again.
 * Returns how many channels moved, or undefined when there was nothing to move.
 */
export async function migrateStateDb(path: string, store: PrefsStore, place: Place): Promise<number | undefined> {
  if (!existsSync(path)) return undefined;
  const db = new DatabaseSync(path, { readOnly: true });
  const rows = db.prepare('SELECT server, channel_id FROM channels WHERE enabled = 1').all() as { server: string; channel_id: string }[];
  db.close();

  let moved = 0;
  for (const row of rows) {
    const channelId = await place(row.server, row.channel_id);
    if (!channelId) continue;
    store.addChannel(row.server, channelId, { common: { script: 'latn' }, translit: { transliterate: true } });
    moved++;
  }
  renameSync(path, `${path}.migrated`);
  return moved;
}
