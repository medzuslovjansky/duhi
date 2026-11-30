import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMANDS } from './commands.ts';

test('command definitions', (t) => {
  t.assert.snapshot(COMMANDS);
});

test('option names Discord takes: lowercase letters, digits, - and _, at most 32', () => {
  const names = COMMANDS.flatMap((c) => ('options' in c ? c.options : [])).flatMap((o) => [o.name, ...Object.values(o.name_localizations)]);
  for (const name of names) assert.match(name, /^[-_\p{Ll}\p{Lo}\p{N}]{1,32}$/u, name);
});
