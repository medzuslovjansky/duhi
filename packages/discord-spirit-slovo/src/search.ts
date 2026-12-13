import { DatabaseSync } from 'node:sqlite';
import { stem } from '@interslavic/stemmer';
import { bare, fold, isLang, letters, MINOR, WIKI_ORDER, type Lang, type Wiki } from './lang.ts';
import { paradigm } from './paradigm.ts';
import { STEMMED, stemKey } from './stems.ts';
import { parseQuery, type Labels, type Lemma, type Match, type Result, type Search, type Sources, type WordCard } from './search.types.ts';
import { score, type Answers } from './score.ts';
import { beatsGuess, needsStems, rank, stemKeys, type Candidate } from './wiki-rank.ts';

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
    const { words: query, where, id } = parseQuery(text);
    if (id !== undefined) return this.prepare('SELECT id FROM sense WHERE id = ?').get(id) ? [this.result(id, [])] : [];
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
    const named = wiki && matches.size === 0 ? this.wikipedia(query, lang, false) : [];
    // words that only start like the query, when it names no word, form or stem: вода is voda, not also водач
    if (matches.size === 0) {
      for (const [key, langs] of this.keys(query, lang)) {
        if (key.length >= 2) add(this.terms('exact', 'prefix', key, langs), 'prefix');
      }
    }
    // no word starts so either: a Wikipedia title named so comes before the stems (Mars); a redirect does not
    if (matches.size === 0 && named.some((r) => r.matched.some((m) => m.how === 'exact'))) return named;
    // then the stems of a translation in a living language (книгами, pisał in pl, Києві)
    if (matches.size === 0) {
      for (const [key, l] of stemKeys(query, lang)) add(this.terms('stem', '=', key, [l]), 'stem');
    }
    if (matches.size === 0) {
      for (const [key, langs] of this.keys(query, lang)) add(this.fuzzy(key, langs), 'fuzzy');
    }

    const order = [...matches.entries()]
      .map(([sense, list]) => ({
        sense,
        list: list.sort((a, b) => RANK[a.how] - RANK[b.how]),
        intelligibility: this.intelligibility(sense) ?? 0,
        frequency: this.frequency(sense),
      }))
      // best kind of match, then the sense the query names in more languages, then the more intelligible, then the more frequent word
      .sort(
        (a, b) =>
          RANK[a.list[0].how] - RANK[b.list[0].how] ||
          languages(b.list) - languages(a.list) ||
          b.intelligibility - a.intelligibility ||
          b.frequency - a.frequency ||
          a.sense - b.sense,
      )
      .slice(0, MAX_RESULTS);

    const results = order.map(({ sense, list }) => this.result(sense, list));
    // Wikipedia only when the dictionary has no word of that name, form or stem: a prefix or a guess is not an answer.
    if (!wiki || results.some((r) => RANK[r.matched[0].how] <= RANK.stem)) return results;
    // a name Wikipedia knows beats a misspelling (Krakow is the city, not krajowy), and words that start
    // like the query when it is read enough; a title found only by its stem does not beat those words
    const guess = results[0]?.matched[0];
    const titles = this.wikipedia(query, lang, guess?.how !== 'prefix');
    const found = titles.map((r) => ({ read: this.read(Number(r.id.slice(4))), matched: r.matched }));
    return titles.length && (guess?.how !== 'prefix' || beatsGuess(found, guess.lang, this.weights())) ? titles : results;
  }

  /** Wikidata items whose article title (without its bracket) or a redirect folds to the query; wiki-rank.ts orders them. */
  wikipedia(query: string, lang?: Lang, stems = true): Result[] {
    const hits = new Map<number, Match[]>();
    const add = (qid: number, match: Match) => hits.set(qid, [...(hits.get(qid) ?? []), match]);
    if (letters(bare(query)) < 2) return [];
    // a bracket is not part of a title's key (Avgust (měsec) is found as avgust)
    for (const [key, langs] of this.keys(bare(query), lang)) {
      // with a language: titles in it, redirects and minor titles in any (each kept in one language only)
      const named = langs.length ? [...langs, ...MINOR] : [];
      const langClause = named.length ? ` AND (lang IN (${named.map(() => '?').join(', ')}) OR redirect = 1)` : '';
      const rows = this
        .prepare(`SELECT qid, lang, redirect FROM wiki_key WHERE key = ?${langClause} LIMIT ${ROWS}`)
        .all(key, ...named) as { qid: number; lang: Wiki; redirect: number }[];
      for (const { qid, lang, redirect } of rows) add(qid, { lang, word: query.trim(), how: redirect ? 'redirect' : 'exact' });
    }
    // no title or redirect folds to the query: one whose stems are the query's (Krakowie is Kraków)
    if (!hits.size && stems) {
      for (const l of lang ? [lang] : STEMMED) {
        const key = stemKey(query, l);
        if (!key) continue;
        const rows = this.prepare(`SELECT qid FROM wiki_stem WHERE key = ? AND lang = ? LIMIT ${ROWS}`).all(key, l) as { qid: number }[];
        for (const { qid } of rows) add(qid, { lang: l, word: query.trim(), how: 'stem' });
      }
    }
    const labels = new Map<number, Labels>();
    const candidates = (): Candidate[] =>
      [...hits].map(([qid, matched]) => {
        const titles = labels.get(qid) ?? this.titles(qid);
        labels.set(qid, titles);
        matched = matched.map((m) => ({ ...m, word: m.how === 'exact' ? titles.find((l) => l.lang === m.lang)!.words[0] : m.word }));
        return { qid, known: titles.filter((l) => isLang(l.lang)).length, read: this.read(qid), titles: Object.fromEntries(titles.map((l) => [l.lang, l.words[0]])), matched };
      });
    // only redirects of lesser-known items are named so: the stems too, which may name a better-known one (Казани); also on the named path of find()
    if (needsStems(candidates())) {
      const named = new Set(hits.keys());
      for (const [key, l] of stemKeys(query, lang)) {
        const rows = this.prepare(`SELECT qid FROM wiki_stem WHERE key = ? AND lang = ? LIMIT ${ROWS}`).all(key, l) as { qid: number }[];
        for (const { qid } of rows) if (!named.has(qid)) add(qid, { lang: l, word: query.trim(), how: 'stem' });
      }
    }
    return rank(query, candidates(), this.weights()).map(({ qid, matched }) => ({ id: `wd:Q${qid}`, source: 'wikipedia', labels: labels.get(qid)!, matched, lemmas: [] }));
  }

  /** languageWeights() of the Wikipedias, read once */
  private weights = (): Partial<Record<Wiki, number>> =>
    (this.languageWeights ??= Object.fromEntries((this.prepare('SELECT lang, weight FROM wiki_lang').all() as { lang: Wiki; weight: number }[]).map((r) => [r.lang, r.weight])));
  private languageWeights?: Partial<Record<Wiki, number>>;

  /** How much people read an item; 0 when nobody did. */
  private read(qid: number): number {
    return (this.prepare('SELECT read FROM wiki_views WHERE qid = ?').get(qid) as { read: number } | undefined)?.read ?? 0;
  }

  /** An item's titles in WIKI_ORDER, each its own article. */
  private titles(qid: number): Labels {
    const rows = this.prepare('SELECT lang, title FROM wiki WHERE qid = ?').all(qid) as { lang: Wiki; title: string }[];
    const at = (lang: Wiki) => WIKI_ORDER.indexOf(lang);
    return rows.sort((a, b) => at(a.lang) - at(b.lang)).map(({ lang, title }) => ({ lang, words: [title], articles: [title] }));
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

  private intelligibility(sense: number): number | undefined {
    return score(this.prepare('SELECT lang, yes, dunno, no FROM vote WHERE sense = ?').all(sense) as Answers[]);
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
    const intelligibility = this.intelligibility(sense);
    return { id: `steen:${sense}`, source: 'dictionary', labels, matched, lemmas: lemmas.map(plain), ...(intelligibility === undefined ? {} : { intelligibility }) };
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
