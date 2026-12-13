# Duhi

Interslavic bots for Discord.

[![Deploy](https://github.com/medzuslovjansky/duhi/actions/workflows/deploy.yml/badge.svg)](https://github.com/medzuslovjansky/duhi/actions/workflows/deploy.yml)
[![production](https://img.shields.io/github/deployments/medzuslovjansky/duhi/production?label=production)](https://github.com/medzuslovjansky/duhi/deployments/production)
[![attestations](https://img.shields.io/badge/build-attested-2ea44f?logo=github)](https://github.com/medzuslovjansky/duhi/attestations)
[![status](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmedzuslovjansky%2Fduhi%2Fstatus%2Fbadge.json)](https://github.com/medzuslovjansky/duhi/blob/status/STATUS.md)
[![hosting](https://img.shields.io/badge/hosting-Hetzner%20cx23%20%C2%B7%20Nuremberg-D50C2D?logo=hetzner&logoColor=white)](docs/OPERATIONS.md)

## Bots

| Bot | What it does | User ID |
| --- | --- | --- |
| [![Add discord-spirit-translit to Discord](https://img.shields.io/badge/discord--spirit--translit-5865F2?logo=discord&logoColor=white)](https://discord.com/oauth2/authorize?client_id=1430518339821895750&scope=bot+applications.commands&permissions=274877991936) | Writes messages in the channel's script, Latin, Cyrillic, Glagolitic or etymological Latin, under the author's name. Formerly Duh Latinice. [Commands](#discord-spirit-translit) · [Terms](packages/discord-spirit-translit/TERMS.md) · [Privacy](packages/discord-spirit-translit/PRIVACY.md) | `1430518339821895750` |
| [![Add discord-spirit-slovo to Discord](https://img.shields.io/badge/discord--spirit--slovo-5865F2?logo=discord&logoColor=white)](https://discord.com/oauth2/authorize?client_id=1441016941358878760&scope=bot+applications.commands) | Looks words up in the [Interslavic dictionary](https://interslavic-dictionary.com), from Interslavic or from any language it translates into. [Commands](#discord-spirit-slovo) · [Terms](packages/discord-spirit-slovo/TERMS.md) · [Privacy](packages/discord-spirit-slovo/PRIVACY.md) | `1441016941358878760` |

These bots are used on the [official Interslavic Discord server](https://discord.com/invite/n3saqm27QW).
Add them with the buttons in the table. [How to verify a bot →](docs/VERIFY.md)

Problems and ideas: [open an issue](https://github.com/medzuslovjansky/duhi/issues).

## Commands

### discord-spirit-translit

Silent until automatic transliteration is turned on for a channel in `/duh-transliteracije`. In such a channel, a message not written in the channel's script is posted again in it, under the author's name and avatar (Discord marks it APP); the original stays. When the original is edited or deleted, the copy follows, for messages posted since the bot last started; older copies are deleted by hand. Without the Manage Webhooks permission the bot replies to the message instead.

| Command | Effect |
| --- | --- |
| `/duh-transliteracije` | Settings and the running version. Everyone: their own script, and whether their messages are transliterated. Manage Channels: each channel's script and automatic transliteration. |
| `/translit tekst:<text> [pismo:<script>]` | The text in another script, visible only to you, with a menu to switch scripts |
| «Transliterovati» (message menu → Apps) | Someone else's message in your script, visible only to you |

### discord-spirit-slovo

Replies are visible only to the person who asked; a button posts the reply to the channel.

A card above the results says what was searched and where the answer comes from, with a link to that source: the dictionary, or the Wikipedia titles and redirects of the dated release the bot was built with.

| Command | Effect |
| --- | --- |
| `/gledaj [tekst:<word>] [id:<number>] [jezyk:<language>] [kde:<where>]`<br>`/lookup [text:<word>] [id:<number>] [lang:<language>] [where:<where>]` | Finds the word in the dictionary, in any language or in the one given. Suggestions appear while typing. The two commands are the same; only their option names differ. |
| `/duh-slova` | Settings and the running version: your script and language; with Manage Channels, each channel's script |

Interslavic words come in your script, else the channel's; the menus under an answer change its language and script, and a copy shown to everyone keeps them. The two bots share these settings: a channel's script set in one is the script in the other.

Picking a word under the results opens its card: every meaning and the table of forms.

When the dictionary has nothing of that name (a city, a person), the bot shows what Wikipedia calls it, with a link when the Interslavic Wikipedia has an article.

`kde:slovnik` or `kde:viki` in the text searches the dictionary only, or Wikipedia only: `/gledaj tekst:Київ kde:viki`. The `kde`/`where` option does the same; with a different `kde:` also in the text, both sources are searched. The `id` option (or `id:474` in the text) shows the dictionary entry with that id, the one its card gives; with it, the words are not searched.

## More

- [Contributing](CONTRIBUTING.md): run and test the bots locally, add a bot
- [Verification](docs/VERIFY.md): how to check what runs on the server
- [Operations](docs/OPERATIONS.md): server, secrets, deployment setup
