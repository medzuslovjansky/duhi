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

type Menu = { custom_id: string; options: { label: string; value: string; default?: boolean }[] };

/** The components of a message, by type: the word menu, the language menu and the share button. */
function controls(payload: Payload) {
  const all = payload.components.flatMap((row) => row.components);
  const menu = all.find((c) => c.type === 3 && c.custom_id === 'slovo:word') as Menu | undefined;
  const langs = all.find((c) => c.type === 3 && String(c.custom_id).startsWith('slovo:lang')) as Menu | undefined;
  const share = all.find((c) => c.type === 2 && String(c.custom_id).startsWith('slovo:share')) as { custom_id: string; label: string } | undefined;
  return { menu, langs, share };
}

/** The interface of a results message: the card above, each result's part of speech, the buttons; not the translations. */
const chrome = (payload: Payload) =>
  [
    payload.embeds[0].title,
    payload.embeds[0].description,
    ...payload.embeds.slice(1).map((e) => e.description?.split('\n')[0]),
    ...payload.components.flatMap((row) => row.components).map((c) => c.label),
  ]
    .filter((t) => typeof t === 'string')
    .join('\n');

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
  // the same card in Interslavic, which everyone in the channel reads, under one that says where it comes from and who shared it
  assert.equal(shown.payload.embeds[0].title, 'Karta slova');
  assert.match(shown.payload.embeds[0].description!, /^📖 Kde: \[Interslavic Dictionary \(2026-11-24\)\]\(.+\)\n🕵️ Kto: `Jaroslav`$/);
  const inIsv = reply(await ask({ kind: 'select', customId: menu.custom_id, values: [second.value], locale: 'ru', reader: 'isv' }));
  assert.deepEqual(shown.payload.embeds.slice(1), inIsv.payload.embeds);
  assert.match(shown.payload.embeds[1].description!, /^\*glagol/);
  assert.equal(controls(shown.payload).share, undefined);
});

test('one word found: a button to its forms instead of the menu', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const buttons = results.payload.components.flatMap((row) => row.components).filter((c) => c.type === 2) as { custom_id: string; label: string }[];
  assert.equal(controls(results.payload).menu, undefined);
  assert.deepEqual(buttons.map((b) => b.label), ['Склонение', 'Показать всем']);
  const card = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: buttons[0].custom_id, locale: 'ru' }));
  assert.equal(card.ephemeral, true);
  assert.match(card.payload.embeds[0].title!, /^kamenj/);
});

test('the results can be shown to everyone as they are', async () => {
  const results = reply(await ask({ kind: 'command', query: 'spasti', lang: 'isv', locale: 'en-US' }));
  assert.doesNotMatch(results.payload.embeds[0].description!, /Čas|Člankov/, 'found: no timing, that is for nothing found');
  assert.match(results.payload.embeds[0].description!, /^🔍 What: `spasti`\n📖 Where: /);
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'en-US' }));
  assert.equal(shown.ephemeral, false);
  // the same results in Interslavic; the card above also names who shared them
  const inIsv = reply(await ask({ kind: 'command', query: 'spasti', lang: 'isv', locale: 'en-US', reader: 'isv' }));
  assert.equal(shown.payload.embeds[0].description, `${inIsv.payload.embeds[0].description}\n🕵️ Kto: \`Jaroslav\``);
  assert.deepEqual(shown.payload.embeds.slice(1), inIsv.payload.embeds.slice(1));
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
  assert.match(about.description!, /^🔍 Co: `xqzw`\n📖 Gdzie: Wszędzie\n⏱️ Czas: \d+ ms\n🗃️ Haseł: \[\d[\d ]*\]\(.+\) \(Dictionary\) \+ \[\d[\d ]*\]\(.+\) \(Wikipedia\)$/);
  assert.match(none.title!, /Nic nie znaleziono/);

  // shown to everyone: the same in Interslavic, with who shared it instead of the timing
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'pl' }));
  assert.equal(shown.ephemeral, false);
  assert.equal(shown.payload.embeds[0].description, '🔍 Čto: `xqzw`\n📖 Kde: Vsekde\n🕵️ Kto: `Jaroslav`');
  assert.equal(shown.payload.embeds.length, 2);
  assert.doesNotMatch(shown.payload.embeds[1].title!, /Nic nie znaleziono/);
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
  assert.equal(results.payload.embeds[0].title, 'Wyniki wyszukiwania');
  assert.match(results.payload.embeds[1].description!, /^`id` \[Q\d+\]\(https:\/\/www\.wikidata\.org\/wiki\/Q\d+\)\n`isv` \[Krakov\]\(https:\/\/isv\.wikipedia\.org\/wiki\/Krakov\)\n/);
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'pl' }));
  assert.equal(shown.ephemeral, false);
  // the same results in Interslavic; the card above also names who shared them
  assert.equal(shown.payload.embeds[0].title, 'Rezultaty gledanja');
  assert.match(shown.payload.embeds[0].description!, /\n🕵️ Kto: `Jaroslav`$/);
  assert.deepEqual(shown.payload.embeds.slice(1), results.payload.embeds.slice(1), 'a Wikipedia item has no interface words');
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

