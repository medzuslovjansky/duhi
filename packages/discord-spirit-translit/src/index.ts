import 'dotenv/config';
import { join } from 'node:path';
import * as DiscordJs from 'discord.js';
import {
  cut,
  isScript,
  localizations,
  onPanel,
  panel,
  PrefsStore,
  readerLang,
  revisionEmbed,
  SCRIPT_NAMES,
  SCRIPTS,
  speak,
  TRANSLIT_ABOUT,
  withRevision,
  type PanelOptions,
  type Script,
} from '@interslavic/discord-lib-prefs';
import { migrateStateDb } from './migrate.ts';
import { transliterateWithUrlPreservation } from './retext.ts';

const { Client, GatewayIntentBits, MessageFlags, Partials, PermissionFlagsBits, REST, Routes } = DiscordJs;

const token = process.env.DISCORD_TOKEN;
const applicationId = process.env.DISCORD_APPLICATION_ID;
if (!token || !applicationId) throw new Error('DISCORD_TOKEN and DISCORD_APPLICATION_ID are required');

// Shared with Duh Slova: compose.yml mounts the same volume into both bots
const store = new PrefsStore(process.env.PREFS_DB ?? join(process.cwd(), 'prefs.db'));

const client = new Client({
  // Message Content: automatic transliteration reads messages in the channels where it is on
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  // deletes and edits of messages that have left discord.js's cache (200 per channel) still arrive
  partials: [Partials.Message],
});

/** Guild installs and guild contexts only. */
const SCOPE = { integration_types: [0], contexts: [0] };

/** A description in English, for a client the bot has no language for, and in each locale's; an option's name the same way, the bot reading it by its Interslavic. */
const described = (text: string) => ({ description: localizations(text)['en-US'], description_localizations: localizations(text) });
const named = (name: string) => ({ name, name_localizations: localizations(name) });

const COMMANDS = [
  { type: 1, name: 'duh-transliteracije', ...described('Parametry i versija Duha Transliteracije'), ...SCOPE },
  {
    type: 1,
    name: 'translit',
    ...described('Tekst v drugom pismu; vidno jedino vam'),
    ...SCOPE,
    options: [
      { type: 3, ...named('tekst'), ...described('Tekst'), required: true, max_length: 2000 },
      { type: 3, ...named('pismo'), ...described('V kakom pismu'), required: false, choices: SCRIPTS.map((s) => ({ name: SCRIPT_NAMES[s], value: s })) },
    ],
  },
  // in a message's menu, under Apps: someone else's message in your script
  { type: 3, ...named('Transliterovati'), ...SCOPE },
];

const PANEL: PanelOptions = {
  name: 'Duh Transliteracije',
  about: TRANSLIT_ABOUT,
  revision: revisionEmbed(process.env.GIT_SHA, process.env.GIT_COMMIT_TIME, process.env.CI_RUN_URL),
  links: { terms: 'https://github.com/medzuslovjansky/duhi/blob/main/packages/discord-spirit-translit/TERMS.md', privacy: 'https://github.com/medzuslovjansky/duhi/blob/main/packages/discord-spirit-translit/PRIVACY.md' },
  translit: true,
  // a reader can pick their language here too; one who did not, and whose client the bots lack, reads Interslavic
  langs: true,
  fallback: 'isv',
};

/** An error as a code or its class name; never its message, which can quote the text sent. */
const codeOf = (error: unknown) => String((error as { code?: unknown })?.code ?? (error as Error)?.name ?? 'unknown');

/**
 * The answer of /translit and «Transliterovati»: the text alone, so «Copy Text» takes just it, and a menu of scripts.
 * `source` is the ID of the message transliterated, which the menu reads again.
 */
async function translitPayload(text: string, script: Script, source?: string) {
  return {
    content: cut(await transliterateWithUrlPreservation(text, script, true), 2000),
    components: [
      {
        type: 1,
        components: [
          { type: 3, custom_id: source ? `translit:to:${source}` : 'translit:to', options: SCRIPTS.map((s) => ({ value: s, label: SCRIPT_NAMES[s], default: s === script })) },
        ],
      },
    ],
    allowedMentions: { parse: [] },
  };
}

/** Manage Channels in a given channel, overrides included; the opener's own channel is not enough. */
const canManageIn = (interaction: DiscordJs.Interaction<'cached' | 'raw'>) => (channelId: string) => {
  try {
    return interaction.inCachedGuild() && interaction.member.permissionsIn(channelId).has(PermissionFlagsBits.ManageChannels);
  } catch {
    return false; // a channel the bot cannot see
  }
};

/** A thread has no settings of its own: the panel and the defaults use its parent. */
const settingsChannel = (channel: DiscordJs.Channel | null, channelId: string) =>
  channel?.isThread() ? (channel.parentId ?? channelId) : channelId;

