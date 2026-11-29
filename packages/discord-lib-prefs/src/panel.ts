// The settings panel of /duh-slova and /duh-transliteracije: one ephemeral message, the same in both
// bots, over the same PrefsStore. Payloads are Discord API JSON, so this package needs no discord.js.

import { isScript, SCRIPTS, type Prefs, type PrefsStore, type Script } from './prefs.ts';
import type { revisionEmbed } from './revision.ts';

export const SCRIPT_NAMES: Record<Script, string> = { latn: 'Latinica', cyrl: 'Кирилица', glag: 'Ⰳⰾⰰⰳⱁⰾⰻⱌⰰ' };

export interface PanelOptions {
  /** The bot's name, the panel's title. */
  name: string;
  /** What the bot does, in a few lines. */
  about: string;
  revision: ReturnType<typeof revisionEmbed>;
  /** Duh Transliteracije: switches for automatic transliteration. */
  translit?: boolean;
  /** Duh Slova: the reader's languages to choose from. */
  langs?: { value: string; label: string }[];
  /** The bot's terms of service and privacy policy. */
  links: { terms: string; privacy: string };
}

/** Names of the two documents in the reader's language: their own setting, else their Discord's. */
const DOCUMENTS: Record<string, [terms: string, privacy: string]> = {
  isv: ['Politika servisa', 'Politika privatnosti'],
  en: ['Terms of Service', 'Privacy Policy'],
  ru: ['Условия использования', 'Политика конфиденциальности'],
  be: ['Умовы выкарыстання', 'Палітыка прыватнасці'],
  uk: ['Умови використання', 'Політика конфіденційності'],
  pl: ['Warunki korzystania', 'Polityka prywatności'],
  cs: ['Podmínky použití', 'Zásady ochrany osobních údajů'],
  sk: ['Podmienky používania', 'Zásady ochrany osobných údajov'],
  sl: ['Pogoji uporabe', 'Pravilnik o zasebnosti'],
  hr: ['Uvjeti korištenja', 'Pravila privatnosti'],
  sr: ['Услови коришћења', 'Политика приватности'],
  mk: ['Услови за користење', 'Политика за приватност'],
  bg: ['Условия за ползване', 'Политика за поверителност'],
};

/** Who opened the panel, where, and in which channels they may change settings (Manage Channels there). */
export interface PanelUser {
  guildId: string;
  userId: string;
  /** The channel the panel was opened in; in a thread, its parent. */
  channelId: string;
  canManage: (channelId: string) => boolean;
  /** Their Discord client's locale ("en-US", "ru"). */
  locale?: string;
  /** Duh Transliteracije: whether it may make webhooks in a channel (Manage Webhooks there). */
  canWebhook?: (channelId: string) => boolean;
}

const NO_WEBHOOKS =
  'Dajte botu pravo «Manage Webhooks» v tom kanalu, inače on bude odgovarjati na poslanja zaměsto duplikovati jih so značkom APP.';

export interface Payload {
  content?: string;
  embeds: Record<string, unknown>[];
  components: { type: 1; components: Record<string, unknown>[] }[];
}

const NOT_SET = 'none';
/** Channels listed in the panel; the embed's 4096 characters hold about 60. */
const CHANNELS_SHOWN = 25;

function select(customId: string, current: string, options: [value: string, label: string][]) {
  return {
    type: 1 as const,
    components: [
      { type: 3, custom_id: customId, options: options.map(([value, label]) => ({ value, label, default: value === current })) },
    ],
  };
}

const button = (customId: string, label: string, style = 2) => ({ type: 2, style, custom_id: customId, label });

function channelLine(channelId: string, prefs: Prefs, translit?: boolean): string {
  const script = prefs.common?.script;
  const parts = [`<#${channelId}>`, script ? SCRIPT_NAMES[script] : '—'];
  if (translit && prefs.translit?.transliterate) parts.push('avtomatična transliteracija');
  return parts.join(' · ');
}

/**
 * The panel. Every component's custom_id ends with the channel picked in it, so a change to the
 * person's own settings does not lose that choice.
 */
