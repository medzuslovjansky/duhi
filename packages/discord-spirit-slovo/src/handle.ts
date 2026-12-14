import { isLang, isScript, langOfLocale, type Lang, type Script } from './lang.ts';
import { helpPayload, HELP_QUERY, resultsPayload, wordPayload, type Menus, type Payload, type ResultsContext, type WordContext } from './render/embed.ts';
import { parseQuery, type Search } from './search.types.ts';

/**
 * Settings of the person and the channel (/duh-slova): the reader's language, instead of the one of
 * their Discord client; the script for their own eyes, else the channel's. A card's menus change that card only, until saved.
 */
export interface Settings {
  reader?: string;
  script?: Script;
  channelScript?: Script;
}

/**
 * A menu or button press. `ephemeral`: the message it is on is seen by the presser only. `by`: the presser's
 * name on the server, shown on what they share. `canPost`: the presser may post in the channel now.
 */
type Press = { customId: string; locale?: string; ephemeral: boolean } & Settings;

/** What a Discord interaction asks of the bot, without discord.js. */
export type BotEvent =
  | ({ kind: 'command'; command?: 'gledaj' | 'lookup'; query: string; id?: number; lang?: string; where?: string; locale?: string } & Settings)
  | { kind: 'autocomplete'; prefix: string; lang?: string }
  | ({ kind: 'select'; values: string[] } & Press)
  | ({ kind: 'button'; by: string; canPost: boolean } & Press);

/** What the bot answers; index.ts turns it into the discord.js call. */
export type Reaction =
  /** A new message answering the interaction. */
  | { kind: 'reply'; ephemeral: boolean; payload: Payload }
  /** The message the menu is on, redrawn. */
  | { kind: 'update'; payload: Payload }
  /** A public copy of an answer only the presser sees: a channel message of its own, which replies to nothing; the private answer goes. */
  | { kind: 'post'; payload: Payload }
  /** The presser's settings to save (only what differs from them), and the message the button is on, redrawn. */
  | { kind: 'remember'; reader?: Lang; script?: Script; payload: Payload }
  /** A press that changes nothing, answered so that Discord shows no error. */
  | { kind: 'acknowledge' }
  | { kind: 'choices'; choices: { name: string; value: string }[] }
  | { kind: 'ignore' };

const lang = (value?: string): Lang | undefined => (isLang(value) ? value : undefined);
const privately = (payload?: Payload): Reaction => (payload ? { kind: 'reply', ephemeral: true, payload } : { kind: 'ignore' });
const publicly = (payload: Payload): Reaction => ({ kind: 'reply', ephemeral: false, payload });

type View = { reader: Lang; script: Script };

/** The language and script a card was shown in, from the start of the rest of its component's ID; then the rest. */
const cardOf = ([reader, script, ...what]: string[]) => (isLang(reader) && isScript(script) ? { card: { reader, script } as View, what } : undefined);

/**
 * Maps an event to a reaction. A lookup's state travels in the components' custom IDs, the card's language and
 * script included; settings come in the event. A new answer is in the reader's language and script; whatever is
 * drawn from a card (its forms, a word of it, a public copy) keeps the card's.
 */
