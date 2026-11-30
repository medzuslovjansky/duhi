import { stillThere, type Discord } from './discord.ts';
import { DatabaseSync } from 'node:sqlite';

/** etym: etymological Latin (vodų, ględati, dělo). */
export const SCRIPTS = ['latn', 'cyrl', 'glag', 'etym'] as const;
export type Script = (typeof SCRIPTS)[number];
export const isScript = (value: unknown): value is Script => SCRIPTS.includes(value as Script);

/** Our bots; each keeps the fields only it uses in a section of its own. */
export type Bot = 'translit' | 'slovo';

/**
 * One row's settings, by section: `common` for every bot, then one per bot. Every field is optional:
 * absent means "not set here, ask the next level". When a bot leaves a server where another stays,
 * its section of that server's channels goes; `common` goes with the last bot.
 */
export interface Prefs {
  common?: {
    /** Channel: its main script. User: the script they want to read. */
    script?: Script;
  };
  translit?: {
    /** Channel: repeat messages in the channel's script. User: false = not mine. */
    transliterate?: boolean;
  };
  slovo?: {
    /** User: the reader's language, picked in either bot's panel (a Lang of discord-spirit-slovo; that bot checks it). */
    lang?: string;
  };
}
type Section = keyof Prefs;

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const compact = <T extends object>(o: T): T | undefined => {
  const kept = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  return Object.keys(kept).length ? kept : undefined;
};

const SECTIONS: Section[] = ['common', 'translit', 'slovo'];

/** The known fields of one section's stored JSON; anything else (old or broken) is dropped. */
export function parseSection<S extends Section>(section: S, json: string | undefined): Prefs[S] {
  let data: Record<string, unknown>;
  try {
    data = obj(JSON.parse(json ?? '{}'));
  } catch {
    return undefined;
  }
  const parsed: Prefs = {
    common: compact({ script: isScript(data.script) ? data.script : undefined }),
    translit: compact({ transliterate: typeof data.transliterate === 'boolean' ? data.transliterate : undefined }),
    slovo: compact({ lang: typeof data.lang === 'string' && data.lang.length <= 8 ? data.lang : undefined }),
  };
  return parsed[section];
}

type Scope = 'channel' | 'user';

/**
 * Settings in one SQLite file that both bots open (compose.yml mounts it into both). A row is one
 * section of one channel's or user's settings, so each bot writes only its own rows and takes them
 * with it. A channel's id is "guild:channel", so a server's channels can be listed and forgotten together.
 */
