import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from './build-db.ts';
import { buildWiki, TITLES_HEADER, unquote, VIEWS_HEADER } from './build-wiki.ts';
import { migrate } from './vendor/migrate.cjs';
import { db, dump, rows } from './__fixtures__/sample.ts';

// Input of the packer: what migrate() makes of the sample.
test('migrate: lemmas and the rewritten isv column', (t) => {
  const { words, lemmas, issues } = migrate(rows);
  const isv = words[0].indexOf('isv');
  const upos = words[0].indexOf('upos');
  t.assert.snapshot({
    lemmas: lemmas.map((row) => row.slice(0, 5).join('\t')),
    words: words.slice(1).map((row) => `${row[0]}\t${row[isv]}\t${row[upos]}`),
    issues: issues.map((issue) => `${issue.kind}\t${issue.id}`),
  });
});

// Output of the packer: the tables the bot reads.
test('tables', (t) => {
  t.assert.snapshot({
    sense: dump('SELECT * FROM sense ORDER BY id'),
    lemma: dump('SELECT * FROM lemma ORDER BY key'),
    sense_lemma: dump('SELECT * FROM sense_lemma ORDER BY sense, ord'),
    label: dump('SELECT * FROM label ORDER BY sense, lang, ord'),
    // terms of a few senses: the whole sample's index is too long to read in a diff
    term: dump(
      'SELECT * FROM term WHERE sense IN (SELECT sense FROM sense_lemma WHERE lemma IN ' +
        "('voda|NOUN', 'kamenj|NOUN', 'pisati|VERB', 'dobry|ADJ', 'spasti (1)|VERB')) ORDER BY sense, how, key, lang, word",
    ),
  });
});

test('every sense with a part of speech has its lemmas', () => {
  const orphans = db
    .prepare("SELECT id FROM sense s WHERE upos != '' AND NOT EXISTS (SELECT 1 FROM sense_lemma x WHERE x.sense = s.id)")
    .all();
  assert.deepEqual(orphans, []);
});

test('a leading ! marks an unchecked translation', () => {
  const unchecked = db.prepare("SELECT word FROM label WHERE sense = 198 AND lang = 'sl'").get() as { word: string };
  assert.equal(unchecked.word, 'glasba');
  assert.equal((db.prepare("SELECT checked FROM label WHERE sense = 198 AND lang = 'sl'").get() as { checked: number }).checked, 0);
});

test('wiki tables', (t) => {
  t.assert.snapshot({
    wiki: dump('SELECT * FROM wiki WHERE qid IN (213, 1792) ORDER BY qid, lang'),
    wiki_key: dump('SELECT * FROM wiki_key WHERE qid IN (213, 1792) ORDER BY qid, redirect, lang, key'),
    lemma_wiki: dump('SELECT * FROM lemma_wiki ORDER BY lemma'),
  });
});

const BOT = "('isv','en','ru','be','uk','pl','cs','sk','sl','hr','sr','mk','bg')";

test('dropped from Wikipedia: disambiguation pages, Latin redirects of sr, Cyrillic of sh, keys that repeat a key of the item', () => {
  assert.deepEqual(dump('SELECT title FROM wiki WHERE qid = 416308'), [], 'Kopernik (disambiguation)');
  assert.deepEqual(dump("SELECT key FROM wiki_key WHERE lang = 'sr' AND redirect = 1 AND key GLOB '*[a-z]*'"), []);
  assert.deepEqual(dump("SELECT key FROM wiki_key WHERE lang = 'sh' AND redirect = 1"), ['knjige'], 'not Град, a mirror; Mars is a key already');
  // the bot's languages as if there were no minor Wikipedias
  assert.deepEqual(dump(`SELECT key, qid FROM wiki_key WHERE lang IN ${BOT} GROUP BY key, qid HAVING count(*) > 1 AND sum(redirect) > 0`), []);
  // a minor key, title or redirect, is no title of its item nor another minor key (a bot redirect may repeat it: cs Gdunsk, csb Gduńsk)
  const other = `SELECT m.key FROM wiki_key m JOIN wiki_key o ON o.key = m.key AND o.qid = m.qid AND o.lang != m.lang WHERE m.lang NOT IN ${BOT}`;
  assert.deepEqual(dump(`${other} AND (o.redirect = 0 OR o.lang NOT IN ${BOT})`), []);
  assert.deepEqual(dump(`SELECT DISTINCT lang FROM wiki_stem WHERE lang NOT IN ${BOT}`), [], 'no stems');
});

