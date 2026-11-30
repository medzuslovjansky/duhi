// Checks over the full database `yarn build` writes; skipped until it exists.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { isvWikiUrl, limitProblems, resultsPayload, wordPayload, type Payload } from './render/embed.ts';
import { WIKI_ORDER } from './lang.ts';
import { SqliteSearch } from './search.ts';

const path = new URL('../dist/slovnik.db', import.meta.url);
const skip = existsSync(path) ? false : 'dist/slovnik.db is not built: run `yarn build`';
const PREFIX = 'https://isv.wikipedia.org/wiki/';
// a masked link to an article: Unicode as it is, space as _, ( ) ? # % " encoded
const LINK = /\]\((https:\/\/[a-z-]+\.wikipedia\.org\/wiki\/[^)]*)\)/g;
const RULE = new RegExp(`^https://(${WIKI_ORDER.join('|')})\\.wikipedia\\.org/wiki/(?:[^\\s()?#%"]|%(?:28|29|3F|23|25|22))+$`, 'u');

/** Links in the messages' descriptions. */
const descriptionLinks = (payload: Payload) => [...payload.embeds.map((e) => e.description ?? '').join('\n').matchAll(LINK)].map((m) => m[1]);

function problems(payload: Payload): string[] {
  const found = limitProblems(payload);
  for (const url of descriptionLinks(payload)) if (!RULE.test(url)) found.push(`malformed ${url}`);
  for (const c of payload.components.flatMap((row) => row.components)) {
    if (c.style !== 5) continue;
    const url = String(c.url ?? '');
    if (!url.startsWith(PREFIX) || /[\s?#/'"<>\[\]{}|\\^`]/.test(url.slice(PREFIX.length))) found.push(`malformed ${url}`);
  }
  return found;
}

test('wiki eval set: each query gives what src/__fixtures__/wiki-eval.tsv expects', { skip }, async () => {
  const search = new SqliteSearch(new DatabaseSync(path, { readOnly: true }));
  const rows = readFileSync(new URL('./__fixtures__/wiki-eval.tsv', import.meta.url), 'utf8')
    .split('\n').slice(1).filter((line) => line.trim()).map((line) => line.split('\t'));
  const failures: string[] = [];
  for (const [query, lang, expected, , rank] of rows) {
    const found = await search.find(query, (lang || undefined) as never);
    const wiki = found.filter((r) => r.source === 'wikipedia');
    const strong = found.some((r) => r.source === 'dictionary' && ['exact', 'form', 'stem'].includes(r.matched[0]?.how));
    const got = wiki.length
      ? wiki.map((r) => {
          const isv = r.labels.find((l) => l.lang === 'isv')?.words[0];
          return isv ? `wiki-isv:${isv}` : `wiki-titles:${r.id.replace(/^wd:/, '')}`;
        })
      : [strong ? 'dictionary' : 'nothing'];
    const at = got.indexOf(expected) + 1;
    // an expected item must come at the row's rank or higher, first when the rank cell is empty
    const ok = expected === 'dictionary' || expected === 'nothing' ? got.join() === expected : at >= 1 && at <= (Number(rank) || 1);
    if (!ok) failures.push(`${query}${lang ? ` (${lang})` : ''}: expected ${expected}, got ${got.join(' | ')}`);
  }
  assert.deepEqual(failures, []);
});

test('every card with a Wikipedia link, and the answer for every isv title, fits Discord', { skip }, async () => {
  const db = new DatabaseSync(path, { readOnly: true });
  const search = new SqliteSearch(db);
  const broken: string[] = [];
  const check = (what: string, payload: Payload) => {
    const found = problems(payload);
    if (found.length) broken.push(`${what}: ${found.join(', ')}`);
  };

  for (const { lemma } of db.prepare('SELECT lemma FROM lemma_wiki').all() as { lemma: string }[]) {
    check(lemma, wordPayload((await search.word(lemma))!, { reader: 'ru' }));
  }
  for (const { title } of db.prepare("SELECT title FROM wiki WHERE lang = 'isv'").all() as { title: string }[]) {
    const back = decodeURIComponent(isvWikiUrl(title).slice(PREFIX.length)).replace(/_/g, ' ');
    if (back !== title) broken.push(`${title}: the link gives back ${back}`);
    check(title, resultsPayload(search.wikipedia(title), { query: title, reader: 'ru' }));
  }
  // SQLite gives the row of the max() with a bare column
  for (const { lang, title } of db.prepare('SELECT lang, title, max(length(title)) FROM wiki GROUP BY lang').all() as { lang: string; title: string }[]) {
    check(`${lang} ${title}`, resultsPayload(search.wikipedia(title), { query: title.slice(0, 100), reader: 'ru' }));
  }
  assert.deepEqual(broken, []);
});

test('every card with translations linked to Wikipedia fits Discord, and every link follows the rule', { skip }, async () => {
  const db = new DatabaseSync(path, { readOnly: true });
  const search = new SqliteSearch(db);
  const broken: string[] = [];
  let linked = 0;
  let plain = 0;
  const check = (what: string, payload: Payload) => {
    const found = problems(payload);
    if (descriptionLinks(payload).length) linked++;
    else plain++;
    if (found.length) broken.push(`${what}: ${found.join(', ')}`);
  };

  const lemmas = db.prepare('SELECT DISTINCT s.lemma FROM label_wiki w JOIN sense_lemma s ON s.sense = w.sense').all() as { lemma: string }[];
  for (const { lemma } of lemmas) check(lemma, wordPayload((await search.word(lemma))!, { reader: 'ru' }));
  const senses = db.prepare("SELECT DISTINCT l.word FROM label_wiki w JOIN label l ON l.sense = w.sense AND l.lang = 'isv' AND l.ord = 0").all() as { word: string }[];
  for (const { word } of senses) check(word, resultsPayload(await search.find(word, 'isv'), { query: word, lang: 'isv', reader: 'ru' }));
  console.log(`cards with links to Wikipedia: ${linked}; without (no linked word in the languages shown, or over a limit): ${plain}`);
  assert.deepEqual(broken, []);
});

test('no title keeps the CSV quoting of titles.tsv (""" … "")', { skip }, () => {
  const db = new DatabaseSync(path, { readOnly: true });
  assert.deepEqual(db.prepare(`SELECT lang, title FROM wiki WHERE title LIKE '%""%'`).all(), []);
});
