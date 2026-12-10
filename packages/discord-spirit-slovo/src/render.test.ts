import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeMarkdown, isvWikiUrl, limitProblems, resultsPayload, wikiUrl, wordPayload, type Payload } from './render/embed.ts';
import { label } from './labels.ts';
import { isMinor, LANGS, WIKI_ORDER, type Lang } from './lang.ts';
import type { Result } from './search.types.ts';
import { db, QUERIES, search, WIKI_QUERIES } from './__fixtures__/sample.ts';

test('messages', async (t) => {
  const messages: Record<string, unknown> = {};
  for (const q of ['вода', 'spasti', 'xqzw']) messages[`results ${q}`] = resultsPayload(await search.find(q), { query: q, reader: 'ru' });
  for (const key of ['kamenj|NOUN', 'pisati|VERB', 'dobry|ADJ', 'on|PRON']) {
    const card = await search.word(key);
    if (card) messages[`word ${key}`] = wordPayload(card, { reader: 'pl' });
  }
  t.assert.snapshot(messages);
});

test('unchecked translations are in italics', async () => {
  const [muzika] = await search.find('muzika', 'isv');
  assert.match(resultsPayload([muzika], { query: 'muzika' }).embeds[1].description!, /`sl` \*glasba\*/);
});

/** A name longer than Discord allows (32), so the card above is longer than it can be. */
const NAME = 'n'.repeat(100);

