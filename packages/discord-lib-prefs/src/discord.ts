/** What the settings need of discord.js's Client; a structural type, so this package does without discord.js. */
export interface Discord {
  guilds: { cache: { has(id: string): boolean } };
  channels: { fetch(id: string): Promise<unknown> };
}

/** Discord's answers for a channel that is gone or hidden from the bot: Unknown Channel, Missing Access. */
const GONE = ['10003', '50001'];
const codeOf = (error: unknown) => String((error as { code?: unknown })?.code ?? '');

/**
 * Whether a channel's settings still have a use: the bot is in its server, and Discord has the channel
 * and shows it to the bot. Throws when Discord cannot tell (an outage), so nothing is deleted on a guess.
 */
export async function stillThere(discord: Discord, guildId: string, channelId: string): Promise<boolean> {
  if (!discord.guilds.cache.has(guildId)) return false;
  try {
    return Boolean(await discord.channels.fetch(channelId));
  } catch (error) {
    if (GONE.includes(codeOf(error))) return false;
    throw error;
  }
}
