// What the search keeps of the Wikipedia items it found, and in what order. Pure: search.ts gathers
// the candidates from SQL and calls this. Each rule says what it protects against.

import { bare, fold, type Lang, type Wiki } from './lang.ts';
import { STEMMED, stemKey } from './stems.ts';
import { WIKI_RESULTS, type Match } from './search.types.ts';

/** A Wikidata item the query found: in how many languages it has a title, and how the query matched it. */
export type Candidate = {
  qid: number;
  /** the bot's languages with a title, which WELL_KNOWN counts */
  known: number;
  /** how much people read it: popularity() of its monthly views */
  read: number;
  /** its title in each language, the minor Wikipedias too */
  titles: Partial<Record<Wiki, string>>;
  /** exact: `word` is that language's title; redirect and stem: `word` is the query */
  matched: Match[];
};

/** Monthly views in one Wikipedia that count for nothing. */
export const VIEWS_FLOOR = 3;

/**
 * How much people read an item, from its monthly views in each Slavic Wikipedia: the sum of their
 * logarithms. An item read in many languages beats one read a lot in one, so the Russian Wikipedia,
 * which has most of the views, does not decide alone.
 */
export function popularity(views: number[]): number {
  return views.reduce((sum, v) => sum + Math.max(0, Math.log10(v / VIEWS_FLOOR)), 0);
}

/**
 * How likely a query is a word of each Wikipedia's language: the log10 of its readers (its monthly
 * views) over those of the most read one, 0 for it. Interslavic is read by the readers of all of them
 * together, and English, which has no column, is as likely as the most read.
 */
export function languageWeights(readers: Partial<Record<Wiki, number>>): Partial<Record<Wiki, number>> {
  const counts = Object.values(readers) as number[];
  const most = Math.max(...counts);
  const weights: Partial<Record<Wiki, number>> = Object.fromEntries(Object.entries(readers).map(([lang, n]) => [lang, Math.log10(n! / most)]));
  return { ...weights, isv: Math.log10(counts.reduce((a, b) => a + b, 0) / most), en: 0 };
}

/**
 * The scale of strength() is popularity(): 1 is ten times the views in one Wikipedia. A match in a
 * Wikipedia read ten times less costs 2, as if the item were read a hundred times less.
 */
export const LANGUAGE = 2;
/** A redirect or a stem names the item less surely than a title: as if it were read a thousand times less. */
export const NOT_TITLE = 3;
/** A title in the guess's language beats the guess when the item has some 3000 views a month in one Wikipedia. */
export const STRONG = 3;

/** How surely a query means an item: how much it is read, and its best match, by the language and how. */
export function strength(c: Pick<Candidate, 'read' | 'matched'>, weights: Partial<Record<Wiki, number>>): number {
  return c.read + Math.max(...c.matched.map((m) => LANGUAGE * (weights[m.lang] ?? 0) - (m.how === 'exact' ? 0 : NOT_TITLE)));
}

/**
 * Whether the items found beat the dictionary's words that start like the query, in the language
 * `guess`. A half-typed word is often the title or a redirect of something nobody reads (Blu, a
 * French village in the Serbo-Croatian Wikipedia; Bunkie, Louisiana for bunker), or of a language
 * few type in: a match counts by how much the item is read and by its language, against the guess's.
 */
export function beatsGuess(found: Pick<Candidate, 'read' | 'matched'>[], guess: Wiki, weights: Partial<Record<Wiki, number>>): boolean {
  return Math.max(...found.map((c) => strength(c, weights))) - LANGUAGE * (weights[guess] ?? 0) >= STRONG;
}

/** The living languages written in Cyrillic. */
const CYRILLIC = new Set<Lang>(['ru', 'be', 'uk', 'mk', 'bg', 'sr']);

/** Letters a stem needs when no language is named. */
export const MIN_STEM = 4;

/**
 * The stems to look the query up by, per language. With no language named, only the languages of
 * the query's script and stems of four letters or more: eleven stemmers on one word cut it short
 * somewhere (Казани is kaz in Serbian, which is also Казахи, the Kazakhs).
 */
export function stemKeys(query: string, lang?: Lang): [string, Lang][] {
  const cyrillic = /\p{Script=Cyrillic}/u.test(query);
  const keys: [string, Lang][] = [];
  for (const l of lang ? [lang] : STEMMED.filter((l) => CYRILLIC.has(l) === cyrillic)) {
    const key = stemKey(query, l);
    if (key && (lang || key.replace(/ /g, '').length >= MIN_STEM)) keys.push([key, l]);
  }
  return keys;
}

