// Whole conversations with the bot, without Discord: handle() answers each event and the
// test plays the person, pressing what the previous answer offered.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle, type BotEvent, type Reaction } from './handle.ts';
import type { Payload } from './render/embed.ts';
import { search } from './__fixtures__/sample.ts';

const ask = (event: BotEvent) => handle(event, search);

function reply(reaction: Reaction): { ephemeral: boolean; payload: Payload } {
  assert.equal(reaction.kind, 'reply');
  return reaction as { kind: 'reply'; ephemeral: boolean; payload: Payload };
}

/** The components of a message, by type: the word menu and the share button. */
function controls(payload: Payload) {
  const all = payload.components.flatMap((row) => row.components);
  const menu = all.find((c) => c.type === 3) as { custom_id: string; options: { label: string; value: string }[] } | undefined;
  const share = all.find((c) => c.type === 2 && String(c.custom_id).startsWith('slovo:share')) as { custom_id: string; label: string } | undefined;
  return { menu, share };
}

test('look up, open a word, show it to everyone', async () => {
  // A Russian reader types /gledaj spasti: two homonyms, told apart by a superscript
  const results = reply(await ask({ kind: 'command', query: 'spasti', locale: 'ru' }));
  assert.equal(results.ephemeral, true);
  assert.deepEqual(results.payload.embeds.slice(1, 3).map((e) => e.title), ['spasti¹', 'spasti²']);
  assert.match(results.payload.embeds[1].description!, /^\*глагол/);

  // picks the second one in the menu under the results
  const { menu, share } = controls(results.payload);
  assert.ok(menu && share);
  assert.deepEqual(menu.options.slice(0, 2).map((o) => o.label.split(' ')[0]), ['spasti¹', 'spasti²']);
  const second = menu.options.find((o) => o.value === 'spasti (2)|VERB');
  assert.ok(second, 'spasti (2) is in the menu');
  const card = reply(await ask({ kind: 'select', customId: menu.custom_id, values: [second.value], locale: 'ru' }));
  assert.equal(card.ephemeral, true);
  assert.match(card.payload.embeds[0].title!, /^spasti²/);
  assert.match(card.payload.embeds[0].description!, /^\*глагол/);
  assert.ok(card.payload.embeds[0].fields!.length, 'the card has the forms');

  // shows the card to the channel: a public copy, without a share button of its own
  const cardShare = controls(card.payload).share;
  assert.ok(cardShare);
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: cardShare.custom_id, locale: 'ru' }));
  assert.equal(shown.ephemeral, false);
  // the same card, under one that says where it comes from and who shared it
  assert.equal(shown.payload.embeds[0].title, 'Karta slova');
  assert.match(shown.payload.embeds[0].description!, /^📖 Kde: \[Interslavic Dictionary \(2026-11-24\)\]\(.+\)\n🕵️ Kto: `Jaroslav`$/);
  assert.deepEqual(shown.payload.embeds.slice(1), card.payload.embeds);
  assert.equal(controls(shown.payload).share, undefined);
});

test('one word found: a button to its forms instead of the menu', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const buttons = results.payload.components.flatMap((row) => row.components).filter((c) => c.type === 2) as { custom_id: string; label: string }[];
  assert.equal(controls(results.payload).menu, undefined);
  assert.deepEqual(buttons.map((b) => b.label), ['Склонение', 'Pokaži vsim']);
  const card = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: buttons[0].custom_id, locale: 'ru' }));
  assert.equal(card.ephemeral, true);
  assert.match(card.payload.embeds[0].title!, /^kamenj/);
});

test('the results can be shown to everyone as they are', async () => {
  const results = reply(await ask({ kind: 'command', query: 'spasti', lang: 'isv', locale: 'en-US' }));
  assert.doesNotMatch(results.payload.embeds[0].description!, /Čas|Člankov/, 'found: no timing, that is for nothing found');
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'en-US' }));
  assert.equal(shown.ephemeral, false);
  // the same results; the card above also names who shared them
  assert.equal(shown.payload.embeds[0].description, `${results.payload.embeds[0].description}\n🕵️ Kto: \`Jaroslav\``);
  assert.deepEqual(shown.payload.embeds.slice(1), results.payload.embeds.slice(1));
});

