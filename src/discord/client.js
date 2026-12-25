import { setCachedBotOwnerId } from '../agent/tools.js';
import { ActivityType, Client, GatewayIntentBits, Events, MessageFlags, Partials, Options, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { setupModeratorAndChat } from './moderator.js';
import {
  getGuildConfig,
  getAllPendingReminders,
  removeGuildReminder,
  getStarboardEntry,
  setStarboardEntry,
  getAllPendingGiveaways,
  endGuildGiveaway,
  getGuildChatter,
  setGuildChatter,
  removeGuildChatterTrigger,
  getAllActiveChatters,
  getGuildTimezone
} from '../util/storage.js';
import { generateChatterMessage } from '../agent/aiServices.js';
import { log, sanitizeErrorForDiscord } from '../util/log.js';
import { pickRandom } from '../util/random.js';
import { attachAuditLogListener } from './modlog.js';
import { handleModmailPick, MODMAIL_PICKER_ID } from './modmail.js';
import { handleSlashInteraction, registerSlashCommands } from './slash.js';

export const guildScope = new AsyncLocalStorage();

let clientInstance = null;
let clientReadyPromise = null;

export const PRIVILEGED_INTENTS = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildEmojisAndStickers,
  GatewayIntentBits.GuildIntegrations,
  GatewayIntentBits.GuildWebhooks,
  GatewayIntentBits.GuildInvites,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.DirectMessages,
  GatewayIntentBits.GuildScheduledEvents,
  GatewayIntentBits.AutoModerationConfiguration,
  GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildMembers
];

export const BASE_INTENTS = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildEmojisAndStickers,
  GatewayIntentBits.GuildIntegrations,
  GatewayIntentBits.GuildWebhooks,
  GatewayIntentBits.GuildInvites,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.DirectMessages,
  GatewayIntentBits.GuildScheduledEvents,
  GatewayIntentBits.AutoModerationConfiguration
];

const CLIENT_PARTIALS = [
  Partials.Channel,
  Partials.Message,
  Partials.User,
  Partials.GuildMember,
  Partials.Reaction
];

export function isDiscordConfigured() {
  const token = process.env.DISCORD_BOT_TOKEN;
  return Boolean(token && token.trim());
}

export function isDiscordReady() {
  return Boolean(clientInstance && clientInstance.isReady());
}

function attachEventHandlers(client) {
  client.on(Events.Error, (err) => {
    console.error('⚠️ [Discord Gateway] Client error:', err.message || err);
  });
  client.on(Events.ShardError, (err, shardId) => {
    console.error(`⚠️ [Discord Gateway] Shard ${shardId} error:`, err.message || err);
  });
  client.on(Events.ShardDisconnect, (event, shardId) => {
    console.warn(`⚠️ [Discord Gateway] Shard ${shardId} disconnected:`, event?.reason || event);
  });
  client.on(Events.ShardReconnecting, (shardId) => {
    console.log(`🔄 [Discord Gateway] Shard ${shardId} reconnecting...`);
  });

  // Handle new member join: Auto-role & Welcome messages
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!member || member.user?.bot || !member.guild) return;
    const cfg = getGuildConfig(member.guild.id);

    // 1. Auto-Role
    if (cfg?.autorole?.enabled && cfg?.autorole?.roleId) {
      try {
        const role = await member.guild.roles.fetch(cfg.autorole.roleId).catch(() => null);
        if (role && member.guild.members.me?.roles.highest.position > role.position) {
          await member.roles.add(role, 'Bobby Auto-Role on join');
        }
      } catch (err) {
        console.error(`[AutoRole] Failed:`, err.message);
      }
    }

    // 2. Welcome Message
    if (cfg?.welcome?.enabled && cfg?.welcome?.channelId) {
      try {
        const channel = await member.guild.channels.fetch(cfg.welcome.channelId).catch(() => null);
        if (channel && channel.isTextBased()) {
          const template = cfg.welcome.message || 'Welcome {user} to {server}! 🎉 You are member #{count}.';
          const rendered = template
            .replace(/{user}/g, `<@${member.id}>`)
            .replace(/{username}/g, member.user.username)
            .replace(/{server}/g, member.guild.name)
            .replace(/{count}/g, String(member.guild.memberCount));

          await channel.send({
            content: rendered,
            allowedMentions: { users: [member.id] }
          });
        }
      } catch (err) {
        console.error(`[Welcome] Failed:`, err.message);
      }
    }
  });

  client.on(Events.MessageReactionAdd, (reaction, user) => handleReaction(client, reaction, user, true));
  client.on(Events.MessageReactionRemove, (reaction, user) => handleReaction(client, reaction, user, false));

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isStringSelectMenu() && interaction.customId === MODMAIL_PICKER_ID) {
        await handleModmailPick(interaction, client);
      } else if (interaction.isStringSelectMenu() && interaction.customId.startsWith('bobby_role_select_')) {
        await handleRoleMenu(interaction, client);
      } else if (interaction.isChatInputCommand() || interaction.isModalSubmit()) {
        await handleSlashInteraction(interaction, client);
      }
    } catch (err) {
      console.error('[Interaction Error]', err.message);
      const reply = { content: `Something went wrong: ${sanitizeErrorForDiscord(err)}`, flags: MessageFlags.Ephemeral };
      await (interaction.replied || interaction.deferred ? interaction.followUp(reply) : interaction.reply(reply)).catch(() => null);
    }
  });

  attachAuditLogListener(client);
  setupModeratorAndChat(client);
}

