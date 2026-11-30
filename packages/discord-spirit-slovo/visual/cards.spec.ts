// Screenshot tests of rendered messages; baselines in visual/cards.spec.ts-snapshots/.
// `yarn test:visual` (needs `npx playwright install chromium`); accept a change with --update-snapshots.
// Not in `yarn test`: the image build has no browser.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { buildDb, parseTsv } from '../src/build-db.ts';
import { buildWiki } from '../src/build-wiki.ts';
import { resultsPayload, wordPayload, type Payload } from '../src/render/embed.ts';
import { SqliteSearch } from '../src/search.ts';
import { html } from './html.ts';

const db = new DatabaseSync(':memory:');
buildDb(parseTsv(readFileSync(new URL('../src/__fixtures__/words-sample.tsv', import.meta.url), 'utf8')), db);
const lines = (name: string) => readFileSync(new URL(`../src/__fixtures__/${name}`, import.meta.url), 'utf8').split('\n');
await buildWiki(db, lines('wiki-titles-sample.tsv'), lines('wiki-redirects-sample.tsv'));
const search = new SqliteSearch(db);
/** The longest title of the data (en, 211 characters with soft hyphens) and the longest isv one. */
const LONGEST = (db.prepare("SELECT title FROM wiki WHERE qid = 101 AND lang = 'en'").get() as { title: string }).title;

/** Name, message, and whether it is a public copy (not «Only you can see this»). */
const CASES: [string, () => Promise<Payload>, boolean?][] = [
  ['results-voda-ru', async () => resultsPayload(await search.find('вода'), { query: 'вода', reader: 'ru' })],
  ['results-spasti', async () => resultsPayload(await search.find('spasti'), { query: 'spasti', reader: 'en' })],
  ['results-nothing-pl', async () => resultsPayload(await search.find('xqzw'), { query: 'xqzw', reader: 'pl', stats: { took: 3, size: search.size } })],
  ['word-kamenj-pl', async () => wordPayload((await search.word('kamenj|NOUN'))!, { reader: 'pl' })],
  ['word-pisati-ru', async () => wordPayload((await search.word('pisati|VERB'))!, { reader: 'ru' })],
  ['word-dobry-cs', async () => wordPayload((await search.word('dobry|ADJ'))!, { reader: 'cs' })],
  // public copies: the card above names who shared them
  ['shared-results-voda-uk', async () => resultsPayload(await search.find('вода'), { query: 'вода', reader: 'uk', sharedBy: 'Jaroslav' }), true],
  ['shared-wiki-kyjiv-uk', async () => resultsPayload(await search.find('Київ kde:viki'), { query: 'Київ kde:viki', reader: 'uk', sharedBy: 'Jaroslav' }), true],
  ['shared-word-kamenj-uk', async () => wordPayload((await search.word('kamenj|NOUN'))!, { reader: 'uk', sharedBy: 'Jaroslav' }), true],
  // Wikipedia
  ['wiki-isv-krakow-pl', async () => resultsPayload(await search.find('Kraków'), { query: 'Kraków', reader: 'pl' })],
  ['wiki-titles-gdansk-pl', async () => resultsPayload(await search.find('Gdańsk'), { query: 'Gdańsk', reader: 'pl' })],
  ['wiki-redirect-dancig-ru', async () => resultsPayload(await search.find('Данциг'), { query: 'Данциг', reader: 'ru' })],
  ['word-kniga-wiki-pl', async () => wordPayload((await search.word('kniga|NOUN'))!, { reader: 'pl' })],
  ['results-kniga-wiki-pl', async () => resultsPayload(await search.find('kniga', 'isv'), { query: 'kniga', lang: 'isv', reader: 'pl' })],
  ['wiki-longest-en', async () => resultsPayload([...search.wikipedia(LONGEST), ...search.wikipedia('Млєко внутри пакета с млєком внутри пакета с млєком...')], { query: LONGEST.slice(0, 100), reader: 'en' })],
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
