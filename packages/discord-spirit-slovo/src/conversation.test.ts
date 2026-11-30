// Whole conversations with the bot, without Discord: handle() answers each event and the
// test plays the person, pressing what the previous answer offered. What handle() answers is
// all index.ts does: reply, update the message, post to the channel, save the language.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle, type BotEvent, type Reaction } from './handle.ts';
import type { Payload } from './render/embed.ts';
import { search } from './__fixtures__/sample.ts';

const ask = (event: BotEvent) => handle(event, search);
type Button = Extract<BotEvent, { kind: 'button' }>;
type Select = Extract<BotEvent, { kind: 'select' }>;
/** A press on an answer only the presser sees, by someone who may post in the channel. */
const press = (customId: string, more: Partial<Button> = {}) =>
  ask({ kind: 'button', by: 'Jaroslav', customId, locale: 'ru', ephemeral: true, canPost: true, ...more });
const pick = (customId: string, value: string, more: Partial<Select> = {}) =>
  ask({ kind: 'select', customId, values: [value], locale: 'ru', ephemeral: true, ...more });

function reply(reaction: Reaction): Extract<Reaction, { kind: 'reply' }> {
  assert.equal(reaction.kind, 'reply');
  return reaction as Extract<Reaction, { kind: 'reply' }>;
}
function posted(reaction: Reaction): Payload {
  assert.equal(reaction.kind, 'post', 'a channel message of its own');
  return (reaction as Extract<Reaction, { kind: 'post' }>).payload;
}

type Menu = { custom_id: string; options: { label: string; value: string; default?: boolean }[] };

/** The components of a message, by type: the word menu, the language menu, the forms and share buttons. */
function controls(payload: Payload) {
  const all = payload.components.flatMap((row) => row.components);
  const menu = all.find((c) => c.type === 3 && c.custom_id === 'slovo:word') as Menu | undefined;
  const langs = all.find((c) => c.type === 3 && String(c.custom_id).startsWith('slovo:lang')) as Menu | undefined;
  const forms = all.find((c) => c.type === 2 && String(c.custom_id).startsWith('slovo:word:')) as { custom_id: string; label: string } | undefined;
  const share = all.find((c) => c.type === 2 && /^slovo:(show|share)/.test(String(c.custom_id))) as { custom_id: string; label: string } | undefined;
  return { menu, langs, forms, share };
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
  const { menu } = controls(results.payload);
  assert.ok(menu);
  assert.deepEqual(menu.options.slice(0, 2).map((o) => o.label.split(' ')[0]), ['spasti¹', 'spasti²']);
  const second = menu.options.find((o) => o.value === 'spasti (2)|VERB');
  assert.ok(second, 'spasti (2) is in the menu');
  const card = reply(await pick(menu.custom_id, second.value));
  assert.equal(card.ephemeral, true);
  assert.match(card.payload.embeds[0].title!, /^spasti²/);
  assert.match(card.payload.embeds[0].description!, /^\*глагол/);
  assert.ok(card.payload.embeds[0].fields!.length, 'the card has the forms');

  // shows the card to the channel: a message of its own, without a share button
  const shown = posted(await press(controls(card.payload).share!.custom_id));
  // the same card, in the language it was shown in, under one that says where it comes from and who shared it
  assert.equal(shown.embeds[0].title, 'Карточка слова');
  assert.match(shown.embeds[0].description!, /^📖 Где: \[Interslavic Dictionary \(2026-11-24\)\]\(.+\)\n🕵️ Кто: `Jaroslav`$/);
  assert.deepEqual(shown.embeds.slice(1), card.payload.embeds);
  assert.equal(controls(shown).share, undefined);
});

test('one word found: a button to its forms instead of the menu', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const buttons = results.payload.components.flatMap((row) => row.components).filter((c) => c.type === 2) as { custom_id: string; label: string }[];
  assert.equal(controls(results.payload).menu, undefined);
  assert.deepEqual(buttons.map((b) => b.label), ['Склонение', 'Показать всем']);
  const card = reply(await press(buttons[0].custom_id));
  assert.equal(card.ephemeral, true);
  assert.match(card.payload.embeds[0].title!, /^kamenj/);
});

test('the results can be shown to everyone as they are', async () => {
  const results = reply(await ask({ kind: 'command', query: 'spasti', lang: 'isv', locale: 'en-US' }));
  assert.doesNotMatch(results.payload.embeds[0].description!, /Time|Entries/, 'found: no timing, that is for nothing found');
  assert.match(results.payload.embeds[0].description!, /^🔍 What: `spasti`\n📖 Where: /);
  const shown = posted(await press(controls(results.payload).share!.custom_id, { locale: 'en-US' }));
  // the same results; the card above also names who shared them
  assert.equal(shown.embeds[0].description, `${results.payload.embeds[0].description}\n🕵️ Who: \`Jaroslav\``);
  assert.deepEqual(shown.embeds.slice(1), results.payload.embeds.slice(1));
});

