// Adds Wikipedia titles to the lookup database, at image build time, from the dataset
// interslavic/wiki-titles on Hugging Face at the tag in datasets.json (scripts/fetch-datasets.ts downloads it).
//
// Usage: node src/build-wiki.ts <slovnik.db> [<titles.tsv> <redirects.tsv> <views.tsv>]

import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { bare, fold, isLang, isMinor, LANGS, letters, standard, type Lang, type Wiki } from './lang.ts';
import { stemKey } from './stems.ts';
import { languageWeights, popularity } from './wiki-rank.ts';
import { lemmaKey } from './vendor/migrate.cjs';
import { DATASETS, downloads } from './datasets.ts';

export const TITLES_HEADER = 'qid isv en ru be be-tarask uk rue pl csb szl cs sk hsb dsb sl hr bs sr sh mk bg cu rsk'.split(' ');
/** views.tsv: monthly views of the article in each Slavic Wikipedia; English is not counted. */
export const VIEWS_HEADER = TITLES_HEADER.filter((column) => column !== 'en');

/** The bracket each Wikipedia gives its disambiguation pages; an item with one is not kept. */
const DISAMBIGUATION = /\((disambiguation|значения|значэнні|значення|ujednoznacznienie|rozcestník|rozlišovacia stránka|razločitev|razdvojba|вишезначна одредница|појаснување|пояснение)\)$/;

/** A cell of titles.tsv: one with a `"` is CSV-quoted (`"""Weird Al"" Yankovic"`); redirects.tsv is not. */
export const unquote = (cell: string) => (/^"(.*)"$/s.test(cell) ? cell.slice(1, -1).replace(/""/g, '"') : cell);

/** Search key of a title or redirect; keys shorter than two letters are not kept. */
export function wikiKey(title: string, lang: Wiki): string | undefined {
  const key = fold(bare(title), lang);
  return letters(bare(title)) >= 2 && [...key].length >= 2 ? key : undefined;
}

/**
 * Fills wiki, wiki_key and lemma_wiki (created empty by buildDb). An item is kept when it has a
 * title in one of the bot's languages; its titles in the minor Wikipedias (MINOR) are kept beside
 * them, as keys but not stems. A redirect is dropped when its key is already a key of the same item:
 * in one of the bot's languages for theirs, so the minor Wikipedias change nothing of theirs; in any
 * language for a minor one, and so is a minor title named like one of the bot's. The Latin redirects
 * of the Serbian Wikipedia are dropped too, as they mirror its Cyrillic ones, and the Cyrillic ones of
 * the Serbo-Croatian, which mirror its Latin ones. Fills wiki_views from the views of the kept items, and wiki_lang from those of every item.
 */
