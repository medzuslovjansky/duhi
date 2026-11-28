import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isvWikiUrl, limitProblems, resultsPayload, wordPayload, type Payload } from './render/embed.ts';
import type { Result } from './search.types.ts';
import { db, QUERIES, search, WIKI_QUERIES } from './__fixtures__/sample.ts';

test('messages', async (t) => {
  const messages: Record<string, unknown> = {};
  for (const q of ['вода', 'spasti', 'xqzw']) messages[`results ${q}`] = resultsPayload(await search.find(q), { query: q, reader: 'ru' });
  for (const key of ['kamenj|NOUN', 'pisati|VERB', 'dobry|ADJ', 'on|PRON']) {
    const card = await search.word(key);
    if (card) messages[`word ${key}`] = wordPayload(card, 'pl');
  }
  t.assert.snapshot(messages);
});

test('unchecked translations are in italics', async () => {
  const [muzika] = await search.find('muzika', 'isv');
  assert.match(resultsPayload([muzika], { query: 'muzika' }).embeds[0].description!, /`sl` \*glasba\*/);
});

test('within Discord limits for every query and every lemma of the sample', async () => {
  for (const [q, lang] of [...QUERIES, ...WIKI_QUERIES]) {
    for (const reader of [undefined, 'ru', 'pl'] as const) {
      assert.deepEqual(limitProblems(resultsPayload(await search.find(q, lang as never), { query: q, reader })), [], q);
    }
  }
  for (const { key } of db.prepare('SELECT key FROM lemma').all() as { key: string }[]) {
    assert.deepEqual(limitProblems(wordPayload((await search.word(key))!, 'ru')), [], key);
  }
});

test('overlong data is cut, not sent', () => {
  const long = 'w'.repeat(3000);
  const result: Result = {
    id: 'steen:1',
    source: 'dictionary',
    labels: [{ lang: 'isv', words: [long] }, ...(['en', 'ru', 'pl', 'cs'] as const).map((lang) => ({ lang, words: [long, long] }))],
    matched: [{ lang: 'en', word: long, how: 'exact' }],
    lemmas: [],
  };
  const payload = resultsPayload(Array(10).fill(result), { query: 'q'.repeat(200) });
  assert.deepEqual(limitProblems(payload), []);
  assert.equal(payload.components.length, 0, 'no share button when the query does not fit custom_id');
});

test('mentions are never parsed', async () => {
  assert.deepEqual(resultsPayload(await search.find('@everyone'), { query: '@everyone' }).allowed_mentions, { parse: [] });
});

const links = (payload: Payload) =>
  payload.components.flatMap((row) => row.components).filter((c) => c.style === 5).map((c) => `${c.label} ${c.url}`);

test('Wikipedia messages', async (t) => {
  const messages: Record<string, unknown> = {};
  for (const q of ['Kraków', 'Gdańsk', 'Данциг', 'Mars']) messages[`results ${q}`] = resultsPayload(await search.find(q), { query: q, reader: 'ru' });
  messages['word kniga|NOUN'] = wordPayload((await search.word('kniga|NOUN'))!, 'pl');
  t.assert.snapshot(messages);
});

test('nothing in the dictionary: said so, then Wikipedia, labelled and attributed', async () => {
  const payload = resultsPayload(await search.find('Данциг'), { query: 'Данциг', reader: 'pl' });
  assert.equal(payload.content, '**V slovniku ničto ne je najdeno**', 'not "nothing found, try another word"');
  assert.notEqual(payload.embeds[0].color, undefined, 'not coloured like a dictionary entry');
  assert.match(payload.embeds[0].description!, /^\*Vikipedija\*/);
  assert.match(payload.embeds[0].footer!.text, /CC BY-SA 4\.0/, 'a redirect is CC BY-SA');
  assert.doesNotMatch(resultsPayload(await search.find('Gdańsk'), { query: 'Gdańsk' }).embeds[0].footer!.text, /BY-SA/);
  assert.deepEqual(links(payload), [], 'Gdańsk has no isv article: no link, no invented isv name');
  assert.equal(payload.embeds[0].title, '[ru] Гданьск', 'the title in the language the redirect matched, marked');
  // the reader's language first, then the fixed order
  assert.match(payload.embeds[0].description!, /^\*Vikipedija\*\n`pl` Gdańsk\n`en` Gdańsk\n`ru` Гданьск/);
});

test('a link to the isv article: on a Wikipedia item that has one, and on a noun of exactly that name', async () => {
  assert.deepEqual(links(resultsPayload(await search.find('Kraków'), { query: 'Kraków' })), [
    'Vikipedija: Krakov https://isv.wikipedia.org/wiki/Krakov',
  ]);
  assert.deepEqual(links(wordPayload((await search.word('kniga|NOUN'))!)), ['Vikipedija https://isv.wikipedia.org/wiki/Kniga']);
  assert.deepEqual(links(resultsPayload(await search.find('kniga', 'isv'), { query: 'kniga' })), ['Vikipedija https://isv.wikipedia.org/wiki/Kniga']);
  assert.deepEqual(links(wordPayload((await search.word('kamenj|NOUN'))!)), []);
});

test('isv article URLs', () => {
  for (const title of ['Фјодор Достојевскиј', "Mars (planeta)", 'AC/DC', 'C#', 'Kto? Čto?', '100%', "O'Brien", 'a_b']) {
    const url = isvWikiUrl(title);
    assert.match(url, /^https:\/\/isv\.wikipedia\.org\/wiki\/[A-Za-z0-9\-._~()!*%]+$/, title);
    assert.equal(decodeURIComponent(url.slice('https://isv.wikipedia.org/wiki/'.length)).replace(/_/g, ' '), title.replace(/_/g, ' '));
  }
});

test('Wikipedia items stay within the limits next to five long dictionary results', async () => {
  const long = 'w'.repeat(3000);
  const result = {
    id: 'steen:1', source: 'dictionary' as const, lemmas: [],
    labels: [{ lang: 'isv' as const, words: [long] }, ...(['en', 'ru', 'pl', 'cs'] as const).map((lang) => ({ lang, words: [long, long] }))],
    matched: [{ lang: 'en' as const, word: long, how: 'prefix' as const }],
  };
  const items = await search.wikipedia('Mars');
  const longItem = { ...items[0], labels: items[0].labels.map((l) => ({ ...l, words: ['я'.repeat(300)] })), matched: [{ lang: 'ru' as const, word: 'q', how: 'redirect' as const }] };
  assert.deepEqual(limitProblems(resultsPayload([...Array(5).fill(result), longItem, ...items], { query: 'q' })), []);
});
