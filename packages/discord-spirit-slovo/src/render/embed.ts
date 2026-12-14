import { label, NAMES, partOfSpeech, type LabelKey } from '../labels.ts';
import { ENDONYMS, inScript, LANGS, SCRIPT_NAMES, SCRIPTS, standard, WIKI_ORDER, type Lang, type Script, type Wiki } from '../lang.ts';
import { parseQuery, WIKI_RESULTS, type Lemma, type Result, type Sources, type WordCard } from '../search.types.ts';
import { footnote, formTables, tableText, type Marks } from './forms.ts';
import { INFLECTED } from '../paradigm.ts';
import { choiceName, OPTIONS } from '../commands.ts';

/** Discord message limits (discord.com/developers/docs/resources/message). */
export const LIMITS = {
  embeds: 10,
  embedTotal: 6000,
  title: 256,
  description: 4096,
  fields: 25,
  fieldName: 256,
  fieldValue: 1024,
  footer: 2048,
  content: 2000,
  customId: 100,
  selectOptions: 25,
  optionLabel: 100,
  buttonLabel: 80,
  buttonsPerRow: 5,
  rows: 5,
  url: 512,
} as const;

/** Results per message; a narrower query reaches the rest. */
export const RESULTS_SHOWN = 5;
const DESCRIPTION_BUDGET = 900;
/** Colour of a Wikipedia item, so it does not look like a dictionary entry (Wikipedia's grey). */
const WIKI_COLOR = 0xa2a9b1;
/** Colour of the card above an answer: Discord's dark grey, apart from the results. */
const ABOUT_COLOR = 0x4e5058;
/** A Wikipedia item's titles: 500 holds the bot's 13 languages of usual length, three items to a message, links and all; 1000 is that for all 23. */
const WIKI_BUDGET = 500;
const WIKI_ALL_BUDGET = 1000;
const LINE_BUDGET = 200;

export interface Embed {
  title?: string;
  url?: string;
  color?: number;
  description?: string;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
}
export interface Payload {
  content?: string;
  embeds: Embed[];
  components: { type: 1; components: Record<string, unknown>[] }[];
  allowed_mentions: { parse: [] };
}

export interface ResultsContext {
  query: string;
  /** Language filter, if any. */
  lang?: Lang;
  /** The language of the interface and the reader's translations: theirs (/duh-slova, else the Discord client); on a public copy, the one its card was shown in. */
  reader?: Lang;
  /** A public copy: who shared it, by their name on the server; it has no share button, and keeps the language it was shown in. */
  sharedBy?: string;
  /** What there is to search: the tags its links name. */
  sources?: Sources;
  /** Only when nothing was found: milliseconds the search took; the card then gives the entries searched. */
  took?: number;
  /** Script of the Interslavic words and interface: the card's (the reader's or the channel's, unless picked on it); standard Latin by default. */
  script?: Script;
  menus?: Menus;
}

/** The card's language and script menus, opened with the gear; `unsaved`: the card is not as the reader's settings say, and a button saves it. */
export type Menus = 'open' | 'unsaved';

/** The language and script of a card, in its components' IDs: what it shows travels with every press. */
const view = (reader?: Lang, script?: Script) => `${reader ?? 'isv'}:${script ?? 'latn'}`;

const cut = (text: string, max: number) => ([...text].length <= max ? text : [...text].slice(0, max - 1).join('') + '…');

/** Translation languages in display order: the query's, the reader's, then dictionary order. */
/** The languages of a card, always in the dictionary's column order: isv, en, ru, be, uk, pl, … */
function order(only?: (Lang | undefined)[]): Lang[] {
  return only ? LANGS.filter((l) => only.includes(l)) : [...LANGS];
}

/**
 * An article of a language's Wikipedia. Discord takes Unicode in a link as it is; only what would
 * end the link or the path is encoded: space as _, and ( ) ? # % ".
 */
