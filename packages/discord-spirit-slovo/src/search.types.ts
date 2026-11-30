import type { Token } from '@interslavic/conllu';
import type { Lang } from './lang.ts';

/** Lookups the bot depends on. Implemented over a SQLite file in the image (src/search.ts). */
export interface Search {
  find(query: string, lang?: Lang): Promise<Result[]>;
  suggest(prefix: string, lang?: Lang): Promise<string[]>;
  word(lemmaKey: string): Promise<WordCard | undefined>;
  /** How many dictionary senses and Wikipedia items there are to search. */
  readonly size: Size;
}

export type Size = { dictionary: number; wikipedia: number };

/** Wikipedia items find() adds after the dictionary results, at most. */
export const WIKI_RESULTS = 3;

/** Names of one concept per language, Interslavic included. */
export type Labels = {
  lang: Lang;
  words: string[];
  /** a machine translation nobody has checked */
  unchecked?: boolean;
  /** Title of the article of that language's Wikipedia for each word, where one is known (dictionary only). */
  articles?: (string | undefined)[];
}[];

/** Where the query matched a concept; one concept can match in several words and languages. */
export interface Match {
  lang: Lang;
  word: string;
  /**
   * exact: the word itself; form: an inflected form of an Interslavic word; stem: same stem; then prefix and fuzzy.
   * Wikipedia: exact is an article title (without its disambiguation bracket); redirect is another name
   * Wikipedia redirects to the article (CC BY-SA), and its word is the query.
   */
  how: 'exact' | 'form' | 'stem' | 'prefix' | 'fuzzy' | 'redirect';
}

/**
 * A concept the query found: one dictionary row, or one Wikidata item when the dictionary has
 * nothing better than a prefix or a guess. Dictionary results always come first.
 */
export interface Result {
  /** Namespaced by source: 'steen:6997', 'wd:Q2'. */
  id: string;
  source: 'dictionary' | 'wikipedia';
  /** Dictionary: Interslavic names in standard Latin, the rest as the dictionary writes them. Wikipedia: article titles as they are. */
  labels: Labels;
  /** Best match first. */
  matched: Match[];
  /** Grammar of the Interslavic names; phrases and Wikipedia items have none. */
  lemmas: Lemma[];
}

export interface Lemma {
  /** 'oko|NOUN'; a homonym carries its number: 'spasti (2)|VERB'. */
  key: string;
  /** As the dictionary writes it (etymological spelling). */
  isv: string;
  upos: string;
  /** Steenbergen's tag: 'n.', 'v.tr. pf.'. */
  xpos: string;
  /** Principal parts from the dictionary: '(oka/očese; pl. oči)'. */
  addition: string;
  /** Title of the Interslavic Wikipedia article named like this noun, if any. */
  wiki?: string;
}

/** One CoNLL-U token per form, from @interslavic/morphology. */
export type Paradigm = Token[];

export interface WordCard {
  lemma: Lemma;
  /** Every dictionary row this lemma belongs to. */
  senses: Result[];
  paradigm: Paradigm;
}
