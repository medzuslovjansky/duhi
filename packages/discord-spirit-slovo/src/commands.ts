import { label, type LabelKey } from './labels.ts';
import { ENDONYMS, LANGS, type Lang } from './lang.ts';

/** Discord locales (discord.com/developers/docs/reference#locales) the site has labels for. */
const LOCALES: Record<string, Lang> = { 'en-US': 'en', 'en-GB': 'en', ru: 'ru', uk: 'uk', pl: 'pl', cs: 'cs', hr: 'hr', bg: 'bg' };

/** A description in English, the language of a client the bot has none for, and in each locale's. */
function localized(key: LabelKey) {
  return {
    description: label(key, 'en'),
    description_localizations: Object.fromEntries(Object.entries(LOCALES).map(([locale, lang]) => [locale, label(key, lang)])),
  };
}

/** The two lookup commands, the same but for the names of their options: Interslavic in /gledaj, English in /lookup. */
export const OPTIONS = {
  gledaj: { text: 'tekst', lang: 'jezyk', where: 'kde' },
  lookup: { text: 'text', lang: 'lang', where: 'where' },
} as const;

/** A choice's name in English and in each locale's language. */
function named(key: LabelKey) {
  return { name: label(key, 'en'), name_localizations: Object.fromEntries(Object.entries(LOCALES).map(([locale, lang]) => [locale, label(key, lang)])) };
}

/** Guild installs and guild contexts only. */
const SCOPE = { integration_types: [0], contexts: [0] };

export const COMMANDS = [
  { type: 1, name: 'duh-slova', ...localized('settingsCommand'), ...SCOPE },
  ...Object.entries(OPTIONS).map(([name, option]) => ({
    type: 1,
    name,
    ...localized('aboutSmallTitle'),
    ...SCOPE,
    options: [
      { type: 3, name: option.text, ...localized('typeWordLabel'), required: true, autocomplete: true, max_length: 100 },
      {
        type: 3,
        name: option.lang,
        ...localized('intelligibilityLanguage'),
        required: false,
        choices: LANGS.map((lang) => ({ name: `${lang} · ${ENDONYMS[lang]}`, value: lang })),
      },
      // the values of kde: (parseQuery); everywhere adds none
      {
        type: 3,
        name: option.where,
        ...localized('where'),
        required: false,
        choices: [
          { ...named('everywhere'), value: 'vsekde' },
          { ...named('dictionary'), value: 'slovnik' },
          { ...named('wikipedia'), value: 'viki' },
        ],
      },
    ],
  })),
];
