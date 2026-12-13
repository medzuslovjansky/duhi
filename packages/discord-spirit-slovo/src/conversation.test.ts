// Whole conversations with the bot, without Discord: handle() answers each event and the
// test plays the person, pressing what the previous answer offered. What handle() answers is
// all index.ts does: reply, update the message, post to the channel.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle, type BotEvent, type Reaction } from './handle.ts';
import { limitProblems, type Payload } from './render/embed.ts';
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

/** The components of a message, by type: the word, language and script menus, the forms and share buttons. */
function controls(payload: Payload) {
  const all = payload.components.flatMap((row) => row.components);
  const menu = all.find((c) => c.type === 3 && String(c.custom_id).startsWith('slovo:card:')) as Menu | undefined;
  const langs = all.find((c) => c.type === 3 && String(c.custom_id).startsWith('slovo:lang')) as Menu | undefined;
  const scripts = all.find((c) => c.type === 3 && String(c.custom_id).startsWith('slovo:script')) as Menu | undefined;
  const forms = all.find((c) => c.type === 2 && String(c.custom_id).startsWith('slovo:card:')) as { custom_id: string; label: string } | undefined;
  const share = all.find((c) => c.type === 2 && /^slovo:(show|share)/.test(String(c.custom_id))) as { custom_id: string; label: string } | undefined;
  const gear = all.find((c) => String(c.custom_id).startsWith('slovo:gear')) as { custom_id: string } | undefined;
  const remember = all.find((c) => String(c.custom_id).startsWith('slovo:remember')) as { custom_id: string; label: string } | undefined;
  return { menu, langs, scripts, forms, share, gear, remember };
}

function updated(reaction: Reaction): Payload {
  assert.equal(reaction.kind, 'update', 'the message redrawn in place');
  return (reaction as Extract<Reaction, { kind: 'update' }>).payload;
}

/** The gear pressed on an answer only the presser sees: its menus open in place. */
const opened = async (payload: Payload, more: Partial<Button> = {}) => updated(await press(controls(payload).gear!.custom_id, more));

/** The labels of the buttons; the gear by its emoji. */
const buttonsOf = (payload: Payload) =>
  payload.components.flatMap((row) => row.components).filter((c) => c.type === 2).map((c) => c.label ?? (c.emoji as { name: string }).name);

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
  assert.equal(controls(results.payload).menu, undefined);
  assert.deepEqual(buttonsOf(results.payload), ['Склонение', 'Показать всем', '⚙️']);
  const card = reply(await press(controls(results.payload).forms!.custom_id));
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