export function wikiUrl(lang: Wiki, title: string): string {
  const path = title.replace(/ /g, '_').replace(/[()?#%"]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `https://${lang}.wikipedia.org/wiki/${path}`;
}

/** Text as Markdown that shows it as it is, inside a link's brackets. */
export const escapeMarkdown = (text: string) => text.replace(/[[\]*_`\\]/g, '\\$&');

/**
 * Translations, one line per language, as many as the budget holds. With `links`, a word with a known
 * article of its language's Wikipedia is a link to it; what fits is counted without the links, so a
 * message shows the same words either way.
 */
function translations(result: Result, langs: readonly Wiki[], budget: number, links = false, script?: Script): string {
  const lines: string[] = [];
  let used = 0;
  for (const lang of langs) {
    const entry = result.labels.find((l) => l.lang === lang);
    if (!entry?.words.length) continue;
    // the dictionary's Interslavic is etymological; Wikipedia's titles, as they are written
    const words = lang !== 'isv' ? entry.words : entry.words.map((w) => (result.source === 'dictionary' ? standard(w, script) : inScript(w, script)));
    const whole = words.join(', ');
    const text = cut(whole, LINE_BUDGET - 10);
    const line = `\`${lang}\` ${entry.unchecked ? `*${text}*` : text}`;
    if (used + line.length + 1 > budget) break;
    used += line.length + 1;
    if (!links || !entry.articles || text !== whole) {
      lines.push(line);
      continue;
    }
    const linked = words
      .map((word, i) => (entry.articles![i] ? `[${escapeMarkdown(word)}](${wikiUrl(lang, entry.articles![i]!)})` : word))
      .join(', ');
    lines.push(`\`${lang}\` ${entry.unchecked ? `*${linked}*` : linked}`);
  }
  return lines.join('\n');
}

const isvNames = (result: Result) => result.labels.find((l) => l.lang === 'isv')?.words ?? [];
const lemmaName = (lemma: Lemma, script?: Script) => standard(lemma.isv.replace(/\s*\(\d+\)$/, ''), script);
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** A homonym's number as a superscript (spasti², from the dictionary's "spasti (2)"), so two that read alike differ. */
const homonym = (lemma: Lemma) => (/\((\d+)\)$/.exec(lemma.isv)?.[1] ?? '').replace(/\d/g, (d) => SUPERSCRIPT[Number(d)]);
const lemmaTitle = (lemma: Lemma, script?: Script) => lemmaName(lemma, script) + homonym(lemma);

/**
 * The entry on interslavic-dictionary.com, the same link as its "Děliti se" button:
 * by the row's id, so it survives the sheet being re-sorted (a row number would not).
 */
export function entryUrl(result: Result, reader?: Lang): string {
  return `https://interslavic-dictionary.com/?text=id${senseId(result)}&lang=isv-${reader && reader !== 'isv' ? reader : 'en'}`;
}

/** A sense's id in the dictionary (1313 of steen:1313). */
const senseId = (result: Result) => result.id.replace(/^steen:/, '');

/** The word's page on slovosbor.online, in the reader's language when the site has it (it has every one of the bot's but Interslavic). */
const slovosborUrl = (result: Result, reader?: Lang) => {
  const word = isvNames(result)[0]?.replace(/\s*\(\d+\)$/, '');
  return word && `https://slovosbor.online/${reader && reader !== 'isv' ? reader : 'en'}/lexicon/isv/${encodeURIComponent(word.replaceAll(' ', '_'))}`;
};

/** A sense's intelligibility, '🌸 5.8/6', a link to the word on Slovosbor; a card that shows one credits Slovosbor (CC BY asks for it), once. */
const score = (result: Result, reader: Lang | undefined, links: boolean) => {
  if (result.intelligibility === undefined) return '';
  const text = `🌸 ${result.intelligibility.toFixed(1)}/6`;
  const url = links ? slovosborUrl(result, reader) : undefined;
  return url ? `[${text}](${url})` : text;
};
const SLOVOSBOR = { text: '🌸 Slovosbor (CC BY 4.0)' };
const SLOVOSBOR_LINK = '[🌸 Slovosbor](https://huggingface.co/datasets/interslavic/intelligibility) (CC BY 4.0)';

/** With links the description is not cut: one too long breaks the limits, and the message goes without links. */
function resultEmbed(result: Result, ctx: ResultsContext, links: boolean): Embed {
  const pos = result.lemmas[0] ? partOfSpeech(result.lemmas[0], ctx.reader, ctx.script) : label('phrase', ctx.reader, ctx.script);
  const body = translations(result, order(), DESCRIPTION_BUDGET, links, ctx.script);
  const url = entryUrl(result, ctx.reader);
  // a blank line between the part of speech and the translations
  const rating = score(result, ctx.reader, links);
  const description = `*${pos}*${rating && `\n${rating}`}\n\n${body}`;
  return {
    title: cut(standard(isvNames(result)[0] ?? '—', ctx.script) + (result.lemmas[0] ? homonym(result.lemmas[0]) : ''), LIMITS.title),
    url,
    description: links ? description : cut(description, LIMITS.description),
  };
}

/** A message with the translations linked to Wikipedia, unless that breaks a limit or leaves something out. */
function linkedOrPlain(build: (links: boolean) => Payload): Payload {
  const plain = build(false);
  const linked = build(true);
  return limitProblems(linked).length || linked.embeds.length !== plain.embeds.length ? plain : linked;
}

/** Menu of the results' lemmas; picking one opens its word card. */
function wordMenu(lemmas: Lemma[], reader?: Lang, script?: Script) {
  const options = lemmas
    .slice(0, LIMITS.selectOptions)
    .map((l) => ({ label: cut(`${lemmaTitle(l, script)} (${partOfSpeech(l, reader, script)})`, LIMITS.optionLabel), value: l.key }));
  return { type: 3, custom_id: `slovo:card:${view(reader, script)}`, options };
}

/** One word: a button to its forms, as the dictionary site names them; none when the word does not inflect. */
function formsButton(lemma: Lemma, reader?: Lang, script?: Script) {
  if (!INFLECTED.has(lemma.upos) || /\s/.test(lemmaName(lemma))) return undefined;
  const title = label(lemma.upos === 'VERB' || lemma.upos === 'AUX' ? 'conjugation' : 'declensions', reader, script);
  return { type: 2, style: 1, custom_id: `slovo:card:${view(reader, script)}:${lemma.key}`, label: cut(title, LIMITS.buttonLabel) };
}

/** An article of the Interslavic Wikipedia; every character outside [A-Za-z0-9-._~()!*] is percent-encoded. */
export function isvWikiUrl(title: string): string {
  return `https://isv.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/'/g, '%27')}`;
}

/** A link button to an isv article; none when the URL is over Discord's limit. */
function wikiButton(title: string, label: string) {
  const url = isvWikiUrl(title);
  if (url.length > LIMITS.url) return undefined;
  return { type: 2, style: 5, url, label: cut(label, LIMITS.buttonLabel) };
}

/**
 * A Wikipedia item, untitled: its Wikidata id as the first row, as a word card's sense, then the
 * titles of every language, each a link to its article. With `minor`, the minor Wikipedias' too,
 * next to their kin, if they leave out no title of the bot's languages nor cut one short.
 */
function wikiEmbed(result: Result, ctx: ResultsContext, links: boolean, minor = false): Embed {
  const qid = result.id.replace(/^wd:/, '');
  const lines = (langs: readonly Wiki[], budget: number) => translations(result, langs, budget, links, ctx.script);
  const all = minor ? lines(WIKI_ORDER, WIKI_ALL_BUDGET) : '';
  // the minor titles only if every line drawn without them is also drawn, whole, with them
  const fits = all.split('\n');
  const kept = minor && lines(order(), WIKI_ALL_BUDGET).split('\n').every((line) => fits.includes(line));
  const body = `\`id\` [${qid}](https://www.wikidata.org/wiki/${qid})\n` + (kept ? all : lines(order(), WIKI_BUDGET));
  const redirect = result.matched.some((m) => m.how === 'redirect');
  return {
    color: WIKI_COLOR,
    description: links ? body : cut(body, LIMITS.description),
    footer: { text: `Wikidata (CC0)${redirect ? ` · ${label('redirect', ctx.reader, ctx.script)}: Wikipedia (CC BY-SA 4.0)` : ''}` },
  };
}

function button(customId: string, face: { label: string; style?: number } | { emoji: { name: string } }) {
  if (customId.length > LIMITS.customId) return undefined;
  return { type: 2, style: 2, custom_id: customId, ...face };
}

const LANG_OPTIONS = LANGS.map((l) => ({ label: ENDONYMS[l], value: l }));
const SCRIPT_OPTIONS = SCRIPTS.map((s) => ({ label: SCRIPT_NAMES[s], value: s }));

/**
 * The card's language (by endonym) or script: picking one redraws this card in it, and nothing else.
 * The ID says what to redraw, as the share button's does. Names as they are, in no other script.
 */
function viewMenu(customId: string, options: { label: string; value: string }[], current: string, emoji: string) {
  if (customId.length > LIMITS.customId) return undefined;
  // the emoji on the current one, which the closed menu shows
  const marked = options.map((o) => (o.value === current ? { ...o, emoji: { name: emoji }, default: true } : o));
  return { type: 1 as const, components: [{ type: 3, custom_id: customId, options: marked }] };
}

/** The gear, while the menus are closed; `word`: "-word" on a word card, as in its other IDs. */
const gear = (word: string, state: string, menus?: Menus) => (menus ? undefined : button(`slovo:gear${word}:${state}`, { emoji: { name: '⚙️' } }));

/** The opened menus of a card, and the button that saves what they show. */
function menuRows(word: string, state: string, { reader, script, menus }: { reader?: Lang; script?: Script; menus?: Menus }, t: Labels) {
  if (!menus) return [];
  const remember = menus === 'unsaved' ? button(`slovo:remember${word}:${state}`, { label: t('remember'), style: 1 }) : undefined;
  return [
    viewMenu(`slovo:lang${word}:${state}`, LANG_OPTIONS, reader ?? 'isv', '🌐'),
    viewMenu(`slovo:script${word}:${state}`, SCRIPT_OPTIONS, script ?? 'latn', '🔤'),
    remember && { type: 1 as const, components: [remember] },
  ].filter((row) => row !== undefined);
}

/**
 * Where an answer comes from: a dataset on Hugging Face at the tag the database was built from;
 * without a tag, the dictionary's site and the Wikipedia dataset as it is now.
 */
function sourceLinks(sources?: Sources) {
  const dataset = (name: string, tag?: string) => `https://huggingface.co/datasets/interslavic/${name}${tag ? `/tree/${tag}` : ''}`;
  const dictionaryTag = sources?.dictionary.tag;
  const wikiTag = sources?.wikipedia.tag;
  const dictionaryUrl = dictionaryTag ? dataset('dictionary-raw', dictionaryTag) : 'https://interslavic-dictionary.com';
  const wikiUrl = dataset('wiki-titles', wikiTag);
  const named = (name: string, url: string, tag?: string) => `[${name}${tag ? ` (${tag})` : ''}](${url})`;
  return {
    dictionaryUrl,
    wikiUrl,
    dictionary: named(NAMES.dictionary, dictionaryUrl, dictionaryTag),
    titles: named(NAMES.titles, wikiUrl, wikiTag),
    redirects: named(NAMES.redirects, wikiUrl, wikiTag),
  };
}

/** The sources of results: the dictionary, Wikipedia titles, Wikipedia redirects. */
function sourcesOf(results: Result[], sources?: Sources): string[] {
  const link = sourceLinks(sources);
  const matches = results.filter((r) => r.source === 'wikipedia').flatMap((r) => r.matched);
  return [
    results.some((r) => r.source === 'dictionary') ? link.dictionary : undefined,
    matches.some((m) => m.how !== 'redirect') ? link.titles : undefined,
    matches.some((m) => m.how === 'redirect') ? link.redirects : undefined,
    results.some((r) => r.intelligibility !== undefined) ? SLOVOSBOR_LINK : undefined,
  ].filter((s) => s !== undefined);
}

/** Where a query that found nothing was searched: the source its kde: names, else everywhere. */
function searchedIn(query: string, t: Labels, sources?: Sources): string[] {
  const { where } = parseQuery(query);
  const link = sourceLinks(sources);
  if (where === 'slovnik') return [link.dictionary];
  return where === 'viki' ? [link.titles, link.redirects] : [t('everywhere')];
}

/** Labels in one language and script. */
type Labels = (key: LabelKey) => string;
const labelsIn = (reader?: Lang, script?: Script): Labels => (key) => label(key, reader, script);

/**
 * What someone typed (a query, their name), as code: neither a link, a mention nor Markdown in it works,
 * so a name like <@id> cannot pass for someone else. A backquote would end the code.
 */
const asCode = (text: string) => `\`${text.replace(/`/g, 'ˋ')}\``;

