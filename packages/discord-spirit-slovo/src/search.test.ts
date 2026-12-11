import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from './search.ts';
import { parseQuery, type Result } from './search.types.ts';
import { db, QUERIES, search, WIKI_QUERIES } from './__fixtures__/sample.ts';

const line = (r: Result) =>
  `${r.id} ${r.labels.find((l) => l.lang === 'isv')?.words.join(', ')} [${r.matched.map((m) => `${m.lang}:${m.word}:${m.how}`).join(' ')}]`;

test('what each query finds', async (t) => {
  const found: Record<string, string[]> = {};
  for (const [q, lang] of QUERIES) found[`${q}${lang ? ` (${lang})` : ''}`] = (await search.find(q, lang as never)).slice(0, 5).map(line);
  t.assert.snapshot(found);
});

test('suggestions', async (t) => {
  t.assert.snapshot({ vod: await search.suggest('vod'), во: await search.suggest('во', 'ru'), в: await search.suggest('в') });
});

test('at most 25 suggestions, the limit of an autocomplete answer', async () => {
  for (const prefix of ['v', 'в', 'k', 'к', 'a', 'p']) assert.ok((await search.suggest(prefix)).length <= 25, prefix);
});

test('a Cyrillic prefix suggests Cyrillic words first', async () => {
  assert.match((await search.suggest('в'))[0], /^\p{Script=Cyrillic}/u);
});

test('word card data', async (t) => {
  const card = await search.word('kamenj|NOUN');
  assert.ok(card);
  t.assert.snapshot({ lemma: card.lemma, senses: card.senses.map(line) });
});

test('no lookup reads a whole table', async () => {
  for (const [q, lang] of [...QUERIES, ...WIKI_QUERIES]) await search.find(q, lang as never);
  await search.suggest('vod');
  await search.word('voda|NOUN');
  assert.ok([...search.statements].some((sql) => sql.includes('wiki_key')), 'the Wikipedia lookup ran');
  for (const sql of search.statements) {
    const params = (sql.match(/\?/g) ?? []).map(() => 'x');
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
    const scans = plan.map((p) => p.detail).filter((d) => /^SCAN (term|label|lemma|sense_lemma|sense|wiki|wiki_key|lemma_wiki|label_wiki)\b/.test(d));
    assert.deepEqual(scans, [], sql);
  }
});

test('edit distance', () => {
  assert.equal(distance('muzka', 'muzika'), 1);
  assert.equal(distance('voda', 'voda'), 0);
});

const ids = async (q: string, lang?: string) => (await search.find(q, lang as never)).map((r) => r.id);
const wiki = async (q: string, lang?: string) => (await search.find(q, lang as never)).filter((r) => r.source === 'wikipedia').map((r) => r.id);

test('what Wikipedia adds', async (t) => {
  const found: Record<string, string[]> = {};
  for (const [q, lang] of WIKI_QUERIES) {
    found[`${q}${lang ? ` (${lang})` : ''}`] = (await search.find(q, lang as never)).map(
      (r) => `${r.id} ${r.source} ${r.labels.find((l) => l.lang === 'isv')?.words[0] ?? '-'} [${r.matched.map((m) => `${m.lang}:${m.word}:${m.how}`).join(' ')}]`,
    );
  }
  t.assert.snapshot(found);
});

test('Wikipedia only when the dictionary has no word, form or stem of that name, and then instead of its guesses', async () => {
  assert.deepEqual(await wiki('kniga'), [], 'the dictionary has kniga');
  assert.deepEqual(await wiki('voda'), []);
  // the dictionary only guesses (Marsian by prefix, kredit by prefix); Wikipedia has the name
  for (const q of ['Mars', 'ČR']) {
    assert.deepEqual([...new Set((await search.find(q)).map((r) => r.source))], ['wikipedia'], q);
  }
  // nothing in Wikipedia: the dictionary's guesses stay
  assert.deepEqual((await search.find('provodni')).map((r) => `${r.source} ${r.matched[0].how}`)[0], 'dictionary prefix');
  assert.deepEqual((await search.find('vodaa')).map((r) => `${r.source} ${r.matched[0].how}`)[0], 'dictionary fuzzy');
});

test('a title by the stems of an inflected query, when no title or redirect is named so', async () => {
  const cases: [string, string | undefined, string][] = [
    ['Gdańsku', undefined, 'wd:Q1792'],
    ['Krakowie', undefined, 'wd:Q31487'],
    ['Чехии', 'ru', 'wd:Q213'],
    ['Mikołaja Kopernika', 'pl', 'wd:Q619'],
  ];
  for (const [q, lang, id] of cases) {
    const [first] = await search.find(q, lang as never);
    assert.equal(`${first?.id} ${first?.matched[0].how}`, `${id} stem`, q);
  }
  // words that start like the query are not replaced by a stem
  assert.deepEqual((await search.find('provodni')).map((r) => r.source)[0], 'dictionary');
});

test('a translation by its stems in a living language', async () => {
  const cases: [string, string, string][] = [
    ['водою', 'uk', 'steen:2537'],
    ['книгою', 'uk', 'steen:1981'],
    ['камінням', 'uk', 'steen:1313'],
    ['писав', 'uk', 'steen:141'],
    ['книгами', 'ru', 'steen:1981'],
    ['kamenem', 'cs', 'steen:1313'],
  ];
  for (const [q, lang, id] of cases) {
    const [first] = await search.find(q, lang as never);
    assert.equal(`${first?.id} ${first?.matched[0].how}`, `${id} stem`, `${q} (${lang})`);
  }
});

