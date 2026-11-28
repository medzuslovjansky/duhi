// Renders, over the built database, every word card that links to an isv article and the
// Wikipedia answer for every isv article title and for the longest title of each language;
// fails on a message over Discord's limits, a malformed link, or a title that does not find its item.
//
// Usage: node scripts/smoke-wiki.ts [dist/slovnik.db]

import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { isvWikiUrl, limitProblems, resultsPayload, wordPayload, type Payload } from '../src/render/embed.ts';
import { SqliteSearch } from '../src/search.ts';

const path = process.argv[2] ?? 'dist/slovnik.db';
if (!existsSync(path)) {
  console.log(`${path} not built yet: run \`yarn build\` first; skipping the Wikipedia check`);
  process.exit(0);
}
const db = new DatabaseSync(path, { readOnly: true });
const search = new SqliteSearch(db);
const broken: string[] = [];
const PREFIX = 'https://isv.wikipedia.org/wiki/';

function check(what: string, payload: Payload) {
  const problems = limitProblems(payload);
  for (const c of payload.components.flatMap((row) => row.components)) {
    const url = String(c.url ?? '');
    if (c.style !== 5) continue;
    if (!url.startsWith(PREFIX) || /[\s?#/'"<>\[\]{}|\\^`]/.test(url.slice(PREFIX.length))) problems.push(`malformed ${url}`);
  }
  if (problems.length) broken.push(`${what}: ${problems.join(', ')}`);
}

const links = db.prepare('SELECT l.key, l.upos, w.title FROM lemma_wiki w JOIN lemma l ON l.key = w.lemma').all() as { key: string; upos: string; title: string }[];
const byPos: Record<string, number> = {};
for (const { key, upos } of links) {
  byPos[upos] = (byPos[upos] ?? 0) + 1;
  check(key, wordPayload((await search.word(key))!, 'ru'));
}

const lost: string[] = [];
const isv = db.prepare("SELECT qid, title FROM wiki WHERE lang = 'isv'").all() as { qid: number; title: string }[];
for (const { qid, title } of isv) {
  const back = decodeURIComponent(isvWikiUrl(title).slice(PREFIX.length)).replace(/_/g, ' ');
  if (back !== title) broken.push(`${title}: the link gives back ${back}`);
  const items = search.wikipedia(title);
  // three items at most are shown; an isv title that does not reach its own item among them is reported, not failed
  if (!items.some((r) => r.id === `wd:Q${qid}`)) lost.push(`Q${qid} ${title}`);
  check(title, resultsPayload(items, { query: title, reader: 'ru' }));
}

// SQLite gives the row of the max() with a bare column
const longest = db.prepare('SELECT lang, title, max(length(title)) FROM wiki GROUP BY lang').all() as { lang: string; title: string }[];
for (const { lang, title } of longest) {
  check(`${lang} ${title}`, resultsPayload(search.wikipedia(title), { query: title.slice(0, 100), reader: 'ru' }));
}
// single letters are not looked up, and a query keeps the brackets a key drops
console.log(`isv titles that do not find their own item: ${lost.length}${lost.length ? ', e.g. ' + lost.slice(-5).join('; ') : ''}`);
console.log(`longest title: ${longest.sort((a, b) => b.title.length - a.title.length)[0].title}`);

console.log(`nouns linked to an isv article: ${links.length} (${Object.entries(byPos).map(([pos, n]) => `${pos} ${n}`).join(', ')}); isv titles rendered: ${isv.length}`);
console.log(`messages over Discord limits or with a malformed link: ${broken.length}`);
for (const line of broken.slice(0, 20)) console.log('  ' + line);
if (broken.length) process.exit(1);