/** Self-service role dropdown created by create_role_menu. */
async function handleRoleMenu(interaction, client) {
  const { guild, member } = interaction;
  if (!guild || !member) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const botMe = guild.members.me || (await guild.members.fetch(client.user.id).catch(() => null));

  for (const { value: roleId } of interaction.component.options) {
    const role = await guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.permissions.has(PermissionFlagsBits.Administrator)) continue;
    if (botMe && botMe.roles.highest.position <= role.position) continue;

    const wants = interaction.values.includes(roleId);
    if (wants === member.roles.cache.has(roleId)) continue;
    if (wants) await member.roles.add(role, 'Bobby Select Menu Role');
    else await member.roles.remove(role, 'Bobby Select Menu Role');
  }
  await interaction.editReply({ content: 'Your roles have been updated.' });
}

function findReactionRoleId(mappings, emoji) {
  const { id, name } = emoji;
  return mappings[id || name] || mappings[name] || mappings[`<:${name}:${id}>`] || mappings[`<a:${name}:${id}>`];
}

async function applyReactionRole(client, reaction, user, added) {
  const { guild } = reaction.message;
  const mappings = getGuildConfig(guild.id)?.reaction_roles?.[reaction.message.id]?.mappings;
  const roleId = mappings && findReactionRoleId(mappings, reaction.emoji);
  if (!roleId) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  const role = await guild.roles.fetch(roleId).catch(() => null);
  if (!member || !role || role.permissions.has(PermissionFlagsBits.Administrator)) return;

  const botMe = guild.members.me || (await guild.members.fetch(client.user.id).catch(() => null));
  if (!botMe || botMe.roles.highest.position <= role.position) return;
  if (added) await member.roles.add(role, 'Bobby Reaction Role self-assign');
  else await member.roles.remove(role, 'Bobby Reaction Role remove');
}

/** Every reaction feeds two independent features: reaction roles and the starboard. */
export async function handleReaction(client, reaction, user, added) {
  if (!reaction || user.bot) return;
  if (reaction.partial) await reaction.fetch().catch(() => null);
  if (reaction.message.partial) await reaction.message.fetch().catch(() => null);
  if (!reaction.message.guild) return;

  await applyReactionRole(client, reaction, user, added).catch((err) => {
    console.error('[ReactionRole Error]', err.message);
  });
  await handleStarboardReaction(reaction, user, !added);
}