export class PrefsStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    // two processes, rare writes; the timeout first, so the other bot starting at the same time waits
    this.#db.exec(`
      PRAGMA busy_timeout = 2000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS prefs (
        scope TEXT NOT NULL,
        id TEXT NOT NULL,
        section TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
        PRIMARY KEY (scope, id, section)
      );
      -- which of our bots are in which server: a server's settings go when the last one leaves
      CREATE TABLE IF NOT EXISTS presence (
        guild TEXT NOT NULL,
        bot TEXT NOT NULL,
        PRIMARY KEY (guild, bot)
      );
    `);
  }

  #get(scope: Scope, id: string): Prefs {
    const rows = this.#db.prepare('SELECT section, data FROM prefs WHERE scope = ? AND id = ?').all(scope, id) as { section: string; data: string }[];
    const prefs: Record<string, unknown> = {};
    for (const { section, data } of rows) {
      if (SECTIONS.includes(section as Section)) prefs[section] = parseSection(section as Section, data);
    }
    return compact(prefs as Prefs) ?? {};
  }

  /** Merges `change` into one section; a field set to undefined is removed, an empty section is deleted. */
  #set<S extends Section>(scope: Scope, id: string, section: S, change: Prefs[S]): void {
    // read and write in one transaction: both bots' panels write the common section
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const merged = compact({ ...this.#get(scope, id)[section], ...change });
      if (merged) {
        this.#db
          .prepare(
            `INSERT INTO prefs (scope, id, section, data) VALUES (?, ?, ?, ?)
             ON CONFLICT (scope, id, section) DO UPDATE SET data = excluded.data, updated_at = unixepoch()`,
          )
          .run(scope, id, section, JSON.stringify(merged));
      } else {
        this.#db.prepare('DELETE FROM prefs WHERE scope = ? AND id = ? AND section = ?').run(scope, id, section);
      }
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  user(userId: string): Prefs {
    return this.#get('user', userId);
  }

  setUser<S extends Section>(userId: string, section: S, change: Prefs[S]): void {
    this.#set('user', userId, section, change);
  }

  forgetUser(userId: string): void {
    this.#db.prepare("DELETE FROM prefs WHERE scope = 'user' AND id = ?").run(userId);
  }

  channel(guildId: string, channelId: string): Prefs {
    return this.#get('channel', `${guildId}:${channelId}`);
  }

  /** A thread has no settings of its own: it follows its parent channel. */
  channelOrParent(guildId: string, channelId: string, parentId?: string | null): Prefs {
    const own = this.channel(guildId, channelId);
    return Object.keys(own).length || !parentId ? own : this.channel(guildId, parentId);
  }

  setChannel<S extends Section>(guildId: string, channelId: string, section: S, change: Prefs[S]): void {
    this.#set('channel', `${guildId}:${channelId}`, section, change);
  }

  /** Adds each section of the channel's settings unless that section is set already. */
  addChannel(guildId: string, channelId: string, prefs: Prefs): void {
    const insert = this.#db.prepare("INSERT OR IGNORE INTO prefs (scope, id, section, data) VALUES ('channel', ?, ?, ?)");
    for (const [section, data] of Object.entries(prefs)) insert.run(`${guildId}:${channelId}`, section, JSON.stringify(data));
  }

  /** The server's channels that have settings, oldest change first. */
  channels(guildId: string): { channelId: string; prefs: Prefs }[] {
    const rows = this.#db
      .prepare("SELECT id FROM prefs WHERE scope = 'channel' AND id LIKE ? GROUP BY id ORDER BY min(updated_at), id")
      .all(`${guildId}:%`) as { id: string }[];
    return rows.map(({ id }) => ({ channelId: id.slice(guildId.length + 1), prefs: this.#get('channel', id) }));
  }

  forgetChannel(guildId: string, channelId: string): void {
    this.#db.prepare("DELETE FROM prefs WHERE scope = 'channel' AND id = ?").run(`${guildId}:${channelId}`);
  }

  /** A server's channel settings, gone. */
  forgetGuild(guildId: string): void {
    this.#db.prepare("DELETE FROM prefs WHERE scope = 'channel' AND id LIKE ?").run(`${guildId}:%`);
  }

  /** On start: drops the settings of channels deleted while the bot was down, in the servers it is in. */
  async sweep(discord: Discord, guildIds: string[]): Promise<void> {
    for (const guildId of guildIds) {
      for (const { channelId } of this.channels(guildId)) {
        if (!(await stillThere(discord, guildId, channelId))) this.forgetChannel(guildId, channelId);
      }
    }
  }

  /** The bot is in the server (it joined, or was there on start). */
  joined(bot: Bot, guildId: string): void {
    this.#db.prepare('INSERT OR IGNORE INTO presence (guild, bot) VALUES (?, ?)').run(guildId, bot);
  }

  /** The bot left the server: its section of the server's channels goes; all of them, with the last bot. */
  left(bot: Bot, guildId: string): void {
    this.#db.prepare('DELETE FROM presence WHERE guild = ? AND bot = ?').run(guildId, bot);
    const anyone = this.#db.prepare('SELECT 1 FROM presence WHERE guild = ?').get(guildId);
    if (!anyone) return this.forgetGuild(guildId);
    this.#db.prepare("DELETE FROM prefs WHERE scope = 'channel' AND section = ? AND id LIKE ?").run(bot, `${guildId}:%`);
  }

  /** On start: the servers the bot is in now. Those it left while it was not running count as left. */
  present(bot: Bot, guildIds: string[]): void {
    const before = this.#db.prepare('SELECT guild FROM presence WHERE bot = ?').all(bot) as { guild: string }[];
    for (const id of guildIds) this.joined(bot, id);
    for (const { guild } of before) if (!guildIds.includes(guild)) this.left(bot, guild);
  }

  close(): void {
    this.#db.close();
  }
}

/** A text cut to Discord's limit, counted in UTF-16 (an emoji takes two), never inside a character. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = '';
  for (const ch of text) {
    if (out.length + ch.length > max - 1) break;
    out += ch;
  }
  return out + '…';
}