test('typing offers suggestions', async () => {
  const reaction = await ask({ kind: 'autocomplete', prefix: 'vod' });
  assert.equal(reaction.kind, 'choices');
  const choices = (reaction as Extract<Reaction, { kind: 'choices' }>).choices;
  assert.ok(choices.length > 0 && choices.length <= 25);
  assert.ok(choices.every((c) => c.name === c.value && c.value.length <= 100));

  // with kde:slovnik, the same words, and a picked one keeps it; with kde:viki, no dictionary words
  const kde = (prefix: string) => ask({ kind: 'autocomplete', prefix }).then((r) => (r as Extract<Reaction, { kind: 'choices' }>).choices);
  assert.deepEqual((await kde('vod kde:slovnik')).map((c) => c.value), choices.map((c) => `${c.value} kde:slovnik`));
  assert.deepEqual(await kde('kde:viki vod'), []);
});

test('nothing found', async () => {
  const results = reply(await ask({ kind: 'command', query: 'xqzw', locale: 'pl' }));
  // what was searched, where, how long it took and how much there was to search; then a card saying nothing was found
  const [about, none] = results.payload.embeds;
  assert.match(about.description!, /^🔍 Čto: `xqzw`\n📖 Kde: Vsekde\n⏱️ Čas: \d+ ms\n🗃️ Člankov: \[\d[\d ]*\]\(.+\) \(Dictionary\) \+ \[\d[\d ]*\]\(.+\) \(Wikipedia\)$/);
  assert.match(none.title!, /Nic nie znaleziono/);

  // shown to everyone: the same, with who shared it instead of the timing
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'pl' }));
  assert.equal(shown.ephemeral, false);
  assert.equal(shown.payload.embeds[0].description, '🔍 Čto: `xqzw`\n📖 Kde: Vsekde\n🕵️ Kto: `Jaroslav`');
  assert.deepEqual(shown.payload.embeds.slice(1), [none]);
  assert.equal(controls(shown.payload).share, undefined);
});

test('components of other bots and stale menus are ignored', async () => {
  assert.deepEqual(await ask({ kind: 'button', by: 'Jaroslav', customId: 'other:thing' }), { kind: 'ignore' });
  assert.deepEqual(await ask({ kind: 'select', customId: 'other', values: ['x'] }), { kind: 'ignore' });
  assert.deepEqual(await ask({ kind: 'button', by: 'Jaroslav', customId: 'slovo:share-word:gone|NOUN' }), { kind: 'ignore' });
});

test('the dictionary has nothing, Wikipedia has it: shown and shared as it is', async () => {
  const results = reply(await ask({ kind: 'command', query: 'Kraków', locale: 'pl' }));
  assert.equal(results.ephemeral, true);
  assert.equal(results.payload.embeds[0].title, 'Rezultaty gledanja');
  assert.match(results.payload.embeds[1].description!, /^`id` \[Q\d+\]\(https:\/\/www\.wikidata\.org\/wiki\/Q\d+\)\n`isv` \[Krakov\]\(https:\/\/isv\.wikipedia\.org\/wiki\/Krakov\)\n/);
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'pl' }));
  assert.equal(shown.ephemeral, false);
  // the same results; the card above also names who shared them
  assert.equal(shown.payload.embeds[0].description, `${results.payload.embeds[0].description}\n🕵️ Kto: \`Jaroslav\``);
  assert.deepEqual(shown.payload.embeds.slice(1), results.payload.embeds.slice(1));
});

test('settings from /duh-slova: my script and language for me, the channel script for everyone', async () => {
  // a Polish client, but the person reads Russian in Cyrillic; the channel writes Glagolitic
  const settings = { reader: 'ru', script: 'cyrl', channelScript: 'glag' } as const;
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'pl', ...settings }));
  assert.match(results.payload.embeds[1].title!, /^камењ/);
  assert.match(results.payload.embeds[1].description!, /^\*существительное/);

  const card = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: 'slovo:word:kamenj|NOUN', locale: 'pl', ...settings }));
  assert.match(card.payload.embeds[0].fields![0].value, /камењ/);

  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'pl', ...settings }));
  assert.equal(shown.ephemeral, false);
  assert.match(shown.payload.embeds[1].title!, /^ⰽⰰⰿⰵⱀⱐ/);
});