async function onReady(readyClient, hasPrivileged) {
  await readyClient.application?.fetch?.().catch(() => null);
  const owner = readyClient.application?.owner;
  if (owner?.members) {
    for (const memberId of owner.members.keys()) setCachedBotOwnerId(memberId);
  } else if (owner?.id) {
    setCachedBotOwnerId(owner.id);
  }
  readyClient.user?.setPresence({
    activities: [{ name: 'the server | @Bobby', type: ActivityType.Watching }],
    status: 'online'
  });
  await performSelfCheck(readyClient, hasPrivileged).catch(() => null);
  await registerSlashCommands(readyClient);
  startPersistentReminders(readyClient);
  startPersistentGiveaways(readyClient);
  startPersistentChatter(readyClient);
}

/** Log in and resolve once the client is ready and all persistent jobs are armed. */
function connect(client, token, hasPrivileged) {
  return new Promise((resolve, reject) => {
    client.once(Events.ClientReady, (readyClient) => {
      onReady(readyClient, hasPrivileged).then(() => resolve(readyClient), reject);
    });
    client.login(token.trim()).catch(reject);
  });
}

async function loginClientWithFallback(token) {
  const baseClientOptions = {
    allowedMentions: { parse: [] },
    partials: CLIENT_PARTIALS,
    makeCache: Options.cacheWithLimits({
      MessageManager: 35,
      ThreadManager: 10,
      StageInstanceManager: 0
    }),
    sweepers: {
      messages: {
        interval: 300,
        lifetime: 900
      }
    }
  };

  const client = new Client({ ...baseClientOptions, intents: PRIVILEGED_INTENTS });
  attachEventHandlers(client);

  try {
    await connect(client, token, true);
    return { client, hasPrivileged: true };
  } catch (err) {
    if (err.code === 'DisallowedIntents' || err.message?.includes('disallowed') || err.message?.includes('intent')) {
      console.warn('\n⚠️ [Discord Gateway] Message Content or Server Members intent is not enabled in Discord Developer Portal.');
      console.warn('⚠️ Falling back to base intents. Enable "Message Content Intent" and "Server Members Intent" in Discord Developer Portal > Bot.\n');

      try {
        client.destroy();
      } catch (_) {}

      const fallbackClient = new Client({ ...baseClientOptions, intents: BASE_INTENTS });
      attachEventHandlers(fallbackClient);

      await connect(fallbackClient, token, false);
      return { client: fallbackClient, hasPrivileged: false };
    }

    try {
      client.destroy();
    } catch (_) {}
    throw err;
  }
}

/**
 * Initialize and return the Discord client promise/instance.
 */
export function startDiscordClient() {
  if (clientReadyPromise) return clientReadyPromise;

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !token.trim()) {
    throw new Error('DISCORD_BOT_TOKEN is missing in environment variables.');
  }

  clientReadyPromise = loginClientWithFallback(token)
    .then(({ client }) => {
      clientInstance = client;
      return client;
    })
    .catch((err) => {
      clientReadyPromise = null;
      throw err;
    });

  return clientReadyPromise;
}

export function getDiscordClient() {
  return clientInstance;
}

/**
 * Resume active timers on boot so reminders survive bot restarts.
 */
export function startPersistentReminders(client) {
  try {
    const pending = getAllPendingReminders();
    if (pending.length === 0) return;
    const now = Date.now();
    for (const r of pending) {
      const remainingMs = Math.max(r.dueAt - now, 0);
      setTimeout(async () => {
        try {
          const ch = await client.channels.fetch(r.channelId).catch(() => null);
          if (ch && ch.isTextBased()) {
            await ch.send({
              content: `<@${r.userId}> **Reminder:** ${r.note}`,
              allowedMentions: { users: [r.userId] }
            });
          }
        } catch (err) {
          console.error('[Persistent Reminder Error]', err.message);
        } finally {
          removeGuildReminder(r.guildId, r.id);
        }
      }, remainingMs);
    }
  } catch (err) {
    console.error('[Reminders] Failed to initialize:', err.message);
  }
}

/**
 * Handle Starboard reactions (Carl-bot parity).
 */
const starboardLocks = new Map();

