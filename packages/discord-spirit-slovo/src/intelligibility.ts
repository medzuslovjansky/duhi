// Intelligibility of the dictionary's senses: the answers of interslavic/intelligibility (Slovosbor's
// export, CC BY 4.0), filled into the lookup database at image build time (the score is in score.ts).
//
// Usage: node src/intelligibility.ts <slovnik.db> [<intelligibility.tsv>]

import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { DATASETS, downloads } from './datasets.ts';

export { score, type Answers } from './score.ts';

export const HEADER = 'steen_id sense_uri isv lang yes dunno no false_friend other_language rare total'.split(' ');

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
