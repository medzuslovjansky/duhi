# Duh Transliteracije — Privacy Policy

Last updated: 2026-11-29.

Duh Transliteracije (formerly Duh Latinice) is a Discord bot that writes Interslavic text in Latin (standard or etymological), Cyrillic or Glagolitic letters. It is run on the official Interslavic Discord server. Its source code is public: https://github.com/medzuslovjansky/duhi.

**What the bot receives.** Discord sends the bot the messages of the channels it can see (the Message Content intent). The bot reads a message's text only in a channel where automatic transliteration is turned on; elsewhere it looks only at the channel's settings and ignores the message. When you use `/translit`, «Transliterovati», `/duh-transliteracije` or their menus and buttons, Discord sends the bot that interaction: your user ID, the server and channel IDs and the text.

**What the bot does with a message.** In a channel with automatic transliteration, a message not written in the channel's script is posted again in it, through the channel's webhook, under your server name and avatar. Discord marks such a post APP. Your original message stays as it is. The text is processed in memory and not stored.

**What the bot keeps.** Only settings, and nothing else: no messages, no texts.

- Your settings, under your user ID: the script you chose, and whether your messages are transliterated. Nothing is stored for you until you change one of them; «Očisti moje izbory» deletes them.
- A channel's settings, under the server and channel IDs: its script and whether automatic transliteration is on, set by someone with the Manage Channels permission.

These settings are in one file shared with Duh Slova, another bot of this repository, so a channel's script set in one bot holds in the other. A channel's settings are deleted when the channel is deleted, or when the last of the two bots is removed from the server. To know that, each bot keeps the IDs of the servers it is in.

**Logs.** When something fails, the bot writes what failed and an error code to its server log. The log holds no user IDs and no message text. The log is capped at a few megabytes, older lines are dropped.

**Sharing.** Nothing is sold or passed on. The bot runs on a server rented from Hetzner Online GmbH in Nuremberg, Germany (EU); the log and the settings stay on that server. Discord itself processes your messages and interactions under its own Privacy Policy.

**Questions and deletion requests.** Open an issue at https://github.com/medzuslovjansky/duhi/issues.

**Changes.** We may update this policy. The current version is always at this address, with its date. Settings are kept only when someone chooses them in the bot; if the bot ever starts to keep data about people who did not choose to give it, we announce that on the Interslavic Discord server before it takes effect.
