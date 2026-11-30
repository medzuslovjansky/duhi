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

/** Names of the options, as the bot reads them: English, as for a client the bot has no language for. */
export const OPTIONS = { text: label('textOption', 'en'), lang: label('langOption', 'en') };

/** An option's name in English and in each locale's language. */
function named(key: LabelKey) {
  return { name: label(key, 'en'), name_localizations: Object.fromEntries(Object.entries(LOCALES).map(([locale, lang]) => [locale, label(key, lang)])) };
}

/** Guild installs and guild contexts only. */
const SCOPE = { integration_types: [0], contexts: [0] };

export const COMMANDS = [
  { type: 1, name: 'duh-slova', ...localized('settingsCommand'), ...SCOPE },
  {
    type: 1,
    name: 'gledaj',
    ...localized('aboutSmallTitle'),
    ...SCOPE,
    options: [
      { type: 3, ...named('textOption'), ...localized('typeWordLabel'), required: true, autocomplete: true, max_length: 100 },
      {
        type: 3,
        ...named('langOption'),
        ...localized('intelligibilityLanguage'),
        required: false,
        choices: LANGS.map((lang) => ({ name: `${lang} · ${ENDONYMS[lang]}`, value: lang })),
      },
    ],
  },
];
