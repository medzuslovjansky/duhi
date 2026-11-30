import { transliterate } from '@interslavic/translit';
import { SCRIPT_NAMES, SCRIPTS as SETTING_SCRIPTS } from '@interslavic/discord-lib-prefs';

/** Languages in the order of the dictionary's columns. */
export const LANGS = ['isv', 'en', 'ru', 'be', 'uk', 'pl', 'cs', 'sk', 'sl', 'hr', 'sr', 'mk', 'bg'] as const;
export type Lang = (typeof LANGS)[number];

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

/** Endonyms for the command's language option. */
export const ENDONYMS: Record<Lang, string> = {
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

/**
 * Scripts of a card: those of /duh-slova, and the dictionary's own etymological Latin (vodų, ględati),
 * which a card's menu offers only.
 */
export const SCRIPTS = [...SETTING_SCRIPTS, 'etym'] as const;
export type Script = (typeof SCRIPTS)[number];
export const isScript = (value: unknown): value is Script => SCRIPTS.includes(value as Script);
export const SCRIPT_LABELS: Record<Script, string> = { ...SCRIPT_NAMES, etym: 'Etimologičny' };

const TAGS = { latn: 'isv-Latn', cyrl: 'isv-Cyrl', glag: 'isv-Glag' } as const;

/**
 * The dictionary uses etymological spelling (vodų, ględati); readers type standard Latin (vodu, gledati).
 * A channel or a reader may want the standard Cyrillic or Glagolitic instead; etymological, it stays as it is.
 */
export function standard(isv: string, script: Script = 'latn'): string {
  return script === 'etym' ? isv : transliterate(isv, TAGS[script]);
}

/** Interslavic text that is already standard Latin, in another script if asked; it has no etymological spelling. */
export const inScript = (isv: string, script?: Script) => (script === 'cyrl' || script === 'glag' ? standard(isv, script) : isv);

/**
 * Search key: lowercase, no diacritics. Interslavic goes through standard Latin first,
 * so etymological, Latin and Cyrillic spellings give the same key.
 */
export function fold(text: string, lang: Lang): string {
  const base = lang === 'isv' ? standard(text) : text;
  return base.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Dictionary language of a Discord client locale: "en-US" gives en, "de" gives nothing. */
export function langOfLocale(locale: string | undefined): Lang | undefined {
  const code = locale?.split('-')[0];
  return isLang(code) && code !== 'isv' ? code : undefined;
}

/** Letters and digits in a text as typed: 'Ѯ' has one, though its standard Latin (ks) has two. */
export const letters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** A title without its trailing disambiguation bracket: 'Mars (planeta)' gives 'Mars'. */
export const bare = (title: string) => title.replace(/\s*\([^()]*\)\s*$/, '');