const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** The first card of an answer: what was searched, where the answer comes from, who shared it; nothing found, how long it took. */
function aboutEmbed(
  t: Labels,
  title: LabelKey,
  { query: text, from, by, took, sources }: { query?: string; from: string[]; by?: string; took?: number; sources?: Sources },
): Embed {
  const { words: query, where } = parseQuery(text ?? '');
  const link = sourceLinks(sources);
  // nothing found: the entries of the sources searched
  const entries = took !== undefined && sources && [
    where !== 'viki' ? `[${thousands(sources.dictionary.entries)}](${link.dictionaryUrl}) (${NAMES.inDictionary})` : undefined,
    where !== 'slovnik' ? `[${thousands(sources.wikipedia.entries)}](${link.wikiUrl}) (${NAMES.inWikipedia})` : undefined,
  ];
  const rows = [
    // the words only, kde: is the row below
    query ? `🔍 ${t('what')}: ${asCode(query)}` : undefined,
    `📖 ${t('where')}: ${from.join(' · ')}`,
    by ? `🕵️ ${t('who')}: ${asCode(by)}` : undefined,
    // only the numbers are links: a footer would take none
    took !== undefined ? `⏱️ ${t('took')}: ${Math.max(1, Math.round(took))} ${t('ms')}` : undefined,
    entries ? `🗃️ ${t('entries')}: ${entries.filter((e) => e !== undefined).join(' + ')}` : undefined,
  ];
  return { color: ABOUT_COLOR, title: t(title), description: rows.filter((r) => r !== undefined).join('\n') };
}

