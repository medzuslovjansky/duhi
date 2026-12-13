import { label, type LabelKey } from './labels.ts';
import { ENDONYMS, LANGS, type Lang } from './lang.ts';

/** Discord locales (discord.com/developers/docs/reference#locales) the site has labels for. */
const LOCALES: Record<string, Lang> = { 'en-US': 'en', 'en-GB': 'en', ru: 'ru', uk: 'uk', pl: 'pl', cs: 'cs', hr: 'hr', bg: 'bg' };

/** A description in English, the language of a client the bot has none for, and in each locale's; in /gledaj Interslavic for everyone. */
function localized(key: LabelKey, interslavic = false) {
  if (interslavic) return { description: label(key, 'isv') };
  return {
    description: label(key, 'en'),
    description_localizations: Object.fromEntries(Object.entries(LOCALES).map(([locale, lang]) => [locale, label(key, lang)])),
  };
}

/** The two lookup commands, the same but for the names of their options: Interslavic in /gledaj, English in /lookup. */
export const OPTIONS = {
  gledaj: { text: 'tekst', id: 'id', lang: 'jezyk', where: 'kde' },
  lookup: { text: 'text', id: 'id', lang: 'lang', where: 'where' },
} as const;

/** The name of a where choice as the client shows it: Interslavic in /gledaj; in /lookup its locale's, else English. */
export function choiceName(key: LabelKey, command: string, locale?: string): string {
  return label(key, command === 'gledaj' ? 'isv' : (locale && LOCALES[locale]) || 'en');
}

/** A choice's name: in /gledaj Interslavic for everyone; in /lookup English and in each locale's language. */
function named(key: LabelKey, interslavic: boolean) {
  if (interslavic) return { name: label(key, 'isv') };
  return { name: label(key, 'en'), name_localizations: Object.fromEntries(Object.entries(LOCALES).map(([locale, lang]) => [locale, label(key, lang)])) };
}

/** Guild installs and guild contexts only. */
const SCOPE = { integration_types: [0], contexts: [0] };

export const COMMANDS = [
  { type: 1, name: 'duh-slova', ...localized('settingsCommand'), ...SCOPE },
  ...Object.entries(OPTIONS).map(([name, option]) => ({
    type: 1,
    name,
    ...localized('aboutSmallTitle', name === 'gledaj'),
    ...SCOPE,
    options: [
      // the word or the entry number: either one
      { type: 3, name: option.text, ...localized('typeWordLabel', name === 'gledaj'), required: false, autocomplete: true, max_length: 100 },
      { type: 4, name: option.id, ...localized('entryId', name === 'gledaj'), required: false, min_value: 1 },
      {
        type: 3,
        name: option.lang,
        ...localized('intelligibilityLanguage', name === 'gledaj'),
        required: false,
        choices: LANGS.map((lang) => ({ name: `${lang} · ${ENDONYMS[lang]}`, value: lang })),
      },
      // the values of kde: (parseQuery); everywhere adds none
      {
        type: 3,
        name: option.where,
        ...localized('where', name === 'gledaj'),
        required: false,
        choices: [
          { ...named('everywhere', name === 'gledaj'), value: 'vsekde' },
          { ...named('dictionary', name === 'gledaj'), value: 'slovnik' },
          { ...named('wikipedia', name === 'gledaj'), value: 'viki' },
        ],
      },
    ],
  })),
];