export async function handleStarboardReaction(reaction, user, isRemove = false) {
  if (reaction?.emoji?.name !== '⭐' || !reaction.message?.guild) return;
  // One update at a time per message, or two quick stars would post it twice.
  const key = reaction.message.id;
  const previous = starboardLocks.get(key) || Promise.resolve();
  const current = previous.then(() => updateStarboard(reaction, isRemove));
  starboardLocks.set(key, current);
  await current;
  if (starboardLocks.get(key) === current) starboardLocks.delete(key);
}

async function updateStarboard(reaction, isRemove) {
  const { guild } = reaction.message;
  const cfg = getGuildConfig(guild.id);
  const sb = cfg?.starboard;
  if (!sb?.channelId || sb.channelId === reaction.message.channelId) return;

  const threshold = sb.threshold || 3;
  const count = reaction.count || 0;

  try {
    const sbChannel = await guild.channels.fetch(sb.channelId).catch(() => null);
    if (!sbChannel || !sbChannel.isTextBased()) return;

    const entry = getStarboardEntry(guild.id, reaction.message.id);

    if (count >= threshold) {
      const msg = reaction.message;
      const author = msg.author;
      const imageAttachment = msg.attachments?.find((a) => a.contentType?.startsWith('image/'))?.url;

      const embed = new EmbedBuilder()
        .setColor('#FFA500')
        .setAuthor({ name: author ? author.username : 'User', iconURL: author?.displayAvatarURL?.({ dynamic: true }) })
        .setDescription(msg.content || (imageAttachment ? '[Image Only]' : '...'))
        .addFields({ name: 'Original', value: `[Jump to message](${msg.url})`, inline: false })
        .setFooter({ text: `ID: ${msg.id}` })
        .setTimestamp(msg.createdTimestamp || Date.now());

      if (imageAttachment) {
        embed.setImage(imageAttachment);
      }

      const content = `⭐ **${count}** | <#${msg.channelId}>`;

      if (entry && entry.starboardMessageId) {
        const existingMsg = await sbChannel.messages.fetch(entry.starboardMessageId).catch(() => null);
        if (existingMsg) {
          await existingMsg.edit({ content, embeds: [embed] });
          setStarboardEntry(guild.id, msg.id, { starboardMessageId: existingMsg.id, count });
          return;
        }
      }

      const sent = await sbChannel.send({ content, embeds: [embed] });
      setStarboardEntry(guild.id, msg.id, { starboardMessageId: sent.id, count });
    } else if (isRemove && count < threshold && entry && entry.starboardMessageId) {
      const existingMsg = await sbChannel.messages.fetch(entry.starboardMessageId).catch(() => null);
      if (existingMsg) {
        if (count === 0) {
          await existingMsg.delete().catch(() => null);
          setStarboardEntry(guild.id, reaction.message.id, null);
        } else {
          await existingMsg.edit({ content: `⭐ **${count}** | <#${reaction.message.channelId}>` });
          setStarboardEntry(guild.id, reaction.message.id, { starboardMessageId: existingMsg.id, count });
        }
      }
    }
  } catch (err) {
    console.error('[Starboard Error]', err.message);
  }
}

const GIVEAWAY_RETRY_MS = 5 * 60_000;
const UNKNOWN_GUILD = 10004;
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const MISSING_ACCESS = 50001;
const GONE_CODES = new Set([UNKNOWN_GUILD, UNKNOWN_CHANNEL, UNKNOWN_MESSAGE, MISSING_ACCESS]);

/** Everyone who reacted, not just the first 100 Discord returns per page. */
export async function fetchAllReactors(reaction) {
  const users = new Map();
  let after;
  for (;;) {
    const page = await reaction.users.fetch({ limit: 100, ...(after ? { after } : {}) });
    for (const [id, user] of page) users.set(id, user);
    if (page.size < 100) return [...users.values()];
    after = [...page.keys()].at(-1);
  }
}

/**
 * Resolve an active giveaway and announce winner(s). A reroll skips the
 * previous winners. Returns the winners, or null if it could not be resolved.
 */
