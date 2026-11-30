import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lang } from './lang.ts';
import type { Match } from './search.types.ts';
import { rank, stemKeys, titled, whole, type Candidate } from './wiki-rank.ts';

const m = (how: Match['how'], lang: Lang, word: string): Match => ({ lang, word, how });
const c = (qid: number, known: number, ...matched: Match[]): Candidate => ({ qid, known, matched });
const qids = (query: string, candidates: Candidate[]) => rank(query, candidates).map((x) => x.qid);

test('the item known in more languages first: Albert Einstein, not einsteinium', () => {
  // einstein is the Polish title of einsteinium (12 languages); Albert Einstein (13) is a cs redirect
  const einsteinium = c(1, 12, m('exact', 'pl', 'Einstein'));
  const einstein = c(2, 13, m('redirect', 'pl', 'Einstein'));
  assert.deepEqual(qids('Einstein', [einsteinium, einstein]), [2, 1]);
});

test('a whole title above one matched only without its bracket: the cup before its season', () => {
  const season = c(1, 5, m('exact', 'pl', 'Puchar UEFA (1977/1978)'));
  const cup = c(2, 5, m('exact', 'pl', 'Puchar UEFA'));
  assert.deepEqual(qids('Puchar UEFA', [season, cup]), [2, 1]);
  assert.equal(whole([m('redirect', 'pl', 'Puchar UEFA')], 'Puchar UEFA'), true, 'a redirect names the item itself');
});

test('a title before a redirect, when both are as well known', () => {
  const redirect = c(1, 5, m('redirect', 'ru', 'Пушкин'));
  const title = c(2, 5, m('exact', 'ru', 'Пушкин'));
  assert.deepEqual(qids('Пушкин', [redirect, title]), [2, 1]);
});

test('a title needs no redirect credit: Київ is the uk title, not also a ru redirect', () => {
  assert.deepEqual(titled([m('redirect', 'ru', 'Київ'), m('exact', 'uk', 'Київ')]), [m('exact', 'uk', 'Київ')]);
  assert.deepEqual(rank('Київ', [c(1, 13, m('redirect', 'ru', 'Київ'), m('exact', 'uk', 'Київ'))])[0].matched, [m('exact', 'uk', 'Київ')]);
});

test('at most three items', () => {
  assert.equal(rank('x', [1, 2, 3, 4].map((q) => c(q, 5, m('exact', 'en', 'x')))).length, 3);
});

test('stems only in the query script and of four letters or more: Казани is not kaz, the Kazakhs', () => {
  const langs = stemKeys('Казани').map(([, l]) => l);
  assert.ok(langs.includes('ru'));
  assert.ok(!langs.includes('pl'), 'a Latin-script language');
  assert.ok(!langs.includes('sr'), 'sr cuts it to kaz');
  assert.deepEqual(stemKeys('Казани', 'sr'), [['kaz', 'sr']], 'a named language keeps its stem whatever its length');
});