test('the where option of /gledaj and /lookup: as if kde: were typed', async () => {
  const mars = { kind: 'command', query: 'Mars', locale: 'pl' } as const;
  const where = async (where: string) => reply(await ask({ ...mars, where })).payload;
  assert.deepEqual(await where('slovnik'), reply(await ask({ ...mars, query: 'Mars kde:slovnik' })).payload);
  assert.match((await where('slovnik')).embeds[0].description!, /Gdzie: \[Interslavic Dictionary/, 'the dictionary only');
  assert.deepEqual(await where('viki'), reply(await ask({ ...mars, query: 'Mars kde:viki' })).payload);
  assert.deepEqual(await where('vsekde'), reply(await ask(mars)).payload, 'everywhere: as without');
});

test('id: the entry, shared as it is; an unknown id, nothing found in the dictionary', async () => {
  const results = reply(await ask({ kind: 'command', query: 'id:1313', where: 'viki', locale: 'en-US' }));
  assert.match(results.payload.embeds[0].description!, /^🔍 What: `id:1313`\n📖 Where: \[Interslavic Dictionary/);
  assert.match(results.payload.embeds[1].url!, /text=id1313&/);
  const shown = posted(await press(controls(results.payload).share!.custom_id, { locale: 'en-US' }));
  assert.deepEqual(shown.embeds.slice(1), results.payload.embeds.slice(1));
  const none = reply(await ask({ kind: 'command', query: 'id:999999999', locale: 'en-US' }));
  assert.match(none.payload.embeds[0].description!, /Where: \[Interslavic Dictionary.*\n.*\n.*Entries: \[[\d ]+\]\(.+\) \(Dictionary\)$/);
  assert.deepEqual(await ask({ kind: 'autocomplete', prefix: 'id:13' }), { kind: 'choices', choices: [] });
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
  assert.deepEqual(await press('slovo:show-word:ru:latn:gone|NOUN'), { kind: 'ignore' });
  assert.deepEqual(await pick('slovo:lang-word:ru:latn:gone|NOUN', 'pl'), { kind: 'ignore' });
  assert.deepEqual(await pick('slovo:word', 'gone|NOUN'), { kind: 'ignore' });
});

test('buttons and menus drawn before the card was in their ID: in the presser\'s language, shared in the channel\'s script', async () => {
  const settings = { locale: 'pl', script: 'cyrl', channelScript: 'glag' } as const;
  const shown = posted(await press('slovo:share-word:kamenj|NOUN', settings));
  assert.equal(shown.embeds[0].title, 'Karta słowa');
  assert.match(shown.embeds[1].title!, /^ⰽⰰⰿⰵⱀⱐ/);
  assert.equal(posted(await press('slovo:share::kamen', settings)).embeds[0].title, 'Wyniki wyszukiwania');
  assert.match(reply(await press('slovo:word:kamenj|NOUN', settings)).payload.embeds[0].title!, /^камењ/);
  assert.match(reply(await pick('slovo:word', 'kamenj|NOUN', settings)).payload.embeds[0].description!, /^\*rzeczownik/);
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

test('settings from /duh-slova: my script and language, else the channel\'s script; a public copy as the card was', async () => {
  // a Polish client, but the person reads Russian in Cyrillic; the channel writes Glagolitic
  const settings = { reader: 'ru', script: 'cyrl', channelScript: 'glag' } as const;
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'pl', ...settings }));
  assert.match(results.payload.embeds[1].title!, /^камењ/);
  assert.match(results.payload.embeds[1].description!, /^\*существительное/);

  const card = reply(await press(controls(results.payload).forms!.custom_id, { locale: 'pl', ...settings }));
  assert.match(card.payload.embeds[0].fields![0].value, /камењ/);

  const shown = posted(await press(controls(results.payload).share!.custom_id, { locale: 'pl', ...settings }));
  assert.match(shown.embeds[1].title!, /^камењ/, 'in the script of the card');
  assert.match(shown.embeds[1].description!, /^\*существительное/, 'in the language of the card');

  // no script of their own: the channel's
  const theirs = reply(await ask({ kind: 'command', query: 'kamen', locale: 'pl', channelScript: 'glag' }));
  assert.match(theirs.payload.embeds[1].title!, /^ⰽⰰⰿⰵⱀⱐ/);
});

test('a Ukrainian reader who writes Cyrillic: the whole answer in Ukrainian, Interslavic in Cyrillic', async () => {
  // the owner's case: before, the card above, the share button and the footnotes stayed in Interslavic Latin
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'uk', script: 'cyrl' }));
  const [about, first] = results.payload.embeds;
  assert.equal(about.title, 'Результати пошуку');
  assert.match(about.description!, /^🔍 Що: `kamen`\n📖 Де: \[Interslavic Dictionary \(2026-11-24\)\]/);
  assert.match(first.title!, /^камењ/);
  assert.match(first.description!, /^\*іменник, чоловічий рід/);
  assert.deepEqual(buttonsOf(results.payload), ['Відмінювання', 'Показати всім', '⚙️']);

  // an Interslavic reader in Cyrillic: the interface in Interslavic, in Cyrillic too
  const isv = reply(await ask({ kind: 'command', query: 'kamen', locale: 'uk', reader: 'isv', script: 'cyrl' }));
  assert.equal(isv.payload.embeds[0].title, 'Резултаты гледања');
  // Latin only in the names of the sources and in what was typed
  const latin = chrome(isv.payload).replace(/\[Interslavic Dictionary \([^)]*\)\]\([^)]*\)|\[🌸 Slovosbor\]\([^)]*\) \(CC BY 4\.0\)|`kamen`|https?:\S+/g, '');
  assert.doesNotMatch(latin, /[a-z]/i, latin);
});

