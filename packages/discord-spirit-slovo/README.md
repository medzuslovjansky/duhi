# discord-spirit-slovo

Dictionary lookup bot. Commands: [repository README](../../README.md#discord-spirit-slovo).

## Where the data comes from

| File | What | Source |
| --- | --- | --- |
| `dist/words.tsv` | The dictionary's `words` sheet, downloaded at build time by `scripts/fetch-words.ts` | The sheet behind [interslavic-dictionary.com](https://interslavic-dictionary.com); URL, time and sha256 in `dist/SOURCE.tsv` and the build log |
| `src/vendor/migrate.cjs` | Splits `words` rows into senses and lemmas | `words-lemmas-migration/migrate.js`, unchanged |
| `src/site-labels.json` | Interslavic labels the bot shows, with translations | `src/translations/data.json` of [sonic16x/interslavic](https://github.com/sonic16x/interslavic) (MIT, © Sergey Cherebedov) |
| `wiki`, `wiki_key`, `wiki_stem`, `lemma_wiki` in `dist/slovnik.db` | Wikipedia article titles and redirects in the bot's languages, for the subjects known in at least `MIN_LANGS` of them | [interslavic/wiki-titles](https://huggingface.co/datasets/interslavic/wiki-titles) at the tag pinned in `src/wiki-dataset.ts`: `titles.tsv` (CC0) and `redirects.tsv` (CC BY-SA 4.0) |

The sheet keeps no history, so two builds of one commit can carry different dictionaries; `dist/SOURCE.tsv` in the image says which. Reading a dated dataset from Hugging Face instead is [#24](https://github.com/medzuslovjansky/duhi/issues/24).

`src/__fixtures__/wiki-redirects-sample.tsv` is under CC BY-SA 4.0, `wiki-titles-sample.tsv` under CC0.

`node scripts/vendor-site-labels.ts <data.json>` refreshes the labels. The few the site lacks are in `UNREVIEWED` in `src/labels.ts`. A leading `!` or `#` in a translation cell marks an unchecked machine translation; the bot shows it in italics.

## How a lookup works

1. `yarn build` runs `src/build-db.ts`: the snapshot goes through `migrate`, then into `dist/slovnik.db` (SQLite). Every Interslavic lemma is inflected with [@interslavic/morphology](https://www.npmjs.com/package/@interslavic/morphology) and its forms are indexed, so `pisal` finds `pisati`. Then `src/build-wiki.ts` adds the Wikipedia titles under the same folding (`Mars (planeta)` is found as `mars`).
2. Wikipedia is asked only when the dictionary has no word, form or stem matching the query:

   | The dictionary finds | The reply |
   | --- | --- |
   | the word, a form or the stem | the dictionary only |
   | only words starting the same | up to three Wikipedia items if Wikipedia has the name, else those words |
   | only near misspellings, or nothing | up to three Wikipedia items if Wikipedia has the name or, failing that, its stems (`Krakowie`, `Чешской Республике`), else those words |

   A Wikipedia item shows its titles by language, the Interslavic one first when there is one, each a link to its article. A proper noun named like an isv article (`Italija`) gets a «Vikipedija» link on its card; a common noun (`kniga`) only when the article's English title is one of its English translations. A noun's translation is a link to its language's Wikipedia when exactly one article there is named like it, and the sense's other languages do not agree on another one (`ru` сталь → ru.wikipedia.org/wiki/Сталь).
3. `src/handle.ts` maps each interaction to a reply through the `Search` interface (`src/search.types.ts`); `src/index.ts` wires it to discord.js.
4. `src/render/embed.ts` turns results into Discord messages.

Commands are registered by `src/register.ts`, which the deploy workflow runs. The bot asks for the `Guilds` intent only.

## Checks

`yarn test` runs the tests in `src/` over the samples in `src/__fixtures__`. After `yarn build` it also runs `src/full-db.test.ts` over the whole database (the queries of `src/__fixtures__/wiki-eval.tsv`, and Discord's limits for every card with a Wikipedia link), and `scripts/smoke-paradigms.ts`, which renders the word card of every lemma and fails if one breaks a Discord limit or an inflecting single-word lemma has no forms.

`yarn test:visual` takes screenshots of the messages and compares them with `visual/cards.spec.ts-snapshots/` (needs `npx playwright install chromium`; not part of the image build).
