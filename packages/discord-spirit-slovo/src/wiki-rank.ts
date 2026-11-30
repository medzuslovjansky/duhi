// What the search keeps of the Wikipedia items it found, and in what order. Pure: search.ts gathers
// the candidates from SQL and calls this. Each rule says what it protects against.

import { fold, type Lang } from './lang.ts';
import { STEMMED, stemKey } from './stems.ts';
import { WIKI_RESULTS, type Match } from './search.types.ts';

/** A Wikidata item the query found: in how many languages it has a title, and how the query matched it. */
export type Candidate = {
  qid: number;
  /** languages with a title */
  known: number;
  /** exact: `word` is that language's title; redirect and stem: `word` is the query */
  matched: Match[];
};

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
 * The items to show, at most WIKI_RESULTS, each with its best match first. The item known in more
 * languages first: Albert Einstein, not einsteinium. Then a whole title (the cup before its seasons),
 * then a title before a redirect.
 */
export function rank(query: string, candidates: Candidate[]): Candidate[] {
  return candidates
    .map((c) => {
      const matched = [...c.matched].sort((a, b) => how(a) - how(b));
      return { c: { ...c, matched: titled(matched) }, whole: whole(matched, query) };
    })
    .sort((a, b) => b.c.known - a.c.known || Number(b.whole) - Number(a.whole) || how(a.c.matched[0]) - how(b.c.matched[0]) || a.c.qid - b.c.qid)
    .slice(0, WIKI_RESULTS)
    .map(({ c }) => c);
}