test('a public copy only where the presser may post, as a reply to a public answer', async () => {
  const { share } = controls(reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' })).payload);
  // rights taken away since the answer, a timeout, a thread they may not write in: the press does nothing
  assert.deepEqual(await press(share!.custom_id, { canPost: false }), { kind: 'acknowledge' });
  // a button on a message everyone sees: a public reply to it
  const reaction = reply(await press(share!.custom_id, { ephemeral: false }));
  assert.equal(reaction.ephemeral, false);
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

  // shown to everyone: the same, with who shared it instead of the timing
  const shown = posted(await press(controls(results.payload).share!.custom_id, { locale: 'pl' }));
  assert.equal(shown.embeds[0].description, '🔍 Co: `xqzw`\n📖 Gdzie: Wszędzie\n🕵️ Kto: `Jaroslav`');
  assert.deepEqual(shown.embeds.slice(1), [none]);
  assert.equal(controls(shown).share, undefined);
});

test('components of other bots and stale menus are ignored', async () => {
  assert.deepEqual(await press('other:thing'), { kind: 'ignore' });
  assert.deepEqual(await pick('other', 'x'), { kind: 'ignore' });
  assert.deepEqual(await press('slovo:show-word:ru:gone|NOUN'), { kind: 'ignore' });
  assert.deepEqual(await pick('slovo:lang-word:gone|NOUN', 'pl'), { kind: 'ignore' });
});

test('a share button drawn before the language was in its ID shares in the presser\'s language', async () => {
  const shown = posted(await press('slovo:share-word:kamenj|NOUN', { locale: 'pl' }));
  assert.equal(shown.embeds[0].title, 'Karta słowa');
  assert.equal(posted(await press('slovo:share::kamen', { locale: 'pl' })).embeds[0].title, 'Wyniki wyszukiwania');
});

test('the dictionary has nothing, Wikipedia has it: shown and shared as it is', async () => {
  const results = reply(await ask({ kind: 'command', query: 'Kraków', locale: 'pl' }));
  assert.equal(results.ephemeral, true);
  assert.equal(results.payload.embeds[0].title, 'Wyniki wyszukiwania');
  assert.match(results.payload.embeds[1].description!, /^`id` \[Q\d+\]\(https:\/\/www\.wikidata\.org\/wiki\/Q\d+\)\n`isv` \[Krakov\]\(https:\/\/isv\.wikipedia\.org\/wiki\/Krakov\)\n/);
  const shown = posted(await press(controls(results.payload).share!.custom_id, { locale: 'pl' }));
  // the same results; the card above also names who shared them
  assert.equal(shown.embeds[0].description, `${results.payload.embeds[0].description}\n🕵️ Kto: \`Jaroslav\``);
  assert.deepEqual(shown.embeds.slice(1), results.payload.embeds.slice(1));
});

test('settings from /duh-slova: my script and language for me, the channel script for everyone', async () => {
  // a Polish client, but the person reads Russian in Cyrillic; the channel writes Glagolitic
  const settings = { reader: 'ru', script: 'cyrl', channelScript: 'glag' } as const;
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'pl', ...settings }));
  assert.match(results.payload.embeds[1].title!, /^камењ/);
  assert.match(results.payload.embeds[1].description!, /^\*существительное/);

  const card = reply(await press('slovo:word:kamenj|NOUN', { locale: 'pl', ...settings }));
  assert.match(card.payload.embeds[0].fields![0].value, /камењ/);

  const shown = posted(await press(controls(results.payload).share!.custom_id, { locale: 'pl', ...settings }));
  assert.match(shown.embeds[1].title!, /^ⰽⰰⰿⰵⱀⱐ/);
  assert.match(shown.embeds[1].description!, /^\*существительное/, 'in the language of the card');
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

test('pick a language on the card, then show it to everyone in that language', async () => {
  // the owner's way: a Russian client, a Czech friend in the channel
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const { langs } = controls(results.payload);
  assert.ok(langs);
  assert.equal(langs.options.find((o) => o.default)?.value, 'ru', 'the current language is the one picked');
  assert.equal(langs.options.length, 13, 'Interslavic, English and the Slavic languages');

  // picks Čeština: the answer is redrawn in place, and the language kept as their /duh-slova one
  const redrawn = await pick(langs.custom_id, 'cs');
  assert.equal(redrawn.kind, 'update');
  const { remember, payload } = redrawn as Extract<Reaction, { kind: 'update' }>;
  assert.equal(remember, 'cs');
  assert.equal(payload.embeds[0].title, 'Výsledky hledání');
  assert.match(payload.embeds[1].description!, /^\*podstatné jméno/);
  assert.deepEqual(payload.embeds.slice(1).map((e) => e.title), results.payload.embeds.slice(1).map((e) => e.title), 'the same results');
  assert.equal(controls(payload).langs!.options.find((o) => o.default)?.value, 'cs');

  // «Ukázat všem»: the channel gets it in Czech, whatever the presser's client or setting
  const share = controls(payload).share!;
  assert.equal(share.label, 'Ukázat všem');
  const shown = posted(await press(share.custom_id, { reader: 'ru' }));
  assert.equal(shown.embeds[0].title, 'Výsledky hledání');
  assert.match(shown.embeds[0].description!, /🕵️ Kdo: `Jaroslav`$/);

  // what follows is in Czech too: index.ts saved the language, which comes back as their setting
  const forms = controls(payload).forms!;
  assert.equal(forms.label, 'Skloňování');
  const card = reply(await press(forms.custom_id, { reader: 'cs' }));
  assert.equal(card.payload.embeds[0].fields![0].name, 'jednotné číslo');
  const back = (await pick(controls(card.payload).langs!.custom_id, 'ru', { reader: 'cs' })) as Extract<Reaction, { kind: 'update' }>;
  assert.equal(back.payload.embeds[0].fields![0].name, 'ед. число');
  assert.deepEqual(await pick(controls(card.payload).langs!.custom_id, 'de'), { kind: 'ignore' }, 'not a language of the bot');
});

test('a public copy has the language menu too: it gives the picker their own answer, and keeps theirs', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const shown = posted(await press(controls(results.payload).share!.custom_id));
  const { langs } = controls(shown);
  assert.equal(langs?.options.find((o) => o.default)?.value, 'ru');
  // someone else picks Polski on the message everyone sees: it stays as it is, they get their own
  const mine = reply(await pick(langs!.custom_id, 'pl', { locale: 'uk', ephemeral: false }));
  assert.equal(mine.ephemeral, true);
  assert.equal(mine.remember, 'pl');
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
