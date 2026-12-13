import 'dotenv/config';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as DiscordJs from 'discord.js';
import { onPanel, panel, PrefsStore, revisionEmbed, withRevision, type PanelOptions, type PanelUser } from '@interslavic/discord-lib-prefs';
import { OPTIONS } from './commands.ts';
import { handle, type BotEvent, type Settings } from './handle.ts';
import { UNREVIEWED } from './labels.ts';
import { SqliteSearch } from './search.ts';

const { Client, GatewayIntentBits, MessageFlags, PermissionFlagsBits } = DiscordJs;

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('DISCORD_TOKEN is required');

// Built into the image next to the bundle by src/build-db.ts.
const search = new SqliteSearch(process.env.SLOVNIK_DB ?? fileURLToPath(new URL('./dist/slovnik.db', import.meta.url)));

// Shared with Duh Transliteracije: compose.yml mounts the same volume into both bots
const prefs = new PrefsStore(process.env.PREFS_DB ?? join(process.cwd(), 'prefs.db'));

const PANEL: PanelOptions = {
  name: 'Duh Slova',
  about: UNREVIEWED.about.isv,
  translations: { [UNREVIEWED.about.isv]: UNREVIEWED.about },
  revision: revisionEmbed(process.env.GIT_SHA, process.env.GIT_COMMIT_TIME, process.env.CI_RUN_URL),
  links: { terms: 'https://github.com/medzuslovjansky/duhi/blob/main/packages/discord-spirit-slovo/TERMS.md', privacy: 'https://github.com/medzuslovjansky/duhi/blob/main/packages/discord-spirit-slovo/PRIVACY.md' },
  langs: true,
};

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

/** Who asks and where, for the settings panel; a thread is set up through its parent. */
function panelUser(interaction: DiscordJs.Interaction<'cached' | 'raw'>): PanelUser {
  const channel = interaction.channel;
  const channelId = interaction.channelId ?? interaction.guildId;
  return {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    channelId: channel?.isThread() ? (channel.parentId ?? channelId) : channelId,
    locale: interaction.locale,
    // Manage Channels in a given channel, overrides included; the opener's own channel is not enough
    canManage: (id) => {
      try {
        return interaction.inCachedGuild() && interaction.member.permissionsIn(id).has(PermissionFlagsBits.ManageChannels);
      } catch {
        return false; // a channel the bot cannot see
      }
    },
  };
}

/** The person's and the channel's settings; none when the file cannot be read, and the answer goes as before. */
function settingsOf(who: PanelUser): Settings {
  try {
    const mine = prefs.user(who.userId);
    return { reader: mine.slovo?.lang, script: mine.common?.script, channelScript: prefs.channel(who.guildId, who.channelId).common?.script };
  } catch (error) {
    console.error(`reading settings failed: ${codeOf(error)}`);
    return {};
  }
}

/** The discord.js interaction as a plain event for handle(), or undefined for anything else. */
function eventOf(interaction: DiscordJs.Interaction, settings: Settings = {}): BotEvent | undefined {
  const locale = interaction.locale;
  if (interaction.isAutocomplete() || interaction.isChatInputCommand()) {
    // /gledaj or /lookup: their options under their own names
    const names = OPTIONS[interaction.commandName as keyof typeof OPTIONS];
    if (!names) return undefined;
    const lang = interaction.options.getString(names.lang) ?? undefined;
    if (interaction.isAutocomplete()) return { kind: 'autocomplete', prefix: interaction.options.getFocused(), lang };
    return { kind: 'command', command: interaction.commandName as 'gledaj' | 'lookup', query: interaction.options.getString(names.text) ?? '', id: interaction.options.getInteger(names.id) ?? undefined, lang, where: interaction.options.getString(names.where) ?? undefined, locale, ...settings };
  }
  if (!interaction.isMessageComponent()) return undefined;
  const ephemeral = interaction.message.flags.has(MessageFlags.Ephemeral);
  if (interaction.isStringSelectMenu()) return { kind: 'select', customId: interaction.customId, values: interaction.values, locale, ephemeral, ...settings };
  if (interaction.isButton()) {
    // the name on the server: a cached member's, else the nickname in the interaction, else the account's
    const { member } = interaction;
    const by = (member && 'displayName' in member ? member.displayName : member?.nick) ?? interaction.user.displayName;
    // the rights come with the press: the presser's now, in this channel or thread
    const right = interaction.channel?.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
    const canPost = interaction.memberPermissions?.has(right) ?? false;
    return { kind: 'button', customId: interaction.customId, locale, by, ephemeral, canPost, ...settings };
  }
  return undefined;
}

