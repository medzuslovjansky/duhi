import { SCRIPTS, type Script } from '@interslavic/discord-lib-prefs';
import { simplify } from './transliterate.ts';

/** Unicode script names, for \p{Script=…}; etymological Latin is Latin. */
export const UNICODE_SCRIPT = { latn: 'Latin', cyrl: 'Cyrillic', glag: 'Glagolitic', etym: 'Latin' } as const;
const HAS = Object.fromEntries(SCRIPTS.map((s) => [s, new RegExp(`\\p{Script=${UNICODE_SCRIPT[s]}}`, 'u')])) as Record<Script, RegExp>;
/** The scripts Unicode tells apart. */
const WRITTEN = SCRIPTS.filter((s) => s !== 'etym');

export function hasScript(text: string | null | undefined, script: Script): boolean {
  return text != null && HAS[script].test(text);
}

const scriptOf = (word: string) => WRITTEN.find((s) => hasScript(word, s));

/**
 * Whether a message needs no transliteration into `target`: it is written in it, or it says the
 * same thing in several scripts, one of them `target` (a post in Cyrillic with its Latin copy below).
 */
export function isInScriptOrBalanced(text: string, target: Script = 'latn'): boolean {
  if (target === 'etym') target = 'latn'; // in Latin letters, so Latin text needs no copy
  const present = WRITTEN.filter((s) => hasScript(text, s));

  if (present.length === 0) return true; // no letters
  if (!present.includes(target)) return false;
  if (present.length === 1) return true; // only the target

  const counts = Object.fromEntries(WRITTEN.map((s) => [s, new Map<string, number>()])) as Record<Script, Map<string, number>>;
  const lemmas = new Set<string>();
  text.replace(/([\p{Script=Cyrillic}\p{Script=Glagolitic}\p{Script=Latin}\p{Mark}]+)/gu, (_match, word: string) => {
    const script = scriptOf(word);
    const lemma = simplify(word.normalize('NFC').toLowerCase());
    lemmas.add(lemma);

    if (script) {
      counts[script].set(lemma, (counts[script].get(lemma) || 0) + 1);
    }

    return word;
  });

  // a word counts against the balance as many times as a non-target script has it beyond the rarest script
  let nonBalancedCount = 0;
  for (const lemma of lemmas) {
    const seen = present.map((s) => counts[s].get(lemma) || 0);
    const leastCommon = Math.min(...seen);
    present.forEach((s, i) => {
      if (s !== target) nonBalancedCount += seen[i] - leastCommon;
    });
  }

  return nonBalancedCount <= lemmas.size / present.length;
}