const notFound = (t: Labels): Embed => ({ title: `😔 ${t('resultsNotFound')}`, description: t('resultsNotFoundMessage') });

/** Results of a query: dictionary results first, then Wikipedia items, if find() gave any. */
export function resultsPayload(results: Result[], ctx: ResultsContext): Payload {
  return linkedOrPlain((links) => resultsMessage(results, ctx, links));
}

function resultsMessage(results: Result[], ctx: ResultsContext, links: boolean): Payload {
  const t = labelsIn(ctx.reader, ctx.script);
  const state = `${view(ctx.reader, ctx.script)}:${ctx.lang ?? ''}:${ctx.query}`;
  const share = ctx.sharedBy !== undefined ? undefined : button(`slovo:show:${state}`, { label: t('showAll') });
  const menus = menuRows('', state, ctx, t);
  const settings = gear('', state, ctx.menus);
  if (results.length === 0) {
    const about = aboutEmbed(t, 'results', { query: ctx.query, from: searchedIn(ctx.query, t, ctx.sources), by: ctx.sharedBy, took: ctx.took, sources: ctx.sources });
    return {
      embeds: [about, notFound(t)],
      // a word the dictionary lacks can be shown to everyone too
      components: [{ type: 1 as const, components: [share, settings].filter((b) => b !== undefined) }, ...menus].filter((row) => row.components.length),
      allowed_mentions: { parse: [] },
    };
  }
  const dictionary = results.filter((r) => r.source === 'dictionary');
  const shown = dictionary.slice(0, RESULTS_SHOWN);
  // the card above first, so Wikipedia takes only the room it leaves
  const embeds = [aboutEmbed(t, 'results', { query: ctx.query, from: sourcesOf(results, ctx.sources), by: ctx.sharedBy, sources: ctx.sources }), ...shown.map((r) => resultEmbed(r, ctx, links))];
  // Wikipedia after the dictionary, as far as the message limits allow: the items in the bot's
  // languages first, then each item's minor Wikipedias, in order, while the message without links has
  // room. Counted without links, as translations() counts, so a message shows the same titles either way
  const items = results.filter((r) => r.source === 'wikipedia').slice(0, WIKI_RESULTS);
  const wiki: Embed[] = [];
  for (const item of items) {
    const embed = wikiEmbed(item, ctx, links);
    if (embeds.length + wiki.length >= LIMITS.embeds || embedChars([...embeds, ...wiki, embed]) > LIMITS.embedTotal) break;
    wiki.push(embed);
  }
  const plain = [embeds[0], ...shown.map((r) => resultEmbed(r, ctx, false)), ...wiki.map((_, i) => wikiEmbed(items[i], ctx, false))];
  wiki.forEach((_, i) => {
    const at = plain.length - wiki.length + i;
    const all = wikiEmbed(items[i], ctx, false, true);
    if (embedChars(plain) - embedChars([plain[at]]) + embedChars([all]) > LIMITS.embedTotal) return;
    plain[at] = all;
    wiki[i] = links ? wikiEmbed(items[i], ctx, true, true) : all;
  });
  embeds.push(...wiki);

  const components: Payload['components'] = [];
  const seen = new Set<string>();
  const lemmas = shown
    .flatMap((r) => r.lemmas)
    .filter((l) => !seen.has(l.key) && seen.add(l.key) && `slovo:card:${view(ctx.reader, ctx.script)}:${l.key}`.length <= LIMITS.customId);
  // several words: a menu of them; one word: a button to its forms
  const forms = lemmas.length === 1 ? formsButton(lemmas[0], ctx.reader, ctx.script) : undefined;
  const article = lemmas.length === 1 && lemmas[0].wiki ? wikiButton(lemmas[0].wiki, t('wikipedia')) : undefined;
  if (lemmas.length > 1) components.push({ type: 1, components: [wordMenu(lemmas, ctx.reader, ctx.script)] });
  const buttons = [forms, article, share, settings].filter((b) => b !== undefined);
  if (buttons.length) components.push({ type: 1, components: buttons });
  components.push(...menus);
  return { embeds, components, allowed_mentions: { parse: [] } };
}

