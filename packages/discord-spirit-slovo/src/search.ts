import { DatabaseSync } from 'node:sqlite';
import { stem } from '@interslavic/stemmer';
import { bare, fold, LANGS, letters, type Lang } from './lang.ts';
import { paradigm } from './paradigm.ts';
import { STEMMED, stemKey } from './stems.ts';
import { parseQuery, WIKI_RESULTS, type Labels, type Lemma, type Match, type Result, type Search, type Sources, type WordCard } from './search.types.ts';

/** The living languages written in Cyrillic. */
const CYRILLIC = new Set<Lang>(['ru', 'be', 'uk', 'mk', 'bg', 'sr']);

const RANK: Record<Match['how'], number> = { exact: 0, form: 1, stem: 2, prefix: 3, fuzzy: 4, redirect: 5 };
const MAX_RESULTS = 25;
const MAX_SUGGESTIONS = 25;
/** Rows read per kind of match. */
const ROWS = 200;

type TermRow = { sense: number; lang: Lang; word: string };

/** `Search` over the SQLite file src/build-db.ts writes. */
export class SqliteSearch implements Search {
  private db: DatabaseSync;
  /** Every SQL text this instance has run, so a test can check each one's query plan. */
  readonly statements = new Set<string>();

  /** Counted once, at start (about 70 ms over the whole wiki table), not per lookup. */
  readonly sources: Sources;

  constructor(db: string | DatabaseSync) {
    this.db = typeof db === 'string' ? new DatabaseSync(db, { readOnly: true }) : db;
    const one = (sql: string) => this.db.prepare(sql).get() as { value?: string | number } | undefined;
    const tag = (dataset: string) => one(`SELECT tag AS value FROM meta WHERE dataset = '${dataset}'`)?.value as string | undefined;
    this.sources = {
      dictionary: { tag: tag('dictionary-raw'), entries: one('SELECT COUNT(*) AS value FROM sense')!.value as number },
      wikipedia: { tag: tag('wiki-titles'), entries: one('SELECT COUNT(DISTINCT qid) AS value FROM wiki')!.value as number },
    };
  }

  private prepare(sql: string) {
    this.statements.add(sql);
    return this.db.prepare(sql);
  }

  async find(text: string, lang?: Lang): Promise<Result[]> {
    const { words: query, where } = parseQuery(text);
    if (where === 'viki') return this.wikipedia(query, lang);
    const wiki = where !== 'slovnik';
    const matches = new Map<number, Match[]>();
    const add = (rows: TermRow[], how: Match['how']) => {
      for (const { sense, lang, word } of rows) {
        const list = matches.get(sense) ?? [];
        if (!list.some((m) => m.lang === lang && m.word === word)) list.push({ lang, word, how });
        matches.set(sense, list);
      }
    };

    for (const [key, langs] of this.keys(query, lang)) {
      add(this.terms('exact', '=', key, langs), 'exact');
      const isv = langs.length === 0 || langs.includes('isv');
      if (isv) add(this.terms('form', '=', key, ['isv']), 'form');
      if (isv && !key.includes(' ')) add(this.terms('stem', '=', stem(key), ['isv']), 'stem');
    }
    // nothing named so: a Wikipedia title named so comes first (Mars)
    if (wiki && matches.size === 0) {
      const named = this.wikipedia(query, lang, false);
      if (named.length) return named;
    }
    // words that only start like the query, when it names no word, form or stem: вода is voda, not also водач
    if (matches.size === 0) {
      for (const [key, langs] of this.keys(query, lang)) {
        if (key.length >= 2) add(this.terms('exact', 'prefix', key, langs), 'prefix');
      }
    }
    // then the stems of a translation in a living language (книгами, pisał in pl, Києві); with no
    // language named, only the languages of the query's script and stems of four letters or more:
    // eleven stemmers on one word cut it short somewhere (Казани is kaz in Serbian)
    if (matches.size === 0) {
      const cyrillic = /\p{Script=Cyrillic}/u.test(query);
      for (const l of lang ? [lang] : STEMMED.filter((l) => CYRILLIC.has(l) === cyrillic)) {
        const key = stemKey(query, l);
        if (key && (lang || key.replace(/ /g, '').length >= 4)) add(this.terms('stem', '=', key, [l]), 'stem');
      }
    }
    if (matches.size === 0) {
      for (const [key, langs] of this.keys(query, lang)) add(this.fuzzy(key, langs), 'fuzzy');
    }

    const order = [...matches.entries()]
      .map(([sense, list]) => ({
        sense,
        list: list.sort((a, b) => RANK[a.how] - RANK[b.how]),
        frequency: this.frequency(sense),
      }))
      // best kind of match, then the sense the query names in more languages, then the more frequent word
      .sort(
        (a, b) =>
          RANK[a.list[0].how] - RANK[b.list[0].how] ||
          languages(b.list) - languages(a.list) ||
          b.frequency - a.frequency ||
          a.sense - b.sense,
      )
      .slice(0, MAX_RESULTS);

    const results = order.map(({ sense, list }) => this.result(sense, list));
    // Wikipedia only when the dictionary has no word of that name, form or stem: a prefix or a guess is not an answer.
    if (!wiki || results.some((r) => RANK[r.matched[0].how] <= RANK.stem)) return results;
    // a name Wikipedia knows beats the dictionary's guesses: Krakow is the city, not krajowy or kratko
    // ...but a title found only by its stem does not beat words that start like the query
    const titles = this.wikipedia(query, lang, results[0]?.matched[0].how !== 'prefix');
    return titles.length ? titles : results;
  }

