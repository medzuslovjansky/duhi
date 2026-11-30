import { test, describe } from 'node:test';
import assert from 'node:assert';
import { simplify, transliterate } from './transliterate.ts';

describe('transliterate', () => {
  test('should return latin text unchanged', (t) => {
    const result = transliterate('hello world');
    assert.strictEqual(result, 'hello world');
  });

  test('should transliterate cyrillic text', (t) => {
    const result = transliterate('поздрав свєте');
    assert.strictEqual(result, 'pozdrav světe');
  });

  test('should transliterate glagolitic text', (t) => {
    const result = transliterate('ⱄⰾⱁⰲⱁ');
    assert.strictEqual(result, 'slovo');
  });

  test('should simplify latin text with ě when simplify=true', (t) => {
    const result = simplify('lěs noć');
    assert.strictEqual(result, 'les noč');
  });

  test('should transliterate cyrillic and glagolitic text with simplify', (t) => {
    const result = simplify('свєт ⱄⰹⰵⱅ');
    assert.strictEqual(result, 'svet sjet');
  });

  test('should transliterate into Cyrillic and Glagolitic, leaving text already there', () => {
    assert.strictEqual(transliterate('pozdrav světe', 'cyrl'), 'поздрав свєте');
    assert.strictEqual(transliterate('поздрав', 'glag'), 'ⱂⱁⰸⰴⱃⰰⰲ');
    assert.strictEqual(transliterate('поздрав', 'cyrl'), 'поздрав');
  });

  test('should keep etymological letters in etymological Latin, and leave Latin as it is', () => {
    assert.strictEqual(transliterate('дѣло рѫка', 'etym'), 'dělo rųka');
    assert.strictEqual(transliterate('дело рука', 'etym'), 'delo ruka');
    assert.strictEqual(transliterate('ruka world', 'etym'), 'ruka world');
  });
});