/** The query a card for a command asked for nothing carries in its components' IDs: the command's name. */
export const HELP_QUERY = /^\?:(gledaj|lookup)$/;

/**
 * How to ask, in the reader's language and script, for a command asked for nothing. The examples are the command's
 * own, in Latin as Discord shows them; the name of the Wikipedia choice is as that command's client shows it.
 */
export function helpPayload(command: 'gledaj' | 'lookup', ctx: Omit<ResultsContext, 'query' | 'lang'> & { locale?: string }): Payload {
  const t = labelsIn(ctx.reader, ctx.script);
  const other = command === 'gledaj' ? 'lookup' : 'gledaj';
  const names = OPTIONS[command];
  const state = `${view(ctx.reader, ctx.script)}::?:${command}`;
  const lines = [
    `${t('howToAsk')} \`/${command}\` (${t('synonym')} \`/${other}\`):`,
    `\`/${command} ${names.text}:voda\``,
    `\`/${command} ${names.id}:1313\``,
    `\`/${command} ${names.text}:woda ${names.lang}:pl\``,
    `\`/${command} ${names.text}:medžuslovjansky ${names.where}:${choiceName('wikipedia', command, ctx.locale)}\``,
  ];
  const settings = gear('', state, ctx.menus);
  return {
    embeds: [{ description: lines.join('\n') }],
    components: [{ type: 1 as const, components: [settings].filter((b) => b !== undefined) }, ...menuRows('', state, ctx, t)].filter((row) => row.components.length),
    allowed_mentions: { parse: [] },
  };
}