  /** Wikidata items whose article title (without its bracket) or a redirect folds to the query. */
  wikipedia(query: string, lang?: Lang, stems = true): Result[] {
    const hits = new Map<number, Match[]>();
    if (letters(bare(query)) < 2) return [];
    // a bracket is not part of a title's key (Avgust (měsec) is found as avgust)
    for (const [key, langs] of this.keys(bare(query), lang)) {
      // with a language: titles in it, redirects in any (a redirect is kept in one language only)
      const langClause = langs.length ? ` AND (lang IN (${langs.map(() => '?').join(', ')}) OR redirect = 1)` : '';
      const rows = this
        .prepare(`SELECT qid, lang, redirect FROM wiki_key WHERE key = ?${langClause} LIMIT ${ROWS}`)
        .all(key, ...langs) as { qid: number; lang: Lang; redirect: number }[];
      for (const { qid, lang, redirect } of rows) {
        const list = hits.get(qid) ?? [];
        list.push({ lang, word: query.trim(), how: redirect ? 'redirect' : 'exact' });
        hits.set(qid, list);
      }
    }
    // no title or redirect folds to the query: one whose stems are the query's (Krakowie is Kraków)
    if (!hits.size && stems) {
      for (const l of lang ? [lang] : STEMMED) {
        const key = stemKey(query, l);
        if (!key) continue;
        const rows = this.prepare(`SELECT qid FROM wiki_stem WHERE key = ? AND lang = ? LIMIT ${ROWS}`).all(key, l) as { qid: number }[];
        for (const { qid } of rows) hits.set(qid, [...(hits.get(qid) ?? []), { lang: l, word: query.trim(), how: 'stem' }]);
      }
    }
    const items = [...hits].map(([qid, matched]) => {
      const rows = this.prepare('SELECT lang, title FROM wiki WHERE qid = ?').all(qid) as { lang: Lang; title: string }[];
      const labels: Labels = rows
        .sort((a, b) => LANGS.indexOf(a.lang) - LANGS.indexOf(b.lang))
        // each title is its own article
        .map(({ lang, title }) => ({ lang, words: [title], articles: [title] }));
      matched = matched.sort((a, b) => RANK[a.how] - RANK[b.how]).map((m) => ({ ...m, word: m.how === 'exact' ? labels.find((l) => l.lang === m.lang)!.words[0] : m.word }));
      // a whole title (Puchar UEFA) above one matched only without its bracket (Puchar UEFA (1977/1978))
      const whole = matched.some((m) => m.how !== 'exact' || fold(m.word, m.lang) === fold(query, m.lang));
      // a title named so needs no redirect, nor its CC BY-SA: Київ is the Ukrainian title, not also a Russian redirect
      if (matched.some((m) => m.how === 'exact')) matched = matched.filter((m) => m.how !== 'redirect');
      return { qid, whole, result: { id: `wd:Q${qid}`, source: 'wikipedia' as const, labels, matched, lemmas: [] } };
    });
    // the item known in more languages first (Albert Einstein, not einsteinium), then a whole title,
    // then a title before a redirect
    return items
      .sort(
        (a, b) =>
          b.result.labels.length - a.result.labels.length ||
          Number(b.whole) - Number(a.whole) ||
          RANK[a.result.matched[0].how] - RANK[b.result.matched[0].how] ||
          a.qid - b.qid,
      )
      .slice(0, WIKI_RESULTS)
      .map((item) => item.result);
  }

  async suggest(prefix: string, lang?: Lang): Promise<string[]> {
    const words = new Set<string>();
    for (const [key, langs] of this.keys(prefix, lang)) {
      if (!key) continue;
      for (const { word } of this.terms('exact', 'prefix', key, langs)) {
        words.add(word.slice(0, 100));
      }
    }
    return [...words].slice(0, MAX_SUGGESTIONS);
  }