test('within Discord limits for every query and every lemma of the sample', async () => {
  for (const [q, lang] of [...QUERIES, ...WIKI_QUERIES]) {
    for (const reader of [undefined, 'ru', 'pl'] as const) {
      assert.deepEqual(limitProblems(resultsPayload(await search.find(q, lang as never), { query: q, reader })), [], q);
    }
    // a public copy, with the longest name above it
    assert.deepEqual(limitProblems(resultsPayload(await search.find(q, lang as never), { query: q, sharedBy: NAME })), [], q);
  }
  for (const { key } of db.prepare('SELECT key FROM lemma').all() as { key: string }[]) {
    assert.deepEqual(limitProblems(wordPayload((await search.word(key))!, { reader: 'ru' })), [], key);
    assert.deepEqual(limitProblems(wordPayload((await search.word(key))!, { reader: 'ru', sharedBy: NAME })), [], key);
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
  messages['word kniga|NOUN'] = wordPayload((await search.word('kniga|NOUN'))!, { reader: 'pl' });
  t.assert.snapshot(messages);
});

test('only Wikipedia found it: said so, labelled and attributed', async () => {
  const payload = resultsPayload(await search.find('Данциг'), { query: 'Данциг', reader: 'pl' });
  assert.equal(payload.embeds[0].title, 'Wyniki wyszukiwania', 'not "nothing found, try another word"');
  assert.notEqual(payload.embeds[1].color, undefined, 'not coloured like a dictionary entry');
  assert.equal(payload.embeds[1].title, undefined, 'no title: the names are the rows, the Wikidata item the first');
  assert.match(payload.embeds[1].footer!.text, /^Wikidata \(CC0\).*CC BY-SA 4\.0/, 'a redirect is CC BY-SA');
  assert.doesNotMatch(resultsPayload(await search.find('Gdańsk'), { query: 'Gdańsk' }).embeds[1].footer!.text, /BY-SA/);
  assert.deepEqual(links(payload), [], 'Gdańsk has no isv article: no link, no invented isv name');
  assert.doesNotMatch(payload.embeds[1].description!, /`isv`/, 'no Interslavic row without an isv article');
  // the dictionary's column order, whatever the reader's language
  assert.match(payload.embeds[1].description!, /^`id` \[Q1792\]\(https:\/\/www\.wikidata\.org\/wiki\/Q1792\)\n`en` \[Gdańsk\]\(https:\/\/en\.wikipedia\.org\/wiki\/Gdańsk\)\n`ru` \[Гданьск\]\(https:\/\/ru\.wikipedia\.org\/wiki\/Гданьск\)\n`be` /);
});

test('a link to the isv article: a row on a Wikipedia item, a button on a noun of exactly that name', async () => {
  const krakow = resultsPayload(await search.find('Kraków'), { query: 'Kraków' });
  assert.deepEqual(links(krakow), [], 'the isv row links to the article; no button repeats it');
  assert.match(krakow.embeds[1].description!, /`isv` \[Krakov\]\(https:\/\/isv\.wikipedia\.org\/wiki\/Krakov\)/);
  assert.deepEqual(links(wordPayload((await search.word('kniga|NOUN'))!)), ['Vikipedija https://isv.wikipedia.org/wiki/Kniga']);
  assert.deepEqual(links(resultsPayload(await search.find('kniga', 'isv'), { query: 'kniga' })), ['Vikipedija https://isv.wikipedia.org/wiki/Kniga']);
  // named in the reader's language
  assert.deepEqual(links(wordPayload((await search.word('kniga|NOUN'))!, { reader: 'ru' })), ['Википедия https://isv.wikipedia.org/wiki/Kniga']);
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

test('a Wikipedia item shows every Slavic Wikipedia, each minor one after its kin, linked to its subdomain', async () => {
  const [kyjiv] = search.wikipedia('Київ');
  const codes = [...resultsPayload([kyjiv], { query: 'Київ' }).embeds[1].description!.matchAll(/^`([a-z-]+)`/gm)].map((m) => m[1]);
  assert.deepEqual(codes, ['id', 'isv', 'en', 'ru', 'be', 'be-tarask', 'uk', 'rue', 'pl', 'csb', 'szl', 'cs', 'sk', 'hsb', 'dsb', 'sl', 'hr', 'bs', 'sr', 'sh', 'mk', 'bg', 'cu']);
  assert.equal(wikiUrl('be-tarask', 'Кіеў'), 'https://be-tarask.wikipedia.org/wiki/Кіеў');
});

test('the minor Wikipedias give way first: an item, and then a message, keeps every title of the bot languages', () => {
  const item = (qid: number, title: string, minor = title): Result => ({
    id: `wd:Q${qid}`, source: 'wikipedia', lemmas: [],
    labels: WIKI_ORDER.map((lang) => (isMinor(lang) ? { lang, words: [minor], articles: [minor] } : { lang, words: [title], articles: [title] })),
    matched: [{ lang: 'en', word: title, how: 'exact' }],
  });
  const lines = (description: string) => [...description.matchAll(/^`([a-z-]+)`/gm)].map((m) => m[1]);
  // one item: minor titles so long that all of them do not fit, the bot's languages alone do
  const [, long] = resultsPayload([item(1, 'я'.repeat(10), 'я'.repeat(100))], { query: 'q' }).embeds;
  assert.ok(lines(long.description!).some((code) => code === 'bg'), 'the last bot language is there');
  assert.deepEqual(lines(long.description!).filter(isMinor), [], 'and no minor one');
  // four long dictionary results and three items: room for one item's minor titles, counted without
  // links, so the message shows the same titles with links or, as here, without
  const w = 'w'.repeat(3000);
  const word: Result = {
    id: 'steen:1', source: 'dictionary', lemmas: [], matched: [{ lang: 'en', word: w, how: 'prefix' }],
    labels: [{ lang: 'isv', words: [w] }, ...(['en', 'ru', 'pl', 'cs'] as const).map((lang) => ({ lang, words: [w, w] }))],
  };
  const payload = resultsPayload([...Array(4).fill(word), ...[1, 2, 3].map((q) => item(q, 'я'.repeat(20)))], { query: 'q' });
  assert.deepEqual(limitProblems(payload), []);
  const wiki = payload.embeds.filter((e) => e.footer).map((e) => lines(e.description!));
  assert.equal(wiki.length, 3, 'every item');
  for (const codes of wiki) assert.deepEqual(codes.filter((code) => !isMinor(code)), ['id', ...LANGS]);
  assert.deepEqual(wiki.map((codes) => codes.filter(isMinor).length), [10, 0, 0]);
});

test('Wikipedia URLs of translations: Unicode as it is; space, ( ) ? # % encoded', () => {
  assert.equal(wikiUrl('ru', 'Сталь'), 'https://ru.wikipedia.org/wiki/Сталь');
  assert.equal(wikiUrl('cs', 'Mars (planeta)'), 'https://cs.wikipedia.org/wiki/Mars_%28planeta%29');
  assert.equal(wikiUrl('en', "O'Brien?"), "https://en.wikipedia.org/wiki/O'Brien%3F");
  assert.equal(wikiUrl('en', '"Weird Al" Yankovic'), 'https://en.wikipedia.org/wiki/%22Weird_Al%22_Yankovic');
  assert.equal(wikiUrl('en', 'C# 100%'), 'https://en.wikipedia.org/wiki/C%23_100%25');
  assert.equal(wikiUrl('pl', 'Książka'), 'https://pl.wikipedia.org/wiki/Książka');
});

test('a linked translation shows as it is written', () => {
  assert.equal(escapeMarkdown('a_b *c* [d] `e` \\f'), 'a\\_b \\*c\\* \\[d\\] \\`e\\` \\\\f');
  const result: Result = {
    id: 'steen:1', source: 'dictionary', matched: [{ lang: 'en', word: 'x', how: 'exact' }], lemmas: [],
    labels: [
      { lang: 'isv', words: ['x'] },
      { lang: 'en', words: ['C_[x]', 'plain'], articles: ['C (x)'] },
      { lang: 'pl', words: ['stal'], unchecked: true, articles: ['Stal'] },
    ],
  };
  const description = resultsPayload([result], { query: 'x' }).embeds[1].description!;
  assert.match(description, /`en` \[C\\_\\\[x\\\]\]\(https:\/\/en\.wikipedia\.org\/wiki\/C_%28x%29\), plain/);
  assert.match(description, /`pl` \*\[stal\]\(https:\/\/pl\.wikipedia\.org\/wiki\/Stal\)\*/, 'unchecked stays italic');
});

test('translations link to Wikipedia on result and word cards', async () => {
  const [kniga] = await search.find('kniga', 'isv');
  assert.match(resultsPayload([kniga], { query: 'kniga', reader: 'pl' }).embeds[1].description!, /`pl` \[książka\]\(https:\/\/pl\.wikipedia\.org\/wiki\/Książka\)/);
  assert.match(wordPayload((await search.word('kniga|NOUN'))!, { reader: 'pl' }).embeds[0].description!, /\[book\]\(https:\/\/en\.wikipedia\.org\/wiki\/Book\)/);
});

test('a message the links would push over a limit goes without them, its words unchanged', () => {
  const words = Array.from({ length: 6 }, (_, i) => `słowo${i}`);
  const linked: Result = {
    id: 'steen:1', source: 'dictionary', matched: [{ lang: 'en', word: 'x', how: 'exact' }], lemmas: [],
    labels: [{ lang: 'isv' as const, words: ['x'] }, ...(['en', 'ru', 'be', 'uk', 'pl', 'cs', 'sk', 'sl', 'hr', 'sr', 'mk', 'bg'] as const).map((lang) => ({
      lang, words, articles: words.map((w) => `${w} ${'ą'.repeat(60)}`),
    }))],
  };
  const plain: Result = { ...linked, labels: linked.labels.map(({ articles, ...rest }) => rest) };
  const payload = resultsPayload(Array(5).fill(linked), { query: 'x' });
  assert.deepEqual(limitProblems(payload), []);
  assert.deepEqual(payload, resultsPayload(Array(5).fill(plain), { query: 'x' }));
  // with three languages it fits, with its links
  const short = { ...linked, labels: linked.labels.slice(0, 4) };
  assert.match(resultsPayload([short], { query: 'x' }).embeds[1].description!, /wikipedia\.org/);
});

test('cases come in the order of the reader\'s grammar', async () => {
  const card = (await search.word('voda|NOUN'))!;
  const firstColumn = (reader: Lang) =>
    wordPayload(card, { reader }).embeds[0].fields![0].value.split('\n').slice(1, -1).map((row) => row.split(/\s{2,}/)[0]);
  assert.deepEqual(firstColumn('cs').slice(0, 4), ['1.pád', '2.pád', '3.pád', '4.pád']);
  assert.deepEqual(firstColumn('isv').slice(0, 3), [label('caseNom', 'isv'), label('caseAcc', 'isv'), label('caseGen', 'isv')]);
});

test('a result card: the Interslavic names as a row of their own, then the dictionary\'s column order', async () => {
  const payload = resultsPayload(await search.find('voda'), { query: 'voda', lang: 'pl', reader: 'pl' });
  assert.equal(payload.embeds[0].title, 'Wyniki wyszukiwania');
  const rows = payload.embeds[1].description!.split('\n\n')[1].split('\n').map((row) => row.match(/^`(\w+)`/)?.[1]);
  assert.deepEqual(rows.slice(0, 3), ['isv', 'en', 'ru']);
});

test('the card above the results: what was searched, where the answer comes from, at the tag the database was built from', async () => {
  const about = async (query: string) => resultsPayload(await search.find(query), { query, sources: search.sources }).embeds[0].description!;
  assert.match(await about('voda'), /^🔍 Čto: `voda`\n📖 Kde: \[Interslavic Dictionary \(2026-11-24\)\]\(https:\/\/huggingface\.co\/datasets\/interslavic\/dictionary-raw\/tree\/2026-11-24\) · \[🌸 Slovosbor\]\(https:\/\/huggingface\.co\/datasets\/interslavic\/intelligibility\) \(CC BY 4\.0\)$/);
  assert.match(await about('Gdańsk'), /📖 Kde: \[Wiki Titles \(2026-11-01\)\]\(https:\/\/huggingface\.co\/datasets\/interslavic\/wiki-titles\/tree\/2026-11-01\)$/);
  assert.match(await about('Данциг'), /📖 Kde: \[Wiki Redirects \(2026-11-01\)\]/);
  assert.match(await about('kde:viki Mars'), /^🔍 Čto: `Mars`\n📖 Kde: \[Wiki Titles/, 'the words only; kde: is where');
  // a database built without tags: the dictionary's site, the dataset as it is now
  const untagged = resultsPayload(await search.find('voda'), { query: 'voda' }).embeds[0].description!;
  assert.match(untagged, /📖 Kde: \[Interslavic Dictionary\]\(https:\/\/interslavic-dictionary\.com\) · \[🌸 Slovosbor\]/);
  const typed = async (query: string) => resultsPayload(await search.find('voda'), { query }).embeds[0].description!;
  assert.match(await typed('*a* https://x.y'), /^🔍 Čto: `\*a\* https:\/\/x\.y`\n/, 'as typed: neither Markdown nor a link');
  assert.match(await typed('a`b'), /^🔍 Čto: `aˋb`\n/, 'a backquote does not end the code');
});

test('the name of who shared it shows as it is, not as a mention of someone else', async () => {
  const about = resultsPayload(await search.find('voda'), { query: 'voda', sharedBy: '<@1234>`||*Ja*||' }).embeds[0].description!;
  assert.match(about, /\n🕵️ Kto: `<@1234>ˋ\|\|\*Ja\*\|\|`$/);
});

test('nothing found: where, as kde: names it', () => {
  const where = (query: string) => resultsPayload([], { query }).embeds[0].description!.split('\n').find((row) => row.startsWith('📖'));
  assert.equal(where('xqzw'), '📖 Kde: Vsekde');
  assert.equal(where('xqzw kde:slovnik'), '📖 Kde: [Interslavic Dictionary](https://interslavic-dictionary.com)');
  assert.equal(where('xqzw kde:viki'), '📖 Kde: [Wiki Titles](https://huggingface.co/datasets/interslavic/wiki-titles) · [Wiki Redirects](https://huggingface.co/datasets/interslavic/wiki-titles)');
  // the entries of the sources searched only
  const entries = (query: string) => resultsPayload([], { query, took: 1, sources: { dictionary: { entries: 19100 }, wikipedia: { entries: 143186 } } }).embeds[0].description!.split('\n').at(-1);
  assert.match(entries('xqzw')!, /^🗃️ Člankov: \[19 100\]\(.+\) \(Dictionary\) \+ \[143 186\]\(.+\) \(Wikipedia\)$/);
  assert.match(entries('xqzw kde:slovnik')!, /^🗃️ Člankov: \[19 100\]\(.+\) \(Dictionary\)$/);
  assert.match(entries('xqzw kde:viki')!, /^🗃️ Člankov: \[143 186\]\(.+\) \(Wikipedia\)$/);
});

test('a word card lists a sense\'s other Interslavic names as an isv row, not in brackets', async () => {
  const payload = wordPayload((await search.word('vladati|VERB'))!, { reader: 'ru' });
  assert.match(payload.embeds[0].description!, /`isv` vladati \(\+5\), vladěti \(\+5\) · `en` /);
  assert.doesNotMatch(payload.embeds[0].description!, /\) \(vladěti/);
});

test('a plural-only noun (Number=Ptan) gets a plural table', async () => {
  const { inflect } = await import('@interslavic/morphology');
  const { formTables } = await import('./render/forms.ts');
  const tables = formTables(inflect([{ form: 'jętra', xpos: 'n.pl.' }]) as never, 'NOUN', 'pl');
  assert.equal(tables.length, 1);
  assert.match(tables[0].rows.map((r) => r[1]).join(' '), /jetra/);
});
