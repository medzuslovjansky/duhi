// Intelligibility of the dictionary's senses: the answers of interslavic/intelligibility (Slovosbor's
// export, CC BY 4.0), filled into the lookup database at image build time, and the 0–6 score
// slovosbor.online shows for them.
//
// Usage: node src/intelligibility.ts <slovnik.db> [<intelligibility.tsv>]

import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { DATASETS, downloads } from './datasets.ts';

export const HEADER = 'steen_id sense_uri isv lang yes dunno no false_friend other_language rare total'.split(' ');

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

/**
 * Fills vote (created empty by buildDb) with the answers of each dictionary row, by language.
 * A row of the dataset without a steen_id, or with one the dictionary does not have, is left out.
 */
export async function buildIntelligibility(db: DatabaseSync, lines: AsyncIterable<string> | Iterable<string>) {
  const senses = new Set((db.prepare('SELECT id FROM sense').all() as { id: number }[]).map((r) => r.id));
  // the answers to every word of a row are summed (Angličan, Angličanin)
  const add = db.prepare(
    'INSERT INTO vote VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET yes = yes + excluded.yes, dunno = dunno + excluded.dunno, no = no + excluded.no',
  );
  const stats = { rows: 0, kept: 0, noId: 0, unknownId: 0 };
  let header = true;
  db.exec('BEGIN');
  for await (const line of lines) {
    if (header) {
      if (line !== HEADER.join('\t')) throw new Error(`intelligibility.tsv: header changed: ${line}`);
      header = false;
      continue;
    }
    const [id, , , lang, yes, dunno, no] = line.split('\t');
    stats.rows++;
    if (!id) stats.noId++;
    else if (!senses.has(Number(id))) stats.unknownId++;
    else {
      add.run(Number(id), lang, Number(yes), Number(dunno), Number(no));
      stats.kept++;
    }
  }
  if (header) throw new Error('intelligibility.tsv: empty');
  db.exec('COMMIT');
  return stats;
}

if (import.meta.main) {
  const [, , target, source] = process.argv;
  if (!target) throw new Error('usage: node src/intelligibility.ts <slovnik.db> [<intelligibility.tsv>]');
  const db = new DatabaseSync(target);
  const path = source ?? join(downloads('intelligibility'), 'intelligibility.tsv');
  const stats = await buildIntelligibility(db, createInterface({ input: createReadStream(path), crlfDelay: Infinity }));
  if (!source) db.prepare("INSERT INTO meta VALUES ('intelligibility', ?)").run(DATASETS.intelligibility.tag);
  db.close();
  console.log(`${target}: intelligibility of ${stats.kept} of ${stats.rows} rows (${stats.noId} without a steen_id, ${stats.unknownId} of an id not in the dictionary)`);
}