/** An error as a code (DiscordAPIError 10062 = answered too late) or its class name; never its message. */
const codeOf = (error: unknown) => String((error as { code?: unknown })?.code ?? (error as Error)?.name ?? 'unknown');

client.on('interactionCreate', async (interaction) => {
  const who = interaction.inGuild() ? panelUser(interaction) : undefined;
  try {
    if (who && interaction.isChatInputCommand() && interaction.commandName === 'duh-slova') {
      await interaction.reply({ ...panel(prefs, PANEL, who), flags: MessageFlags.Ephemeral });
      return;
    }
    if (who && interaction.isMessageComponent() && interaction.customId.startsWith('prefs:')) {
      const payload = onPanel(prefs, PANEL, who, interaction.customId, 'values' in interaction ? interaction.values : []);
      if (payload) await interaction.update(payload);
      return;
    }
  } catch (error) {
    console.error(`panel failed: ${codeOf(error)}`);
    return;
  }

  const event = eventOf(interaction, who && !interaction.isAutocomplete() ? settingsOf(who) : undefined);
  if (!event) return;
  try {
    // handle() decides; this only carries it out
    const reaction = await handle(event, search);
    if (reaction.kind === 'choices' && interaction.isAutocomplete()) await interaction.respond(reaction.choices);
    if (!interaction.isRepliable()) return;
    if (reaction.kind === 'reply') await interaction.reply({ ...reaction.payload, flags: reaction.ephemeral ? MessageFlags.Ephemeral : undefined });
    if (!interaction.isMessageComponent()) return;
    if (reaction.kind === 'acknowledge') await interaction.deferUpdate();
    if (reaction.kind === 'update') await interaction.update(reaction.payload);
    if (reaction.kind === 'remember' && who) {
      if (reaction.reader) prefs.setUser(who.userId, 'slovo', { lang: reaction.reader });
      if (reaction.script) prefs.setUser(who.userId, 'common', { script: reaction.script });
      await interaction.update(reaction.payload);
    }
    if (reaction.kind === 'post') {
      const channel = interaction.channel;
      // a channel the bot cannot send to: a public reply to the button
      if (!channel?.isSendable()) return void (await interaction.reply(reaction.payload));
      await interaction.deferUpdate();
      // who shared it is in the payload's first card
      await channel.send(reaction.payload).then(
        () => interaction.deleteReply(),
        // no right to post in the channel: shared as before, a reply to the button
        () => interaction.followUp(reaction.payload),
      );
    }
  } catch (error) {
    // Only the kind and a code: a DiscordAPIError carries our request body, which quotes what the person typed.
    console.error(`${event.kind} failed: ${codeOf(error)}`);
  }
});

// Write the running commit (GIT_SHA from the image) into the bot's profile; the deploy workflow reads it back.
client.once('clientReady', async (ready) => {
  try {
    const guildIds = [...client.guilds.cache.keys()];
    prefs.present('slovo', guildIds);
    await prefs.sweep(client, guildIds);
  } catch (error) {
    console.error(`recording servers failed: ${codeOf(error)}`);
  }
  console.log(`Listening as: ${ready.user.tag}`);
  const sha = process.env.GIT_SHA;
  if (!sha) return;
  try {
    const { description } = await ready.application.fetch();
    const updated = withRevision(description ?? '', sha);
    if (updated !== description) await ready.application.edit({ description: updated });
  } catch (error) {
    console.error(`publishing revision failed: ${codeOf(error)}`);
  }
});

// A deleted channel's settings go; a server's, when the last of our bots leaves it
const quietly = (what: string, write: () => void) => {
  try {
    write();
  } catch (error) {
    console.error(`${what} failed: ${codeOf(error)}`);
  }
};
client.on('guildCreate', (guild) => quietly('guildCreate', () => prefs.joined('slovo', guild.id)));
client.on('guildDelete', (guild) => quietly('guildDelete', () => prefs.left('slovo', guild.id)));
client.on('channelDelete', (channel) => {
  if ('guildId' in channel) quietly('channelDelete', () => prefs.forgetChannel(channel.guildId, channel.id));
});
client.on('threadDelete', (thread) => quietly('threadDelete', () => prefs.forgetChannel(thread.guildId, thread.id)));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await client.destroy();
    prefs.close();
    process.exit(0);
  });
}

await client.login(token);