export async function buildWiki(
  db: DatabaseSync,
  titles: Iterable<string> | AsyncIterable<string>,
  redirects: Iterable<string> | AsyncIterable<string>,
  views: Iterable<string> | AsyncIterable<string>,
): Promise<{
  items: number;
  disambiguation: number;
  titles: number;
  redirects: number;
  /** of them, of the minor Wikipedias */
  minor: { titles: number; redirects: number };
  links: Record<string, number>;
  labels: LabelLinks;
}> {
  db.exec('BEGIN');
  const insertTitle = db.prepare('INSERT INTO wiki VALUES (?, ?, ?)');
  const insertKey = db.prepare('INSERT OR IGNORE INTO wiki_key VALUES (?, ?, ?, ?)');
  const insertStem = db.prepare('INSERT OR IGNORE INTO wiki_stem VALUES (?, ?, ?)');
  const stemmed = (title: string, lang: Lang, qid: number) => {
    const key = stemKey(title, lang);
    if (key) insertStem.run(key, lang, qid);
  };
  const knownKey = db.prepare('SELECT 1 FROM wiki_key WHERE key = ? AND qid = ? LIMIT 1');
  const knownBotKey = db.prepare(`SELECT 1 FROM wiki_key WHERE key = ? AND qid = ? AND lang IN (${LANGS.map((l) => `'${l}'`).join(', ')}) LIMIT 1`);
  const minor = { titles: 0, redirects: 0 };
  const items = new Set<number>();
  const qidOf = (cell: string, line: number) => {
    if (!/^Q\d+$/.test(cell)) throw new Error(`line ${line}: '${cell.slice(0, 20)}' is not a Wikidata id`);
    return Number(cell.slice(1));
  };

  let header: string[] | undefined;
  let rows = 0;
  let kept = 0;
  let disambiguation = 0;
  /** Folded isv titles, whole (brackets kept), to the items that have them, with their English title. */
  const isvTitles = new Map<string, { qid: number; title: string; en: string }[]>();
  for await (const line of titles) {
    const cells = line.split('\t').map(unquote);
    if (!header) {
      header = cells;
      if (cells.join('\t') !== TITLES_HEADER.join('\t')) throw new Error(`titles.tsv header changed: ${line.slice(0, 200)}`);
      continue;
    }
    if (!line) continue;
    rows++;
    const qid = qidOf(cells[0], rows + 1);
    // every item of the dataset with an article in one of the bot's languages; the search puts the one known in more languages first
    if (!header.some((lang, i) => i > 0 && cells[i] && isLang(lang))) continue;
    if (cells.some((cell) => DISAMBIGUATION.test(cell))) {
      disambiguation++;
      continue;
    }
    items.add(qid);
    const minorTitles: [Wiki, string][] = [];
    header.forEach((lang, i) => {
      const title = cells[i];
      if (i === 0 || !title) return;
      if (isMinor(lang)) minorTitles.push([lang, title]);
      if (!isLang(lang)) return;
      insertTitle.run(qid, lang, title);
      kept++;
      const key = wikiKey(title, lang);
      if (key) insertKey.run(key, lang, qid, 0);
      stemmed(title, lang, qid);
      if (lang === 'isv') {
        const whole = fold(title, 'isv');
        isvTitles.set(whole, [...(isvTitles.get(whole) ?? []), { qid, title, en: cells[2] }]);
      }
    });
    // after the bot's languages, so a minor title named like one of theirs adds no key
    for (const [lang, title] of minorTitles) {
      insertTitle.run(qid, lang, title);
      kept++;
      minor.titles++;
      const key = wikiKey(title, lang);
      if (key && !knownKey.get(key, qid)) insertKey.run(key, lang, qid, 0);
    }
  }

  let redirectRows = 0;
  let redirectKept = 0;
  for await (const line of redirects) {
    if (!line) continue;
    redirectRows++;
    const [qid, lang, title, extra] = line.split('\t');
    if (title === undefined || extra !== undefined) throw new Error(`redirects.tsv line ${redirectRows}: not qid, lang, title`);
    const item = qidOf(qid, redirectRows);
    if (!items.has(item) || (lang === 'sr' && /\p{Script=Latin}/u.test(title)) || (lang === 'sh' && /\p{Script=Cyrillic}/u.test(title))) continue;
    if (isLang(lang)) {
      stemmed(title, lang, item);
      const key = wikiKey(title, lang);
      if (key && !knownBotKey.get(key, item) && insertKey.run(key, lang, item, 1).changes) redirectKept++;
    } else if (isMinor(lang)) {
      const key = wikiKey(title, lang);
      if (key && !knownKey.get(key, item) && insertKey.run(key, lang, item, 1).changes) {
        redirectKept++;
        minor.redirects++;
      }
    }
  }

  const insertViews = db.prepare('INSERT INTO wiki_views VALUES (?, ?)');
  let viewsHeader = false;
  let viewRows = 0;
  let viewed = 0;
  const readers: Partial<Record<Wiki, number>> = {};
  for await (const line of views) {
    if (!viewsHeader) {
      if (line !== VIEWS_HEADER.join('\t')) throw new Error(`views.tsv header changed: ${line.slice(0, 200)}`);
      viewsHeader = true;
      continue;
    }
    if (!line) continue;
    viewRows++;
    const [qid, ...cells] = line.split('\t');
    if (cells.length !== VIEWS_HEADER.length - 1 || cells.some((cell) => !/^\d*$/.test(cell))) throw new Error(`views.tsv line ${viewRows + 1}: not qid and counts`);
    const item = qidOf(qid, viewRows + 1);
    cells.forEach((cell, i) => {
      if (cell) readers[VIEWS_HEADER[i + 1] as Wiki] = (readers[VIEWS_HEADER[i + 1] as Wiki] ?? 0) + Number(cell);
    });
    if (items.has(item)) viewed += insertViews.run(item, popularity(cells.filter(Boolean).map(Number))).changes as number;
  }
  // views.tsv has a row for each item anyone read, which is nearly every item
  if (viewsHeader && viewed < items.size * 0.9) throw new Error(`views.tsv: views of ${viewed} of ${items.size} items`);
  const insertLang = db.prepare('INSERT INTO wiki_lang VALUES (?, ?)');
  if (viewsHeader) for (const [lang, weight] of Object.entries(languageWeights(readers))) insertLang.run(lang, weight!);

  // A dictionary noun whose name is an isv article title, exactly, after folding. A proper noun
  // needs nothing more; when a proper and a common noun share the name, only the proper one is
  // linked (Zemja, not zemja). A common noun is linked only when the article's English title is
  // one of the noun's English translations (klåda 'log' is not Clade, izvod 'conclusion' is not Derivative).
  const insertLink = db.prepare('INSERT INTO lemma_wiki VALUES (?, ?)');
  const english = db.prepare("SELECT l.word FROM sense_lemma s JOIN label l ON l.sense = s.sense AND l.lang = 'en' WHERE s.lemma = ?");
  const en = (text: string) => fold(bare(text), 'en');
  const nouns = db.prepare("SELECT key, isv, upos FROM lemma WHERE upos IN ('NOUN', 'PROPN')").all() as { key: string; isv: string; upos: string }[];
  const byKey = new Map<string, typeof nouns>();
  for (const lemma of nouns) {
    const key = fold(standard(lemma.isv.replace(/\s*\(\d+\)$/, '')), 'isv');
    byKey.set(key, [...(byKey.get(key) ?? []), lemma]);
  }
  const links: Record<string, number> = {};
  for (const [key, lemmas] of byKey) {
    const items = isvTitles.get(key);
    if (!items || items.length !== 1 || letters(key) < 2) continue;
    const [{ title, en: enTitle }] = items;
    const proper = lemmas.filter((l) => l.upos === 'PROPN');
    const linked = proper.length
      ? proper.length === 1 ? proper : []
      : lemmas.filter((l) => enTitle && (english.all(l.key) as { word: string }[]).some(({ word }) => en(word) === en(enTitle)));
    for (const lemma of linked) {
      insertLink.run(lemma.key, title);
      links[lemma.upos] = (links[lemma.upos] ?? 0) + 1;
    }
  }

  const labels = linkLabels(db);
  db.exec('COMMIT');
  db.exec('ANALYZE');
  return { items: items.size, disambiguation, titles: kept, redirects: redirectKept, minor, links, labels };
}

