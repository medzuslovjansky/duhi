// The sample every test builds from: 360 rows of the `words` sheet (snapshot of 2026-11-24),
// and the rows of 19 Wikidata items of interslavic/wiki-titles 2026-11-01 with some of their redirects
// (wiki-titles-sample.tsv CC0; wiki-redirects-sample.tsv CC BY-SA 4.0, from the Wikipedia dumps),
// and their views of 2026-11-01.2 (wiki-views-sample.tsv CC0), and Slovosbor's answers to the sample's rows of
// 2026-12-10 (intelligibility-sample.tsv, CC BY 4.0, the dataset interslavic/intelligibility as its build makes it).
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { buildDb, parseTsv } from '../build-db.ts';
import { buildWiki } from '../build-wiki.ts';
import { buildIntelligibility } from '../intelligibility.ts';
import { SqliteSearch } from '../search.ts';

export const rows = parseTsv(readFileSync(new URL('./words-sample.tsv', import.meta.url), 'utf8'));
export const db = new DatabaseSync(':memory:');
buildDb(rows, db);
const lines = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8').split('\n');
await buildWiki(db, lines('./wiki-titles-sample.tsv'), lines('./wiki-redirects-sample.tsv'), lines('./wiki-views-sample.tsv'));
await buildIntelligibility(db, lines('./intelligibility-sample.tsv').filter(Boolean));
db.exec("INSERT INTO meta VALUES ('dictionary-raw', '2026-11-24'), ('wiki-titles', '2026-11-01')");
export const search = new SqliteSearch(db);

/** Every row of a table as one tab-separated line, so a snapshot diff shows the rows that changed. */
export const dump = (sql: string) =>
  (db.prepare(sql).all() as Record<string, unknown>[]).map((row) => Object.values(row).join('\t'));

export const QUERIES: [string, string?][] = [
  ['вода'], ['voda'], ['vodu', 'isv'], ['vody'], ['water', 'en'], ['ključ'], ['spasti'], ['kamen'],
  ['камень'], ['pisal'], ['dobrogo'], ['bojati'], ['muzka'], ['Вода'], ['vod'], ['xqzw'], ['ⰲⱁⰴⰰ'],
];

/** Queries that reach Wikipedia: the dictionary sample has nothing better than a prefix or a guess. */
export const WIKI_QUERIES: [string, string?][] = [
  ['Kraków'], ['Krakow'], ['Gdańsk'], ['Пушкин'], ['Пушкин', 'ru'], ['Чешская Республика', 'ru'], ['ČR'],
  ['fjodor dostojevskij'], ['Mars'], ['Kijów', 'pl'], ['Данциг'], ['Puchar UEFA', 'pl'], ['Kopernik'],
];