export function panel(store: PrefsStore, opts: PanelOptions, who: PanelUser, picked = who.channelId, notice?: string): Payload {
  const mine = store.user(who.userId);
  const configured = store.channels(who.guildId);
  const [terms, privacy] =
    DOCUMENTS[mine.slovo?.lang ?? ''] ?? DOCUMENTS[who.locale?.split('-')[0] ?? ''] ?? DOCUMENTS.isv;
  const documents = `[${terms}](${opts.links.terms}) · [${privacy}](${opts.links.privacy})`;
  const embeds = [
    { title: opts.name, description: `${opts.about}\n\n${documents}`, ...opts.revision },
    {
      title: 'Kanaly s nastrojkami',
      description: configured.length
        ? [
            ...configured.slice(0, CHANNELS_SHOWN).map((c) => channelLine(c.channelId, c.prefs, opts.translit)),
            ...(configured.length > CHANNELS_SHOWN ? [`… i ješče ${configured.length - CHANNELS_SHOWN}`] : []),
          ].join('\n')
        : 'Ješče nijedin kanal ne imaje nastrojky.',
    },
  ];

  const components: Payload['components'] = [
    select(`prefs:script:${picked}`, mine.common?.script ?? NOT_SET, [
      [NOT_SET, 'Moje pismo: kako v kanalu'],
      ...SCRIPTS.map((s): [string, string] => [s, `Moje pismo: ${SCRIPT_NAMES[s]}`]),
    ]),
  ];
  if (opts.langs) {
    components.push(
      select(`prefs:lang:${picked}`, mine.slovo?.lang ?? NOT_SET, [
        [NOT_SET, 'Moj jezyk: kako v Discordu'],
        ...opts.langs.map((l): [string, string] => [l.value, `Moj jezyk: ${l.label}`]),
      ]),
    );
  }
  components.push({
    type: 1,
    components: [
      ...(opts.translit
        ? [button(`prefs:mine:${picked}`, `Moja poslanja: ${mine.translit?.transliterate === false ? 'ne transliterovati' : 'transliterovati'}`)]
        : []),
      button(`prefs:forget:${picked}`, 'Izbrisati moje nastrojky', 4),
    ],
  });

  if (who.canManage(who.channelId) || who.canManage(picked)) {
    components.push({
      type: 1,
      components: [
        // text, voice, announcement, stage and forum channels, and threads (one set apart from its parent)
        { type: 8, custom_id: `prefs:pick:${picked}`, channel_types: [0, 2, 5, 10, 11, 12, 13, 15], default_values: [{ id: picked, type: 'channel' }] },
      ],
    });
  }
  if (who.canManage(picked)) {
    const channel = store.channel(who.guildId, picked);
    const scriptRow = select(`prefs:chan-script:${picked}`, channel.common?.script ?? NOT_SET, [
      [NOT_SET, 'Pismo kanala: ne dano'],
      ...SCRIPTS.map((s): [string, string] => [s, `Pismo kanala: ${SCRIPT_NAMES[s]}`]),
    ]);
    components.push(scriptRow);
    if (opts.translit) {
      const on = channel.translit?.transliterate === true;
      components.push({
        type: 1,
        components: [button(`prefs:chan-tr:${picked}`, `Avtomatična transliteracija: ${on ? 'da' : 'ne'}`, on ? 3 : 2)],
      });
    }
  }

  // automatic transliteration in a channel where the bot can only reply: say why, and what to do
  const replies = opts.translit && who.canManage(picked) && store.channel(who.guildId, picked).translit?.transliterate && who.canWebhook?.(picked) === false;
  // an empty content clears the notice of a previous click
  return { content: [notice, replies ? NO_WEBHOOKS : undefined].filter(Boolean).join('\n'), embeds, components };
}

/** Applies a panel component's change and gives the updated panel; undefined for other components. */
export function onPanel(store: PrefsStore, opts: PanelOptions, who: PanelUser, customId: string, values: string[] = []): Payload | undefined {
  const [prefix, action, picked] = customId.split(':');
  if (prefix !== 'prefs' || !picked) return undefined;
  const value = values[0];

  switch (action) {
    case 'script':
      store.setUser(who.userId, 'common', { script: isScript(value) ? value : undefined });
      return panel(store, opts, who, picked);
    case 'lang':
      store.setUser(who.userId, 'slovo', { lang: opts.langs?.some((l) => l.value === value) ? value : undefined });
      return panel(store, opts, who, picked);
    case 'mine':
      store.setUser(who.userId, 'translit', { transliterate: store.user(who.userId).translit?.transliterate === false ? undefined : false });
      return panel(store, opts, who, picked);
    case 'forget':
      store.forgetUser(who.userId);
      return panel(store, opts, who, picked, 'Vaše nastrojky sut izbrisane.');
    case 'pick':
      return panel(store, opts, who, value ?? picked);
  }

  // Changes to a channel: checked here, on every click, not only by showing the controls
  if (!who.canManage(picked)) return panel(store, opts, who, picked, '❌ Kanal nastrojajut jedino ljudi s pravom «Manage Channels» v nim.');
  if (action === 'chan-script') {
    store.setChannel(who.guildId, picked, 'common', { script: isScript(value) ? value : undefined });
    return panel(store, opts, who, picked);
  }
  if (action === 'chan-tr') {
    const on = store.channel(who.guildId, picked).translit?.transliterate === true;
    store.setChannel(who.guildId, picked, 'translit', { transliterate: on ? undefined : true });
    return panel(store, opts, who, picked);
  }
  return undefined;
}