  async word(lemmaKey: string): Promise<WordCard | undefined> {
    const lemma = this
      .prepare('SELECT l.key, l.isv, l.upos, l.xpos, l.addition, w.title AS wiki FROM lemma l LEFT JOIN lemma_wiki w ON w.lemma = l.key WHERE l.key = ?')
      .get(lemmaKey) as Lemma | undefined;
    if (!lemma) return undefined;
    const senses = this.prepare('SELECT sense FROM sense_lemma WHERE lemma = ? ORDER BY sense').all(lemmaKey) as {
      sense: number;
    }[];
    return {
      lemma: plain(lemma),
      senses: senses.map(({ sense }) => this.result(sense, [])),
      paradigm: paradigm(lemma),
    };
  }

  /**
   * Search keys per group of languages. A query not written in Latin letters (вода)
   * looks in the other languages first.
   */
  private keys(query: string, lang?: Lang): [string, Lang[]][] {
    if (lang) return [[fold(query, lang), [lang]]];
    const isv = fold(query, 'isv');
    const other = fold(query, 'en');
    if (isv === other) return [[isv, []]];
    const groups: [string, Lang[]][] = [[isv, ['isv']], [other, []]];
    return /\p{Script=Latin}/u.test(query) ? groups : groups.reverse();
  }

  /** Term rows by exact key or key prefix; an empty language list means every language. */
  private terms(how: 'exact' | 'form' | 'stem', op: '=' | 'prefix', key: string, langs: Lang[]): TermRow[] {
    const where = op === '=' ? 'key = ?' : 'key >= ? AND key < ?';
    const keyArgs = op === '=' ? [key] : [key, key + '\u{10FFFF}'];
    const langClause = langs.length ? ` AND lang IN (${langs.map(() => '?').join(', ')})` : '';
    const order = op === 'prefix' ? ' ORDER BY length(key), key' : '';
    return this
      .prepare(`SELECT sense, lang, word FROM term WHERE how = ? AND ${where}${langClause}${order} LIMIT ${ROWS}`)
      .all(how, ...keyArgs, ...langs) as TermRow[];
  }

  /** Words one or two edits away, among those that start with the same two letters. */
  private fuzzy(key: string, langs: Lang[]): TermRow[] {
    if (key.length < 4) return [];
    const limit = key.length < 6 ? 1 : 2;
    const candidates = this
      .prepare(
        `SELECT sense, lang, word, key FROM term WHERE how = 'exact' AND key >= ? AND key < ?` +
          (langs.length ? ` AND lang IN (${langs.map(() => '?').join(', ')})` : '') +
          ' LIMIT 20000',
      )
      .all(key.slice(0, 2), key.slice(0, 2) + '\u{10FFFF}', ...langs) as (TermRow & { key: string })[];
    return candidates.filter((row) => Math.abs(row.key.length - key.length) <= limit && distance(row.key, key) <= limit).slice(0, ROWS);
  }

  private frequency(sense: number): number {
    const row = this
      .prepare('SELECT max(l.frequency) AS f FROM sense_lemma s JOIN lemma l ON l.key = s.lemma WHERE s.sense = ?')
      .get(sense) as { f: number | null };
    return row.f ?? 0;
  }

  private result(sense: number, matched: Match[]): Result {
    const rows = this
      .prepare(
        'SELECT l.lang, l.word, l.checked, w.title FROM label l ' +
          'LEFT JOIN label_wiki w ON w.sense = l.sense AND w.lang = l.lang AND w.ord = l.ord WHERE l.sense = ? ORDER BY l.lang, l.ord',
      )
      .all(sense) as { lang: Lang; word: string; checked: number; title: string | null }[];
    const labels: Labels = [];
    for (const { lang, word, checked, title } of rows) {
      const entry = labels.find((l) => l.lang === lang) ?? (labels.push({ lang, words: [] }), labels.at(-1)!);
      if (title) (entry.articles ??= [])[entry.words.length] = title;
      entry.words.push(word);
      if (!checked) entry.unchecked = true;
    }
    const lemmas = this
      .prepare(
        'SELECT l.key, l.isv, l.upos, l.xpos, l.addition, w.title AS wiki FROM sense_lemma s JOIN lemma l ON l.key = s.lemma ' +
          'LEFT JOIN lemma_wiki w ON w.lemma = l.key WHERE s.sense = ? ORDER BY s.ord',
      )
      .all(sense) as unknown as Lemma[];
    return { id: `steen:${sense}`, source: 'dictionary', labels, matched, lemmas: lemmas.map(plain) };
  }
}

/** A lemma row as a plain object, without `wiki` when the noun has no article. */
function plain({ wiki, ...lemma }: Lemma): Lemma {
  return wiki ? { ...lemma, wiki } : { ...lemma };
}

/** Number of languages with the best kind of match. */
function languages(list: Match[]): number {
  return new Set(list.filter((m) => m.how === list[0].how).map((m) => m.lang)).size;
}

/** Levenshtein. */
export function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
