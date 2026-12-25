import { EmbedBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import {
  getGuildTags,
  getGuildTag,
  setGuildTag,
  deleteGuildTag,
  incrementTagUses,
  getGuildSuggestions,
  setGuildSuggestionsChannel,
  addGuildSuggestion,
  updateGuildSuggestionStatus,
  getGuildGiveaways,
  addGuildGiveaway,
  getGuildStarboard,
  setGuildStarboard,
  getGuildTickets,
  createGuildTicket,
  closeGuildTicket
} from '../../util/storage.js';
import { isStaffMember } from '../../agent/tools.js';
import { resolveGiveaway } from '../client.js';
import { isOwnerAdminOrManageGuild } from './shared.js';

const UNKNOWN_CHANNEL = 10003;
const TICKET_STAFF_PERMISSIONS = [
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers
];
// More mentions than this would not fit in the announcement.
const MAX_GIVEAWAY_WINNERS = 50;
const ticketsBeingOpened = new Set();

export async function handleCommunityCommand({ message, client, cmd, args, rest }) {
  // !tags / !taglist
  if (cmd === 'tags' || cmd === 'taglist') {
    const tags = getGuildTags(message.guild.id);
    const keys = Object.keys(tags);
    if (keys.length === 0) {
      await message.reply({ content: 'No custom tags found. Staff can create some with `!tag add <name> <content>`.' });
      return true;
    }
    const list = keys.slice(0, 40).map((k) => `\`${k}\` (${tags[k].uses || 0} uses)`).join(', ');
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Server Tags (${keys.length}) — ${message.guild.name}`)
      .setDescription(list + (keys.length > 40 ? `\n*...and ${keys.length - 40} more*` : ''))
      .setFooter({ text: 'Use !tag <name> to view any tag' });
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !tag [add|edit|delete] <name> [content]
  if (cmd === 'tag') {
    const action = args[1]?.toLowerCase();
    if (!action) {
      await message.reply({ content: 'Usage: `!tag <name>` or `!tag add|edit|delete <name> <content>`' });
      return true;
    }

    if (action === 'add' || action === 'create') {
      if (!isStaffMember(message.member, message.guild)) {
        await message.reply({ content: 'You need staff permissions to create tags.' });
        return true;
      }
      const name = args[2]?.toLowerCase();
      const tagContent = args.slice(3).join(' ').trim();
      if (!name || !tagContent) {
        await message.reply({ content: 'Usage: `!tag add <name> <content>`' });
        return true;
      }
      setGuildTag(message.guild.id, name, tagContent, message.author.id);
      await message.reply({ content: `Created tag **${name}**.` });
      return true;
    }

    if (action === 'edit') {
      if (!isStaffMember(message.member, message.guild)) {
        await message.reply({ content: 'You need staff permissions to edit tags.' });
        return true;
      }
      const name = args[2]?.toLowerCase();
      const tagContent = args.slice(3).join(' ').trim();
      if (!name || !tagContent) {
        await message.reply({ content: 'Usage: `!tag edit <name> <content>`' });
        return true;
      }
      const existing = getGuildTag(message.guild.id, name);
      if (!existing) {
        await message.reply({ content: `Tag "${name}" does not exist. Use \`!tag add\` instead.` });
        return true;
      }
      setGuildTag(message.guild.id, name, tagContent, message.author.id);
      await message.reply({ content: `Updated tag **${name}**.` });
      return true;
    }

    if (action === 'delete' || action === 'remove') {
      if (!isStaffMember(message.member, message.guild)) {
        await message.reply({ content: 'You need staff permissions to delete tags.' });
        return true;
      }
      const name = args[2]?.toLowerCase();
      if (!name) {
        await message.reply({ content: 'Usage: `!tag delete <name>`' });
        return true;
      }
      const deleted = deleteGuildTag(message.guild.id, name);
      if (deleted) {
        await message.reply({ content: `Deleted tag **${name}**.` });
      } else {
        await message.reply({ content: `Tag "${name}" was not found.` });
      }
      return true;
    }

    // Direct tag view: !tag <name>
    const tag = getGuildTag(message.guild.id, action);
    if (!tag) {
      await message.reply({ content: `Tag "${action}" was not found. Use \`!tags\` to see all available tags.` });
      return true;
    }
    incrementTagUses(message.guild.id, action);
    await message.reply({ content: tag.content });
    return true;
  }

  // !suggest / !suggestion <idea>
  if (cmd === 'suggest' || cmd === 'suggestion') {
    if (args[1]?.toLowerCase() === 'channel') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can configure the suggestions channel.' });
        return true;
      }
      const targetChannel = message.mentions.channels?.first() || (args[2] ? await message.guild.channels.fetch(args[2]).catch(() => null) : null);
      if (args[2]?.toLowerCase() === 'off') {
        setGuildSuggestionsChannel(message.guild.id, null);
        await message.reply({ content: 'Suggestions channel disabled.' });
        return true;
      }
      if (!targetChannel) {
        await message.reply({ content: 'Usage: `!suggest channel #suggestions` or `!suggest channel off`' });
        return true;
      }
      setGuildSuggestionsChannel(message.guild.id, targetChannel.id);
      await message.reply({ content: `Suggestions channel set to <#${targetChannel.id}>.` });
      return true;
    }

    if (!rest) {
      await message.reply({ content: 'Usage: `!suggest <your idea or suggestion>`' });
      return true;
    }

    const sgCfg = getGuildSuggestions(message.guild.id);
    const sgChannelId = sgCfg.channelId || message.channel.id;
    const targetChannel = await message.guild.channels.fetch(sgChannelId).catch(() => null);

    if (!targetChannel || !targetChannel.isTextBased()) {
      await message.reply({ content: 'Suggestions channel is not configured. Configure it with `!suggest channel #channel`.' });
      return true;
    }

    const suggestionId = 'sg_' + Math.floor(1000 + Math.random() * 9000);
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setAuthor({ name: `${message.author.username} (${message.author.id})`, iconURL: message.author.displayAvatarURL({ dynamic: true }) })
      .setTitle(`Suggestion #${suggestionId}`)
      .setDescription(rest)
      .addFields({ name: 'Status', value: 'Pending Community Review', inline: true })
      .setFooter({ text: `Vote using 👍 or 👎 • ID: ${suggestionId}` })
      .setTimestamp();

    const sent = await targetChannel.send({ embeds: [embed] });
    await sent.react('👍').catch(() => null);
    await sent.react('👎').catch(() => null);

    addGuildSuggestion(message.guild.id, {
      id: suggestionId,
      authorId: message.author.id,
      content: rest,
      messageId: sent.id
    });

    if (targetChannel.id !== message.channel.id) {
      await message.reply({ content: `Suggestion submitted to <#${targetChannel.id}> (#${suggestionId}).` });
    }
    return true;
  }

  // !approve <suggestion_id> [reason]
  if (cmd === 'approve') {
    if (!isStaffMember(message.member, message.guild)) {
      await message.reply({ content: 'You need staff permissions to approve suggestions.' });
      return true;
    }
    const id = args[1]?.toLowerCase();
    const reason = args.slice(2).join(' ').trim() || 'Approved';
    if (!id) {
      await message.reply({ content: 'Usage: `!approve <suggestion_id> [reason]`' });
      return true;
    }
    const updated = updateGuildSuggestionStatus(message.guild.id, id, {
      status: 'approved',
      reason,
      moderatorId: message.author.id
    });
    if (!updated) {
      await message.reply({ content: `Suggestion "${id}" was not found.` });
      return true;
    }
    const sgCfg = getGuildSuggestions(message.guild.id);
    if (sgCfg.channelId && updated.messageId) {
      const ch = await message.guild.channels.fetch(sgCfg.channelId).catch(() => null);
      const msg = await ch?.messages.fetch(updated.messageId).catch(() => null);
      if (msg && msg.embeds.length > 0) {
        const oldEmbed = msg.embeds[0];
        const newEmbed = EmbedBuilder.from(oldEmbed)
          .setColor('#57F287')
          .setFields(
            { name: 'Status', value: 'Approved', inline: true },
            { name: 'Reason', value: reason, inline: false }
          );
        await msg.edit({ embeds: [newEmbed] }).catch(() => null);
      }
    }
    await message.reply({ content: `Approved suggestion **#${id}**. Reason: ${reason}` });
    return true;
  }

  // !deny <suggestion_id> [reason]
  if (cmd === 'deny') {
    if (!isStaffMember(message.member, message.guild)) {
      await message.reply({ content: 'You need staff permissions to deny suggestions.' });
      return true;
    }
    const id = args[1]?.toLowerCase();
    const reason = args.slice(2).join(' ').trim() || 'Denied';
    if (!id) {
      await message.reply({ content: 'Usage: `!deny <suggestion_id> [reason]`' });
      return true;
    }
    const updated = updateGuildSuggestionStatus(message.guild.id, id, {
      status: 'denied',
      reason,
      moderatorId: message.author.id
    });
    if (!updated) {
      await message.reply({ content: `Suggestion "${id}" was not found.` });
      return true;
    }
    const sgCfg = getGuildSuggestions(message.guild.id);
    if (sgCfg.channelId && updated.messageId) {
      const ch = await message.guild.channels.fetch(sgCfg.channelId).catch(() => null);
      const msg = await ch?.messages.fetch(updated.messageId).catch(() => null);
      if (msg && msg.embeds.length > 0) {
        const oldEmbed = msg.embeds[0];
        const newEmbed = EmbedBuilder.from(oldEmbed)
          .setColor('#ED4245')
          .setFields(
            { name: 'Status', value: 'Denied', inline: true },
            { name: 'Reason', value: reason, inline: false }
          );
        await msg.edit({ embeds: [newEmbed] }).catch(() => null);
      }
    }
    await message.reply({ content: `Denied suggestion **#${id}**. Reason: ${reason}` });
    return true;
  }

  // !ticket [reason]
  if (cmd === 'ticket' || cmd === 'newticket') {
    const reason = rest || 'General Assistance';
    const openTickets = Object.values(getGuildTickets(message.guild.id).active || {}).filter((t) => t.userId === message.author.id);
    for (const ticket of openTickets) {
      const channel = await message.guild.channels.fetch(ticket.channelId).catch((err) => (err.code === UNKNOWN_CHANNEL ? null : ticket));
      if (channel) {
        await message.reply({ content: `You already have an open ticket: <#${ticket.channelId}>. Close it with \`!close\` first.` });
        return true;
      }
      closeGuildTicket(message.guild.id, ticket.channelId); // Channel was deleted by hand
    }
    if (ticketsBeingOpened.has(message.author.id)) return true;
    ticketsBeingOpened.add(message.author.id);
    try {
      const cleanName = message.author.username.replace(/[^a-zA-Z0-9]/g, '').slice(0, 15) || 'user';
      const chName = `ticket-${cleanName.toLowerCase()}`;
      const overwrites = [
        {
          id: message.guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel]
        },
        {
          id: message.author.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory]
        }
      ];

      const clientMember = message.guild.members.me;
      if (clientMember) {
        overwrites.push({
          id: clientMember.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages]
        });
      }

      // Administrators see every channel anyway, so only the other mod roles need access.
      const staffRoles = [...(message.guild.roles.cache?.values() || [])].filter(
        (role) =>
          role.id !== message.guild.id &&
          !role.managed &&
          !role.permissions.has(PermissionFlagsBits.Administrator) &&
          TICKET_STAFF_PERMISSIONS.some((flag) => role.permissions.has(flag))
      );
      for (const role of staffRoles.slice(0, 20)) {
        overwrites.push({
          id: role.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
        });
      }

      const ticketChannel = await message.guild.channels.create({
        name: chName,
        type: ChannelType.GuildText,
        permissionOverwrites: overwrites,
        reason: `Ticket created by ${message.author.tag}: ${reason}`
      });

      const ticketRecord = createGuildTicket(message.guild.id, ticketChannel.id, {
        userId: message.author.id,
        reason
      });

      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(`Support Ticket #${ticketRecord.ticketNumber}`)
        .setDescription(`Hello <@${message.author.id}>, someone will assist you shortly.\n\n**Reason:** ${reason}`)
        .setFooter({ text: 'Type !close to close this ticket • !transcript to save history' })
        .setTimestamp();

      await ticketChannel.send({
        content: `<@${message.author.id}>`,
        embeds: [embed]
      });

      await message.reply({ content: `Created your support ticket: <#${ticketChannel.id}>.` });
    } catch (err) {
      await message.reply({ content: `Failed to create ticket: ${err.message}` });
    } finally {
      ticketsBeingOpened.delete(message.author.id);
    }
    return true;
  }

  // !close [reason]
  if (cmd === 'close' || cmd === 'closeticket') {
    const activeTickets = getGuildTickets(message.guild.id).active || {};
    const ticket = activeTickets[message.channel.id];
    const callerIsStaff = isStaffMember(message.member, message.guild);
    if (!ticket) {
      // Non-staff callers may not rely on the channel name alone; staff may
      // close a legacy ticket-* channel that is missing from the registry.
      if (!callerIsStaff || !message.channel.name?.startsWith('ticket-')) {
        await message.reply({ content: 'This command can only be used inside an active ticket channel.' });
        return true;
      }
    } else if (!callerIsStaff && ticket.userId !== message.author.id) {
      await message.reply({ content: 'Only the ticket creator or staff can close this ticket.' });
      return true;
    }

    const reason = rest || 'Issue resolved';
    closeGuildTicket(message.guild.id, message.channel.id);

    await message.reply({ content: `Closing ticket in 5 seconds... Reason: ${reason}` });
    setTimeout(async () => {
      await message.channel.delete(`Ticket closed by ${message.author.tag}: ${reason}`).catch(() => null);
    }, 5000);
    return true;
  }

  // !transcript
  if (cmd === 'transcript') {
    const activeTickets = getGuildTickets(message.guild.id).active || {};
    const ticket = activeTickets[message.channel.id];
    const callerIsStaff = isStaffMember(message.member, message.guild);
    if (!ticket) {
      if (!callerIsStaff || !message.channel.name?.startsWith('ticket-')) {
        await message.reply({ content: 'This command can only be used inside a ticket channel.' });
        return true;
      }
    } else if (!callerIsStaff && ticket.userId !== message.author.id) {
      await message.reply({ content: 'Only the ticket creator or staff can view this ticket transcript.' });
      return true;
    }

    const fetched = await message.channel.messages.fetch({ limit: 100 });
    const ordered = Array.from(fetched.values()).reverse();
    const lines = ordered.map((m) => `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content}`);
    const buffer = Buffer.from(lines.join('\n'), 'utf8');

    await message.reply({
      content: `Transcript for #${message.channel.name} (${ordered.length} messages):`,
      files: [{
        attachment: buffer,
        name: `transcript-${message.channel.name}.txt`
      }]
    });
    return true;
  }

  // !gway / !giveaway <duration> <winners_count> <prize>
  if (cmd === 'gway' || cmd === 'giveaway') {
    if (!isStaffMember(message.member, message.guild)) {
      await message.reply({ content: 'You need staff permissions to host giveaways.' });
      return true;
    }
    const timeStr = args[1];
    const winnersCount = parseInt(args[2], 10);
    const prize = args.slice(3).join(' ').trim();

    if (!timeStr || isNaN(winnersCount) || winnersCount < 1 || winnersCount > MAX_GIVEAWAY_WINNERS || !prize) {
      await message.reply({ content: 'Usage: `!gway <time> <winners_count> <prize>` (e.g. `!gway 1h 1 Discord Nitro`, `!gway 30m 2 Steam Key`)' });
      return true;
    }

    const match = timeStr.match(/^(\d+)([smhd])$/i);
    if (!match) {
      await message.reply({ content: 'Invalid time format. Use `30s`, `10m`, `2h`, or `1d`.' });
      return true;
    }
    const num = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();
    const multipliers = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };
    const delayMs = num * multipliers[unit];

    if (delayMs > 14 * 24 * 60 * 60 * 1000) {
      await message.reply({ content: 'Giveaway duration cannot exceed 14 days.' });
      return true;
    }

    const endsAt = Date.now() + delayMs;
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Giveaway: ${prize}`.slice(0, 256))
      .setDescription(`React with 🎉 to enter!\n\n**Winners:** ${winnersCount}\n**Ends:** <t:${Math.floor(endsAt / 1000)}:R> (<t:${Math.floor(endsAt / 1000)}:f>)\n**Hosted by:** ${message.author}`)
      .setFooter({ text: `${winnersCount} winner(s) • Ends` })
      .setTimestamp(endsAt);

    const sent = await message.channel.send({ embeds: [embed] });
    await sent.react('🎉').catch(() => null);

    const gwayRecord = addGuildGiveaway(message.guild.id, sent.id, {
      channelId: message.channel.id,
      prize,
      winnersCount,
      endsAt
    });

    setTimeout(() => {
      resolveGiveaway(client, { ...gwayRecord, guildId: message.guild.id });
    }, delayMs);

    return true;
  }

  // !reroll <message_id>
  if (cmd === 'reroll') {
    if (!isStaffMember(message.member, message.guild)) {
      await message.reply({ content: 'You need staff permissions to reroll giveaways.' });
      return true;
    }
    const msgId = args[1]?.trim();
    if (!msgId) {
      await message.reply({ content: 'Usage: `!reroll <giveaway_message_id>`' });
      return true;
    }
    const gways = getGuildGiveaways(message.guild.id);
    const gway = gways[msgId];
    if (!gway) {
      await message.reply({ content: `Giveaway with message ID "${msgId}" was not found.` });
      return true;
    }
    if (!gway.ended) {
      await message.reply({ content: 'That giveaway is still running.' });
      return true;
    }
    const winners = await resolveGiveaway(client, { ...gway, guildId: message.guild.id }, { reroll: true });
    const outcome = !winners
      ? 'Could not reach that giveaway message.'
      : winners.length === 0
        ? 'Nobody else entered, so there is no one left to draw.'
        : `Rerolled giveaway for **${gway.prize}**!`;
    await message.reply({ content: outcome });
    return true;
  }

  // !starboard [setup #channel [threshold] | off]
  if (cmd === 'starboard') {
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can view or configure the starboard.' });
      return true;
    }
    if (args[1]?.toLowerCase() === 'setup') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can configure the starboard.' });
        return true;
      }
      const targetChannel = message.mentions.channels?.first() || (args[2] ? await message.guild.channels.fetch(args[2]).catch(() => null) : null);
      const threshold = parseInt(args[3], 10) || 3;
      if (!targetChannel) {
        await message.reply({ content: 'Usage: `!starboard setup #starboard [threshold]`' });
        return true;
      }
      setGuildStarboard(message.guild.id, { channelId: targetChannel.id, threshold });
      await message.reply({ content: `Starboard enabled in <#${targetChannel.id}> with threshold of **${threshold}** ⭐.` });
      return true;
    }

    if (args[1]?.toLowerCase() === 'off' || args[1]?.toLowerCase() === 'disable') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can disable the starboard.' });
        return true;
      }
      setGuildStarboard(message.guild.id, { channelId: null });
      await message.reply({ content: 'Starboard disabled for this server.' });
      return true;
    }

    const sb = getGuildStarboard(message.guild.id);
    const status = sb.channelId ? `Active in <#${sb.channelId}> (Threshold: **${sb.threshold || 3}** ⭐)` : 'Disabled';
    const entryCount = Object.keys(sb.entries || {}).length;

    const embed = new EmbedBuilder()
      .setColor('#FFA500')
      .setTitle(`Starboard Configuration — ${message.guild.name}`)
      .addFields(
        { name: 'Status', value: status, inline: false },
        { name: 'Pinned Messages', value: `${entryCount}`, inline: true },
        { name: 'Commands', value: '`!starboard setup #channel [threshold]`\n`!starboard off`', inline: false }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  return false;
}
