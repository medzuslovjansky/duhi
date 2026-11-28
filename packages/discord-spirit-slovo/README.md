# discord-spirit-slovo

Dictionary lookup bot. Commands: [repository README](../../README.md#discord-spirit-slovo).

## Where the data comes from

| File | What | Source |
| --- | --- | --- |
| `dist/words.tsv` | The dictionary's `words` sheet, downloaded at build time by `scripts/fetch-words.ts` | The sheet behind [interslavic-dictionary.com](https://interslavic-dictionary.com); URL, time and sha256 in `dist/SOURCE.tsv` and the build log |
| `src/vendor/migrate.cjs` | Splits `words` rows into senses and lemmas | `words-lemmas-migration/migrate.js`, unchanged |
| `src/site-labels.json` | Interslavic labels the bot shows, with translations | `src/translations/data.json` of [sonic16x/interslavic](https://github.com/sonic16x/interslavic) (MIT, © Sergey Cherebedov) |
| `wiki`, `wiki_key`, `lemma_wiki` in `dist/slovnik.db` | Wikipedia article titles in the bot's 13 languages, the names Wikipedia redirects to them, and the dictionary nouns named like an isv article | [interslavic/wiki-titles](https://huggingface.co/datasets/interslavic/wiki-titles), tag `2026-11-01`: `data/titles.tsv` (CC0, from Wikidata) and `data/redirects.tsv` (CC BY-SA 4.0, from the Wikipedia dumps). Downloaded by `scripts/fetch-wiki.ts` into the system temp directory, not `dist/`; tag and sha256 pinned in `src/build-wiki.ts`, also written to `dist/SOURCE.tsv` |

The sheet keeps no history, so two builds of one commit can carry different dictionaries; `dist/SOURCE.tsv` in the image says which. Reading a dated dataset from Hugging Face instead is [#24](https://github.com/medzuslovjansky/duhi/issues/24).

Of `titles.tsv` the build keeps the items with an article in at least 7 of the bot's 13 languages, or in Interslavic, except disambiguation pages (143 thousand of 396 thousand; `MIN_LANGS` in `src/build-wiki.ts`), and their titles in those languages. Of `redirects.tsv` it keeps the redirects of those items in those languages, except the Latin ones of the Serbian Wikipedia and any whose key the item already has (0.8 of 4.8 million). With everything kept the database would grow by 237 MB instead of 107. A new dump is a new tag: change `WIKI` in `src/build-wiki.ts` (URL and sha256 from the tag's `data/MANIFEST.tsv`).

`src/__fixtures__/wiki-redirects-sample.tsv` is a sample of `redirects.tsv` and keeps its licence, CC BY-SA 4.0, not the repository's MIT; `wiki-titles-sample.tsv` is CC0.

`node scripts/vendor-site-labels.ts <data.json>` refreshes the labels. The few the site lacks are in `UNREVIEWED` in `src/labels.ts`. A leading `!` or `#` in a translation cell marks an unchecked machine translation; the bot shows it in italics.

## How a lookup works

1. `yarn build` runs `src/build-db.ts`: the snapshot goes through `migrate`, then into `dist/slovnik.db` (SQLite). Every Interslavic lemma is inflected with [@interslavic/morphology](https://www.npmjs.com/package/@interslavic/morphology) and its forms are indexed, so `pisal` finds `pisati`. Then `src/build-wiki.ts` adds the Wikipedia titles, keyed by the same folding as the dictionary, without the disambiguation bracket (`Mars (planeta)` is found as `mars`).
2. When the dictionary has no word, form or stem of the query's name (only a prefix or a guess, or nothing), `find` adds up to three Wikipedia items after the dictionary results, the item known in more languages first (Albert Einstein before einsteinium): an item with an Interslavic article shows its title and a link to isv.wikipedia.org; the others show their titles in the other Wikipedias, and no Interslavic name. A proper noun named exactly like an isv article (`Italija`) gets a «Vikipedija» link on its card; a common noun (`kniga`) only when the article's English title is one of its English translations.
3. `src/handle.ts` maps each interaction to a reply through the `Search` interface (`src/search.types.ts`); `src/index.ts` wires it to discord.js.
4. `src/render/embed.ts` turns results into Discord messages.

Commands are registered by `src/register.ts`, which the deploy workflow runs. The bot asks for the `Guilds` intent only.

## Checks

`yarn test` runs, over a sample of the sheet in `src/__fixtures__`:

| File | Checks |
| --- | --- |
| `build-db.test.ts` | what `migrate` makes of the sample (input), the tables built from it (output), what is dropped from Wikipedia, and that a changed or truncated dataset fails the build |
| `paradigm.test.ts` | the forms of a few lemmas |
| `search.test.ts` | what queries find, suggestions, when Wikipedia is asked and in which order, and an `EXPLAIN QUERY PLAN` check that no lookup scans a table |
| `render.test.ts` | the messages, and Discord's message limits |
| `conversation.test.ts` | whole conversations: look up, open a word, show it to the channel |

After `yarn build` it also renders the word card of every lemma of the full dictionary (`scripts/smoke-paradigms.ts`) and fails if a single-word lemma of an inflecting part of speech has no forms, or a card breaks a Discord limit; and renders every card with a Wikipedia link and the answer for every isv article title (`scripts/smoke-wiki.ts`), failing on a Discord limit or a malformed link.

`yarn eval:wiki` runs the queries of `src/__fixtures__/wiki-eval.tsv` over the built database and prints what each gives against what it should; it fails when a named item is not first (or not within the row's `rank`). With `--write-baseline <file>` before a change and `--baseline <file>` after, it also checks that the dictionary part of the answers to some 53 thousand queries (every 20th label of each language, every lemma) did not change.

`yarn test:visual` takes screenshots of the messages and compares them with `visual/cards.spec.ts-snapshots/` (needs `npx playwright install chromium`; not part of the image build).
