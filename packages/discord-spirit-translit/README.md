# discord-spirit-translit (Duh Transliteracije)

Discord bot that writes Interslavic messages in the channel's script: Latin, Cyrillic or Glagolitic. Formerly Duh Latinice (discord-spirit-latin).

Commands: see the [repository README](../../README.md#discord-spirit-translit). Settings live in an SQLite file shared with discord-spirit-slovo (`PREFS_DB`, see [compose.yml](../../compose.yml)).

Run locally:

```bash
cp env.example .env   # DISCORD_TOKEN, DISCORD_APPLICATION_ID
yarn dev
```

Permissions: View Channels, Send Messages, Send Messages in Threads, Read Message History, Embed Links, Manage Webhooks. Privileged intent: Message Content, only to read messages in channels with automatic transliteration.

[Terms](TERMS.md) · [Privacy](PRIVACY.md)