export async function handle(event: BotEvent, search: Search): Promise<Reaction> {
  // a client in a language the bot does not have reads English
  const reader = 'locale' in event ? (lang(event.reader) ?? langOfLocale(event.locale) ?? 'en') : undefined;
  const locale = 'locale' in event ? event.locale : undefined;
  // their script, else the channel's
  const script = 'locale' in event ? (event.script ?? event.channelScript) : undefined;
  // the opened menus of a card: a button to save what they show, unless that is so already
  const menus = (card: View): Menus => (card.reader === reader && card.script === (script ?? 'latn') ? 'open' : 'unsaved');

  switch (event.kind) {
    case 'autocomplete': {
      // dictionary words for the words typed; a picked one keeps the kde: typed with it
      const { words: prefix, where, id } = parseQuery(event.prefix);
      const words = where === 'viki' || id !== undefined ? [] : await search.suggest(prefix, lang(event.lang));
      return { kind: 'choices', choices: words.map((word) => ({ name: word, value: where ? `${word} kde:${where}` : word })) };
    }

    case 'command': {
      // the where option as if kde: were typed: with another kde: in the text, both named, so everywhere (parseQuery)
      const kde = event.where === 'slovnik' || event.where === 'viki' ? ` kde:${event.where}` : '';
      // neither the words nor the id: how to ask, in Interslavic in /gledaj unless they chose a language, else as for any answer
      const command = event.command ?? 'gledaj';
      if (!event.query.trim() && event.id === undefined) {
        const helper = command === 'gledaj' ? (lang(event.reader) ?? 'isv') : reader;
        return privately(await results(search, ['', `?:${command}`], { reader: helper, script, locale: event.locale }));
      }
      // the id option as if id: were typed: it wins over the words (parseQuery)
      const id = event.id === undefined ? '' : ` id:${event.id}`;
      return privately(await results(search, [event.lang ?? '', (event.query + kde + id).trim()], { reader, script }));
    }

    case 'select': {
      // a word menu drawn before the card was in its ID: in the picker's language and script; a word gone
      // from the dictionary (a stale menu), nothing
      if (event.customId === 'slovo:word') return privately(await word(search, event.values, { reader, script }));
      const [prefix, action, ...rest] = event.customId.split(':');
      const shown = cardOf(rest);
      if (prefix !== 'slovo' || !shown) return { kind: 'ignore' };
      const { card, what } = shown;
      const [value] = event.values;
      if (action === 'card') return privately(await word(search, [value], card));
      // the language or the script picked, the other as the card was
      const picked = /^lang(-word)?$/.test(action)
        ? isLang(value) && { ...card, reader: value }
        : /^script(-word)?$/.test(action) && isScript(value) && { ...card, script: value };
      if (!picked) return { kind: 'ignore' };
      const view = { ...picked, menus: menus(picked) };
      const payload = action.endsWith('-word') ? await word(search, what, view) : await results(search, what, { ...view, locale });
      if (!payload) return { kind: 'ignore' };
      // redrawn in place when only the picker sees it; a public copy stays as it is for everyone, the picker gets their own
      return event.ephemeral ? { kind: 'update', payload } : privately(payload);
    }

    case 'button': {
      const [prefix, action, ...rest] = event.customId.split(':');
      if (prefix !== 'slovo') return { kind: 'ignore' };
      // the bot posts with its own rights: a public copy only where the presser may post now (rights taken
      // away since the answer, a timeout, a thread); ponytail: the button does nothing, a message saying why if anyone asks
      const share = (payload?: Payload): Reaction =>
        !payload ? { kind: 'ignore' } : !event.canPost ? { kind: 'acknowledge' } : event.ephemeral ? { kind: 'post', payload } : publicly(payload);
      // buttons drawn before the card was in their ID: the presser's language; a public copy in the channel's script
      const before = { reader, sharedBy: event.by, script: event.channelScript };
      if (action === 'share') return share(await results(search, rest, { ...before, locale }));
      if (action === 'share-word') return share(await word(search, rest, before));
      if (action === 'word') return privately(await word(search, rest, { reader, script }));
      // a public copy, the forms: in the language and script the card was shown in
      const shown = cardOf(rest);
      if (!shown) return { kind: 'ignore' };
      const { card, what } = shown;
      if (action === 'show') return share(await results(search, what, { ...card, sharedBy: event.by, locale }));
      if (action === 'show-word') return share(await word(search, what, { ...card, sharedBy: event.by }));
      if (action === 'card') return privately(await word(search, what, card));
      // the gear: the menus open on the card; on a public copy, on the presser's own answer
      const redraw = (view: View & { menus: Menus }) => (action.endsWith('-word') ? word(search, what, view) : results(search, what, { ...view, locale }));
      if (/^gear(-word)?$/.test(action)) {
        const payload = event.ephemeral ? await redraw({ ...card, menus: menus(card) }) : await redraw({ reader: reader!, script: script ?? 'latn', menus: 'open' });
        return !payload ? { kind: 'ignore' } : event.ephemeral ? { kind: 'update', payload } : privately(payload);
      }
      if (/^remember(-word)?$/.test(action)) {
        const payload = await redraw({ ...card, menus: 'open' });
        const saved = { reader: card.reader !== reader ? card.reader : undefined, script: card.script !== (script ?? 'latn') ? card.script : undefined };
        return payload ? { kind: 'remember', ...saved, payload } : { kind: 'ignore' };
      }
      return { kind: 'ignore' };
    }
  }
}

/** Results of a query, or of the rest of a component's ID after the card's language and script: the language filter, then the query. */
async function results(search: Search, [filter, ...query]: string[], ctx: Omit<ResultsContext, 'query' | 'lang'> & { locale?: string }): Promise<Payload> {
  const text = query.join(':');
  const help = HELP_QUERY.exec(text);
  if (help) return helpPayload(help[1] as 'gledaj' | 'lookup', ctx);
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
