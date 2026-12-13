import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMANDS } from './commands.ts';

test('command definitions', (t) => {
  t.assert.snapshot(COMMANDS);
});

test("Discord's limits: names of lowercase letters, digits, - and _, at most 32; descriptions and choices at most 100", () => {
  assert.ok(COMMANDS.length <= 100);
  const options = COMMANDS.flatMap((c) => ('options' in c ? c.options : []));
  for (const name of [...COMMANDS, ...options].map((o) => o.name)) assert.match(name, /^[-_\p{Ll}\p{Lo}\p{N}]{1,32}$/u, name);
  const descriptions = [...COMMANDS, ...options].flatMap((o) => [o.description, ...Object.values(('description_localizations' in o && o.description_localizations) || {})]);
  type Choice = { name: string; name_localizations?: Record<string, string> };
  const choices = options.flatMap((o): Choice[] => ('choices' in o ? o.choices : [])).flatMap((c) => [c.name, ...Object.values(c.name_localizations ?? {})]);
  for (const text of [...descriptions, ...choices]) assert.ok(text.length >= 1 && text.length <= 100, text);
});

test('/gledaj and /lookup: the same command but for the names and the names of the where choices', () => {
  const strip = (name: string, ...options: string[]) =>
    JSON.stringify(COMMANDS.find((c) => c.name === name))
      .replace(new RegExp(`"name":"(${name}|${options.join('|')})"`, 'g'), '')
      .replace(/\{"name":"[^"]*"(,"name_localizations":\{[^}]*\})?,"value":/g, '{"value":')
      .replace(/"description":"[^"]*"(,"description_localizations":\{[^}]*\})?/g, '');
  assert.equal(strip('gledaj', 'tekst', 'id', 'jezyk', 'kde'), strip('lookup', 'text', 'id', 'lang', 'where'));
});