client.on('interactionCreate', async (interaction) => {
  if (!interaction.inGuild()) return;
  const who = {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    channelId: settingsChannel(interaction.channel, interaction.channelId ?? interaction.guildId),
    locale: interaction.locale,
    canManage: canManageIn(interaction),
    canWebhook: (channelId: string) => {
      if (!interaction.inCachedGuild()) return false;
      const channel = interaction.guild.channels.cache.get(channelId);
      const base = channel?.isThread() ? channel.parent : channel;
      const me = interaction.guild.members.me;
      return Boolean(base && me && base.permissionsFor(me).has(PermissionFlagsBits.ManageWebhooks));
    },
  };
  const mine = () => store.user(who.userId).common?.script;

  try {
    if (interaction.isChatInputCommand() && interaction.commandName === 'duh-transliteracije') {
      await interaction.reply({ ...panel(store, PANEL, who), flags: MessageFlags.Ephemeral });
    } else if (interaction.isChatInputCommand() && interaction.commandName === 'translit') {
      const asked = interaction.options.getString('pismo');
      const script = (isScript(asked) ? asked : undefined) ?? mine() ?? store.channel(who.guildId, who.channelId).common?.script ?? 'latn';
      await interaction.reply({ ...(await translitPayload(interaction.options.getString('tekst', true), script)), flags: MessageFlags.Ephemeral });
    } else if (interaction.isMessageContextMenuCommand()) {
      const text = interaction.targetMessage.content;
      if (!text) {
        const w = speak(readerLang(store, who.userId, interaction.locale, PANEL.fallback), mine() ?? 'latn');
        await interaction.reply({ content: w('V tutom poslanju nema teksta.'), flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({ ...(await translitPayload(text, mine() ?? 'latn', interaction.targetId)), flags: MessageFlags.Ephemeral });
    } else if (interaction.isStringSelectMenu() && interaction.customId.startsWith('translit:to')) {
      // the original message read again, else (/translit, a message deleted or out of sight) the shown text written
      // anew: the scripts go into each other and back unchanged, but etymological letters do not survive another
      // script, and a text cut at Discord's 2000 characters stays cut
      const script = interaction.values[0];
      const source = interaction.customId.split(':')[2];
      const original = source && (await interaction.channel?.messages.fetch(source).catch(() => undefined))?.content;
      if (isScript(script)) await interaction.update(await translitPayload(original || interaction.message.content, script, source));
    } else if (interaction.isMessageComponent()) {
      const values = 'values' in interaction ? interaction.values : [];
      const payload = onPanel(store, PANEL, who, interaction.customId, values);
      if (payload) await interaction.update(payload);
    }
  } catch (error) {
    console.error(`interaction failed: ${codeOf(error)}`);
  }
});

type HookChannel = Extract<DiscordJs.GuildBasedChannel, { fetchWebhooks: unknown }>;
/** Our webhook in each channel, found or made once per process; concurrent first messages share one request. */
const hooks = new Map<string, Promise<DiscordJs.Webhook>>();

function webhookOf(channel: HookChannel): Promise<DiscordJs.Webhook> {
  let hook = hooks.get(channel.id);
  if (!hook) {
    hook = channel
      .fetchWebhooks()
      .then((all) => all.find((h) => h.applicationId === applicationId) ?? channel.createWebhook({ name: 'Duh Transliteracije' }));
    hooks.set(channel.id, hook);
    // a refusal (15 webhooks already) is kept for ten minutes instead of asked again on every message
    hook.catch(() => setTimeout(() => hooks.delete(channel.id), 10 * 60_000).unref());
  }
  return hook;
}

/** A copy the bot posted: through our webhook, or as its own reply. */
interface Copy {
  message: DiscordJs.Message;
  hook?: DiscordJs.Webhook;
  threadId?: string;
}
/** The copies of recent messages, so that deleting or editing an original does the same to its copy. */
const copies = new Map<string, Copy>();
const COPIES_KEPT = 2000;

function remember(originalId: string, copy: Copy) {
  copies.set(originalId, copy);
  if (copies.size > COPIES_KEPT) copies.delete(copies.keys().next().value!);
}

/**
 * Posts the text under the author's name and avatar, through the channel's webhook; Discord marks it APP.
 * Without Manage Webhooks, or when Discord refuses (a name it does not allow, 15 webhooks already),
 * it replies to the message instead.
 */
async function post(message: DiscordJs.Message<true>, content: string): Promise<Copy> {
  const thread = message.channel.isThread() ? message.channel : undefined;
  const base = thread ? thread.parent : message.channel;
  const me = message.guild.members.me;
  if (base && 'fetchWebhooks' in base && me && base.permissionsFor(me).has(PermissionFlagsBits.ManageWebhooks)) {
    const send = async (): Promise<Copy> => {
      const hook = await webhookOf(base);
      const sent = await hook.send({
        content,
        // the original shows the link previews already, if its author may post them
        username: (message.member?.displayName ?? message.author.displayName).slice(0, 80),
        avatarURL: (message.member ?? message.author).displayAvatarURL(),
        threadId: thread?.id,
        flags: MessageFlags.SuppressEmbeds,
        allowedMentions: { parse: [] },
      });
      return { message: sent, hook, threadId: thread?.id };
    };
    try {
      return await send();
    } catch (error) {
      if (codeOf(error) === '10015') {
        // Unknown Webhook: someone deleted ours; make it again, once
        hooks.delete(base.id);
        try {
          return await send();
        } catch (again) {
          console.error(`webhook failed: ${codeOf(again)}`);
        }
      } else {
        console.error(`webhook failed: ${codeOf(error)}`);
      }
    }
  }
  return { message: await message.reply({ content, allowedMentions: { parse: [], repliedUser: false }, flags: MessageFlags.SuppressEmbeds }) };
}

/** The message in its channel's script, or undefined when it needs no copy. */
async function transliterated(message: DiscordJs.Message<true>): Promise<string | undefined> {
  const parentId = message.channel.isThread() ? message.channel.parentId : undefined;
  const settings = store.channelOrParent(message.guildId, message.channelId, parentId);
  if (!settings.translit?.transliterate || store.user(message.author.id).translit?.transliterate === false) return undefined;
  const text = await transliterateWithUrlPreservation(message.content, settings.common?.script ?? 'latn');
  return text === message.content ? undefined : cut(text, 2000);
}

/** Originals deleted before their copy was posted (an anti-spam bot is quick); kept for a minute. */
const gone = new Set<string>();

client.on('messageCreate', async (message) => {
  // bots, and webhooks (ours included), are not transliterated
  if (message.author.bot || message.system || !message.inGuild() || !message.content) return;
  try {
    const text = await transliterated(message);
    if (!text) return;
    const copy = await post(message, text);
    if (gone.has(message.id)) await removeCopy(copy);
    else remember(message.id, copy);
  } catch (error) {
    console.error(`transliteration failed: ${codeOf(error)}`);
  }
});

const removeCopy = (copy: Copy) => (copy.hook ? copy.hook.deleteMessage(copy.message, copy.threadId) : copy.message.delete());

// A moderator deletes the original: its copy goes too; the author edits it: the copy follows
async function originalDeleted(id: string) {
  const copy = copies.get(id);
  if (!copy) {
    gone.add(id);
    setTimeout(() => gone.delete(id), 60_000).unref();
    return;
  }
  copies.delete(id);
  await removeCopy(copy).catch((error) => console.error(`deleting a copy failed: ${codeOf(error)}`));
}
client.on('messageDelete', (message) => originalDeleted(message.id));
// a ban that removes the person's messages, or a purge, deletes them in bulk
client.on('messageDeleteBulk', async (messages) => {
  for (const id of messages.keys()) await originalDeleted(id);
});

client.on('messageUpdate', async (old, updated) => {
  const copy = copies.get(updated.id);
  // Discord also updates a message when it adds a link's preview: the text is the same
  if (!copy || (!old.partial && old.content === updated.content)) return;
  try {
    const message = updated.partial ? await updated.fetch() : updated;
    if (!message.inGuild()) return;
    const text = message.content ? await transliterated(message) : undefined;
    if (!text) {
      copies.delete(message.id);
      await removeCopy(copy);
    } else if (copy.hook) {
      await copy.hook.editMessage(copy.message, { content: text, threadId: copy.threadId, allowedMentions: { parse: [] } });
    } else {
      await copy.message.edit({ content: text, allowedMentions: { parse: [], repliedUser: false } });
    }
  } catch (error) {
    console.error(`updating a copy failed: ${codeOf(error)}`);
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
client.on('guildCreate', (guild) => quietly('guildCreate', () => store.joined('translit', guild.id)));
client.on('guildDelete', (guild) => quietly('guildDelete', () => store.left('translit', guild.id)));
client.on('channelDelete', (channel) => {
  if ('guildId' in channel) quietly('channelDelete', () => store.forgetChannel(channel.guildId, channel.id));
});
client.on('threadDelete', (thread) => quietly('threadDelete', () => store.forgetChannel(thread.guildId, thread.id)));

client.once('clientReady', async (ready) => {
  try {
    const guildIds = [...client.guilds.cache.keys()];
    store.present('translit', guildIds);
    await store.sweep(client, guildIds);
  } catch (error) {
    console.error(`recording servers failed: ${codeOf(error)}`);
  }
  console.log(`Listening as: ${ready.user.tag}`);
  try {
    const moved = await migrateStateDb(join(process.cwd(), 'state.db'), store, client);
    if (moved !== undefined) console.log(`${moved} channels moved from state.db`);
  } catch (error) {
    console.error(`moving state.db failed: ${codeOf(error)}`);
  }
  try {
    // PUT counts only new commands against Discord's daily limit, so a restart costs nothing
    await new REST().setToken(token).put(Routes.applicationCommands(applicationId), { body: COMMANDS });
  } catch (error) {
    console.error(`registering commands failed: ${codeOf(error)}`);
  }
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

client.on('error', (error) => console.error(`client error: ${codeOf(error)}`));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await client.destroy();
    store.close();
    process.exit(0);
  });
}

await client.login(token);
