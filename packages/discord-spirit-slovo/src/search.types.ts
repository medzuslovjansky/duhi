import type { Token } from '@interslavic/conllu';
import type { Lang, Wiki } from './lang.ts';

/** The operator kde:viki / kde:slovnik, a word of the query of its own. */
const KDE = /^kde:(viki|slovnik)$/iu;

/** The operator id:474, a word of the query of its own: the dictionary entry with that id. */
const ID = /^id:(\d+)$/iu;

/**
 * A query's words and the source its kde: names; with none, or both named, everywhere. A misspelt kde:wiki stays a word.
 * With id: the source is the dictionary, whatever kde: says, and the id: stays in the words.
 */
export function parseQuery(text: string): { words: string; where?: 'viki' | 'slovnik'; id?: number } {
  const tokens = text.trim().split(/\s+/);
  const id = tokens.map((t) => ID.exec(t)?.[1]).find((n) => n !== undefined);
  if (id !== undefined) return { words: tokens.filter((t) => !KDE.test(t)).join(' '), where: 'slovnik', id: Number(id) };
  const named = new Set(tokens.map((t) => KDE.exec(t)?.[1].toLowerCase() as 'viki' | 'slovnik' | undefined).filter((w) => w !== undefined));
  if (!named.size) return { words: text };
  return { words: tokens.filter((t) => !KDE.test(t)).join(' '), where: named.size === 1 ? [...named][0] : undefined };
}

/** Lookups the bot depends on. Implemented over a SQLite file in the image (src/search.ts). */
export interface Search {
  /** Results of a query, which may name its source with kde: or an entry with id: (parseQuery). */
  find(query: string, lang?: Lang): Promise<Result[]>;
  suggest(prefix: string, lang?: Lang): Promise<string[]>;
  word(lemmaKey: string): Promise<WordCard | undefined>;
  /** What there is to search: the dataset tags the database was built from, and how many entries each gave. */
  readonly sources: Sources;
}

/** A source of the database: its dataset's tag (none in a database built without one), its entries. */
export type Source = { tag?: string; entries: number };
export type Sources = { dictionary: Source; wikipedia: Source };

/** Wikipedia items find() adds after the dictionary results, at most. */
export const WIKI_RESULTS = 3;

/** Names of one concept per language, Interslavic included; a Wikipedia item's also in the minor Wikipedias. */
export type Labels = {
  lang: Wiki;
  words: string[];
  /** a machine translation nobody has checked */
  unchecked?: boolean;
  /** Title of the article of that language's Wikipedia for each word, where one is known (dictionary only). */
  articles?: (string | undefined)[];
}[];

/** Where the query matched a concept; one concept can match in several words and languages. */
export interface Match {
  /** a minor Wikipedia's only for a Wikipedia item */
  lang: Wiki;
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
  /** Dictionary: names as the dictionary writes them, Interslavic ones etymological (standard() shows them). Wikipedia: article titles as they are. */
  labels: Labels;
  /** Best match first. */
  matched: Match[];
  /** Grammar of the Interslavic names; phrases and Wikipedia items have none. */
  lemmas: Lemma[];
  /** How well Slavs understand it, 0–6 as Slovosbor scores it (src/intelligibility.ts); none without answers. */
  intelligibility?: number;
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
