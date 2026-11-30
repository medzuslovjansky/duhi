// Downloads the Wikipedia titles of the tag in src/wiki-dataset.ts for src/build-wiki.ts, checks each
// file's sha256 against the one pinned there, and adds URL, tag, sha256 and licence to dist/SOURCE.tsv.
// Files already downloaded with the right sha256 are not downloaded again.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WIKI } from '../src/wiki-dataset.ts';
import { download } from './fetch-words.ts';

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

mkdirSync(WIKI.dir, { recursive: true });
const recorded = existsSync('dist/SOURCE.tsv') ? readFileSync('dist/SOURCE.tsv', 'utf8') : '';
for (const { name, licence, sha256: want } of Object.values(WIKI.files)) {
  const path = join(WIKI.dir, name);
  const url = `${WIKI.base}/${name}`;
  if (!existsSync(path) || sha256(readFileSync(path)) !== want) {
    const data = await download(url);
    const got = sha256(data);
    if (got !== want) throw new Error(`${url}: sha256 ${got}, expected ${want}; was the tag moved?`);
    writeFileSync(path, data);
  }
  const source = [url, WIKI.tag, want, licence].join('\t');
  if (!recorded.split('\n').includes(source)) appendFileSync('dist/SOURCE.tsv', source + '\n');
  console.log(source);
}
