// Downloads the files of each dataset in datasets.json at its pinned tag, checks each one's sha256
// against the pinned one, and records URL, tag, sha256 and licence in dist/SOURCE.tsv.
// Files already downloaded with the right sha256 are not downloaded again.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATASETS, dataUrl, downloads, type Dataset } from '../src/datasets.ts';

/** Licences of the files, as the datasets' READMEs give them. */
const LICENCES: Record<string, string> = {
  'words.tsv': 'unknown (see the dataset LICENSE.md)',
  'titles.tsv': 'CC0-1.0',
  'redirects.tsv': 'CC-BY-SA-4.0',
  'views.tsv': 'CC0-1.0',
  'intelligibility.tsv': 'CC-BY-4.0',
};

/** The body of a URL, with three tries. */
export async function download(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

if (import.meta.main) {
  const sources: string[] = [];
  for (const [name, { tag, files }] of Object.entries(DATASETS) as [Dataset, (typeof DATASETS)[Dataset]][]) {
    mkdirSync(downloads(name), { recursive: true });
    for (const [file, want] of Object.entries(files)) {
      const path = join(downloads(name), file);
      const url = `${dataUrl(name, tag)}/${file}`;
      if (!existsSync(path) || sha256(readFileSync(path)) !== want) {
        const data = await download(url);
        const got = sha256(data);
        if (got !== want) throw new Error(`${url}: sha256 ${got}, expected ${want}; was the tag moved?`);
        writeFileSync(path, data);
      }
      sources.push([url, tag, want, LICENCES[file]].join('\t'));
    }
  }
  mkdirSync('dist', { recursive: true });
  writeFileSync('dist/SOURCE.tsv', sources.join('\n') + '\n');
  console.log(sources.join('\n'));
}
