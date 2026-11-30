import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cut, onPanel, panel, parseSection, PrefsStore, revisionEmbed, type PanelOptions } from './index.ts';

const opts: PanelOptions = { name: 'Duh', about: 'test', revision: { fields: [] }, translit: true, links: { terms: 'https://t', privacy: 'https://p' } };
const ids = (p: { components: { components: Record<string, unknown>[] }[] }) =>
  p.components.flatMap((row) => row.components.map((c) => String(c.custom_id)));

test('settings: set, merge, inherit, forget', async () => {
  const store = new PrefsStore(':memory:');

  const both = { common: { script: 'cyrl' }, translit: { transliterate: true } };
  store.setChannel('g', 'c', 'common', { script: 'cyrl' });
  store.setChannel('g', 'c', 'translit', { transliterate: true });
  assert.deepEqual(store.channel('g', 'c'), both);
  // a thread without settings follows its parent; one with settings keeps its own
  assert.deepEqual(store.channelOrParent('g', 'thread', 'c'), both);
  store.setChannel('g', 'thread', 'common', { script: 'glag' });
  assert.deepEqual(store.channelOrParent('g', 'thread', 'c'), { common: { script: 'glag' } });

  // unset fields are removed, and an empty row goes away
  store.setChannel('g', 'thread', 'common', { script: undefined });
  assert.deepEqual(store.channels('g').map((c) => c.channelId), ['c']);

  // a migration does not overwrite what is there
  const migrated = { common: { script: 'latn' as const }, translit: { transliterate: true } };
  store.addChannel('g', 'c', migrated);
  store.addChannel('g', 'old', migrated);
  assert.equal(store.channel('g', 'c').common?.script, 'cyrl');
  assert.equal(store.channel('g', 'old').common?.script, 'latn');

  // a channel deleted while the bots were down goes on the next start
  store.setChannel('g', 'deleted', 'common', { script: 'glag' });
  const unknown = Object.assign(new Error('Unknown Channel'), { code: 10003 });
  const discord = {
    guilds: { cache: { has: () => true } },
    channels: { fetch: async (id: string) => (id === 'deleted' ? Promise.reject(unknown) : { id }) },
  };
  await store.sweep(discord, ['g']);
  assert.deepEqual(store.channel('g', 'deleted'), {});
  assert.equal(cut('abcdef', 4), 'abc…');
  assert.equal(cut('a😀b', 3), 'a…'); // an emoji takes two of Discord's characters and is not split

  // two bots in the server; the one that leaves takes its own section, the common one stays
  store.present('slovo', ['g']);
  store.joined('translit', 'g');
  store.left('translit', 'g');
  assert.deepEqual(store.channel('g', 'c'), { common: { script: 'cyrl' } });
  // the other one was removed while it was down: noticed on its next start, and everything goes
  store.present('slovo', []);
  assert.deepEqual(store.channels('g'), []);

  // stored JSON is trusted only field by field
  assert.equal(parseSection('common', '{"script":"arab"}'), undefined);
  assert.equal(parseSection('translit', '{"transliterate":"yes"}'), undefined);
  assert.deepEqual(parseSection('slovo', '{"lang":"ru","x":1}'), { lang: 'ru' });
  assert.deepEqual(parseSection('common', 'not json'), undefined);
});