export interface WordContext {
  reader?: Lang;
  script?: Script;
  /** A public copy: who shared it; a card above says so, as above results. */
  sharedBy?: string;
  /** What there is to search: the tag the dictionary link names. */
  sources?: Sources;
  menus?: Menus;
}

/** Word card: one lemma, all its senses, its forms. */
export function wordPayload(card: WordCard, ctx: WordContext = {}): Payload {
  return linkedOrPlain((links) => wordMessage(card, ctx, links));
}

function wordMessage(card: WordCard, { reader, script, sharedBy, sources, menus }: WordContext, links: boolean): Payload {
  const t = labelsIn(reader, script);
  const pos = partOfSpeech(card.lemma, reader, script);
  // English and the reader's language; the Interslavic names are the title, or the first row below
  const langs = order(['en', reader === 'isv' ? undefined : reader]);
  const senses = card.senses
    .map((sense) => {
      // a sense with several Interslavic names (altana, altanka) lists them as its first row
      const shownLangs = isvNames(sense).length > 1 ? order(['isv', ...langs]) : langs;
      const words = translations(sense, shownLangs, LINE_BUDGET * 2, links, script).replace(/\n/g, ' · ');
      // the sense's id in the dictionary, linked to its entry, whose search takes it (id1313)
      return `\`id\` [${senseId(sense)}](${entryUrl(sense, reader)})${score(sense, reader, links) && ` · ${score(sense, reader, links)}`} · ${words}`;
    })
    .join('\n');
  const addition = card.lemma.addition ? ` ${standard(card.lemma.addition, script)}` : '';
  const heading = pos ? `*${pos}*\n\n` : '';

  const used: Marks = new Map();
  const tables = formTables(card.paradigm, card.lemma.upos, reader, used, script);
  const fields = tables.slice(0, LIMITS.fields).map((table) => ({
    name: cut(table.title, LIMITS.fieldName),
    value: cut('```\n' + tableText(table) + '\n```', LIMITS.fieldValue),
    // Not inline: three inline fields are too narrow for a code block, and forms wrap.
    inline: false,
  }));
  if (used.size) {
    const notes = [...used].map(([mark, stars]) => `${stars.replace(/\*/g, '\\*')} ${footnote(mark, reader, script)}`);
    fields.push({ name: '​', value: notes.join('\n'), inline: false });
  }

  const state = `${view(reader, script)}:${card.lemma.key}`;
  const share = sharedBy !== undefined ? undefined : button(`slovo:show-word:${state}`, { label: t('showAll') });
  const article = card.lemma.wiki ? wikiButton(card.lemma.wiki, t('wikipedia')) : undefined;
  const buttons = [article, share, gear('-word', state, menus)].filter((b) => b !== undefined);
  const about = sharedBy !== undefined ? [aboutEmbed(t, 'wordCard', { from: [sourceLinks(sources).dictionary], by: sharedBy })] : [];
  return {
    embeds: [
      ...about,
      {
        title: cut(`${lemmaTitle(card.lemma, script)}${addition}`, LIMITS.title),
        ...(card.senses[0] ? { url: entryUrl(card.senses[0], reader) } : {}),
        // the part of speech in italics on its own line, as on a result card
        description: links ? `${heading}${senses}` : cut(`${heading}${senses}`, LIMITS.description),
        fields,
        ...(card.senses.some((s) => s.intelligibility !== undefined) ? { footer: SLOVOSBOR } : {}),
      },
    ],
    components: [{ type: 1 as const, components: buttons }, ...menuRows('-word', state, { reader, script, menus }, t)].filter((row) => row.components.length),
    allowed_mentions: { parse: [] },
  };
}

