import { transliterate as translit } from '@interslavic/translit';
import { SCRIPTS, type Script } from '@interslavic/discord-lib-prefs';

import { hasScript, UNICODE_SCRIPT } from './detect-script.ts';

const TAGS = { latn: 'isv-Latn', cyrl: 'isv-Cyrl', glag: 'isv-Glag', etym: 'isv-Latn-x-etymolog' } as const;

export function transliterate(value: string, target: Script = 'latn'): string {
  if (!SCRIPTS.some((s) => UNICODE_SCRIPT[s] !== UNICODE_SCRIPT[target] && hasScript(value, s))) {
    return value; // the engine would otherwise respell text already in the target ("world" -> "vorld")
  }

  // numbers in Glagolitic are written with letters (11 → Ⰰ҃Ⰺ҃), and read back as digits
  return translit(value, TAGS[target], { glagoliticNumerals: true });
}

/** A word's key for comparing words across scripts: simplified Latin, so "свєт" and "svět" match. */
export function simplify(value: string): string {
  return translit(value, 'isv-Latn-x-sloviant', { glagoliticNumerals: true });
}