test('a Ukrainian reader who writes Cyrillic: the whole answer in Ukrainian, Interslavic in Cyrillic', async () => {
  // the owner's case: before, the card above, the share button and the footnotes stayed in Interslavic Latin
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'uk', script: 'cyrl' }));
  const [about, first] = results.payload.embeds;
  assert.equal(about.title, 'Результати пошуку');
  assert.match(about.description!, /^🔍 Що: `kamen`\n📖 Де: \[Interslavic Dictionary \(2026-11-24\)\]/);
  assert.match(first.title!, /^камењ/);
  assert.match(first.description!, /^\*іменник, чоловічий рід/);
  const buttons = results.payload.components.flatMap((row) => row.components).filter((c) => c.type === 2);
  assert.deepEqual(buttons.map((b) => b.label), ['Відмінювання', 'Показати всім']);

  // an Interslavic reader in Cyrillic: the interface in Interslavic, in Cyrillic too
  const isv = reply(await ask({ kind: 'command', query: 'kamen', locale: 'uk', reader: 'isv', script: 'cyrl' }));
  assert.equal(isv.payload.embeds[0].title, 'Резултаты гледања');
  // Latin only in the names of the sources and in what was typed
  const latin = chrome(isv.payload).replace(/\[Interslavic Dictionary \([^)]*\)\]\([^)]*\)|`kamen`|https?:\S+/g, '');
  assert.doesNotMatch(latin, /[a-z]/i, latin);
});

test('the language menu redraws the answer in place; what follows keeps the language', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const { langs } = controls(results.payload);
  assert.ok(langs);
  assert.equal(langs.options.find((o) => o.default)?.value, 'ru', 'the current language is the one picked');
  assert.equal(langs.options.length, 13, 'Interslavic, English and the Slavic languages');

  // a Czech speaker with a Russian client picks Čeština
  const redrawn = await ask({ kind: 'select', customId: langs.custom_id, values: ['cs'], locale: 'ru' });
  assert.equal(redrawn.kind, 'redraw');
  const { reader, payload } = redrawn as Extract<Reaction, { kind: 'redraw' }>;
  assert.equal(reader, 'cs', 'index.ts keeps it as their /duh-slova language');
  assert.equal(payload.embeds[0].title, 'Výsledky hledání');
  assert.match(payload.embeds[1].description!, /^\*podstatné jméno/);
  assert.deepEqual(payload.embeds.slice(1).map((e) => e.title), results.payload.embeds.slice(1).map((e) => e.title), 'the same results');

  // index.ts saved the choice, so the forms come in Czech, with a menu of their own
  const forms = payload.components.flatMap((row) => row.components).find((c) => c.type === 2 && String(c.custom_id).startsWith('slovo:word:'))!;
  assert.equal(forms.label, 'Skloňování');
  const card = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: String(forms.custom_id), locale: 'ru', reader: 'cs' }));
  assert.equal(card.payload.embeds[0].fields![0].name, 'jednotné číslo');
  const cardLangs = controls(card.payload).langs!;
  const back = (await ask({ kind: 'select', customId: cardLangs.custom_id, values: ['ru'], locale: 'ru', reader: 'cs' })) as Extract<Reaction, { kind: 'redraw' }>;
  assert.equal(back.payload.embeds[0].fields![0].name, 'ед. число');
  assert.deepEqual(await ask({ kind: 'select', customId: cardLangs.custom_id, values: ['de'], locale: 'ru' }), { kind: 'ignore' }, 'not a language of the bot');
});

test('a public copy has the language menu too: it gives the picker their own answer', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const shown = reply(await ask({ kind: 'button', by: 'Jaroslav', customId: controls(results.payload).share!.custom_id, locale: 'ru' }));
  const { langs } = controls(shown.payload);
  assert.ok(langs);
  assert.equal(langs.options.find((o) => o.default)?.value, 'isv');
  const mine = (await ask({ kind: 'select', customId: langs.custom_id, values: ['pl'], locale: 'uk' })) as Extract<Reaction, { kind: 'redraw' }>;
  // as if they had asked themselves: no one shared it, and it can be shared
  assert.equal(mine.payload.embeds[0].title, 'Wyniki wyszukiwania');
  assert.doesNotMatch(mine.payload.embeds[0].description!, /🕵️/);
  assert.equal(controls(mine.payload).share?.label, 'Pokaż wszystkim');
});

test('a client in a language the bot does not have reads English; names stay as they are', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kniga', lang: 'isv', locale: 'de', script: 'cyrl' }));
  assert.equal(results.payload.embeds[0].title, 'Search results');
  const buttons = results.payload.components.flatMap((row) => row.components).filter((c) => c.type === 2).map((c) => c.label);
  assert.ok(buttons.includes('Vikipedija'), 'the name of isv.wikipedia.org, in no other script');
  assert.equal(controls(results.payload).langs?.options[0].label, 'Medžuslovjansky');
});
