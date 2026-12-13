// Screenshot tests of rendered messages; baselines in visual/cards.spec.ts-snapshots/.
// `yarn test:visual` (needs `npx playwright install chromium`); accept a change with --update-snapshots.
// Not in `yarn test`: the image build has no browser.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { buildDb, parseTsv } from '../src/build-db.ts';
import { buildWiki } from '../src/build-wiki.ts';
import { buildIntelligibility } from '../src/intelligibility.ts';
import { helpPayload, resultsPayload, wordPayload, type Payload } from '../src/render/embed.ts';
import { SqliteSearch } from '../src/search.ts';
import { html } from './html.ts';

const db = new DatabaseSync(':memory:');
buildDb(parseTsv(readFileSync(new URL('../src/__fixtures__/words-sample.tsv', import.meta.url), 'utf8')), db);
const lines = (name: string) => readFileSync(new URL(`../src/__fixtures__/${name}`, import.meta.url), 'utf8').split('\n');
await buildWiki(db, lines('wiki-titles-sample.tsv'), lines('wiki-redirects-sample.tsv'), lines('wiki-views-sample.tsv'));
await buildIntelligibility(db, lines('intelligibility-sample.tsv').filter(Boolean));
db.exec("INSERT INTO meta VALUES ('dictionary-raw', '2026-11-24'), ('wiki-titles', '2026-11-01')");
const search = new SqliteSearch(db);
/** The longest title of the data (en, 211 characters with soft hyphens) and the longest isv one. */
const LONGEST = (db.prepare("SELECT title FROM wiki WHERE qid = 101 AND lang = 'en'").get() as { title: string }).title;

/** Name, message, and whether it is a public copy (not «Only you can see this»). */
const CASES: [string, () => Promise<Payload>, boolean?][] = [
  ['results-voda-ru', async () => resultsPayload(await search.find('вода'), { query: 'вода', reader: 'ru', sources: search.sources })],
  ['results-spasti', async () => resultsPayload(await search.find('spasti'), { query: 'spasti', reader: 'en', sources: search.sources })],
  ['results-nothing-pl', async () => resultsPayload(await search.find('xqzw'), { query: 'xqzw', reader: 'pl', sources: search.sources, took: 3 })],
  ['word-kamenj-pl', async () => wordPayload((await search.word('kamenj|NOUN'))!, { reader: 'pl', sources: search.sources })],
  ['word-pisati-ru', async () => wordPayload((await search.word('pisati|VERB'))!, { reader: 'ru', sources: search.sources })],
  ['word-dobry-cs', async () => wordPayload((await search.word('dobry|ADJ'))!, { reader: 'cs', sources: search.sources })],
  // the reader's language and script throughout: a Ukrainian reader who writes Cyrillic
  ['results-kamen-uk-cyrl', async () => resultsPayload(await search.find('kamen'), { query: 'kamen', reader: 'uk', script: 'cyrl', sources: search.sources })],
  ['word-kamenj-uk-cyrl', async () => wordPayload((await search.word('kamenj|NOUN'))!, { reader: 'uk', script: 'cyrl', sources: search.sources })],
  // Etimologičny, picked on the card: the dictionary's own spelling
  ['results-gledati-en-etym', async () => resultsPayload(await search.find('gledati'), { query: 'gledati', reader: 'en', script: 'etym', sources: search.sources })],
  ['word-gledati-en-etym', async () => wordPayload((await search.word('ględati|VERB'))!, { reader: 'en', script: 'etym', sources: search.sources })],
  // the gear pressed, a language picked that is not the reader's: the menus and the button that saves it
  ['results-spasti-cs-menus', async () => resultsPayload(await search.find('spasti'), { query: 'spasti', reader: 'cs', sources: search.sources, menus: 'unsaved' })],
  // public copies, in the language and script their card was shown in: the card above names who shared them
  ['shared-results-voda-uk', async () => resultsPayload(await search.find('вода'), { query: 'вода', reader: 'uk', sources: search.sources, sharedBy: 'Jaroslav' }), true],
  ['shared-wiki-kyjiv-uk', async () => resultsPayload(await search.find('Київ kde:viki'), { query: 'Київ kde:viki', reader: 'uk', sources: search.sources, sharedBy: 'Jaroslav' }), true],
  ['shared-word-kamenj-uk', async () => wordPayload((await search.word('kamenj|NOUN'))!, { reader: 'uk', sources: search.sources, sharedBy: 'Jaroslav' }), true],
  // asked for nothing: how to ask, /gledaj in Interslavic, /lookup in the client's language
  ['help-gledaj-isv', async () => helpPayload('gledaj', { reader: 'isv' })],
  ['help-gledaj-isv-cyrl-menus', async () => helpPayload('gledaj', { reader: 'isv', script: 'cyrl', menus: 'open' })],
  ['help-lookup-ru', async () => helpPayload('lookup', { reader: 'ru', locale: 'ru' })],
  // Wikipedia
  ['wiki-isv-krakow-pl', async () => resultsPayload(await search.find('Kraków'), { query: 'Kraków', reader: 'pl', sources: search.sources })],
  ['wiki-titles-gdansk-pl', async () => resultsPayload(await search.find('Gdańsk'), { query: 'Gdańsk', reader: 'pl', sources: search.sources })],
  // a minor Wikipedia's title found it; each minor title next to its kin
  ['wiki-minor-janko-sk', async () => resultsPayload(await search.find('Янко Чеман'), { query: 'Янко Чеман', reader: 'sk', sources: search.sources })],
  ['wiki-redirect-dancig-ru', async () => resultsPayload(await search.find('Данциг'), { query: 'Данциг', reader: 'ru', sources: search.sources })],
  ['word-kniga-wiki-pl', async () => wordPayload((await search.word('kniga|NOUN'))!, { reader: 'pl', sources: search.sources })],
  ['results-kniga-wiki-pl', async () => resultsPayload(await search.find('kniga', 'isv'), { query: 'kniga', lang: 'isv', reader: 'pl', sources: search.sources })],
  ['wiki-longest-en', async () => resultsPayload([...search.wikipedia(LONGEST), ...search.wikipedia('Млєко внутри пакета с млєком внутри пакета с млєком...')], { query: LONGEST.slice(0, 100), reader: 'en', sources: search.sources })],
];

// A narrow phone: on a wider screen Discord keeps embeds at their own maximum width
const WIDTH = 360;

let script = '';
test.beforeAll(async () => {
  const bundle = await build({ stdin: { contents: "import '@skyra/discord-components-core';", resolveDir: import.meta.dirname }, bundle: true, write: false, format: 'esm' });
  script = bundle.outputFiles[0].text;
});

for (const [name, payload, shared] of CASES) {
  test(name, async ({ page }) => {
    await page.setViewportSize({ width: WIDTH, height: 800 });
    await page.setContent(html(await payload(), script, !shared));
    await page.waitForFunction(() => customElements.get('discord-embed') !== undefined);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('discord-messages')).toHaveScreenshot(`${name}.png`);
  });
}