test('a toponym through a redirect, with and without an isv article', async () => {
  assert.deepEqual(await ids('Данциг'), ['wd:Q1792'], 'ru redirect of Gdańsk, which has no isv article');
  const [czechia] = await search.find('Чешская Республика', 'ru');
  assert.equal(czechia.labels[0].words[0], 'Čehija');
  assert.equal(czechia.matched[0].how, 'redirect');
  // Київ is the uk title and a ru and sr redirect: the title only
  const [kyjiv] = search.wikipedia('Київ');
  assert.deepEqual(kyjiv.matched, [{ lang: 'uk', word: 'Київ', how: 'exact' }]);
});

test('the minor Wikipedias: their titles and redirects find an item, which they do not make better known', async () => {
  // the Rusyn title: the Serbian Јанко is not Янко
  const [janko] = search.wikipedia('Янко Чеман');
  assert.deepEqual([janko.id, janko.matched], ['wd:Q12767823', [{ lang: 'rue', word: 'Янко Чеман', how: 'exact' }]]);
  assert.deepEqual(janko.labels.map((l) => l.lang), ['rue', 'sk', 'sr'], 'in WIKI_ORDER: rue next to uk');
  // a be-tarask redirect, also with a language named, like any redirect
  for (const lang of [undefined, 'ru'] as const) assert.deepEqual((await search.find('Данцыг', lang)).map((r) => [r.id, r.matched[0].how]), [['wd:Q1792', 'redirect']]);
  // a minor title named like a bot one adds nothing: Gdańsk is the pl title, not also the hsb, dsb, szl and sh one
  assert.deepEqual(search.wikipedia('Gdańsk')[0].matched.map((m) => m.lang), ['cs', 'en', 'pl', 'sk', 'sl']);
});

test('kde: searches one source; the words are the rest of the query', async () => {
  assert.ok((await search.find('Mars kde:slovnik')).every((r) => r.source === 'dictionary'));
  const viki = await search.find('kde:viki Mars');
  assert.ok(viki.length && viki.every((r) => r.source === 'wikipedia'));
  assert.deepEqual(await search.find('voda kde:viki'), [], 'voda is a word, not a title');
  assert.deepEqual(await search.find('kde:viki'), []);
  assert.deepEqual(parseQuery('KDE:Viki  Mars'), { words: 'Mars', where: 'viki' });
  assert.deepEqual(parseQuery('kde:viki kde:slovnik Mars'), { words: 'Mars', where: undefined }, 'both: everywhere');
  assert.deepEqual(parseQuery('kde:wiki Mars'), { words: 'kde:wiki Mars' }, 'misspelt: a word like any other');
});

test('id: finds the dictionary entry of that id', async () => {
  assert.deepEqual(await ids('id:1313'), ['steen:1313']);
  assert.deepEqual(await ids('ID:1313 voda kde:viki', 'ru'), ['steen:1313'], 'whatever else the query says');
  for (const q of ['id:999999999', 'id:0', `id:${'9'.repeat(30)}`]) assert.deepEqual(await ids(q), [], q);
  assert.deepEqual(parseQuery('id:1313 kde:viki'), { words: 'id:1313', where: 'slovnik', id: 1313 });
  for (const q of ['id:abc', 'id:', 'id:13x']) assert.deepEqual(parseQuery(q), { words: q }, 'not a number: a word like any other');
});

test('Wikipedia edge cases', async () => {
  for (const q of ['', '   ', '?!', 'x', 'Ѯ']) assert.deepEqual(await wiki(q), [], `'${q}'`);
  // a name that is a title of one item and a redirect to another: both, the one read more first (the poet, not the town)
  assert.deepEqual(await ids('Пушкин'), ['wd:Q7200', 'wd:Q7947']);
  // the cup before its seasons, though the cup is found only through a redirect; the season read more first
  assert.deepEqual(await wiki('Puchar UEFA', 'pl'), ['wd:Q18760', 'wd:Q239660', 'wd:Q164020']);
  // a disambiguation page is not kept
  assert.deepEqual(await wiki('Kopernik'), ['wd:Q619']);
  // brackets are stripped for the key only: Mars and Mars (mitologia) stay two items
  assert.deepEqual(await wiki('Mars'), ['wd:Q111', 'wd:Q112']);
  assert.deepEqual(await wiki('Kraków'.normalize('NFD')), await wiki('Kraków'.normalize('NFC')));
  // the isv title is Cyrillic (Фјодор Достојевскиј); Latin input finds it
  const [fyodor] = await search.find('fjodor dostojevskij');
  assert.deepEqual([fyodor.id, fyodor.matched[0]], ['wd:Q991', { lang: 'isv', word: 'Фјодор Достојевскиј', how: 'exact' }]);
  // with a language: titles in that language only
  assert.deepEqual(await ids('Kijów', 'pl'), ['wd:Q1899']);
  assert.deepEqual(await wiki('Kijów', 'cs'), []);
});

test('a noun links to the isv article of its exact name only', async () => {
  const links = db.prepare('SELECT lemma, title FROM lemma_wiki ORDER BY lemma').all().map((r) => `${r.lemma} ${r.title}`);
  // grad 'hail' is not the article Grad (City): a common noun needs its English translation to be the article's English title
  assert.deepEqual(links, ['kniga|NOUN Kniga', 'slovo|NOUN Slovo']);
  assert.equal((await search.word('kniga|NOUN'))!.lemma.wiki, 'Kniga');
  assert.equal((await search.word('kamenj|NOUN'))!.lemma.wiki, undefined);
});