/** Characters Discord counts towards the 6000 of a message's embeds. */
function embedChars(embeds: Embed[]): number {
  let total = 0;
  for (const e of embeds) {
    total += (e.title ?? '').length + (e.description ?? '').length + (e.footer?.text ?? '').length;
    for (const f of e.fields ?? []) total += f.name.length + f.value.length;
  }
  return total;
}

/** Violations of the limits above. */
export function limitProblems(payload: Payload): string[] {
  const problems: string[] = [];
  if ((payload.content ?? '').length > LIMITS.content) problems.push('content');
  if (payload.embeds.length > LIMITS.embeds) problems.push('embeds');
  const total = embedChars(payload.embeds);
  for (const e of payload.embeds) {
    if ((e.title ?? '').length > LIMITS.title) problems.push('title');
    if ((e.description ?? '').length > LIMITS.description) problems.push('description');
    if ((e.fields ?? []).length > LIMITS.fields) problems.push('fields');
    if ((e.footer?.text ?? '').length > LIMITS.footer) problems.push('footer');
    for (const f of e.fields ?? []) {
      if (f.name.length > LIMITS.fieldName) problems.push('field name');
      if (f.value.length > LIMITS.fieldValue) problems.push('field value');
    }
  }
  if (total > LIMITS.embedTotal) problems.push(`embed total ${total}`);
  if (payload.components.length > LIMITS.rows) problems.push('rows');
  for (const row of payload.components) {
    if (row.components.length > LIMITS.buttonsPerRow) problems.push('buttons per row');
    for (const c of row.components) {
      if (c.style === 5) {
        // a link button: a URL, no custom_id
        if (c.custom_id !== undefined || !/^https:\/\/[^\s]+$/.test(String(c.url)) || String(c.url).length > LIMITS.url) problems.push('link');
      } else if (!c.custom_id || String(c.custom_id).length > LIMITS.customId) problems.push('custom_id');
      if (typeof c.label === 'string' && [...c.label].length > LIMITS.buttonLabel) problems.push('button label');
      if (Array.isArray(c.options) && c.options.length > LIMITS.selectOptions) problems.push('select options');
    }
  }
  return problems;
}