export interface LabelLinks {
  /** Translations whose key is a title or redirect of their language. */
  hit: number;
  /** Of them, keys of several articles: no link. */
  ambiguous: number;
  /** Links dropped because the sense's other languages agree on another article. */
  dropped: number;
  /** Links kept, per language. */
  kept: Record<string, number>;
}

/**
 * Links a translation in a living language to the article of its Wikipedia whose title or a
 * redirect, in that language, folds like it (the key of `term`), when exactly one article does.
 * When three or more languages of a sense link to one article and no other article is linked
 * as often, links of that sense to other articles are dropped (a film or a novel of the same name).
 * Nouns only: other words mostly meet an article of another subject (`ако` "if" → a town).
 */
function linkLabels(db: DatabaseSync): LabelLinks {
  const rows = db.prepare(
    "SELECT l.sense, l.lang, l.ord, l.word FROM label l JOIN sense s ON s.id = l.sense WHERE l.lang != 'isv' AND s.upos IN ('NOUN', 'PROPN') ORDER BY l.sense",
  ).all() as {
    sense: number; lang: Lang; ord: number; word: string;
  }[];
  const articles = db.prepare('SELECT DISTINCT qid FROM wiki_key WHERE key = ? AND lang = ? LIMIT 2');
  const titleOf = db.prepare('SELECT title FROM wiki WHERE qid = ? AND lang = ?');
  const insert = db.prepare('INSERT INTO label_wiki VALUES (?, ?, ?, ?)');
  const stats: LabelLinks = { hit: 0, ambiguous: 0, dropped: 0, kept: {} };

  let sense: { row: (typeof rows)[number]; qid: number }[] = [];
  const flush = () => {
    const languages = new Map<number, Set<string>>();
    for (const { row, qid } of sense) languages.set(qid, (languages.get(qid) ?? new Set()).add(row.lang));
    const [first, second] = [...languages.values()].map((l) => l.size).sort((a, b) => b - a);
    const majority = first >= 3 && first !== second ? [...languages].find(([, l]) => l.size === first)![0] : undefined;
    for (const { row, qid } of sense) {
      if (majority !== undefined && qid !== majority) {
        stats.dropped++;
        continue;
      }
      const { title } = titleOf.get(qid, row.lang) as { title: string };
      insert.run(row.sense, row.lang, row.ord, title);
      stats.kept[row.lang] = (stats.kept[row.lang] ?? 0) + 1;
    }
    sense = [];
  };
  for (const row of rows) {
    if (sense.length && sense[0].row.sense !== row.sense) flush();
    const key = fold(lemmaKey(row.word), row.lang);
    if (letters(key) < 2) continue;
    const found = articles.all(key, row.lang) as { qid: number }[];
    if (!found.length) continue;
    stats.hit++;
    // an article in that language: a redirect kept in another language's row is not counted here
    if (found.length > 1) stats.ambiguous++;
    else if (titleOf.get(found[0].qid, row.lang)) sense.push({ row, qid: found[0].qid });
  }
  flush();
  return stats;
}