test('the gear opens the card\'s language and script menus; a pick redraws that card only, until saved', async () => {
  // the owner's way: a Russian reader, a Czech friend in the channel
  const results = reply(await ask({ kind: 'command', query: 'spasti', locale: 'ru' }));
  assert.equal(controls(results.payload).langs, undefined, 'the menus closed');
  const open = await opened(results.payload);
  const { langs, scripts } = controls(open);
  assert.equal(controls(open).gear, undefined);
  assert.equal(controls(open).remember, undefined, 'nothing to save yet');
  assert.equal(langs?.options.find((o) => o.default)?.value, 'ru', 'the current language is the one picked');
  assert.equal(langs.options.length, 13, 'Interslavic, English and the Slavic languages');
  assert.deepEqual(scripts?.options.map((o) => [o.label, o.default ?? false]), [['Latinica', true], ['Кирилица', false], ['Ⰳⰾⰰⰳⱁⰾⰻⱌⰰ', false], ['Etimologičny', false]]);
  assert.deepEqual(limitProblems(open), []);
  assert.equal(open.components.length, 4, 'the word menu, the share button, the language and the script menu');

  // picks Čeština, then Кирилица: the answer is redrawn in place, with a button to save the pick
  const cs = updated(await pick(langs.custom_id, 'cs'));
  assert.equal(cs.embeds[0].title, 'Výsledky hledání');
  assert.equal(controls(cs).remember?.label, 'Zapamatovat volbu');
  const payload = updated(await pick(controls(cs).scripts!.custom_id, 'cyrl'));
  assert.equal(payload.embeds[0].title, 'Výsledky hledání', 'the language as the card was');
  assert.deepEqual(payload.embeds.slice(1, 3).map((e) => e.title), ['спасти¹', 'спасти²']);
  assert.equal(controls(payload).langs!.options.find((o) => o.default)?.value, 'cs');
  assert.equal(controls(payload).scripts!.options.find((o) => o.default)?.value, 'cyrl');
  assert.equal(payload.components.length, 5, 'and the button to save under the menus');
  assert.deepEqual(limitProblems(payload), []);

  // the presser's settings say Russian and Latin; what the card leads to is as the card was
  const theirs = { reader: 'ru', script: 'latn' } as const;
  const card = reply(await pick(controls(payload).menu!.custom_id, 'spasti (2)|VERB', theirs));
  assert.match(card.payload.embeds[0].title!, /^спасти²/);
  assert.match(card.payload.embeds[0].description!, /^\*sloveso/);

  // «Ukázat všem»: the channel gets it in Czech and Cyrillic, whatever the presser's settings
  const share = controls(payload).share!;
  assert.equal(share.label, 'Ukázat všem');
  const shown = posted(await press(share.custom_id, theirs));
  assert.equal(shown.embeds[0].title, 'Výsledky hledání');
  assert.deepEqual(shown.embeds.slice(1), payload.embeds.slice(1));

  // a new question is in the person's own language again
  assert.equal(reply(await ask({ kind: 'command', query: 'spasti', locale: 'ru' })).payload.embeds[0].title, 'Результаты поиска');
  assert.deepEqual(await pick(langs.custom_id, 'de'), { kind: 'ignore' }, 'not a language of the bot');
  assert.deepEqual(await pick(controls(payload).scripts!.custom_id, 'hira'), { kind: 'ignore' }, 'not a script of the bot');

  // «Zapamatovat volbu»: both saved, the card stays, the button goes
  const saved = await press(controls(payload).remember!.custom_id);
  assert.equal(saved.kind, 'remember');
  const { reader, script, payload: after } = saved as Extract<Reaction, { kind: 'remember' }>;
  assert.deepEqual([reader, script], ['cs', 'cyrl']);
  assert.deepEqual(after.embeds, payload.embeds);
  assert.equal(controls(after).remember, undefined);
  // only what differs: a Czech reader whose channel writes Cyrillic saves nothing of the script
  const only = (await press(controls(payload).remember!.custom_id, { reader: 'pl', channelScript: 'cyrl' })) as Extract<Reaction, { kind: 'remember' }>;
  assert.deepEqual([only.reader, only.script], ['cs', undefined]);
});

test('the forms of a card in its language and script', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const cs = updated(await pick(controls(await opened(results.payload)).langs!.custom_id, 'cs'));
  const forms = controls(cs).forms!;
  assert.equal(forms.label, 'Skloňování');
  const card = reply(await press(forms.custom_id, { reader: 'ru' }));
  assert.equal(card.payload.embeds[0].fields![0].name, 'jednotné číslo');
  // the word card's own gear and menus, as on the results; not as the presser's settings say, so with the button to save
  const word = await opened(card.payload, { reader: 'ru' });
  assert.ok(controls(word).remember);
  const glag = updated(await pick(controls(word).scripts!.custom_id, 'glag'));
  assert.match(glag.embeds[0].title!, /^ⰽⰰⰿⰵⱀⱐ/);
  assert.equal(glag.embeds[0].fields![0].name, 'jednotné číslo');
  const back = updated(await pick(controls(glag).langs!.custom_id, 'ru'));
  assert.equal(back.embeds[0].fields![0].name, 'ед. число');
  assert.match(back.embeds[0].title!, /^ⰽⰰⰿⰵⱀⱐ/);
  assert.deepEqual(limitProblems(back), []);
});

test('Etimologičny: the dictionary\'s own spelling, where it has one', async () => {
  const results = reply(await ask({ kind: 'command', query: 'gledati', locale: 'en' }));
  const etym = updated(await pick(controls(await opened(results.payload)).scripts!.custom_id, 'etym'));
  assert.equal(results.payload.embeds[1].title, 'gledati');
  assert.equal(etym.embeds[1].title, 'ględati');
  assert.match(etym.embeds[1].description!, /\n`isv` ględati\n/);
  const card = reply(await pick(controls(etym).menu!.custom_id, 'ględati|VERB'));
  assert.match(card.payload.embeds[0].title!, /^ględati/);
  assert.match(card.payload.embeds[0].fields!.map((f) => f.value).join(), /ględajų/);
});

