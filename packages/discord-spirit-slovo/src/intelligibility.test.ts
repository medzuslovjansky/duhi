import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from './build-db.ts';
import { buildIntelligibility, HEADER, score } from './intelligibility.ts';
import { search } from './__fixtures__/sample.ts';

const yes = (lang: string, n = 1) => ({ lang, yes: n, dunno: 0, no: 0 });
const ALL = ['ru', 'be', 'uk', 'pl', 'cs', 'sk', 'bg', 'mk', 'sl', 'hr'];

test('the score is Slovosbor’s: the middle of the lower and upper bound, times six', () => {
  assert.equal(score([]), undefined, 'no answers');
  assert.equal(score([yes('hsb'), yes('mis')]), undefined, 'the minor languages weigh nothing');
  assert.equal(score(ALL.map((l) => yes(l))), 6);
  assert.equal(score(ALL.map((lang) => ({ lang, yes: 0, dunno: 0, no: 3 }))), 0);
  // ru alone, understood: 1/6 known, 5/6 missing → (1/6 + 1) / 2 · 6
  assert.equal(score([yes('ru')]), 3.5);
  // not sure is half a yes; hr and sr are one bucket
  assert.equal(score(ALL.map((lang) => ({ lang, yes: 0, dunno: 1, no: 0 }))), 3);
  assert.equal(score([...ALL.map((l) => yes(l)), { lang: 'sr', yes: 0, dunno: 0, no: 1 }]), 5.8);
});

test('answers of the sample: a card shows the score of each sense that has some', async () => {
  const card = await search.word('voda|NOUN');
  assert.equal(card?.senses[0].intelligibility, 6);
});

test('rows without a steen_id or of an id the dictionary lacks are left out; a changed header fails', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare("INSERT INTO sense VALUES (1, 'n.', 'NOUN')").run();
  const row = (id: string, uri: string, lang: string) => [id, uri, 'x', lang, 1, 0, 0, 0, 0, 0, 1].join('\t');
  const stats = await buildIntelligibility(db, [HEADER.join('\t'), row('1', 'a#a', 'ru'), row('1', 'b#a', 'ru'), row('', 'c#a', 'ru'), row('2', 'd#a', 'ru')]);
  assert.deepEqual(stats, { rows: 4, kept: 2, noId: 1, unknownId: 1 });
  assert.deepEqual(db.prepare('SELECT * FROM vote').all().map((r) => ({ ...r })), [{ sense: 1, lang: 'ru', yes: 2, dunno: 0, no: 0 }], 'two words of a row are summed');
  await assert.rejects(buildIntelligibility(db, ['steen_id\tsense_uri']), /header changed/);
});
