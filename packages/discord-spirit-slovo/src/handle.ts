import type { Script } from '@interslavic/discord-lib-prefs';
import { isLang, langOfLocale, type Lang } from './lang.ts';
import { resultsPayload, wordPayload, type Payload } from './render/embed.ts';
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
  | { kind: 'choices'; choices: { name: string; value: string }[] }
  | { kind: 'ignore' };

const lang = (value?: string): Lang | undefined => (isLang(value) ? value : undefined);
const privately = (payload: Payload): Reaction => ({ kind: 'reply', ephemeral: true, payload });
const publicly = (payload: Payload): Reaction => ({ kind: 'reply', ephemeral: false, payload });

/** Maps an event to a reaction. A lookup's state travels in the components' custom IDs; settings come in the event. */
export async function handle(event: BotEvent, search: Search): Promise<Reaction> {
  const reader = 'locale' in event ? (lang(event.reader) ?? langOfLocale(event.locale)) : undefined;
  // an answer only the person sees is in their script; one for everyone, in the channel's
  const script = 'locale' in event ? (event.script ?? event.channelScript) : undefined;
  const channelScript = 'locale' in event ? event.channelScript : undefined;

  const { sources } = search;
  switch (event.kind) {
    case 'autocomplete': {
      // dictionary words for the words typed; a picked one keeps the kde: typed with it
      const { words: prefix, where } = parseQuery(event.prefix);
      const words = where === 'viki' ? [] : await search.suggest(prefix, lang(event.lang));
      return { kind: 'choices', choices: words.map((word) => ({ name: word, value: where ? `${word} kde:${where}` : word })) };
    }

    case 'command': {
      const start = performance.now();
      const found = await search.find(event.query, lang(event.lang));
      // only when nothing is found: how long the search took (the card then gives how much there was to search)
      const took = found.length ? undefined : performance.now() - start;
      return privately(resultsPayload(found, { query: event.query, lang: lang(event.lang), reader, took, sources, script }));
    }

    case 'select': {
      if (event.customId !== 'slovo:word') return { kind: 'ignore' };
      const card = await search.word(event.values[0]);
      // a stale menu: the word is gone from the dictionary, as with a stale button
      return card ? privately(wordPayload(card, { reader, script, sources })) : { kind: 'ignore' };
    }

    case 'button': {
      const [prefix, action, ...rest] = event.customId.split(':');
      if (prefix !== 'slovo') return { kind: 'ignore' };
      if (action === 'share') {
        const [shareLang, ...query] = rest;
        const text = query.join(':');
        const found = await search.find(text, lang(shareLang));
        return publicly(resultsPayload(found, { query: text, lang: lang(shareLang), reader, sharedBy: event.by, sources, script: channelScript }));
      }
      if (action === 'word') {
        const card = await search.word(rest.join(':'));
        return card ? privately(wordPayload(card, { reader, script, sources })) : { kind: 'ignore' };
      }
      if (action === 'share-word') {
        const card = await search.word(rest.join(':'));
        return card ? publicly(wordPayload(card, { reader, script: channelScript, sharedBy: event.by, sources })) : { kind: 'ignore' };
      }
      return { kind: 'ignore' };
    }
  }
}