export async function resolveGiveaway(client, gway, { reroll = false } = {}) {
  try {
    const guild = await client.guilds.fetch(gway.guildId);
    const channel = await guild.channels.fetch(gway.channelId);
    const msg = await channel.messages.fetch(gway.messageId);

    const reaction = msg.reactions?.cache?.get('🎉');
    const users = reaction ? await fetchAllReactors(reaction) : [];
    const excluded = new Set(reroll ? gway.winners || [] : []);
    const eligible = users.filter((u) => !u.bot && !excluded.has(u.id)).map((u) => u.id);
    const winners = pickRandom(eligible, gway.winnersCount || 1);
    if (reroll && winners.length === 0) return winners;

    endGuildGiveaway(gway.guildId, gway.messageId, reroll ? [...excluded, ...winners] : winners);
    const mentions = winners.map((id) => `<@${id}>`).join(', ');
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Giveaway Ended: ${gway.prize}`.slice(0, 256))
      .setDescription(mentions ? `**Winner(s):** ${mentions}` : 'No valid participants reacted with 🎉.')
      .setFooter({ text: 'Giveaway Ended' })
      .setTimestamp();
    await msg.edit({ embeds: [embed] }).catch(() => null);

    await channel.send(
      mentions
        ? { content: `Congratulations ${mentions}! You won the giveaway for **${gway.prize}**!`, allowedMentions: { users: winners } }
        : { content: `The giveaway for **${gway.prize}** has ended with no entries.` }
    ).catch((err) => log.warn('giveaway', `Could not announce the result: ${err.message}`));
    return winners;
  } catch (err) {
    log.warn('giveaway', `Could not resolve ${gway.messageId}: ${err.message}`);
    if (reroll) return null;
    if (GONE_CODES.has(err.code)) {
      endGuildGiveaway(gway.guildId, gway.messageId, []);
    } else {
      // Probably an outage: keep it pending and try again instead of losing it.
      setTimeout(() => resolveGiveaway(client, gway), GIVEAWAY_RETRY_MS).unref();
    }
    return null;
  }
}

/**
 * Resume active giveaways on boot so giveaways survive restarts.
 */
export function startPersistentGiveaways(client) {
  try {
    const pending = getAllPendingGiveaways();
    if (pending.length === 0) return;
    const now = Date.now();
    for (const gway of pending) {
      const remainingMs = Math.max(gway.endsAt - now, 0);
      setTimeout(() => {
        resolveGiveaway(client, gway);
      }, remainingMs);
    }
  } catch (err) {
    console.error('[Giveaways] Failed to initialize:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Contextual Random Chatter / Yap Engine
// ---------------------------------------------------------------------------

const activeChatterTimers = new Map(); // guildId -> Timeout[]

/**
 * Parse human time string into { hours, minutes, totalMinutes }
 * Supports: '10am', '11pm', '10:30am', '14:00', '23:30', '9'
 */
export function parseTimeString(str) {
  if (!str) return null;
  const s = String(str).trim().toLowerCase();
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let hours = parseInt(m[1], 10);
  const minutes = m[2] ? parseInt(m[2], 10) : 0;
  const modifier = m[3]?.toLowerCase();

  if (minutes < 0 || minutes > 59) return null;

  if (modifier === 'pm' && hours < 12) hours += 12;
  if (modifier === 'am' && hours === 12) hours = 0;

  if (hours < 0 || hours > 23) return null;

  return { hours, minutes, totalMinutes: hours * 60 + minutes };
}

/**
 * Format total minutes from midnight into 12-hour string (e.g. 600 -> "10:00 AM")
 */
export function formatMinutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  const mStr = m < 10 ? `0${m}` : `${m}`;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${displayH}:${mStr} ${ampm}`;
}

/**
 * Extract zoned year, month, day, hour, minute, second for an IANA timezone.
 */
export function getTimezoneParts(date = new Date(), timeZone = 'UTC') {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      hour12: false,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric'
    });
    const parts = formatter.formatToParts(date);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    return {
      year: parseInt(map.year, 10),
      month: parseInt(map.month, 10),
      day: parseInt(map.day, 10),
      hour: parseInt(map.hour, 10) % 24,
      minute: parseInt(map.minute, 10),
      second: parseInt(map.second, 10)
    };
  } catch (_) {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds()
    };
  }
}