/**
 * Items known in fewer languages than this are, but for those with an Interslavic article, the ones
 * the build left out before it kept every item of the dataset (it kept 7 of the bot's languages or more).
 */
export const WELL_KNOWN = 7;

/**
 * Only redirects of lesser-known items are named so: look the stems up too. A redirect is often a
 * declined form, and one item's form can be another's: Казани is a Serbian redirect to the Kazani
 * pit killings (5 languages), and Kazan (13) in the Russian genitive. A title named so is what the
 * query means: Pomhaj Bóh, Jan Polański.
 */
export function needsStems(candidates: Candidate[]): boolean {
  return candidates.length > 0 && candidates.every((c) => c.known < WELL_KNOWN && c.matched.every((m) => m.how === 'redirect'));
}

/** Letters at the end in which the query may differ from a title and still be that title, declined. */
export const ENDING = 1;

/**
 * The query is the title with another ending of letters: Казани is Казань, declined. A stemmer cuts
 * more than an ending (алабаи, a dog breed, would be Alabama; кеметару Egypt), and drops numbers
 * (Boeing 248 would be the Boeing 247).
 */
export function declines(query: string, title: string, lang: Wiki): boolean {
  const q = fold(bare(query), lang);
  const t = fold(bare(title), lang);
  let same = 0;
  while (same < q.length && q[same] === t[same]) same++;
  const ending = /^\p{L}*$/u;
  return Math.max(q.length, t.length) - same <= ENDING && ending.test(q.slice(same)) && ending.test(t.slice(same));
}

/**
 * Beside items named so, an item found only by its stem stays only if it is known in more languages
 * than each of them and its title in that language is the query declined: Kazan before the Kazani
 * pit, and Trudla Malinkowa, typed in full, is not buried under whatever shares her stems.
 */
export function betterKnownStems(query: string, candidates: Candidate[]): Candidate[] {
  const isNamed = (c: Candidate) => c.matched.some((m) => m.how !== 'stem');
  const named = Math.max(0, ...candidates.filter(isNamed).map((c) => c.known));
  if (!named) return candidates;
  return candidates.filter(
    (c) => isNamed(c) || (c.known > named && c.matched.some((m) => c.titles[m.lang] !== undefined && declines(query, c.titles[m.lang]!, m.lang))),
  );
}

/** A title, then a stem, then a redirect: what the query names is a better match than what only points to it. */
const HOW: Match['how'][] = ['exact', 'stem', 'redirect'];
const how = (m: Match) => HOW.indexOf(m.how);

/**
 * The whole title is the query, not only the title without its bracket: Puchar UEFA, the cup, is
 * whole; Puchar UEFA (1977/1978), a season, is not. A redirect or a stem names the item itself.
 */
export function whole(matched: Match[], query: string): boolean {
  return matched.some((m) => m.how !== 'exact' || fold(m.word, m.lang) === fold(query, m.lang));
}

/** A title named so needs no redirect, nor its CC BY-SA credit: Київ is the Ukrainian title, not also a Russian redirect. */
export function titled(matched: Match[]): Match[] {
  return matched.some((m) => m.how === 'exact') ? matched.filter((m) => m.how !== 'redirect') : matched;
}

/**
 * The items to show, at most WIKI_RESULTS, each with its best match first. The item the query means
 * more surely first, by strength(): Albert Einstein, read more, before einsteinium; November 8, the cs
 * title, before October 8, which a bs redirect names so. Then the one known in more languages, a whole
 * title (the cup before its seasons), and a title before a redirect.
 */
export function rank(query: string, candidates: Candidate[], weights: Partial<Record<Wiki, number>> = {}): Candidate[] {
  return betterKnownStems(query, candidates)
    .map((c) => {
      const matched = [...c.matched].sort((a, b) => how(a) - how(b));
      return { c: { ...c, matched: titled(matched) }, whole: whole(matched, query), strength: strength(c, weights) };
    })
    .sort((a, b) => b.strength - a.strength || b.c.known - a.c.known || Number(b.whole) - Number(a.whole) || how(a.c.matched[0]) - how(b.c.matched[0]) || a.c.qid - b.c.qid)
    .slice(0, WIKI_RESULTS)
    .map(({ c }) => c);
}
