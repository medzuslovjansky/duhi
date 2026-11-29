import { transliterate as translit } from '@interslavic/translit';
import { SCRIPTS, type Script } from '@interslavic/discord-lib-prefs';

import { hasScript } from './detect-script.ts';

const TAGS = { latn: 'isv-Latn', cyrl: 'isv-Cyrl', glag: 'isv-Glag' } as const;

export function transliterate(value: string, target: Script = 'latn'): string {
  if (!SCRIPTS.some((s) => s !== target && hasScript(value, s))) {
    return value; // the engine would otherwise respell text already in the target ("world" -> "vorld")
  }

  // Glagolitic numerals are read, never written: digits stay digits, and come back as they went
  return translit(value, TAGS[target], { glagoliticNumerals: target !== 'glag' });
}

/** A word's key for comparing words across scripts: simplified Latin, so "свєт" and "svět" match. */
export function simplify(value: string): string {
  return translit(value, 'isv-Latn-x-sloviant', { glagoliticNumerals: true });
}
