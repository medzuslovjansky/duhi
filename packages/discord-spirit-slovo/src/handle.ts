import type { Script } from '@interslavic/discord-lib-prefs';
import { isLang, langOfLocale, type Lang } from './lang.ts';
import { resultsPayload, wordPayload, type Payload, type ResultsContext, type WordContext } from './render/embed.ts';
import { parseQuery, type Search } from './search.types.ts';

/**
 * Settings of the person and the channel (/duh-slova): the reader's language, instead of the one of
 * their Discord client; the script for their own eyes and the one for the channel, for a public answer.
 */
export interface Settings {
  reader?: string;
  script?: Script;
  channelScript?: Script;
}

/** What a Discord interaction asks of the bot, without discord.js. */
export type BotEvent =
  | ({ kind: 'command'; query: string; lang?: string; locale?: string } & Settings)
  | { kind: 'autocomplete'; prefix: string; lang?: string }
  | ({ kind: 'select'; customId: string; values: string[]; locale?: string } & Settings)
  /** `by`: the presser's name on the server, shown on what they share. */
  | ({ kind: 'button'; customId: string; locale?: string; by: string } & Settings);

/** What the bot answers; index.ts turns it into the discord.js call. */
export type Reaction =
  | { kind: 'reply'; ephemeral: boolean; payload: Payload }
  /**
   * The answer redrawn in the language picked under it: in place when only the picker sees it, else a
   * new answer only they see. index.ts keeps the language as their /duh-slova setting.
   */
  | { kind: 'redraw'; reader: Lang; payload: Payload }
  | { kind: 'choices'; choices: { name: string; value: string }[] }
  | { kind: 'ignore' };

const lang = (value?: string): Lang | undefined => (isLang(value) ? value : undefined);
const privately = (payload: Payload): Reaction => ({ kind: 'reply', ephemeral: true, payload });
const publicly = (payload: Payload): Reaction => ({ kind: 'reply', ephemeral: false, payload });

/**
 * Maps an event to a reaction. A lookup's state travels in the components' custom IDs; settings come in the event.
 * The interface is in the reader's language and script when only they see it; a public copy is in Interslavic,
 * in the channel's script, as everyone there reads it.
 */
export async function handle(event: BotEvent, search: Search): Promise<Reaction> {
  // a client in a language the bot does not have reads English
  const reader = 'locale' in event ? (lang(event.reader) ?? langOfLocale(event.locale) ?? 'en') : undefined;
  // an answer only the person sees is in their script; one for everyone, in the channel's
  const script = 'locale' in event ? (event.script ?? event.channelScript) : undefined;
  const channelScript = 'locale' in event ? event.channelScript : undefined;

  switch (event.kind) {
    case 'autocomplete': {
      // dictionary words for the words typed; a picked one keeps the kde: typed with it
      const { words: prefix, where } = parseQuery(event.prefix);
      const words = where === 'viki' ? [] : await search.suggest(prefix, lang(event.lang));
      return { kind: 'choices', choices: words.map((word) => ({ name: word, value: where ? `${word} kde:${where}` : word })) };
    }

    case 'command':
      return privately(await results(search, [event.lang ?? '', event.query], { reader, script }));

    case 'select': {
      const [prefix, action, ...rest] = event.customId.split(':');
      const picked = lang(event.values[0]);
      if (prefix === 'slovo' && (action === 'lang' || action === 'lang-word') && picked) {
        const payload = action === 'lang' ? await results(search, rest, { reader: picked, script }) : await word(search, rest, { reader: picked, script });
        return payload ? { kind: 'redraw', reader: picked, payload } : { kind: 'ignore' };
      }
      if (event.customId !== 'slovo:word') return { kind: 'ignore' };
      const payload = await word(search, event.values, { reader, script });
      // a stale menu: the word is gone from the dictionary, as with a stale button
      return payload ? privately(payload) : { kind: 'ignore' };
    }

    case 'button': {
      const [prefix, action, ...rest] = event.customId.split(':');
      if (prefix !== 'slovo') return { kind: 'ignore' };
      if (action === 'share') return publicly(await results(search, rest, { reader: 'isv', sharedBy: event.by, script: channelScript }));
      if (action === 'word') {
        const payload = await word(search, rest, { reader, script });
        return payload ? privately(payload) : { kind: 'ignore' };
      }
      if (action === 'share-word') {
        const payload = await word(search, rest, { reader: 'isv', script: channelScript, sharedBy: event.by });
        return payload ? publicly(payload) : { kind: 'ignore' };
      }
      return { kind: 'ignore' };
    }
  }
}

/** Results of a query, or of the rest of a share or language component's ID: the language filter, then the query. */
async function results(search: Search, [filter, ...query]: string[], ctx: Omit<ResultsContext, 'query' | 'lang'>): Promise<Payload> {
  const text = query.join(':');
  const start = performance.now();
  const found = await search.find(text, lang(filter));
  // only when nothing is found, and not on a public copy: how long the search took (the card then gives how much there was to search)
  const took = found.length || ctx.sharedBy !== undefined ? undefined : performance.now() - start;
  return resultsPayload(found, { query: text, lang: lang(filter), took, sources: search.sources, ...ctx });
}

/** A word card again, from the rest of a component's ID: the lemma key; none for a word gone from the dictionary. */
async function word(search: Search, key: string[], ctx: WordContext): Promise<Payload | undefined> {
  const card = await search.word(key.join(':'));
  return card && wordPayload(card, { sources: search.sources, ...ctx });
}
