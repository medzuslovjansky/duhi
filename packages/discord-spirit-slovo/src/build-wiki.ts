// Adds Wikipedia titles to the lookup database, at image build time, from the dataset
// interslavic/wiki-titles on Hugging Face (scripts/fetch-wiki.ts downloads it).
//
// Usage: node src/build-wiki.ts <slovnik.db> [<titles.tsv> <redirects.tsv>]

import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { bare, fold, isLang, letters, standard, type Lang } from './lang.ts';

/** The publication the image reads: a tag of the dataset, never `main`, with the sha256 its MANIFEST.tsv gives. */
export const WIKI = {
  base: 'https://huggingface.co/datasets/interslavic/wiki-titles/resolve/2026-11-01/data',
  tag: '2026-11-01',
  files: {
    titles: { name: 'titles.tsv', licence: 'CC0-1.0', sha256: '77c104e1810d80c5730cf2f278cb72060723812f16c6b8452c50db05b290b1e8' },
    redirects: { name: 'redirects.tsv', licence: 'CC-BY-SA-4.0', sha256: '0e3bf6dd9086ff250dfa142996db4c1df5c40f7a6441353feeb376acdee8d4fb' },
  },
  /** Downloads are kept out of dist/, so they do not end up in the image. */
  dir: join(tmpdir(), 'slovo-wiki-titles', '2026-11-01'),
} as const;

export const TITLES_HEADER = 'qid isv en ru be be-tarask uk rue pl csb szl cs sk hsb dsb sl hr bs sr sh mk bg cu rsk'.split(' ');

/**
 * Items kept: those with an article in at least this many of the bot's 13 languages, or in
 * Interslavic. A measure of how known a subject is; it keeps the database within its size budget
 * (README, "Where the data comes from"): 7 keeps 143 thousand of 396 thousand items.
 */
export const MIN_LANGS = 7;

/** The bracket each Wikipedia gives its disambiguation pages; an item with one is not kept. */
const DISAMBIGUATION = /\((disambiguation|значения|значэнні|значення|ujednoznacznienie|rozcestník|rozlišovacia stránka|razločitev|razdvojba|вишезначна одредница|појаснување|пояснение)\)$/;

/** Search key of a title or redirect; keys shorter than two letters are not kept. */
export function wikiKey(title: string, lang: Lang): string | undefined {
  const key = fold(bare(title), lang);
  return letters(bare(title)) >= 2 && [...key].length >= 2 ? key : undefined;
}

/**
 * Fills wiki, wiki_key and lemma_wiki (created empty by buildDb). Only the bot's languages
 * are kept; the Serbo-Croatian and the other Wikipedias are dropped. A redirect is dropped when
 * its key is already a key of the same item in any language, and so are the Latin redirects of
 * the Serbian Wikipedia, which mirror its Cyrillic ones.
 */
export async function buildWiki(
  db: DatabaseSync,
  titles: Iterable<string> | AsyncIterable<string>,
  redirects: Iterable<string> | AsyncIterable<string>,
): Promise<{ items: number; disambiguation: number; titles: number; redirects: number; links: Record<string, number> }> {
  db.exec('BEGIN');
  const insertTitle = db.prepare('INSERT INTO wiki VALUES (?, ?, ?)');
  const insertKey = db.prepare('INSERT OR IGNORE INTO wiki_key VALUES (?, ?, ?, ?)');
  const knownKey = db.prepare('SELECT 1 FROM wiki_key WHERE key = ? AND qid = ? LIMIT 1');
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
    const cells = line.split('\t');
    if (!header) {
      header = cells;
      if (cells.join('\t') !== TITLES_HEADER.join('\t')) throw new Error(`titles.tsv header changed: ${line.slice(0, 200)}`);
      continue;
    }
    if (!line) continue;
    rows++;
    const qid = qidOf(cells[0], rows + 1);
    const langs = header.filter((lang, i) => i > 0 && cells[i] && isLang(lang)).length;
    if (langs < MIN_LANGS && !cells[1]) continue;
    if (cells.some((cell) => DISAMBIGUATION.test(cell))) {
      disambiguation++;
      continue;
    }
    items.add(qid);
    header.forEach((lang, i) => {
      const title = cells[i];
      if (i === 0 || !title || !isLang(lang)) return;
      insertTitle.run(qid, lang, title);
      kept++;
      const key = wikiKey(title, lang);
      if (key) insertKey.run(key, lang, qid, 0);
      if (lang === 'isv') {
        const whole = fold(title, 'isv');
        isvTitles.set(whole, [...(isvTitles.get(whole) ?? []), { qid, title, en: cells[2] }]);
      }
    });
  }

  let redirectRows = 0;
  let redirectKept = 0;
  for await (const line of redirects) {
    if (!line) continue;
    redirectRows++;
    const [qid, lang, title, extra] = line.split('\t');
    if (title === undefined || extra !== undefined) throw new Error(`redirects.tsv line ${redirectRows}: not qid, lang, title`);
    const item = qidOf(qid, redirectRows);
    if (!isLang(lang) || !items.has(item) || (lang === 'sr' && /\p{Script=Latin}/u.test(title))) continue;
    const key = wikiKey(title, lang);
    if (key && !knownKey.get(key, item) && insertKey.run(key, lang, item, 1).changes) redirectKept++;
  }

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

  db.exec('COMMIT');
  db.exec('ANALYZE');
  return { items: items.size, disambiguation, titles: kept, redirects: redirectKept, links };
}

/** Lines of a file, read only once asked for: a readline opened early drops what it reads before then. */
async function* lines(path: string) {
  yield* createInterface({ input: createReadStream(path), crlfDelay: Infinity });
}

if (import.meta.main) {
  const [, , target, titles, redirects] = process.argv;
  if (!target) throw new Error('usage: node src/build-wiki.ts <slovnik.db> [<titles.tsv> <redirects.tsv>]');
  const db = new DatabaseSync(target);
  const counts = await buildWiki(
    db,
    lines(titles ?? join(WIKI.dir, WIKI.files.titles.name)),
    lines(redirects ?? join(WIKI.dir, WIKI.files.redirects.name)),
  );
  db.exec('VACUUM');
  db.close();
  const links = Object.entries(counts.links).map(([pos, n]) => `${pos} ${n}`).join(', ');
  console.log(`${target}: ${counts.items} Wikipedia items (${counts.disambiguation} disambiguation pages dropped), ${counts.titles} titles, ${counts.redirects} redirects kept; dictionary nouns linked to an isv article: ${links}`);
}
