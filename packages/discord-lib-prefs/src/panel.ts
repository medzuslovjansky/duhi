// The settings panel of /duh-slova and /duh-transliteracije: one ephemeral message, the same in both
// bots, over the same PrefsStore. Payloads are Discord API JSON, so this package needs no discord.js.

import { transliterate } from '@interslavic/translit';
import { isScript, SCRIPTS, type Prefs, type PrefsStore, type Script } from './prefs.ts';
import type { revisionEmbed } from './revision.ts';
import { TRANSLATIONS, type Translations } from './panel-translations.ts';

export const SCRIPT_NAMES: Record<Script, string> = { latn: 'Latinica', cyrl: 'Кирилица', glag: 'Ⰳⰾⰰⰳⱁⰾⰻⱌⰰ', etym: 'Etimologičny' };

export interface PanelOptions {
  /** The bot's name, the panel's title. */
  name: string;
  /** What the bot does, in a few lines. */
  about: string;
  revision: ReturnType<typeof revisionEmbed>;
  /** Duh Transliteracije: switches for automatic transliteration. */
  translit?: boolean;
  /** A menu of the readers' languages (ENDONYMS); the pick is shared by both bots. */
  langs?: boolean;
  /** The language for a reader who picked none and whose Discord client's the bots lack; English unless given. */
  fallback?: string;
  /** The bot's own text (`about`) in other languages, by its Interslavic. */
  translations?: Translations;
  /** The bot's terms of service and privacy policy. */
  links: { terms: string; privacy: string };
}

const TAGS = { cyrl: 'isv-Cyrl', glag: 'isv-Glag' } as const;
/** Kept as written: `code`, «names», <mentions>, link targets, and names from Discord's own interface. */
const KEEP = /(`[^`]*`|«[^»]*»|<[^>]*>|\]\([^)]*\)|\bAPP\b|\bApps\b|\bDiscord\w*|GitHub Actions)/;

/** The panel's Interslavic text, written in Latin, in the reader's script. */
export function inScript(text: string, script: Script): string {
  if (script === 'latn' || script === 'etym') return text; // the panel's text has no etymological letters
  return text
    .split(KEEP)
    .map((part, i) => (i % 2 ? part : transliterate(part, TAGS[script])))
    .join('');
}

/** The readers' languages by their own names, in the dictionary's column order. */
export const ENDONYMS: Record<string, string> = {
  isv: 'Medžuslovjansky',
  en: 'English',
  ru: 'Русский',
  be: 'Беларуская',
  uk: 'Українська',
  pl: 'Polski',
  cs: 'Čeština',
  sk: 'Slovenčina',
  sl: 'Slovenščina',
  hr: 'Hrvatski',
  sr: 'Српски',
  mk: 'Македонски',
  bg: 'Български',
};
const known = (code?: string) => (code && code in ENDONYMS ? code : undefined);

/** The language the bots speak to a person: their pick in either panel, else their Discord client's, else the bot's fallback. */
export function readerLang(store: PrefsStore, userId: string, locale?: string, fallback = 'en'): string {
  return known(store.user(userId).slovo?.lang) ?? known(locale?.split('-')[0]) ?? fallback;
}

/** The bots' Interslavic text in a language, else (Interslavic, or no translation) in the reader's script; with the number for {n}. */
export function speak(lang: string, script: Script, translations?: Translations) {
  return (text: string, n?: number) => {
    const fill = (t: string) => (n === undefined ? t : t.replace('{n}', String(n)));
    const translated = lang !== 'isv' ? (translations?.[text] ?? TRANSLATIONS[text])?.[lang] : undefined;
    return translated ? fill(translated) : inScript(fill(text), script);
  };
}

/** Who opened the panel, where, and in which channels they may change settings (Manage Channels there). */
export interface PanelUser {
  guildId: string;
  userId: string;
  /** The channel the panel was opened in; in a thread, its parent. */
  channelId: string;
  canManage: (channelId: string) => boolean;
  /** Duh Transliteracije: whether it may make webhooks in a channel (Manage Webhooks there). */
  canWebhook?: (channelId: string) => boolean;
  /** The Discord client's language (en-US, uk). */
  locale?: string;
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

function channelLine(channelId: string, prefs: Prefs, w: (text: string) => string, translit?: boolean): string {
  const script = prefs.common?.script;
  const parts = [`<#${channelId}>`, script ? SCRIPT_NAMES[script] : '—'];
  if (translit && prefs.translit?.transliterate) parts.push(w('avtomatična transliteracija'));
  return parts.join(' · ');
}

