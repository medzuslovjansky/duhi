import { label, partOfSpeech, UNREVIEWED } from '../labels.ts';
import { LANGS, standard, type Lang } from '../lang.ts';
import { WIKI_RESULTS, type Lemma, type Result, type WordCard } from '../search.types.ts';
import { formTables, tableText, VARIANTS, type Marks } from './forms.ts';
import { INFLECTED } from '../paradigm.ts';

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
const WIKI_BUDGET = 500;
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
  /** Reader's language, from the Discord client locale. */
  reader?: Lang;
  /** A public copy has no share button. */
  shared?: boolean;
}

const cut = (text: string, max: number) => ([...text].length <= max ? text : [...text].slice(0, max - 1).join('') + '…');

/** Translation languages in display order: the query's, the reader's, then dictionary order. */
/** The languages of a card, always in the dictionary's column order: isv, en, ru, be, uk, pl, … */
function order(only?: (Lang | undefined)[]): Lang[] {
  return only ? LANGS.filter((l) => only.includes(l)) : [...LANGS];
}

/**
 * An article of a language's Wikipedia. Discord takes Unicode in a link as it is; only what would
 * end the link or the path is encoded: space as _, and ( ) ? # %.
 */
export function wikiUrl(lang: Lang, title: string): string {
  const path = title.replace(/ /g, '_').replace(/[()?#%]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `https://${lang}.wikipedia.org/wiki/${path}`;
}

/** Text as Markdown that shows it as it is, inside a link's brackets. */
export const escapeMarkdown = (text: string) => text.replace(/[[\]*_`\\]/g, '\\$&');

/**
 * Translations, one line per language, as many as the budget holds. With `links`, a word with a known
 * article of its language's Wikipedia is a link to it; what fits is counted without the links, so a
 * message shows the same words either way.
 */
function translations(result: Result, langs: Lang[], budget: number, links = false): string {
  const lines: string[] = [];
  let used = 0;
  for (const lang of langs) {
    const entry = result.labels.find((l) => l.lang === lang);
    if (!entry?.words.length) continue;
    const whole = entry.words.join(', ');
    const text = cut(whole, LINE_BUDGET - 10);
    const line = `\`${lang}\` ${entry.unchecked ? `*${text}*` : text}`;
    if (used + line.length + 1 > budget) break;
    used += line.length + 1;
    if (!links || !entry.articles || text !== whole) {
      lines.push(line);
      continue;
    }
    const linked = entry.words
      .map((word, i) => (entry.articles![i] ? `[${escapeMarkdown(word)}](${wikiUrl(lang, entry.articles![i]!)})` : word))
      .join(', ');
    lines.push(`\`${lang}\` ${entry.unchecked ? `*${linked}*` : linked}`);
  }
  return lines.join('\n');
}

const isvNames = (result: Result) => result.labels.find((l) => l.lang === 'isv')?.words ?? [];
const lemmaName = (lemma: Lemma) => standard(lemma.isv.replace(/\s*\(\d+\)$/, ''));

/**
 * The entry on interslavic-dictionary.com, the same link as its "Děliti se" button:
 * by the row's id, so it survives the sheet being re-sorted (a row number would not).
 */
export function entryUrl(result: Result, reader?: Lang): string {
  const id = result.id.replace(/^steen:/, '');
  return `https://interslavic-dictionary.com/?text=id${id}&lang=isv-${reader ?? 'en'}`;
}

/** With links the description is not cut: one too long breaks the limits, and the message goes without links. */
function resultEmbed(result: Result, ctx: ResultsContext, links: boolean): Embed {
  const pos = result.lemmas[0] ? partOfSpeech(result.lemmas[0], ctx.reader) : label('phrase', ctx.reader);
  const body = translations(result, order(), DESCRIPTION_BUDGET, links);
  const url = entryUrl(result, ctx.reader);
  const description = `*${pos}*\n${body}`;
  return {
    title: cut(isvNames(result)[0] ?? '—', LIMITS.title),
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
function wordMenu(lemmas: Lemma[], reader?: Lang) {
  const options = lemmas
    .slice(0, LIMITS.selectOptions)
    .map((l) => ({ label: cut(`${lemmaName(l)} (${partOfSpeech(l, reader)})`, LIMITS.optionLabel), value: l.key }));
  return { type: 3, custom_id: 'slovo:word', options };
}

/** One word: a button to its forms, as the dictionary site names them; none when the word does not inflect. */
function formsButton(lemma: Lemma, reader?: Lang) {
  if (!INFLECTED.has(lemma.upos) || /\s/.test(lemmaName(lemma))) return undefined;
  const title = label(lemma.upos === 'VERB' || lemma.upos === 'AUX' ? 'conjugation' : 'declensions', reader);
  return { type: 2, style: 1, custom_id: `slovo:word:${lemma.key}`, label: cut(title, LIMITS.buttonLabel) };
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
 * A Wikipedia item, headed by its Interslavic title if it has one, else by the title in the matched
 * language, each marked with its language; then the titles in the query's and the reader's languages,
 * and the rest in a fixed order.
 */
function wikiEmbed(result: Result, ctx: ResultsContext, links: boolean): Embed {
  // a language whose title is spelled as typed (Gdańsk: pl or en, not cs Gdaňsk), the query's or the
  // reader's if it is one of them, else the best match's
  const typed = ctx.query.normalize().trim();
  const spelled = result.matched.filter((m) => m.how === 'exact' && m.word.normalize() === typed);
  const matchedLang = (spelled.find((m) => m.lang === ctx.lang || m.lang === ctx.reader) ?? spelled[0] ?? result.matched[0])?.lang;
  const isv = isvNames(result)[0];
  const heading = isv ? `[isv] ${isv}` : `[${matchedLang}] ${result.labels.find((l) => l.lang === matchedLang)?.words[0] ?? '—'}`;
  const body = translations(result, order().filter((l) => l !== 'isv'), WIKI_BUDGET, links);
  const redirect = result.matched.some((m) => m.how === 'redirect');
  return {
    title: cut(heading, LIMITS.title),
    color: WIKI_COLOR,
    description: links ? `🌐 *${UNREVIEWED.wikipedia}*\n${body}` : cut(`🌐 *${UNREVIEWED.wikipedia}*\n${body}`, LIMITS.description),
    footer: { text: `Wikidata (CC0)${redirect ? ` · ${UNREVIEWED.redirect}: Wikipedia (CC BY-SA 4.0)` : ''}` },
  };
}

function shareButton(customId: string) {
  if (customId.length > LIMITS.customId) return undefined;
  return { type: 2, style: 2, custom_id: customId, label: UNREVIEWED.showAll };
}

const notFound = (reader?: Lang) => `**${label('resultsNotFound', reader)}**\n${label('resultsNotFoundMessage', reader)}`;

/** Results of a query: dictionary results first, then Wikipedia items, if find() gave any. */
export function resultsPayload(results: Result[], ctx: ResultsContext): Payload {
  return linkedOrPlain((links) => resultsMessage(results, ctx, links));
}

function resultsMessage(results: Result[], ctx: ResultsContext, links: boolean): Payload {
  if (results.length === 0) {
    return {
      content: notFound(ctx.reader),
      embeds: [],
      components: [],
      allowed_mentions: { parse: [] },
    };
  }
  const dictionary = results.filter((r) => r.source === 'dictionary');
  const shown = dictionary.slice(0, RESULTS_SHOWN);
  const embeds = shown.map((r) => resultEmbed(r, ctx, links));
  // Wikipedia after the dictionary, as far as the message limits allow
  const articles = [];
  for (const item of results.filter((r) => r.source === 'wikipedia').slice(0, WIKI_RESULTS)) {
    const embed = wikiEmbed(item, ctx, links);
    if (embeds.length >= LIMITS.embeds || embedChars([...embeds, embed]) > LIMITS.embedTotal) break;
    embeds.push(embed);
    const isv = isvNames(item)[0];
    const link = isv && wikiButton(isv, `${UNREVIEWED.wikipedia}: ${isv}`);
    if (link) articles.push(link);
  }

  const components: Payload['components'] = [];
  const seen = new Set<string>();
  const lemmas = shown
    .flatMap((r) => r.lemmas)
    .filter((l) => !seen.has(l.key) && seen.add(l.key) && `slovo:word:${l.key}`.length <= LIMITS.customId);
  // several words: a menu of them; one word: a button to its forms
  const forms = lemmas.length === 1 ? formsButton(lemmas[0], ctx.reader) : undefined;
  const article = lemmas.length === 1 && lemmas[0].wiki ? wikiButton(lemmas[0].wiki, UNREVIEWED.wikipedia) : undefined;
  if (lemmas.length > 1) components.push({ type: 1, components: [wordMenu(lemmas, ctx.reader)] });
  const share = ctx.shared ? undefined : shareButton(`slovo:share:${ctx.lang ?? ''}:${ctx.query}`);
  const buttons = [forms, article, share].filter((b) => b !== undefined);
  if (buttons.length) components.push({ type: 1, components: buttons });
  if (articles.length) components.push({ type: 1, components: articles });

  // where the results come from, above them
  const wikipedia = embeds.length > shown.length;
  const found = shown.length && wikipedia ? UNREVIEWED.foundInBoth : wikipedia ? UNREVIEWED.foundInWikipedia : UNREVIEWED.foundInDictionary;
  return { content: `**${found}**`, embeds, components, allowed_mentions: { parse: [] } };
}

/** Word card: one lemma, all its senses, its forms. */
export function wordPayload(card: WordCard, reader?: Lang, shared = false): Payload {
  return linkedOrPlain((links) => wordMessage(card, reader, shared, links));
}

function wordMessage(card: WordCard, reader: Lang | undefined, shared: boolean, links: boolean): Payload {
  const pos = partOfSpeech(card.lemma, reader);
  const langs = order(['en', reader]);
  const senses = card.senses
    .map((sense, i) => {
      // a sense with several Interslavic names (altana, altanka) lists them as its first row
      const shownLangs = isvNames(sense).length > 1 ? order(['isv', ...langs]) : langs;
      const words = translations(sense, shownLangs, LINE_BUDGET * 2, links).replace(/\n/g, ' · ');
      return `[${i + 1}.](${entryUrl(sense, reader)}) ${words}`;
    })
    .join('\n');
  const addition = card.lemma.addition ? ` ${standard(card.lemma.addition)}` : '';
  const heading = pos ? `*${pos}*\n` : '';

  const used: Marks = new Map();
  const tables = formTables(card.paradigm, card.lemma.upos, reader, used);
  const fields = tables.slice(0, LIMITS.fields).map((table) => ({
    name: cut(table.title, LIMITS.fieldName),
    value: cut('```\n' + tableText(table) + '\n```', LIMITS.fieldValue),
    // Not inline: three inline fields are too narrow for a code block, and forms wrap.
    inline: false,
  }));
  if (used.size) {
    const notes = [...used].map(([variant, mark]) => `${mark.replace(/\*/g, '\\*')} ${VARIANTS[variant]}`);
    fields.push({ name: '​', value: notes.join('\n'), inline: false });
  }

  const share = shared ? undefined : shareButton(`slovo:share-word:${card.lemma.key}`);
  const article = card.lemma.wiki ? wikiButton(card.lemma.wiki, UNREVIEWED.wikipedia) : undefined;
  const buttons = [article, share].filter((b) => b !== undefined);
  return {
    embeds: [
      {
        title: cut(`${lemmaName(card.lemma)}${addition}`, LIMITS.title),
        ...(card.senses[0] ? { url: entryUrl(card.senses[0], reader) } : {}),
        // the part of speech in italics on its own line, as on a result card
        description: links ? `${heading}${senses}` : cut(`${heading}${senses}`, LIMITS.description),
        fields,
      },
    ],
    components: buttons.length ? [{ type: 1, components: buttons }] : [],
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