test('panel: own settings for everyone, channels only with Manage Channels', () => {
  const store = new PrefsStore(':memory:');
  // an Interslavic reader (no Discord client has the language; the pick in Duh Slova gives it)
  const member = { guildId: 'g', userId: 'u', channelId: 'c', canManage: () => false, locale: 'isv' };
  const admin = { ...member, userId: 'a', canManage: () => true };
  // Manage Channels only in their own channel, not in the one picked
  const local = { ...member, userId: 'l', canManage: (id: string) => id === 'c' };

  assert.deepEqual(ids(panel(store, opts, member)), ['prefs:script:c', 'prefs:mine:c', 'prefs:forget:c']);
  // Interslavic in the reader's script; links, mentions and «names» stay as written
  assert.match(String(panel(store, opts, member).embeds[0].description), /\[Politika privatnosti\]\(https:\/\/p\)$/);
  store.setUser('k', 'common', { script: 'cyrl' });
  const cyrillic = { ...member, userId: 'k' };
  assert.match(String(panel(store, opts, cyrillic).embeds[0].description), /\[Политика приватности\]\(https:\/\/p\)$/);
  assert.match(onPanel(store, opts, cyrillic, 'prefs:chan-tr:c')!.content!, /^❌ Канал .*«Manage Channels»/);
  assert.ok(ids(panel(store, opts, admin)).includes('prefs:chan-script:c'));

  onPanel(store, opts, member, 'prefs:script:c', ['glag']);
  onPanel(store, opts, member, 'prefs:mine:c');
  assert.deepEqual(store.user('u'), { common: { script: 'glag' }, translit: { transliterate: false } });

  // a member's click on a channel control (an old panel, a crafted request) changes nothing
  const refused = onPanel(store, opts, member, 'prefs:chan-tr:c')!;
  assert.match(refused.content!, /Manage Channels/);
  assert.deepEqual(store.channel('g', 'c'), {});

  onPanel(store, opts, admin, 'prefs:chan-script:other', ['cyrl']);
  const after = onPanel(store, opts, admin, 'prefs:chan-tr:other')!;
  assert.deepEqual(store.channel('g', 'other'), { common: { script: 'cyrl' }, translit: { transliterate: true } });
  // where the bot may not make webhooks, the panel says so
  assert.match(onPanel(store, opts, { ...admin, canWebhook: () => false }, 'prefs:pick:other', ['other'])!.content!, /Manage Webhooks/);
  assert.equal(onPanel(store, opts, { ...admin, canWebhook: () => true }, 'prefs:pick:other', ['other'])!.content, '');
  // the panel keeps the picked channel and lists it
  assert.ok(ids(after).includes('prefs:chan-tr:other'));
  assert.match(String(after.embeds[1].description), /<#other> · Кирилица · avtomatična transliteracija/);

  assert.match(onPanel(store, opts, local, 'prefs:chan-tr:other')!.content!, /Manage Channels/);
  assert.ok(ids(onPanel(store, opts, local, 'prefs:chan-tr:c')!).includes('prefs:chan-tr:c'));
  assert.equal(store.channel('g', 'other').translit?.transliterate, true);

  onPanel(store, opts, member, 'prefs:forget:c');
  assert.deepEqual(store.user('u'), {});
  assert.equal(onPanel(store, opts, member, 'slovo:share:x'), undefined);
});

test('panel: in the reader\'s language when the bot offers one, redrawn as soon as it is picked', () => {
  const store = new PrefsStore(':memory:');
  const slovo: PanelOptions = {
    ...opts,
    translit: false,
    about: 'Slovnik',
    translations: { Slovnik: { uk: 'Словник' } },
    langs: true,
  };
  const who = { guildId: 'g', userId: 'u', channelId: 'c', canManage: () => false, locale: 'uk' };
  const text = (p: ReturnType<typeof panel>) => [String(p.embeds[0].description), String(p.embeds[1].title), String(p.embeds[1].description)].join('\n');

  // the Discord client's language, the bot's own text included
  assert.equal(text(panel(store, slovo, who)), 'Словник\n\n[Умови використання](https://t) · [Політика конфіденційності](https://p)\nНалаштування каналів\nЖоден канал ще не налаштовано.');
  // a local build's version too
  assert.deepEqual(panel(store, { ...slovo, revision: revisionEmbed() }, who).embeds[0].fields, [{ name: 'Версія', value: 'локальна', inline: true }]);
  // a client language the bot does not have: English
  assert.match(text(panel(store, slovo, { ...who, locale: 'de' })), /^Slovnik\n\n\[Terms of service\]/);
  // picked in the panel: the panel answers in it at once
  assert.match(text(onPanel(store, slovo, who, 'prefs:lang:c', ['pl'])!), /\nUstawienia kanałów\n/);
  // Interslavic, in the reader's script
  onPanel(store, slovo, who, 'prefs:script:c', ['cyrl']);
  assert.match(text(onPanel(store, slovo, who, 'prefs:lang:c', ['isv'])!), /\nКонфигурације каналов\n/);
  // Duh Transliteracije: the same pick, else the client's language, else Interslavic
  const translit: PanelOptions = { ...opts, langs: true, fallback: 'isv' };
  assert.match(text(panel(store, translit, who)), /\nКонфигурације каналов\n/);
  const pl = panel(store, translit, { ...who, userId: 'p', locale: 'pl' });
  assert.match(text(pl), /^test\n\n\[Warunki korzystania\]/);
  assert.deepEqual(pl.components.at(-1)!.components.map((c) => c.label), ['Transliteruj moje wiadomości', 'Wyczyść moje ustawienia']);
  assert.match(text(panel(store, translit, { ...who, userId: 's', locale: 'de' })), /^test\n\n\[Politika servisa\]/);
  // a Serbian reader, whose client Discord does not have, picks the language in its menu; Duh Slova follows
  const sr = { ...who, userId: 's', locale: 'de' };
  assert.ok(ids(panel(store, translit, sr)).includes('prefs:lang:c'));
  assert.match(text(onPanel(store, translit, sr, 'prefs:lang:c', ['sr'])!), /\nПодешавања канала\n/);
  assert.match(text(panel(store, slovo, sr)), /\nПодешавања канала\n/);
  assert.equal(onPanel(store, translit, sr, 'prefs:lang:c', ['de']) && store.user('s').slovo, undefined, 'not a language of the bots');
});