/**
 * The panel. Every component's custom_id ends with the channel picked in it, so a change to the
 * person's own settings does not lose that choice.
 */
export function panel(store: PrefsStore, opts: PanelOptions, who: PanelUser, picked = who.channelId, notice?: string): Payload {
  const mine = store.user(who.userId);
  const configured = store.channels(who.guildId);
  // the reader's script, else that of the channel they opened the panel in
  const script = mine.common?.script ?? store.channel(who.guildId, who.channelId).common?.script ?? 'latn';
  const w = speak(readerLang(store, who.userId, who.locale, opts.fallback), script, opts.translations);
  const documents = `[${w('Politika servisa')}](${opts.links.terms}) · [${w('Politika privatnosti')}](${opts.links.privacy})`;
  const embeds = [
    {
      title: w(opts.name),
      description: `${w(opts.about)}\n\n${documents}`,
      // a value is a link or a time, except a local build's
      fields: opts.revision.fields.map((f) => ({ ...f, name: w(f.name), value: f.value === 'lokalna' ? w(f.value) : f.value })),
    },
    {
      title: w('Konfiguracije kanalov'),
      description: configured.length
        ? [
            ...configured.slice(0, CHANNELS_SHOWN).map((c) => channelLine(c.channelId, c.prefs, w, opts.translit)),
            ...(configured.length > CHANNELS_SHOWN ? [w('… i ješče {n}', configured.length - CHANNELS_SHOWN)] : []),
          ].join('\n')
        : w('Ješče nijedin kanal ne jest skonfigurovany.'),
    },
  ];

  const components: Payload['components'] = [
    select(`prefs:script:${picked}`, mine.common?.script ?? NOT_SET, [
      [NOT_SET, w('Moje pismo: kako v kanalu')],
      ...SCRIPTS.map((s): [string, string] => [s, `${w('Moje pismo')}: ${SCRIPT_NAMES[s]}`]),
    ]),
  ];
  if (opts.langs) {
    components.push(
      select(`prefs:lang:${picked}`, mine.slovo?.lang ?? NOT_SET, [
        [NOT_SET, w('Moj jezyk: kako v Discordu')],
        ...Object.entries(ENDONYMS).map(([code, name]): [string, string] => [code, `${w('Moj jezyk')}: ${name}`]),
      ]),
    );
  }
  components.push({
    type: 1,
    components: [
      ...(opts.translit
        ? [button(`prefs:mine:${picked}`, w(`${mine.translit?.transliterate === false ? 'Ne transliteruj' : 'Transliteruj'} moje teksty`))]
        : []),
      button(`prefs:forget:${picked}`, w('Očisti moje izbory'), 4),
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
      [NOT_SET, w('Pismo kanala: ne postavjeno')],
      ...SCRIPTS.map((s): [string, string] => [s, `${w('Pismo kanala')}: ${SCRIPT_NAMES[s]}`]),
    ]);
    components.push(scriptRow);
    if (opts.translit) {
      const on = channel.translit?.transliterate === true;
      components.push({
        type: 1,
        components: [button(`prefs:chan-tr:${picked}`, w(`Avtomatična transliteracija: ${on ? 'da' : 'ne'}`), on ? 3 : 2)],
      });
    }
  }

  // automatic transliteration in a channel where the bot can only reply: say why, and what to do
  const replies = opts.translit && who.canManage(picked) && store.channel(who.guildId, picked).translit?.transliterate && who.canWebhook?.(picked) === false;
  // an empty content clears the notice of a previous click
  return { content: [notice, replies ? NO_WEBHOOKS : undefined].filter((t) => t !== undefined).map((t) => w(t)).join('\n'), embeds, components };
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
      store.setUser(who.userId, 'slovo', { lang: opts.langs ? known(value) : undefined });
      return panel(store, opts, who, picked);
    case 'mine':
      store.setUser(who.userId, 'translit', { transliterate: store.user(who.userId).translit?.transliterate === false ? undefined : false });
      return panel(store, opts, who, picked);
    case 'forget':
      store.forgetUser(who.userId);
      return panel(store, opts, who, picked, 'Vaše izbory sut očiščene.');
    case 'pick':
      return panel(store, opts, who, value ?? picked);
  }

  // Changes to a channel: checked here, on every click, not only by showing the controls
  if (!who.canManage(picked)) return panel(store, opts, who, picked, '❌ Kanal mogut konfigurovati jedino ljudi s pravom «Manage Channels» v njem.');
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
