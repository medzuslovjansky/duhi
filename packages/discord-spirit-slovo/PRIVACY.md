# Duh Slova — Privacy Policy

Last updated: 2026-11-30.

Duh Slova is a Discord bot that looks up words in the Interslavic dictionary. It is run on the official Interslavic Discord server. Its source code is public: https://github.com/medzuslovjansky/duhi.

**What the bot receives.** When you use `/gledaj` or `/duh-slova`, press one of its buttons or pick from its menu, Discord sends the bot that interaction: your user ID and name, the server and channel IDs, your Discord language and the text you typed. The bot does not read messages in channels.

**What the bot keeps.** Only the settings made in `/duh-slova`, or with the language menu under an answer, and nothing else: no queries, no messages.

- Your settings, under your user ID: the script and the language you chose. Nothing is stored for you until you change one of them; «Očisti moje izbory» deletes them.
- A channel's settings, under the server and channel IDs: its script, set by someone with the Manage Channels permission.

These settings are in one file shared with Duh Transliteracije, another bot of this repository, so a channel's script set in one bot holds in the other. A channel's settings are deleted when the channel is deleted, or when the last of the two bots is removed from the server. To know that, each bot keeps the IDs of the servers it is in.

**Logs.** When an answer fails, the bot writes the kind of interaction (command, button, menu) and an error code to its server log. The log holds no user IDs and nothing you typed; the code that writes it is in this repository. The log is capped at a few megabytes, older lines are dropped.

**Public answers.** «Pokaži vsim» posts the answer to the channel, with what you searched for and your name on the server above it. Server moderators can delete such a message.

**Sharing.** Nothing is sold or passed on. The bot runs on a server rented from Hetzner Online GmbH in Nuremberg, Germany (EU); the log and the settings stay on that server. Discord itself processes your messages and interactions under its own Privacy Policy. The dictionary and the Wikipedia titles the bot shows are public, and built into the bot: a lookup sends nothing to Wikipedia.

**Questions and deletion requests.** Open an issue at https://github.com/medzuslovjansky/duhi/issues.

**Changes.** We may update this policy. The current version is always at this address, with its date. Settings are kept only when someone chooses them in the bot; if the bot ever starts to keep data about people who did not choose to give it, we announce that on the Interslavic Discord server before it takes effect.
