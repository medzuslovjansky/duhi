import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { badge, countErrors, report, services, summarize, update, type History } from './status.ts';

const at = (h: number) => new Date(Date.UTC(2026, 10, 29, h));
const B = ['slovo'];

test('restarts count crashes, not deploys, also across an unanswered check', () => {
  let h: History = {};
  h = update(h, B, { slovo: { up: true, id: 'a', restarts: 0, errors: 1 } }, at(0));
  h = update(h, B, null, at(1));
  h = update(h, B, { slovo: { up: true, id: 'a', restarts: 2, errors: 3 } }, at(2)); // crashed twice
  h = update(h, B, { slovo: { up: true, id: 'b', restarts: 0, errors: 0 } }, at(3)); // deploy
  const s = summarize(h.slovo, at(3));
  assert.deepEqual([s.up, s.restarts24h, s.errors24h, s.uptime30d], [true, 2, 4, 100]);
  assert.equal(badge(h, at(3)).color, 'yellow');
  assert.equal(summarize(update(h, B, {}, at(30)).slovo, at(30)).errors24h, 0);
});

test('a bot of compose.yml without a container is down; one not in compose.yml is dropped', () => {
  let h = update({}, ['latin', 'slovo'], { latin: { up: true, errors: 0 }, slovo: { up: true, errors: 0 } }, at(0));
  h = update(h, ['slovo'], {}, at(1)); // server answered, no containers at all
  assert.deepEqual(Object.keys(h), ['slovo']);
  assert.deepEqual(badge(h, at(1)), { schemaVersion: 1, label: 'status', message: 'slovo down · 29 Nov', color: 'red' });
});

test('a short silence is grey and left out; a long one is an outage', () => {
  let h = update({}, B, { slovo: { up: true, errors: 0 } }, at(0));
  h = update(h, B, null, at(1));
  assert.equal(badge(h, at(1)).color, 'lightgrey');
  assert.equal(summarize(h.slovo, at(1)).uptime30d, 100);
  h = update(update(h, B, null, at(2)), B, null, at(3));
  assert.equal(badge(h, at(3)).message, 'server unreachable · 29 Nov');
  assert.equal(summarize(h.slovo, at(3)).uptime30d, 25);
});

test('badge shows the worst uptime, never rounded up', () => {
  const h: History = { latin: Array.from({ length: 2500 }, (_, i) => ({ t: at(0).toISOString(), up: i > 0, errors: 0 })) };
  assert.equal(badge(h, at(0)).message, '99.9% · 29 Nov'); // 99.96
});

test('history keys like __proto__ cannot reach the output', () => {
  const h = update(JSON.parse('{"__proto__":[{"t":"x","up":true,"errors":1}],"toString":[]}'), B, { slovo: { up: true, errors: 0 } }, at(0));
  assert.deepEqual(Object.keys(h), ['slovo']);
});

test('stack trace lines are not errors', () => {
  assert.equal(countErrors('Error tracking channel: DiscordAPIError[50001]: Missing Access\n    at handle (x.js:1:1)\n  code: 50001\n}\nslovo failed: 10062\n'), 2);
});

test('services are read from compose.yml', () => {
  const sample = 'name: duhi\n\nservices:\n  # a comment\n  translit:\n    image: x\n    logging:\n      options: {}\n\n  slovo:\n    image: x\n\nvolumes:\n  latin:\n';
  assert.deepEqual(services(sample), ['translit', 'slovo']);
  assert.ok(services(readFileSync(new URL('../compose.yml', import.meta.url), 'utf8')).includes('slovo'));
});

test('report renders a row and a chart per bot', () => {
  const h = update({}, ['latin'], { latin: { up: true, started: '2026-11-28T10:00:00Z', errors: 2 } }, at(5));
  const md = report(h, at(5));
  assert.match(md, /\| latin \| 🟩 up \| 2026-11-28 10:00 \| 100\.0% \| 0 \| 2 \|/);
  assert.match(md, /bar \[(0, ){23}2\]/);
});