/** Lines of a file, read only once asked for: a readline opened early drops what it reads before then. */
async function* lines(path: string) {
  yield* createInterface({ input: createReadStream(path), crlfDelay: Infinity });
}

if (import.meta.main) {
  const [, , target, titles, redirects, views] = process.argv;
  if (!target) throw new Error('usage: node src/build-wiki.ts <slovnik.db> [<titles.tsv> <redirects.tsv> <views.tsv>]');
  const db = new DatabaseSync(target);
  const counts = await buildWiki(
    db,
    lines(titles ?? join(downloads('wiki-titles'), 'titles.tsv')),
    lines(redirects ?? join(downloads('wiki-titles'), 'redirects.tsv')),
    lines(views ?? join(downloads('wiki-titles'), 'views.tsv')),
  );
  db.prepare("INSERT INTO meta VALUES ('wiki-titles', ?)").run(DATASETS['wiki-titles'].tag);
  db.exec('VACUUM');
  db.close();
  const links = Object.entries(counts.links).map(([pos, n]) => `${pos} ${n}`).join(', ');
  const { hit, ambiguous, dropped, kept } = counts.labels;
  const total = Object.values(kept).reduce((a, b) => a + b, 0);
  console.log(`translations linked to their Wikipedia: ${total} (${Object.entries(kept).map(([l, n]) => `${l} ${n}`).join(', ')}); ${hit} matched a title, ${ambiguous} of several articles, ${dropped} dropped against the sense's majority`);
  console.log(`${target}: ${counts.items} Wikipedia items (${counts.disambiguation} disambiguation pages dropped), ${counts.titles} titles, ${counts.redirects} redirects kept (of the minor Wikipedias: ${counts.minor.titles} titles, ${counts.minor.redirects} redirects); dictionary nouns linked to an isv article: ${links}`);
}
