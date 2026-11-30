import { test, describe } from 'node:test';
import assert from 'node:assert';
import { isInScriptOrBalanced } from './detect-script.ts';

describe('isInScriptOrBalanced', () => {
  test('should return true for balanced Latin/Cyrillic text', (t) => {
    const result = isInScriptOrBalanced('hello хелло');
    assert.strictEqual(result, true);
  });

  test('should return true for moderately unbalanced text', (t) => {
    const result = isInScriptOrBalanced('hello поздрав');
    assert.strictEqual(result, true);
  });

  test('should return false for unbalanced text', (t) => {
    const result = isInScriptOrBalanced('hello поздрав всим');
    assert.strictEqual(result, false);
  });

  test('should return true for pure Latin text', (t) => {
    const result = isInScriptOrBalanced('hello world! Visit https://example.com for more info.');
    assert.strictEqual(result, true);
  });

  test('should return false for pure Cyrillic text', (t) => {
    const result = isInScriptOrBalanced('привет мир');
    assert.strictEqual(result, false);
  });

  test('should return false for pure Glagolitic text', (t) => {
    const result = isInScriptOrBalanced('ⰒⰓⰉⰂⰅⰕ ⰏⰉⰓ');
    assert.strictEqual(result, false);
  });

  test('should return true for empty string', (t) => {
    const result = isInScriptOrBalanced('');
    assert.strictEqual(result, true);
  });

  test('should return true for text with only punctuation', (t) => {
    const result = isInScriptOrBalanced('!@#$%^&*()');
    assert.strictEqual(result, true);
  });

  test('should return true for text with numbers only', (t) => {
    const result = isInScriptOrBalanced('123 456 789');
    assert.strictEqual(result, true);
  });

  test('should return false for mixed scripts without balance', (t) => {
    const result = isInScriptOrBalanced('hello привет ⰒⰓⰉⰂⰅⰕ');
    assert.strictEqual(result, false);
  });

  test('should return false for repeated balanced words', (t) => {
    const result = isInScriptOrBalanced('hello хелло хелло хелло поздрав');
    assert.strictEqual(result, false);
  });

  test('should measure against the target script', () => {
    assert.strictEqual(isInScriptOrBalanced('привет мир', 'cyrl'), true);
    assert.strictEqual(isInScriptOrBalanced('privet mir', 'cyrl'), false);
    assert.strictEqual(isInScriptOrBalanced('ⰒⰓⰉⰂⰅⰕ privet', 'glag'), true);
    assert.strictEqual(isInScriptOrBalanced('rųka', 'etym'), true);
    assert.strictEqual(isInScriptOrBalanced('рѫка', 'etym'), false);
  });
});
