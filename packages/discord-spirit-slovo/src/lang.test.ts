import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fold, langOfLocale, standard } from './lang.ts';

test('folds Interslavic spellings together', () => {
  assert.equal(fold('vodų', 'isv'), 'vodu');
  assert.equal(fold('вода', 'isv'), 'voda');
  assert.equal(fold('Ględati', 'isv'), 'gledati');
  assert.equal(fold('Вода', 'ru'), 'вода');
  assert.equal(standard('język'), 'jezyk');
});

test('a soft hyphen or a zero-width space is not part of a key: nobody can type it', () => {
  assert.equal(fold('Lopado\u00ADtemacho', 'en'), 'lopadotemacho');
  assert.equal(fold('Кы\u200Bѥвъ', 'ru'), 'кыѥвъ');
});

test('reader language from the Discord locale', () => {
  assert.equal(langOfLocale('en-US'), 'en');
  assert.equal(langOfLocale('pl'), 'pl');
  assert.equal(langOfLocale('de'), undefined);
});
