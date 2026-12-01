import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Wiki } from './lang.ts';
import type { Match } from './search.types.ts';
import { beatsGuess, declines, languageWeights, needsStems, popularity, rank, strength, stemKeys, titled, whole, type Candidate } from './wiki-rank.ts';

const m = (how: Match['how'], lang: Wiki, word: string): Match => ({ lang, word, how });
const c = (qid: number, known: number, ...matched: Match[]): Candidate => ({ qid, known, read: 0, matched, titles: {} });
const titles = (candidate: Candidate, titles: Candidate['titles']): Candidate => ({ ...candidate, titles });
const qids = (query: string, candidates: Candidate[]) => rank(query, candidates).map((x) => x.qid);

test('the item read more first, though a redirect: Albert Einstein, not einsteinium', () => {
  // einstein is the Polish title of einsteinium; Albert Einstein, read far more, is a redirect
  const einsteinium = { ...c(1, 12, m('exact', 'pl', 'Einstein')), read: 11.5 };
  const einstein = { ...c(2, 13, m('redirect', 'pl', 'Einstein')), read: 37 };
  assert.deepEqual(qids('Einstein', [einsteinium, einstein]), [2, 1]);
});

test('a title in a language people type before a redirect of one few type in, as well read: November 8, not October 8', () => {
  const weights = languageWeights({ ru: 1000, cs: 100, bs: 1 });
  const november = { ...c(1, 12, m('exact', 'cs', '8. listopad')), read: 20 };
  const october = { ...c(2, 12, m('redirect', 'bs', '8. listopad')), read: 21 };
  assert.deepEqual(rank('8. listopad', [october, november], weights).map((x) => x.qid), [1, 2]);
});

test('the item people read more first, before the one known in more languages', () => {
  const known = { ...c(1, 13, m('exact', 'pl', 'Crvenka')), read: 4 };
  const read = { ...c(2, 9, m('exact', 'pl', 'Crvenka')), read: 12 };
  assert.deepEqual(qids('Crvenka', [known, read]), [2, 1]);
});

test('popularity: read in many Wikipedias beats read a lot in one', () => {
  assert.equal(popularity([3, 2, 0]), 0, 'three views a month or fewer say nothing');
  assert.equal(popularity([30, 300]), 3);
  assert.ok(popularity([300, 300, 300]) > popularity([300_000]), 'three Wikipedias over one, a thousand times as read');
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

test('only redirects of lesser-known items named so: the stems are looked up too (Казани)', () => {
  const pit = c(1, 5, m('redirect', 'sr', 'Казани'));
  assert.equal(needsStems([pit]), true);
  assert.equal(needsStems([c(2, 2, m('exact', 'ru', 'Pomhaj Bóh'))]), false, 'a title named so is what the query means');
  assert.equal(needsStems([c(3, 7, m('redirect', 'ru', 'Пушкин'))]), false, 'a well-known item');
  assert.equal(needsStems([]), false, 'nothing named so: the stem fallback, not this');
});

test('the query declined: another ending of letters, not a shorter stem nor another number', () => {
  assert.equal(declines('Казани', 'Казань', 'ru'), true);
  assert.equal(declines('Казани', 'Казань (аэропорт)', 'ru'), true, 'the bracket is not the title');
  assert.equal(declines('алабаи', 'Алабама', 'ru'), false);
  assert.equal(declines('Boeing 248', 'Boeing 247', 'pl'), false);
});

test('a stem hit beside items named so: only better known and the query declined', () => {
  const pit = c(1, 5, m('redirect', 'sr', 'Казани'));
  const kazan = titles(c(2, 13, m('stem', 'ru', 'Казани')), { ru: 'Казань' });
  const alabama = titles(c(3, 12, m('stem', 'ru', 'алабаи')), { ru: 'Алабама' });
  const station = titles(c(4, 5, m('stem', 'ru', 'Казани')), { ru: 'Казань-Пассажирская' });
  assert.deepEqual(qids('Казани', [pit, kazan, station]), [2, 1], 'Kazan before the pit; the station is no better known');
  assert.deepEqual(qids('алабаи', [c(1, 6, m('redirect', 'ru', 'алабаи')), alabama]), [1]);
  assert.deepEqual(qids('Krakowie', [titles(c(5, 3, m('stem', 'pl', 'Krakowie')), {})]), [5], 'nothing named so: every stem hit stays');
});

test('languageWeights: the most read language 0, the others below by the log10 of their readers', () => {
  const weights = languageWeights({ ru: 1000, pl: 100, hsb: 1 });
  assert.deepEqual({ ru: weights.ru, pl: weights.pl, hsb: weights.hsb, en: weights.en }, { ru: 0, pl: -1, hsb: -3, en: 0 });
  assert.ok(weights.isv! > 0, 'Interslavic: the readers of all of them');
});

test('a Wikipedia match beats words that start like the query when read enough, in a language people type', () => {
  const weights = languageWeights({ ru: 1000, pl: 100, sh: 1 });
  const village = { read: 0.5, matched: [m('redirect', 'sh', 'Blu')] };
  const krakow = { read: 30, matched: [m('exact', 'pl', 'Krakow')] };
  assert.equal(beatsGuess([village], 'cs', weights), false, 'Blu: a village nobody reads, in a Wikipedia few read');
  assert.equal(beatsGuess([krakow], 'pl', weights), true);
  assert.equal(beatsGuess([village, krakow], 'pl', weights), true, 'the strongest item counts');
  assert.ok(strength({ read: 5, matched: [m('exact', 'pl', 'x')] }, weights) > strength({ read: 5, matched: [m('redirect', 'pl', 'x')] }, weights), 'a title before a redirect');
});