/**
 * Convert local time in a given timezone to UTC epoch timestamp.
 */
export function zonedTimeToUtcTimestamp(year, month, day, hour, minute, second, timeZone = 'UTC') {
  const approx = Date.UTC(year, month - 1, day, hour, minute, second);
  const parts = getTimezoneParts(new Date(approx), timeZone);
  const reDate = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const offset = reDate - approx;
  return approx - offset;
}

/**
 * Format a Date object into human-readable string in guild's timezone.
 */
export function formatGuildTime(date = new Date(), timeZone = 'UTC', style = 'full') {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      dateStyle: style === 'short' ? 'short' : 'full',
      timeStyle: 'medium'
    }).format(date);
  } catch (_) {
    return date.toUTCString();
  }
}

/**
 * Calculate random trigger timestamps strictly within the start & end minutes window.
 */
export function calculateNextTriggers(startMinutes, endMinutes, count, fromDate = new Date(), timeZone = 'UTC') {
  const triggers = [];
  const parts = getTimezoneParts(fromDate, timeZone);
  const nowMinutes = parts.hour * 60 + parts.minute;

  const canScheduleToday = nowMinutes < (endMinutes - 15);
  let baseYear = parts.year;
  let baseMonth = parts.month;
  let baseDay = parts.day;

  let windowStart = startMinutes;
  let windowEnd = endMinutes;

  if (canScheduleToday) {
    if (nowMinutes > startMinutes) {
      windowStart = nowMinutes + 5;
    }
  } else {
    const nextDayDate = new Date(fromDate.getTime() + 24 * 60 * 60 * 1000);
    const nextParts = getTimezoneParts(nextDayDate, timeZone);
    baseYear = nextParts.year;
    baseMonth = nextParts.month;
    baseDay = nextParts.day;
  }

  const span = windowEnd - windowStart;
  const numToSchedule = Math.max(1, count);
  const slotSize = Math.max(1, Math.floor(span / numToSchedule));

  for (let i = 0; i < numToSchedule; i++) {
    const sStart = windowStart + (i * slotSize);
    const sEnd = Math.min(windowEnd, sStart + slotSize);
    const randMin = Math.floor(sStart + Math.random() * Math.max(1, sEnd - sStart));
    const h = Math.floor(randMin / 60) % 24;
    const m = randMin % 60;
    const s = Math.floor(Math.random() * 60);

    const triggerTs = zonedTimeToUtcTimestamp(baseYear, baseMonth, baseDay, h, m, s, timeZone);
    if (triggerTs > Date.now()) {
      triggers.push(triggerTs);
    }
  }

  if (triggers.length === 0) {
    const tmrwDate = new Date(fromDate.getTime() + 24 * 60 * 60 * 1000);
    const tmrwParts = getTimezoneParts(tmrwDate, timeZone);
    const slot = Math.max(1, Math.floor((endMinutes - startMinutes) / numToSchedule));
    for (let i = 0; i < numToSchedule; i++) {
      const sStart = startMinutes + (i * slot);
      const sEnd = Math.min(endMinutes, sStart + slot);
      const randMin = Math.floor(sStart + Math.random() * Math.max(1, sEnd - sStart));
      const h = Math.floor(randMin / 60) % 24;
      const m = randMin % 60;
      const s = Math.floor(Math.random() * 60);
      const triggerTs = zonedTimeToUtcTimestamp(tmrwParts.year, tmrwParts.month, tmrwParts.day, h, m, s, timeZone);
      triggers.push(triggerTs);
    }
  }

  triggers.sort((a, b) => a - b);
  return triggers;
}

/**
 * Clear any pending timeouts for a guild's chatter scheduler.
 */
export function clearGuildChatterTimers(guildId) {
  if (activeChatterTimers.has(guildId)) {
    for (const t of activeChatterTimers.get(guildId)) {
      clearTimeout(t);
    }
    activeChatterTimers.delete(guildId);
  }
}

