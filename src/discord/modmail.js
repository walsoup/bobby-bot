import { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder } from 'discord.js';
import { getGuildModmail } from '../util/storage.js';
import { takeCooldown } from '../util/cooldown.js';
import { sanitizePromptValue } from '../agent/systemPrompt.js';
import { triageModmail } from '../agent/aiServices.js';
import { log } from '../util/log.js';

export const MODMAIL_PICKER_ID = 'bobby_modmail_pick';
const DM_LIMIT = { limit: 4, windowMs: 60_000 };
const PENDING_TTL_MS = 10 * 60_000;
const CHOICE_TTL_MS = 60 * 60_000;

const SEVERITY_COLORS = { Low: '#57F287', Medium: '#FEE75C', High: '#ED4245', Urgent: '#EB459E' };

const pendingMessages = new Map(); // userId -> { text, expiresAt }
const chosenGuilds = new Map(); // userId -> { guildId, expiresAt }

function readFresh(map, userId) {
  const entry = map.get(userId);
  if (entry && entry.expiresAt > Date.now()) return entry;
  map.delete(userId);
  return null;
}

async function findModmailGuilds(client, userId) {
  const found = [];
  for (const guild of client.guilds.cache.values()) {
    const { enabled, channelId } = getGuildModmail(guild.id);
    if (!enabled || !channelId) continue;
    if (await guild.members.fetch(userId).catch(() => null)) found.push(guild);
  }
  return found;
}

const embedText = (value, fallback, max = 1024) => (String(value ?? '').trim() || fallback).slice(0, max);

/** Forward a DM to one server's staff channel. Returns false if it could not be delivered. */
async function deliver(guild, author, text) {
  const { enabled, channelId } = getGuildModmail(guild.id);
  const channel = enabled && channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel?.isTextBased()) return false;

  const triage = await triageModmail({
    userMessage: text,
    username: author.username,
    userId: author.id,
    guildName: guild.name,
    guildId: guild.id
  });
  const embed = new EmbedBuilder()
    .setColor(SEVERITY_COLORS[triage.severity] || '#5865F2')
    .setTitle(`Modmail from @${author.username}`)
    .setThumbnail(author.displayAvatarURL())
    .addFields(
      { name: 'User ID', value: author.id, inline: true },
      { name: 'Severity', value: triage.severity, inline: true },
      { name: 'Category', value: embedText(triage.category, 'Other'), inline: true },
      { name: 'AI Triage Summary', value: embedText(triage.summary, 'None'), inline: false },
      { name: 'Recommended Action', value: embedText(triage.recommendedAction, 'Review the message.'), inline: false }
    )
    .setDescription(text.slice(0, 4000))
    .setFooter({ text: `Reply with: !reply ${author.id} <your message>` })
    .setTimestamp();
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  return true;
}

async function deliverAndDescribe(guild, author, text) {
  const sent = await deliver(guild, author, text).catch((err) => {
    log.error('modmail', `Forwarding to ${guild.id} failed: ${err.message}`);
    return false;
  });
  return sent
    ? `Your message has been delivered to the **${guild.name}** team. Someone will review it shortly.`
    : `I could not deliver your message to **${guild.name}**. Please try again later.`;
}

/** Handle a DM: forward it, or ask which server it is for when there are several. */
export async function handleDirectMessage(message, client) {
  const { author } = message;
  const text = [message.content, ...message.attachments.map((a) => a.url)].filter(Boolean).join('\n').trim();
  if (!text) return;

  const cooldown = takeCooldown('modmail', author.id, DM_LIMIT);
  if (!cooldown.ok) {
    if (cooldown.firstBlock) {
      await message.reply({ content: `Slow down a little. Try again in ${cooldown.waitSeconds}s; that message was not sent.` }).catch(() => null);
    }
    return;
  }

  const guilds = await findModmailGuilds(client, author.id);
  if (guilds.length === 0) {
    await message.reply({ content: 'I received your DM, but modmail is not enabled on any server we share.' }).catch(() => null);
    return;
  }

  if (text.toLowerCase() === 'switch') chosenGuilds.delete(author.id);
  const choice = readFresh(chosenGuilds, author.id);
  const target = guilds.length === 1 ? guilds[0] : guilds.find((g) => g.id === choice?.guildId);
  if (target) {
    const status = await deliverAndDescribe(target, author, text);
    const hint = guilds.length > 1 ? '\nSend `switch` to write to a different server.' : '';
    await message.reply({ content: status + hint }).catch(() => null);
    return;
  }

  if (text.toLowerCase() !== 'switch') pendingMessages.set(author.id, { text, expiresAt: Date.now() + PENDING_TTL_MS });
  const menu = new StringSelectMenuBuilder()
    .setCustomId(MODMAIL_PICKER_ID)
    .setPlaceholder('Pick a server')
    .addOptions(guilds.slice(0, 25).map((g) => ({ label: g.name.slice(0, 100), value: g.id })));
  await message
    .reply({ content: 'Which server is this for?', components: [new ActionRowBuilder().addComponents(menu)] })
    .catch(() => null);
}

/** The user picked a server from the menu above. */
export async function handleModmailPick(interaction, client) {
  await interaction.deferUpdate();
  const { user } = interaction;
  const guild = client.guilds.cache.get(interaction.values[0]);
  const isMember = guild && (await guild.members.fetch(user.id).catch(() => null));
  if (!isMember) {
    await interaction.editReply({ content: 'You are not in that server anymore.', components: [] });
    return;
  }
  chosenGuilds.set(user.id, { guildId: guild.id, expiresAt: Date.now() + CHOICE_TTL_MS });
  const pending = readFresh(pendingMessages, user.id);
  pendingMessages.delete(user.id);
  const content = pending
    ? `${await deliverAndDescribe(guild, user, pending.text)}\nSend \`switch\` to write to a different server.`
    : `Okay, your next messages go to **${sanitizePromptValue(guild.name)}**.`;
  await interaction.editReply({ content, components: [] });
}
