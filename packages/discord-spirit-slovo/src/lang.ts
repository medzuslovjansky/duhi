import { transliterate } from '@interslavic/translit';
import type { Script } from '@interslavic/discord-lib-prefs';

/** Languages in the order of the dictionary's columns. */
export const LANGS = ['isv', 'en', 'ru', 'be', 'uk', 'pl', 'cs', 'sk', 'sl', 'hr', 'sr', 'mk', 'bg'] as const;
export type Lang = (typeof LANGS)[number];

/**
 * The other Slavic Wikipedias of the dataset, with their Wikipedia codes: their titles and redirects
 * are search keys and shown on a Wikipedia item, but they are not the bot's languages (no menu, no
 * stems, an item is kept only for a title in one of the bot's).
 */
export const MINOR = ['be-tarask', 'rue', 'rsk', 'csb', 'szl', 'hsb', 'dsb', 'bs', 'sh', 'cu'] as const;
/** A Wikipedia of the dataset: one of the bot's languages, or another Slavic one. */
export type Wiki = Lang | (typeof MINOR)[number];

/**
 * Every Wikipedia of the dataset in the order a Wikipedia item lists them: the bot's languages in the
 * dictionary's order, each minor one after its kin as the dataset orders them (rue after uk, csb after
 * pl), Church Slavonic last.
 */
export const WIKI_ORDER: readonly Wiki[] = ['isv', 'en', 'ru', 'be', 'be-tarask', 'uk', 'rue', 'rsk', 'pl', 'csb', 'szl', 'cs', 'sk', 'hsb', 'dsb', 'sl', 'hr', 'bs', 'sr', 'sh', 'mk', 'bg', 'cu'];

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

export function isMinor(value: unknown): value is (typeof MINOR)[number] {
  return typeof value === 'string' && (MINOR as readonly string[]).includes(value);
}

/** Scripts of a card are those of /duh-slova; etym is the dictionary's own etymological Latin (vodų, ględati). Endonyms name the languages in the menus. */
export { ENDONYMS, isScript, SCRIPT_NAMES, SCRIPTS, type Script } from '@interslavic/discord-lib-prefs';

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
 * Search key: lowercase, no diacritics, no invisible format characters (a soft hyphen cannot be
 * typed). Interslavic goes through standard Latin first, so etymological, Latin and Cyrillic
 * spellings give the same key. Every other language, the minor Wikipedias too, folds alike: Rusyn
 * їі and Belarusian ў lose their marks, Church Slavonic its titlo.
 */
export function fold(text: string, lang: Wiki): string {
  const base = lang === 'isv' ? standard(text) : text;
  return base.normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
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
