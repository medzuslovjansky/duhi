// Checks search over the full built database: the wiki eval set (src/__fixtures__/wiki-eval.tsv;
// an expected item must come at the row's rank or higher, 1 when the rank column is empty)
// and that the dictionary part of the answers matches a baseline written before a change.
//
// Usage: node scripts/eval-wiki.ts [dist/slovnik.db] [--write-baseline <file> | --baseline <file>]

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { standard } from '../src/lang.ts';
import { resultsPayload } from '../src/render/embed.ts';
import { SqliteSearch } from '../src/search.ts';

const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const path = args[0] && !args[0].startsWith('--') ? args[0] : 'dist/slovnik.db';
if (!existsSync(path)) {
  console.log(`${path} not built yet: run \`yarn build\` first`);
  process.exit(0);
}
const db = new DatabaseSync(path, { readOnly: true });
const search = new SqliteSearch(db);
let failed = false;

/** Every 20th label of each language and the name of every lemma: a fixed sample of real queries. */
function sample(): [string, string?][] {
  const queries: [string, string?][] = [];
  const labels = db.prepare('SELECT lang, word FROM label ORDER BY lang, sense, ord').all() as { lang: string; word: string }[];
  labels.forEach(({ lang, word }, i) => i % 20 === 0 && queries.push([word], [word, lang]));
  for (const { isv } of db.prepare('SELECT isv FROM lemma ORDER BY key').all() as { isv: string }[]) {
    queries.push([standard(isv.replace(/\s*\(\d+\)$/, ''))]);
  }
  return queries;
}

const baselineOut = flag('--write-baseline');
const baselineIn = flag('--baseline');
if (baselineOut || baselineIn) {
  const answers: Record<string, string> = {};
  for (const [q, lang] of sample()) {
    const found = await search.find(q, lang as never);
    answers[`${q}\t${lang ?? ''}`] = found.filter((r) => r.source === 'dictionary').map((r) => r.id).join(' ');
  }
  if (baselineOut) {
    writeFileSync(baselineOut, JSON.stringify(answers));
    console.log(`baseline: ${Object.keys(answers).length} queries written to ${baselineOut}`);
  } else {
    const before = JSON.parse(readFileSync(baselineIn!, 'utf8')) as Record<string, string>;
    const changed = Object.keys(before).filter((k) => before[k] !== answers[k]);
    console.log(`dictionary answers: ${Object.keys(before).length} queries, ${changed.length} changed`);
    for (const k of changed.slice(0, 20)) console.log(`  ${k}: ${before[k]} -> ${answers[k]}`);
    if (changed.length) failed = true;
  }
}

if (!baselineOut) {
  // eval set: what each query should give
  const rows = readFileSync(new URL('../src/__fixtures__/wiki-eval.tsv', import.meta.url), 'utf8')
    .split('\n').slice(1).filter((l) => l.trim()).map((l) => l.split('\t'));
  let pass = 0;
  for (const [query, lang, expected, note, rankCell] of rows) {
    const found = await search.find(query, (lang || undefined) as never);
    const dict = found.filter((r) => r.source === 'dictionary');
    const wiki = found.filter((r) => r.source === 'wikipedia');
    const strong = dict.some((r) => ['exact', 'form', 'stem'].includes(r.matched[0]?.how));
    const got =
      strong && !wiki.length ? 'dictionary'
      : wiki.length ? wiki.map((r) => {
          const isv = r.labels.find((l) => l.lang === 'isv')?.words[0];
          return isv ? `wiki-isv:${isv}` : `wiki-titles:${r.id.replace(/^wd:/, '')}`;
        }).join(' | ')
      : 'nothing';
    const at = got.split(' | ').indexOf(expected) + 1;
    const ok = expected === 'dictionary' || expected === 'nothing' ? got === expected : at >= 1 && at <= (Number(rankCell) || 1);
    if (ok) pass++;
    else failed = true;
    // where the expected item is among the Wikipedia items, and whether the message has room for all of them
    const rank = at && wiki.length ? ` rank ${at}/${wiki.length}` : '';
    const shown = resultsPayload(found, { query, reader: 'ru' }).embeds.filter((e) => e.footer).length;
    const cut = shown < Math.min(wiki.length, 3) ? `, only ${shown} shown` : '';
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${query}${lang ? ` (${lang})` : ''}: expected ${expected}, got ${got}${rank}${cut}${note ? `  # ${note}` : ''}`);
  }
  console.log(`eval: ${pass}/${rows.length} pass`);
}
if (failed) process.exit(1);
