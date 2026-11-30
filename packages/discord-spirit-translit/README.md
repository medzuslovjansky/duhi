# discord-spirit-translit (Duh Transliteracije)

Discord bot that writes Interslavic messages in the channel's script: Latin, Cyrillic, Glagolitic, or etymological Latin (ѫ ѧ ѣ written as ų ę ě; text without such letters stays as it is). Formerly Duh Latinice (discord-spirit-latin).

Commands: see the [repository README](../../README.md#discord-spirit-translit). Settings live in an SQLite file shared with discord-spirit-slovo (`PREFS_DB`, see [compose.yml](../../compose.yml)).

Run locally:

```bash
cp env.example .env   # DISCORD_TOKEN, DISCORD_APPLICATION_ID
yarn dev
```

Permissions: View Channels, Send Messages, Send Messages in Threads, Read Message History, Embed Links. Privileged intent: Message Content, only to read messages in channels with automatic transliteration.

Manage Webhooks is not asked for the whole server: it would let the bot see and change every webhook in every channel. Give it in each channel with automatic transliteration: Edit Channel → Permissions → add Duh Transliteracije → Manage Webhooks. Its threads get it too. Without it, the bot replies to messages there instead of posting copies under the author's name; the panel says so.

[Terms](TERMS.md) · [Privacy](PRIVACY.md)
