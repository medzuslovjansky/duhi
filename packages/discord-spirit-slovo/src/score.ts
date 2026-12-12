// The 0–6 intelligibility score slovosbor.online shows, from the answers of interslavic/intelligibility.
// Apart from intelligibility.ts so that the bot does not load the build-time dataset pins.

/** Answers of one language to one sense; false friends, other languages and rare things do not count to the score. */
export type Answers = { lang: string; yes: number; dunno: number; no: number };

/** Slovosbor's weights: the three branches weigh the same; BCMS is one bucket; the minor languages weigh nothing. */
const BUCKETS: { weight: number; langs: string[] }[] = [
  { weight: 1 / 6, langs: ['ru'] },
  { weight: 1 / 12, langs: ['be'] },
  { weight: 1 / 12, langs: ['uk'] },
  { weight: 1 / 6, langs: ['pl'] },
  { weight: 1 / 12, langs: ['cs'] },
  { weight: 1 / 12, langs: ['sk'] },
  { weight: 1 / 12, langs: ['bg'] },
  { weight: 1 / 12, langs: ['mk'] },
  { weight: 1 / 12, langs: ['sl'] },
  { weight: 1 / 12, langs: ['hr', 'sr', 'bs', 'cnr'] },
];

/**
 * The score Slovosbor shows, 0–6 with one decimal; undefined when no weighted language answered.
 * A bucket understands (yes + ½·dunno) / (yes + dunno + no) of the word. A bucket without answers
 * counts 0 to the lower bound and 1 to the upper one; the score is the middle of the two, times six.
 */
export function score(answers: Answers[]): number | undefined {
  let present = 0;
  let sum = 0;
  for (const bucket of BUCKETS) {
    let understood = 0;
    let total = 0;
    for (const a of answers) {
      if (!bucket.langs.includes(a.lang)) continue;
      understood += a.yes + a.dunno / 2;
      total += a.yes + a.dunno + a.no;
    }
    if (total === 0) continue;
    present += bucket.weight;
    sum += bucket.weight * (understood / total);
  }
  if (present === 0) return undefined;
  const missing = 1 - present < 1e-9 ? 0 : 1 - present;
  return Math.round((sum + (sum + missing)) * 30) / 10;
}
