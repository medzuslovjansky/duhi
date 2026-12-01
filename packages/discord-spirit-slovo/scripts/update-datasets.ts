// Moves each dataset in datasets.json to its latest tag on Hugging Face, with the sha256 of its files
// from that tag's data/MANIFEST.tsv (name, lines, sha256). Prints what moved; writes nothing when
// nothing did. Run by .github/workflows/datasets.yml, which builds with the change, then commits and deploys it.

import { writeFileSync } from 'node:fs';
import { DATASETS, DATASETS_JSON, dataUrl, type Dataset } from '../src/datasets.ts';
import { download } from './fetch-datasets.ts';

let moved = false;
for (const [name, pin] of Object.entries(DATASETS) as [Dataset, (typeof DATASETS)[Dataset]][]) {
  const refs = JSON.parse((await download(`https://huggingface.co/api/datasets/interslavic/${name}/refs`)).toString());
  // tags are dates, a second one of a day with a suffix (2026-11-28, 2026-11-28.2): their order is the text's
  const latest = (refs.tags as { name: string }[]).map((t) => t.name).sort().at(-1);
  if (!latest || latest <= pin.tag) continue;

  const manifest = new Map(
    (await download(`${dataUrl(name, latest)}/MANIFEST.tsv`)).toString().trim().split('\n').map((row) => {
      const [file, , sha256] = row.split('\t');
      return [file, sha256];
    }),
  );
  const files = Object.fromEntries(Object.keys(pin.files).map((file) => [file, manifest.get(file)]));
  const missing = Object.keys(files).filter((file) => !files[file]);
  if (missing.length) throw new Error(`${name} ${latest}: no ${missing.join(', ')} in MANIFEST.tsv`);

  console.log(`${name}: ${pin.tag} → ${latest}`);
  DATASETS[name] = { tag: latest, files: files as Record<string, string> };
  moved = true;
}
if (moved) writeFileSync(DATASETS_JSON, JSON.stringify(DATASETS, null, 2) + '\n');
