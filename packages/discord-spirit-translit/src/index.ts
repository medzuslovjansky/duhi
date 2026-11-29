import 'dotenv/config';
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as DiscordJs from 'discord.js';
import {
  isScript,
  onPanel,
  panel,
  PrefsStore,
  revisionEmbed,
  SCRIPT_NAMES,
  SCRIPTS,
  withRevision,
  type PanelOptions,
  type Script,
} from '@interslavic/discord-lib-prefs';
import { transliterateWithUrlPreservation } from './retext.ts';

const { Client, GatewayIntentBits, MessageFlags, PermissionFlagsBits, REST, Routes } = DiscordJs;

const token = process.env.DISCORD_TOKEN;
const applicationId = process.env.DISCORD_APPLICATION_ID;
if (!token || !applicationId) throw new Error('DISCORD_TOKEN and DISCORD_APPLICATION_ID are required');

// Shared with Duh Slova: compose.yml mounts the same volume into both bots
const store = new PrefsStore(process.env.PREFS_DB ?? join(process.cwd(), 'prefs.db'));

const client = new Client({
  // Message Content: automatic transliteration reads messages in the channels where it is on
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

/** Guild installs and guild contexts only. */
const SCOPE = { integration_types: [0], contexts: [0] };

const COMMANDS = [
  { type: 1, name: 'duh-transliteracije', description: 'Nastrojky i versija Duha Transliteracije', ...SCOPE },
  {
    type: 1,
    name: 'translit',
    description: 'Tekst v drugom pismu; vidite jedino vy',
    ...SCOPE,
    options: [
      { type: 3, name: 'tekst', description: 'Tekst', required: true, max_length: 2000 },
      { type: 3, name: 'pismo', description: 'V kakom pismu', required: false, choices: SCRIPTS.map((s) => ({ name: SCRIPT_NAMES[s], value: s })) },
    ],
  },
  // in a message's menu, under Apps: someone else's message in your script
  { type: 3, name: 'Transliterovati', ...SCOPE },
];

const PANEL: PanelOptions = {
  name: 'Duh Transliteracije',
  about: [
    'V kanalah s avtomatičnoju transliteracijeju povtarja poslanja v pismu kanala, ot imena avtora.',
    '`/translit` — tekst v drugom pismu, jedino dlja vas.',
    '«Transliterovati» v menu poslanja (Apps) — čuže poslanje v vašem pismu.',
  ].join('\n'),
  revision: revisionEmbed(process.env.GIT_SHA, process.env.GIT_COMMIT_TIME, process.env.CI_RUN_URL),
  translit: true,
};

/** An error as a code or its class name; never its message, which can quote the text sent. */
const codeOf = (error: unknown) => String((error as { code?: unknown })?.code ?? (error as Error)?.name ?? 'unknown');

/** Discord's 2000 characters, counted in UTF-16 (a Glagolitic letter takes two), without splitting one. */
function cut(text: string, max = 2000): string {
  if (text.length <= max) return text;
  let out = '';
  for (const ch of text) {
    if (out.length + ch.length > max - 1) break;
    out += ch;
  }
  return out + '…';
}

/** The answer of /translit and «Transliterovati»: the text alone, so «Copy Text» takes just it, and a menu of scripts. */
async function translitPayload(text: string, script: Script) {
  return {
    content: cut(await transliterateWithUrlPreservation(text, script, true)),
    components: [
      {
        type: 1,
        components: [
          { type: 3, custom_id: 'translit:to', options: SCRIPTS.map((s) => ({ value: s, label: SCRIPT_NAMES[s], default: s === script })) },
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
    canManage: canManageIn(interaction),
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
        await interaction.reply({ content: 'V tom poslanju ne jest teksta.', flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({ ...(await translitPayload(text, mine() ?? 'latn')), flags: MessageFlags.Ephemeral });
    } else if (interaction.isStringSelectMenu() && interaction.customId === 'translit:to') {
      // the shown text, written anew: Latin, Cyrillic and Glagolitic go into each other without loss
      const script = interaction.values[0];
      if (isScript(script)) await interaction.update(await translitPayload(interaction.message.content, script));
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
/** Our webhook in each channel, found or made once per process. */
const hooks = new Map<string, DiscordJs.Webhook>();

async function webhookOf(channel: HookChannel): Promise<DiscordJs.Webhook> {
  let hook = hooks.get(channel.id);
  if (!hook) {
    const own = (await channel.fetchWebhooks()).find((h) => h.applicationId === applicationId);
    hook = own ?? (await channel.createWebhook({ name: 'Duh Transliteracije' }));
    hooks.set(channel.id, hook);
  }
  return hook;
}

/**
 * Posts the text under the author's name and avatar, through the channel's webhook; Discord marks it APP.
 * Without Manage Webhooks, or when Discord refuses (a name it does not allow, 15 webhooks already),
 * it replies to the message instead.
 */
async function post(message: DiscordJs.Message<true>, content: string) {
  const thread = message.channel.isThread() ? message.channel : undefined;
  const base = thread ? thread.parent : message.channel;
  const me = message.guild.members.me;
  if (base && 'fetchWebhooks' in base && me && base.permissionsFor(me).has(PermissionFlagsBits.ManageWebhooks)) {
    const send = async () =>
      (await webhookOf(base)).send({
        content,
        username: (message.member?.displayName ?? message.author.displayName).slice(0, 80),
        avatarURL: (message.member ?? message.author).displayAvatarURL(),
        threadId: thread?.id,
        allowedMentions: { parse: [] },
      });
    try {
      await send();
      return;
    } catch (error) {
      if (codeOf(error) === '10015') {
        // Unknown Webhook: someone deleted ours; make it again, once
        hooks.delete(base.id);
        try {
          await send();
          return;
        } catch (again) {
          console.error(`webhook failed: ${codeOf(again)}`);
        }
      } else {
        console.error(`webhook failed: ${codeOf(error)}`);
      }
    }
  }
  await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
}

client.on('messageCreate', async (message) => {
  // bots, and webhooks (ours included), are not transliterated
  if (message.author.bot || message.system || !message.inGuild() || !message.content) return;
  try {
    const parentId = message.channel.isThread() ? message.channel.parentId : undefined;
    const settings = store.channelOrParent(message.guildId, message.channelId, parentId);
    if (!settings.translit?.transliterate || store.user(message.author.id).translit?.transliterate === false) return;

    const text = await transliterateWithUrlPreservation(message.content, settings.common?.script ?? 'latn');
    if (text !== message.content) await post(message, cut(text));
  } catch (error) {
    console.error(`transliteration failed: ${codeOf(error)}`);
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

/**
 * Channels enabled with the old /enable (state.db of Duh Latinice) become channels with automatic
 * transliteration into Latin. Settings made since are kept; the old file is renamed, so it runs once.
 */
function migrateStateDb() {
  const old = join(process.cwd(), 'state.db');
  if (!existsSync(old)) return;
  const db = new DatabaseSync(old);
  const rows = db.prepare('SELECT server, channel_id FROM channels WHERE enabled = 1').all() as { server: string; channel_id: string }[];
  db.close();
  for (const row of rows) store.addChannel(row.server, row.channel_id, { common: { script: 'latn' }, translit: { transliterate: true } });
  renameSync(old, `${old}.migrated`);
  console.log(`${rows.length} channels moved from state.db`);
}

client.once('clientReady', async (ready) => {
  try {
    store.present('translit', [...client.guilds.cache.keys()]);
  } catch (error) {
    console.error(`recording servers failed: ${codeOf(error)}`);
  }
  console.log(`Listening as: ${ready.user.tag}`);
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

migrateStateDb();
await client.login(token);