test('a titles.tsv cell with a quote is CSV-quoted: stored without the quoting', () => {
  assert.equal(unquote('"""Weird Al"" Yankovic"'), '"Weird Al" Yankovic');
  assert.equal(unquote('Mars'), 'Mars');
});

test('a changed dataset fails the build', async () => {
  const header = TITLES_HEADER.join('\t');
  const fresh = () => {
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    return db;
  };
  await assert.rejects(buildWiki(fresh(), ['qid\tisv\ten'], [], []), /header changed/);
  await assert.rejects(buildWiki(fresh(), [header], ['<html>'], []), /not qid, lang, title/);
  const views = VIEWS_HEADER.join('\t');
  await assert.rejects(buildWiki(fresh(), [header], [], [header]), /views.tsv header changed/);
  await assert.rejects(buildWiki(fresh(), [header], [], [views, 'Q1\t1,5']), /not qid and counts/);
  const q1 = TITLES_HEADER.map((c) => (c === 'qid' ? 'Q1' : c === 'pl' ? 'Kraków' : '')).join('\t');
  await assert.rejects(buildWiki(fresh(), [header, q1], [], [views]), /views of 0 of 1 items/);
});

test('the views of each kept item, as popularity()', async () => {
  const wiki = new DatabaseSync(':memory:');
  wiki.exec(SCHEMA);
  const row = (qid: string, column: string, value: string) => [qid, ...VIEWS_HEADER.slice(1).map((c) => (c === column ? value : ''))].join('\t');
  const kraków = TITLES_HEADER.map((c) => (c === 'qid' ? 'Q1' : c === 'pl' ? 'Kraków' : '')).join('\t');
  await buildWiki(wiki, [TITLES_HEADER.join('\t'), kraków], [], [VIEWS_HEADER.join('\t'), row('Q1', 'pl', '300'), row('Q2', 'pl', '300')]);
  assert.deepEqual(wiki.prepare('SELECT qid, read FROM wiki_views').all().map((r) => [r.qid, r.read]), [[1, 2]], 'Q2 is not kept');
});

test('a translation links to the one article of its name in its language, unless the sense agrees on another', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const label = db.prepare('INSERT INTO label VALUES (?, ?, ?, ?, 1)');
  // sense 1: steel; sense 2: a word two articles of cs are named after; sense 3: a verb named like the article
  const sense = db.prepare('INSERT INTO sense VALUES (?, ?, ?)');
  sense.run(1, 'n.', 'NOUN');
  sense.run(2, 'n.', 'NOUN');
  sense.run(3, 'v.', 'VERB');
  for (const [lang, word] of [['en', 'steel'], ['ru', 'сталь'], ['uk', 'сталь'], ['pl', 'stal']]) label.run(1, lang, 0, word);
  label.run(2, 'cs', 0, 'ocel');
  label.run(3, 'en', 0, 'steel');
  const header = TITLES_HEADER.join('\t');
  const row = (qid: string, cells: Record<string, string>) => TITLES_HEADER.map((c) => (c === 'qid' ? qid : (cells[c] ?? ''))).join('\t');
  await buildWiki(db, [
    header,
    row('Q1', { isv: 'Stalj', en: 'Steel', ru: 'Сталь', uk: 'Сталь', cs: 'Ocel' }),
    row('Q2', { isv: 'Stal (film)', pl: 'Stal' }),
    row('Q3', { isv: 'Ocel (film)', cs: 'Ocel (film)' }),
  ], [], []);
  const links = db.prepare('SELECT sense, lang, title FROM label_wiki ORDER BY sense, lang').all().map((r) => `${r.sense} ${r.lang} ${r.title}`);
  // pl stal is only the film: dropped, three languages agree on Steel; cs ocel names two articles: no link; a verb: no link
  assert.deepEqual(links, ['1 en Steel', '1 ru Сталь', '1 uk Сталь']);
});