test('the gear on a public copy: the presser\'s own answer, menus open; the copy stays as it is', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kamen', locale: 'ru' }));
  const shown = posted(await press(controls(results.payload).share!.custom_id));
  assert.equal(controls(shown).langs, undefined);
  // someone else, a Ukrainian reader, presses the gear on the message everyone sees
  const mine = reply(await press(controls(shown).gear!.custom_id, { locale: 'uk', ephemeral: false }));
  assert.equal(mine.ephemeral, true);
  // as if they had asked themselves: no one shared it, and it can be shared
  assert.equal(mine.payload.embeds[0].title, 'Результати пошуку');
  assert.doesNotMatch(mine.payload.embeds[0].description!, /🕵️/);
  assert.equal(controls(mine.payload).share?.label, 'Показати всім');
  assert.equal(controls(mine.payload).langs?.options.find((o) => o.default)?.value, 'uk');
  assert.equal(controls(mine.payload).remember, undefined);
});

test('a client in a language the bot does not have reads English; language names stay as they are', async () => {
  const results = reply(await ask({ kind: 'command', query: 'kniga', lang: 'isv', locale: 'de', script: 'cyrl' }));
  assert.equal(results.payload.embeds[0].title, 'Search results');
  assert.ok(buttonsOf(results.payload).includes('Wikipedia'), 'the Wikipedia button, in English');
  assert.equal(controls(await opened(results.payload, { locale: 'de', script: 'cyrl' })).langs?.options[0].label, 'Medžuslovjansky');
});

test('the id option alone shows that entry', async () => {
  const text = (reaction: Reaction) => JSON.stringify(reply(reaction).payload);
  const byId = text(await ask({ kind: 'command', query: '', id: 1313, locale: 'ru' }));
  const byText = text(await ask({ kind: 'command', query: 'id:1313', locale: 'ru' }));
  assert.equal(byId, byText);
  assert.equal(reply(await ask({ kind: 'command', query: '', id: 999999999, locale: 'ru' })).ephemeral, true);
});

const hint = (payload: Payload) => payload.embeds[0].description ?? '';

test('asked for nothing, /gledaj tells how to ask in Interslavic, with the language and script menus', async () => {
  const first = reply(await ask({ kind: 'command', command: 'gledaj', query: ' ', locale: 'ru', channelScript: 'cyrl' }));
  assert.equal(first.ephemeral, true);
  // the script is the reader's; the commands are Discord's, in Latin
  assert.match(hint(first.payload), /^[\u0400-\u04ff ]+ `\/gledaj` \([\u0400-\u04ff]+ `\/lookup`\):\n/u);
  assert.match(hint(first.payload), /`\/gledaj tekst:medžuslovjansky kde:Vikipedija`/);
  assert.deepEqual(limitProblems(first.payload), []);
  const latin = reply(await ask({ kind: 'command', command: 'gledaj', query: '', locale: 'ru' }));
  assert.match(hint(latin.payload), /^Kako koristati komandu `\/gledaj` \(sinonim `\/lookup`\):\n`\/gledaj tekst:voda`\n`\/gledaj id:1313`\n`\/gledaj tekst:woda jezyk:pl`/);
  // a language picked on it: the same hint in that language
  const gear = latin.payload.components.flatMap((r) => r.components).find((c) => String(c.custom_id).startsWith('slovo:gear')) as { custom_id: string };
  const opened = (await ask({ kind: 'button', by: 'J', customId: gear.custom_id, locale: 'ru', ephemeral: true, canPost: true })) as Extract<Reaction, { kind: 'update' }>;
  assert.equal(opened.kind, 'update');
  const menu = controls(opened.payload).langs!;
  const polish = (await pick(menu.custom_id, 'pl')) as Extract<Reaction, { kind: 'update' }>;
  assert.equal(polish.kind, 'update');
  assert.match(hint(polish.payload), /^Jak używać polecenia `\/gledaj` \(synonim `\/lookup`\):\n`\/gledaj tekst:voda`/);
  assert.deepEqual(limitProblems(polish.payload), []);
});

test('asked for nothing, /lookup tells how to ask in the client\'s language, with the names its client shows', async () => {
  const russian = reply(await ask({ kind: 'command', command: 'lookup', query: '', locale: 'ru' }));
  assert.equal(hint(russian.payload), 'Как пользоваться командой `/lookup` (синоним `/gledaj`):\n`/lookup text:voda`\n`/lookup id:1313`\n`/lookup text:woda lang:pl`\n`/lookup text:medžuslovjansky where:Википедия`');
  const unknown = reply(await ask({ kind: 'command', command: 'lookup', query: '', locale: 'ja' }));
  assert.match(hint(unknown.payload), /^How to use the command `\/lookup`.*where:Wikipedia`$/su);
});
