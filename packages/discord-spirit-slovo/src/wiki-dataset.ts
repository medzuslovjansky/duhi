// The Wikipedia dataset the image reads. Its own module, without side effects: the bot links to
// the tag, and must not bundle build-wiki.ts, which runs as a script.

import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The publication the image reads: a tag of the dataset, never `main`. A new tag: its URL and the sha256 from its data/MANIFEST.tsv. */
export const WIKI = {
  base: 'https://huggingface.co/datasets/interslavic/wiki-titles/resolve/2026-11-01/data',
  tag: '2026-11-01',
  files: {
    titles: { name: 'titles.tsv', licence: 'CC0-1.0', sha256: '77c104e1810d80c5730cf2f278cb72060723812f16c6b8452c50db05b290b1e8' },
    redirects: { name: 'redirects.tsv', licence: 'CC-BY-SA-4.0', sha256: '0e3bf6dd9086ff250dfa142996db4c1df5c40f7a6441353feeb376acdee8d4fb' },
  },
  /** Downloads are kept out of dist/, so they do not end up in the image. */
  dir: join(tmpdir(), 'slovo-wiki-titles', '2026-11-01'),
} as const;
