# discord-spirit-slovo

Dictionary lookup bot. Commands: [repository README](../../README.md#discord-spirit-slovo).

## Where the data comes from

| File | What | Source |
| --- | --- | --- |
| `sense`, `lemma`, `label`, `term` in `dist/slovnik.db` | The dictionary's `words` sheet | `words.tsv` of [interslavic/dictionary-raw](https://huggingface.co/datasets/interslavic/dictionary-raw), a dated copy of the sheet behind [interslavic-dictionary.com](https://interslavic-dictionary.com) |
| `src/vendor/migrate.cjs` | Splits `words` rows into senses and lemmas | `words-lemmas-migration/migrate.js`, unchanged |
| `src/site-labels.json` | Interslavic labels the bot shows, with translations | `src/translations/data.json` of [sonic16x/interslavic](https://github.com/sonic16x/interslavic) (MIT, © Sergey Cherebedov) |
| `wiki`, `wiki_key`, `wiki_stem`, `lemma_wiki`, `wiki_views`, `wiki_lang` in `dist/slovnik.db` | Wikipedia article titles and redirects in the bot's languages and in the other Slavic Wikipedias of the dataset (`be-tarask` `rue` `rsk` `csb` `szl` `hsb` `dsb` `bs` `sh` `cu`), for every subject of the dataset with an article in one of the bot's languages; how much each item and each Wikipedia is read, which orders the answers | [interslavic/wiki-titles](https://huggingface.co/datasets/interslavic/wiki-titles): `titles.tsv` (CC0), `redirects.tsv` (CC BY-SA 4.0) and `views.tsv` (CC0) |
| `vote` in `dist/slovnik.db` | How well the speakers of each Slavic language understand each row, as answered on [Slovosbor](https://slovosbor.online); the cards show it as Slovosbor's 0–6 score (`src/intelligibility.ts`) | `intelligibility.tsv` of [interslavic/intelligibility](https://huggingface.co/datasets/interslavic/intelligibility) (CC BY 4.0) |

Both datasets are read at the tag pinned in `datasets.json`, with the sha256 of each file: `scripts/fetch-datasets.ts` downloads them and checks it, and records URL, tag, sha256 and licence in `dist/SOURCE.tsv`; the build writes the tags into the database, for the bot's links. Every day the Datasets workflow moves the pins to the latest tags, commits that to main and deploys it.

`src/__fixtures__/wiki-redirects-sample.tsv` is under CC BY-SA 4.0, `wiki-titles-sample.tsv` under CC0, `intelligibility-sample.tsv` under CC BY 4.0 (Slovosbor).

`node scripts/vendor-site-labels.ts <data.json>` refreshes the labels. The few the site lacks are in `UNREVIEWED` in `src/labels.ts`: the bot's own Interslavic wording and machine translations of it, all awaiting review. A leading `!` or `#` in a translation cell marks an unchecked machine translation; the bot shows it in italics.

## Which language the interface is in

An answer is in the asker's language (`/duh-slova`, else their Discord client's, else English) and script (`/duh-slova`, else the channel's). Every answer has a gear button that opens a language menu and a script menu (Latinica, Кирилица, Ⰳⰾⰰⰳⱁⰾⰻⱌⰰ, and Etimologičny, the dictionary's own etymological spelling) in place; on a public copy, it sends the presser their own answer with the menus open. A pick redraws that card only; «Pametaj moj izbor» under the menus saves it as the presser's `/duh-slova` language and script. The card's forms, a word picked from it and its public copy keep its language and script, carried in the components' IDs. Wikipedia titles have no etymological spelling and stay as they are. Names (the sources, «Vikipedija», the languages in the menu) stay as they are. The `/duh-slova` panel follows the same language; the command and option descriptions follow the Discord client.

`src/handle.ts` decides every answer, including whether it replaces the message, goes to the channel, or is refused because the presser may not post there; `src/conversation.test.ts` plays those conversations. `src/index.ts` only reads the interaction and carries the answer out.

## How a lookup works

1. `yarn build` runs `src/build-db.ts`: the sheet goes through `migrate`, then into `dist/slovnik.db` (SQLite). Every Interslavic lemma is inflected with [@interslavic/morphology](https://www.npmjs.com/package/@interslavic/morphology) and its forms are indexed, so `pisal` finds `pisati`. Then `src/build-wiki.ts` adds the Wikipedia titles under the same folding (`Mars (planeta)` is found as `mars`).
2. Wikipedia is asked only when the dictionary has no word, form or stem matching the query:

   | The dictionary finds | The reply |
   | --- | --- |
   | the word, a form or the stem | the dictionary only |
   | only words starting the same | up to three Wikipedia items if Wikipedia has the name and it beats those words (`beatsGuess` in `src/wiki-rank.ts`: how much the item is read, and how many read the Wikipedia of the match against that of the words), else those words |
   | only near misspellings, or nothing | up to three Wikipedia items if Wikipedia has the name or, failing that, its stems (`Krakowie`, `Чешской Республике`), else those words |

   A Wikipedia item shows its titles by language, the Interslavic one first when there is one, each a link to its article; the other Slavic Wikipedias' titles stand next to their kin (`rue` after `uk`, `csb` and `szl` after `pl`, `cu` last), and are the first to go when a message runs out of room. Their titles and redirects are searched (`Янко Чеман` is the `rue` title), folded like the rest but not stemmed. Items come in the order of `strength()` in `src/wiki-rank.ts`: how much people read them, and how many read the Wikipedia that names them so (`Crvenka` is rubella, an `sh` redirect, then the town). A proper noun named like an isv article (`Italija`) gets a «Vikipedija» link on its card; a common noun (`kniga`) only when the article's English title is one of its English translations. A noun's translation is a link to its language's Wikipedia when exactly one article there is named like it, and the sense's other languages do not agree on another one (`ru` сталь → ru.wikipedia.org/wiki/Сталь).
3. `src/handle.ts` maps each interaction to a reply through the `Search` interface (`src/search.types.ts`); `src/index.ts` wires it to discord.js.
4. `src/render/embed.ts` turns results into Discord messages.

Commands are registered by `src/register.ts`, which the deploy workflow runs. The bot asks for the `Guilds` intent only.

## Checks

`yarn test` runs the tests in `src/` over the samples in `src/__fixtures__`. After `yarn build` it also runs `src/full-db.test.ts` over the whole database (the queries of `src/__fixtures__/wiki-eval.tsv`, and Discord's limits for every card with a Wikipedia link), and `scripts/smoke-paradigms.ts`, which renders the word card of every lemma and fails if one breaks a Discord limit or an inflecting single-word lemma has no forms.

`yarn test:visual` takes screenshots of the messages and compares them with `visual/cards.spec.ts-snapshots/` (needs `npx playwright install chromium`; not part of the image build).