/**
 * Execute a single chatter event: fetch recent messages and chime in casually.
 */
export async function executeChatterTrigger(client, guildId, channelId) {
  try {
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (!ch || !ch.isTextBased()) return false;

    const messagesColl = await ch.messages.fetch({ limit: 15 }).catch(() => null);
    const messages = messagesColl ? Array.from(messagesColl.values()).reverse() : [];

    const customEmojis = ch.guild?.emojis?.cache
      ? Array.from(ch.guild.emojis.cache.values()).map((e) => `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`)
      : [];

    const text = await generateChatterMessage({
      messages,
      customEmojis,
      guildName: ch.guild?.name || 'chat',
      guildId
    });

    if (text && text.trim()) {
      await ch.send({
        content: text.trim(),
        allowedMentions: { parse: [] }
      });
      return true;
    }
  } catch (err) {
    console.error(`[Chatter] Error in guild ${guildId}:`, err.message);
  }
  return false;
}

/**
 * Schedule/arm live timers for a guild's chatter configuration.
 */
export function scheduleGuildChatter(client, guildId) {
  clearGuildChatterTimers(guildId);

  const chatter = getGuildChatter(guildId);
  if (!chatter || !chatter.enabled || !chatter.channelId) return;

  const now = Date.now();
  let triggers = (chatter.triggers || []).filter((t) => t > now);

  if (triggers.length === 0) {
    const tz = getGuildTimezone(guildId);
    triggers = calculateNextTriggers(chatter.startMinutes, chatter.endMinutes, chatter.count || 2, new Date(), tz);
    setGuildChatter(guildId, { ...chatter, triggers });
  }

  const timers = [];
  for (const triggerTime of triggers) {
    const delay = Math.max(triggerTime - now, 1000);
    const timer = setTimeout(async () => {
      await executeChatterTrigger(client, guildId, chatter.channelId);
      removeGuildChatterTrigger(guildId, triggerTime);
      scheduleGuildChatter(client, guildId);
    }, delay);
    timers.push(timer);
  }

  activeChatterTimers.set(guildId, timers);
}

/**
 * Resume all active chatter configs across guilds on bot boot.
 */
export function startPersistentChatter(client) {
  try {
    const all = getAllActiveChatters();
    for (const item of all) {
      scheduleGuildChatter(client, item.guildId);
    }
  } catch (err) {
    console.error('[Chatter] Failed to initialize persistent chatter:', err.message);
  }
}

/**
 * Perform a self-check on boot and print diagnostic stats.
 */
async function performSelfCheck(readyClient, hasPrivileged = true) {
  console.log('\n================ B.O.B.B.Y. SELF-CHECK ================');
  console.log('🤖 Identity:         Bobby');
  console.log(`🤖 Bot User:         ${readyClient.user.tag} (${readyClient.user.id})`);
  console.log(`🏰 Connected Guilds (${readyClient.guilds.cache.size}):`);
  readyClient.guilds.cache.forEach((g) => {
    console.log(`   - "${g.name}" (${g.id}) | Members: ${g.memberCount} | Owner: ${g.ownerId}`);
  });
  console.log(`💬 Message Content:  ${hasPrivileged ? 'ENABLED' : 'DISABLED'}`);
  console.log('======================================================\n');
}

/**
 * Await client readiness and fetch the target guild.
 */
export async function getGuild(targetGuildId = null) {
  const scopeGuildId = guildScope.getStore();
  // process.env.DISCORD_GUILD_ID is only a static boot-time fallback from .env;
  // it is never mutated at runtime (per-request scope comes from guildScope).
  const guildId = (targetGuildId || scopeGuildId || process.env.DISCORD_GUILD_ID || '').trim();
  if (!guildId) {
    throw new Error('Target Guild ID is not provided in context.');
  }

  const client = await startDiscordClient();
  const guild = await client.guilds.fetch(guildId).catch((err) => {
    throw new Error(`Failed to fetch guild ID ${guildId}: ${err.message}`);
  });

  if (!guild) {
    throw new Error(`Guild with ID ${guildId} was not found.`);
  }

  return guild;
}
