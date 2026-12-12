// The datasets the image is built from: interslavic/<name> on Hugging Face, each at the tag pinned in
// datasets.json with the sha256 of its files (from the tag's data/MANIFEST.tsv). The datasets workflow
// moves the tags (scripts/update-datasets.ts); the build writes them into the database, for the bot.

import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Dataset = 'dictionary-raw' | 'wiki-titles' | 'intelligibility';
export type Pin = { tag: string; files: Record<string, string> };

export const DATASETS_JSON = new URL('../datasets.json', import.meta.url);
export const DATASETS: Record<Dataset, Pin> = JSON.parse(readFileSync(DATASETS_JSON, 'utf8'));

/** Where a dataset's files are, at a tag. */
export const dataUrl = (name: Dataset, tag: string) => `https://huggingface.co/datasets/interslavic/${name}/resolve/${tag}/data`;

/** Downloads of a dataset at its tag; kept out of dist/, so they do not end up in the image. */
export const downloads = (name: Dataset) => join(tmpdir(), 'slovo-datasets', name, DATASETS[name].tag);
