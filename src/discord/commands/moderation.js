import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import {
  getGuildModLog,
  setGuildModLog,
  getGuildEscalation,
  setGuildEscalation,
  ESCALATION_ACTIONS,
  getGuildWarnings,
  clearGuildWarnings,
  setGuildLockdown,
  getGuildLockdown
} from '../../util/storage.js';
import { isStaffMember, isOwnerOrAdmin } from '../../agent/tools.js';
import { recordModAction } from '../modlog.js';
import { describeStep, warnMember } from '../warnings.js';
import { isOwnerAdminOrManageGuild, moderationBlock } from './shared.js';

export async function handleModerationCommand({ message, client, cmd, args, rest }) {
  const record = (action, fields = {}) =>
    recordModAction(message.guild, { action, moderator: message.author, via: 'Command', ...fields });

  // !modlog <#channel | off>  (with a member mention it shows their history, below)
  if (cmd === 'modlog' && !message.mentions.members?.first()) {
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'You need `ManageGuild` permission to configure the mod log.' });
      return true;
    }
    if (args[1]?.toLowerCase() === 'off') {
      await record('Mod log disabled');
      setGuildModLog(message.guild.id, null);
      await message.reply({ content: 'Mod log turned off.' });
      return true;
    }
    const channel = message.mentions.channels?.first();
    if (!channel) {
      const { channelId } = getGuildModLog(message.guild.id);
      await message.reply({
        content: `Mod log: ${channelId ? `<#${channelId}>` : 'off'}\nUsage: \`!modlog #channel\`, \`!modlog off\`, or \`!modlog @member\` for their history.`
      });
      return true;
    }
    const permissions = channel.permissionsFor?.(message.guild.members.me);
    if (!channel.isTextBased?.() || (permissions && !permissions.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]))) {
      await message.reply({ content: `I need to be able to send messages and embeds in <#${channel.id}>.` });
      return true;
    }
    setGuildModLog(message.guild.id, channel.id);
    await record('Mod log enabled');
    await message.reply({ content: `Mod actions will be logged in <#${channel.id}>.` });
    return true;
  }

  // !escalation [set <warnings> <timeout|kick|ban> [minutes] | remove <warnings> | on | off]
  if (cmd === 'escalation') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can configure warning escalation.' });
      return true;
    }
    const current = getGuildEscalation(message.guild.id);
    const sub = args[1]?.toLowerCase();
    const warnings = parseInt(args[2], 10);
    let updated = null;
    if (sub === 'on' || sub === 'off') {
      updated = { ...current, enabled: sub === 'on' };
    } else if (sub === 'remove' && warnings) {
      updated = { ...current, steps: current.steps.filter((step) => step.warnings !== warnings) };
    } else if (sub === 'set' && warnings >= 1 && warnings <= 100 && ESCALATION_ACTIONS.includes(args[3]?.toLowerCase())) {
      const step = { warnings, action: args[3].toLowerCase(), minutes: parseInt(args[4], 10) };
      updated = { enabled: true, steps: [...current.steps, step] };
    }
    const shown = updated ? setGuildEscalation(message.guild.id, updated) : current;
    if (updated) await record('Warning escalation changed', { details: message.content });
    const steps = shown.steps.map((step) => `• ${step.warnings} warnings: ${describeStep(step)}`).join('\n') || 'No steps set.';
    await message.reply({
      content: `**Warning escalation: ${shown.enabled ? 'on' : 'off'}**\n${steps}` +
        (updated ? '' : '\nUsage: `!escalation set <warnings> <timeout|kick|ban> [minutes]`, `!escalation remove <warnings>`, `!escalation on|off`')
    });
    return true;
  }

  // !unban <id> [reason]
  if (cmd === 'unban') {
    if (!message.member.permissions.has(PermissionFlagsBits.BanMembers)) {
      await message.reply({ content: 'You need `BanMembers` permission to unban members.' });
      return true;
    }
    const targetId = args[1]?.replace(/[<@!>]/g, '');
    if (!targetId || !/^\d{17,20}$/.test(targetId)) {
      await message.reply({ content: 'Usage: `!unban <user_id> [reason]`' });
      return true;
    }
    const reason = args.slice(2).join(' ') || `Unbanned by ${message.author.tag}`;
    try {
      await message.guild.bans.remove(targetId, reason);
      await record('Unban', { target: { id: targetId }, reason });
      await message.reply({ content: `Unbanned user ID \`${targetId}\`. Reason: ${reason}` });
    } catch (err) {
      await message.reply({ content: `Failed to unban user: ${err.message}` });
    }
    return true;
  }

  // !untimeout / !unmute <@member>
  if (cmd === 'untimeout' || cmd === 'unmute') {
    if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await message.reply({ content: 'You need `ModerateMembers` permission to remove timeouts.' });
      return true;
    }
    const target = message.mentions.members?.first();
    if (!target) {
      await message.reply({ content: 'Usage: `!untimeout <@member> [reason]`' });
      return true;
    }
    const blocked = moderationBlock(message, target, 'remove the timeout of', 'moderatable');
    if (blocked) {
      await message.reply({ content: blocked });
      return true;
    }
    const reason = args.slice(2).join(' ') || `Timeout removed by ${message.author.tag}`;
    try {
      await target.timeout(null, reason);
      await record('Untimeout', { target, reason });
      await message.reply({ content: `Removed timeout for ${target.displayName}.` });
    } catch (err) {
      await message.reply({ content: `Failed to remove timeout: ${err.message}` });
    }
    return true;
  }

  // !nick <@member> <newname | reset>
  if (cmd === 'nick' || cmd === 'nickname') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageNicknames)) {
      await message.reply({ content: 'You need `ManageNicknames` permission to change nicknames.' });
      return true;
    }
    const target = message.mentions.members?.first();
    const newNick = args.slice(2).join(' ').trim();
    if (!target) {
      await message.reply({ content: 'Usage: `!nick <@member> <new_nickname | reset>`' });
      return true;
    }
    if (message.guild.ownerId !== message.member.id && message.member.roles.highest.position <= target.roles.highest.position) {
      await message.reply({ content: `Cannot change nickname of ${target.displayName} due to role hierarchy.` });
      return true;
    }
    const botMe = message.guild.members.me;
    if (botMe && botMe.roles.highest.position <= target.roles.highest.position) {
      await message.reply({ content: `Cannot change nickname of ${target.displayName} because their role is higher than or equal to mine.` });
      return true;
    }
    try {
      const finalNick = (newNick.toLowerCase() === 'reset' || !newNick) ? null : newNick.slice(0, 32);
      await target.setNickname(finalNick, `Changed by ${message.author.tag}`);
      await record('Nickname change', { target, details: finalNick || 'Reset' });
      await message.reply({ content: finalNick ? `Changed nickname of ${target.user.tag} to **${finalNick}**.` : `Reset nickname of ${target.user.tag}.` });
    } catch (err) {
      await message.reply({ content: `Failed to change nickname: ${err.message}` });
    }
    return true;
  }

  // !softban <@member> [reason]
  if (cmd === 'softban') {
    if (!message.member.permissions.has(PermissionFlagsBits.BanMembers)) {
      await message.reply({ content: 'You need `BanMembers` permission to softban members.' });
      return true;
    }
    const target = message.mentions.members?.first();
    if (!target) {
      await message.reply({ content: 'Usage: `!softban <@member> [reason]`' });
      return true;
    }
    if (message.guild.ownerId !== message.member.id && message.member.roles.highest.position <= target.roles.highest.position) {
      await message.reply({ content: `Cannot softban ${target.displayName} due to role hierarchy.` });
      return true;
    }
    const botMe = message.guild.members.me;
    if (botMe && botMe.roles.highest.position <= target.roles.highest.position) {
      await message.reply({ content: `Cannot softban ${target.displayName} due to bot role hierarchy.` });
      return true;
    }
    const reason = args.slice(2).join(' ') || 'Softban (purge messages)';
    try {
      await message.guild.members.ban(target.id, {
        deleteMessageSeconds: 7 * 24 * 60 * 60,
        reason: `Softban: ${reason}`
      });
      await message.guild.bans.remove(target.id, 'Softban automatic unban');
      await record('Softban', { target, reason, details: 'Deleted 7 days of messages' });
      await message.reply({ content: `Softbanned ${target.user.tag}. Messages from past 7 days deleted.` });
    } catch (err) {
      await message.reply({ content: `Failed to softban: ${err.message}` });
    }
    return true;
  }

  // !history / !modlog <@member>
  if (cmd === 'history' || cmd === 'modlog') {
    if (!isStaffMember(message.member, message.guild)) {
      await message.reply({ content: 'You need staff permissions to view moderation history.' });
      return true;
    }
    const target = message.mentions.members?.first() || message.member;
    const warns = getGuildWarnings(message.guild.id, target.id);
    const isMuted = target.isCommunicationDisabled?.();
    const mutedUntil = isMuted ? `<t:${Math.floor(target.communicationDisabledUntilTimestamp / 1000)}:R>` : 'None';

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Mod History — ${target.displayName} (${target.user.tag})`)
      .setThumbnail(target.user.displayAvatarURL({ dynamic: true }))
      .addFields(
        { name: 'User ID', value: target.id, inline: true },
        { name: 'Active Timeout', value: isMuted ? `Yes (ends ${mutedUntil})` : 'None', inline: true },
        { name: 'Joined Server', value: `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>`, inline: true },
        { name: 'Total Warnings', value: `${warns.length}`, inline: true }
      );

    if (warns.length > 0) {
      const list = warns.slice(-5).map((w, idx) => `${Math.max(warns.length - 5, 0) + idx + 1}. \`${new Date(w.timestamp).toLocaleDateString()}\` by <@${w.moderatorId}>: ${String(w.reason).slice(0, 140)}`).join('\n');
      embed.addFields({ name: 'Recent Infractions', value: list + (warns.length > 5 ? `\n*...and ${warns.length - 5} older*` : ''), inline: false });
    }

    await message.reply({ embeds: [embed] });
    return true;
  }

  // !lockdown (server-wide)
  if (cmd === 'lockdown') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can initiate a server-wide lockdown.' });
      return true;
    }
    const channels = await message.guild.channels.fetch();
    const lockedIds = [];
    for (const [id, ch] of channels) {
      if (ch && ch.isTextBased() && ch.permissionsFor(message.guild.roles.everyone).has(PermissionFlagsBits.SendMessages)) {
        try {
          await ch.permissionOverwrites.edit(message.guild.roles.everyone, {
            SendMessages: false
          });
          lockedIds.push(id);
        } catch (_) {}
      }
    }
    // Running it twice must not forget the channels locked the first time.
    setGuildLockdown(message.guild.id, [...new Set([...getGuildLockdown(message.guild.id), ...lockedIds])]);
    await record('Server lockdown', { details: `${lockedIds.length} channel(s) locked` });
    await message.reply({ content: `**Server Lockdown Initiated**: Locked ${lockedIds.length} public channel(s). Run \`!unlockall\` when the emergency is resolved.` });
    return true;
  }

  // !unlockall (server-wide)
  if (cmd === 'unlockall') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can lift a server-wide lockdown.' });
      return true;
    }
    const lockedIds = getGuildLockdown(message.guild.id);
    let unlockedCount = 0;
    const channels = await message.guild.channels.fetch();
    for (const id of lockedIds) {
      const ch = channels.get(id);
      if (ch && ch.isTextBased()) {
        try {
          await ch.permissionOverwrites.edit(message.guild.roles.everyone, {
            SendMessages: null
          });
          unlockedCount++;
        } catch (_) {}
      }
    }
    setGuildLockdown(message.guild.id, []);
    await record('Lockdown lifted', { details: `${unlockedCount} channel(s) unlocked` });
    await message.reply({ content: `**Server Lockdown Lifted**: Unlocked ${unlockedCount} channel(s).` });
    return true;
  }

  // !hide [#channel]
  if (cmd === 'hide') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      await message.reply({ content: 'You need `ManageChannels` permission to hide channels.' });
      return true;
    }
    const targetChannel = message.mentions.channels?.first() || message.channel;
    try {
      await targetChannel.permissionOverwrites.edit(message.guild.roles.everyone, {
        ViewChannel: false
      });
      await record('Hide channel', { target: `<#${targetChannel.id}>` });
      await message.reply({ content: `Hidden #${targetChannel.name} from @everyone.` });
    } catch (err) {
      await message.reply({ content: `Failed to hide channel: ${err.message}` });
    }
    return true;
  }

  // !unhide [#channel]
  if (cmd === 'unhide') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      await message.reply({ content: 'You need `ManageChannels` permission to unhide channels.' });
      return true;
    }
    const targetChannel = message.mentions.channels?.first() || message.channel;
    try {
      await targetChannel.permissionOverwrites.edit(message.guild.roles.everyone, {
        ViewChannel: null
      });
      await record('Unhide channel', { target: `<#${targetChannel.id}>` });
      await message.reply({ content: `Unhidden #${targetChannel.name} for @everyone.` });
    } catch (err) {
      await message.reply({ content: `Failed to unhide channel: ${err.message}` });
    }
    return true;
  }

  // !nuke
  if (cmd === 'nuke') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can nuke channels.' });
      return true;
    }
    const ch = message.channel;
    try {
      const position = ch.position;
      const cloned = await ch.clone({
        name: ch.name,
        reason: `Nuked by ${message.author.tag}`
      });

      await ch.delete(`Nuked by ${message.author.tag}`);
      await record('Nuke channel', { target: `#${ch.name}` });
      await cloned.setPosition(position).catch(() => null);
      await cloned.send({ content: `Channel was nuked by <@${message.author.id}>.` });
    } catch (err) {
      await message.reply({ content: `Failed to nuke channel: ${err.message}` });
    }
    return true;
  }

  // !lock
  if (cmd === 'lock') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      await message.reply({ content: 'You need `ManageChannels` permission to lock channels.' });
      return true;
    }
    try {
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: false
      });
      await record('Lock channel', { target: `<#${message.channel.id}>` });
      await message.reply({ content: `Locked #${message.channel.name}. Members cannot send messages here.` });
    } catch (err) {
      await message.reply({ content: `Failed to lock channel: ${err.message}` });
    }
    return true;
  }

  // !unlock
  if (cmd === 'unlock') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      await message.reply({ content: 'You need `ManageChannels` permission to unlock channels.' });
      return true;
    }
    try {
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: null
      });
      await record('Unlock channel', { target: `<#${message.channel.id}>` });
      await message.reply({ content: `Unlocked #${message.channel.name}.` });
    } catch (err) {
      await message.reply({ content: `Failed to unlock channel: ${err.message}` });
    }
    return true;
  }

  // !warn <@member> [reason]
  if (cmd === 'warn') {
    if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await message.reply({ content: 'You need `ModerateMembers` permission to warn members.' });
      return true;
    }
    const target = message.mentions.members?.first();
    const reason = args.slice(2).join(' ').trim() || 'No reason provided';
    if (!target) {
      await message.reply({ content: 'Usage: `!warn <@member> [reason]`' });
      return true;
    }
    const blocked = target.user?.bot ? 'Bots cannot be warned.' : moderationBlock(message, target, 'warn');
    if (blocked) {
      await message.reply({ content: blocked });
      return true;
    }
    const { count, note } = await warnMember({ guild: message.guild, target, moderator: message.author, reason, via: 'Command' });
    await message.reply({ content: `Warned ${target.displayName} (Total warnings: **${count}**). Reason: ${reason}${note ? `\n${note}` : ''}` });
    return true;
  }

  // !warnings <@member>
  if (cmd === 'warnings' || cmd === 'warns') {
    const target = message.mentions.members?.first() || message.member;
    const isSelfTarget = target.id === message.author.id || target.id === message.member?.id;
    const canViewOtherWarnings =
      isStaffMember(message.member, message.guild) ||
      message.member?.permissions?.has?.(PermissionFlagsBits.ModerateMembers);
    if (!isSelfTarget && !canViewOtherWarnings) {
      await message.reply({ content: 'You can only view your own warnings. Viewing other members\' warnings requires staff permissions.' });
      return true;
    }
    const warns = getGuildWarnings(message.guild.id, target.id);
    if (warns.length === 0) {
      await message.reply({ content: `${target.displayName} has zero warnings.` });
      return true;
    }
    const lines = warns.map((w, idx) => `${idx + 1}. \`${new Date(w.timestamp).toLocaleDateString()}\` by <@${w.moderatorId}>: ${w.reason}`);
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Warnings for ${target.displayName} (${warns.length})`)
      .setDescription(lines.slice(-15).join('\n').slice(0, 4096));
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !clearwarns <@member>
  if (cmd === 'clearwarns' || cmd === 'clearwarnings') {
    if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await message.reply({ content: 'You need `ModerateMembers` permission to clear warnings.' });
      return true;
    }
    const target = message.mentions.members?.first();
    if (!target) {
      await message.reply({ content: 'Usage: `!clearwarns <@member>`' });
      return true;
    }
    if (target.id === message.member.id && !isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'You cannot clear your own warnings.' });
      return true;
    }
    const count = clearGuildWarnings(message.guild.id, target.id);
    await record('Clear warnings', { target, details: `${count} removed` });
    await message.reply({ content: `Cleared **${count}** warning(s) for ${target.displayName}.` });
    return true;
  }

  // !say / !send / !tell / !speak / !echo [#channel] <message>
  if (cmd === 'say' || cmd === 'send' || cmd === 'tell' || cmd === 'speak' || cmd === 'echo') {
    const canSendAsBot = Boolean(
      isOwnerOrAdmin(message.member, message.guild, client) ||
      message.member?.permissions?.has(PermissionFlagsBits.ManageMessages)
    );
    if (!canSendAsBot) {
      await message.reply({ content: 'Only the Server Owner or an Administrator (or members with Manage Messages) can send messages through Bobby.' });
      return true;
    }

    if (!rest && (!message.attachments || message.attachments.size === 0)) {
      await message.reply({ content: 'Usage: `!say [#channel] <message>` (also `!send`)' });
      return true;
    }

    let targetChannel = null;
    let messageText = rest;

    const firstArg = args[1];
    if (firstArg) {
      const channelMentionMatch = firstArg.match(/^<#([^>]+)>$/);
      const isSnowflake = /^\d{17,20}$/.test(firstArg);

      if (channelMentionMatch) {
        const cId = channelMentionMatch[1];
        targetChannel = message.guild?.channels?.cache?.get?.(cId) ||
          await message.guild?.channels?.fetch?.(cId).catch(() => null);
      } else if (message.guild?.channels?.cache?.has?.(firstArg)) {
        targetChannel = message.guild.channels.cache.get(firstArg);
      } else if (isSnowflake) {
        targetChannel = await message.guild?.channels?.fetch?.(firstArg).catch(() => null);
      } else if (firstArg.startsWith('#')) {
        const cleanName = firstArg.slice(1).toLowerCase();
        targetChannel = message.guild?.channels?.cache?.find?.((c) => c.name?.toLowerCase?.() === cleanName);
        if (!targetChannel && message.guild?.channels?.fetch) {
          const all = await message.guild.channels.fetch().catch(() => null);
          if (all && all.find) {
            targetChannel = all.find((c) => c.name?.toLowerCase?.() === cleanName);
          }
        }
      }

      if (targetChannel) {
        messageText = rest.slice(firstArg.length).trim();
      }
    }

    if (!targetChannel) {
      targetChannel = message.channel;
      messageText = rest;
    }

    const attachments = message.attachments?.size > 0
      ? Array.from(message.attachments.values()).map((a) => a.url)
      : [];

    if (!messageText && attachments.length === 0) {
      await message.reply({ content: 'Usage: `!say [#channel] <message>` (also `!send`)' });
      return true;
    }

    if (!targetChannel.isTextBased || !targetChannel.isTextBased()) {
      await message.reply({ content: 'Target channel is not a text-based channel.' });
      return true;
    }

    // Permission check: caller must be able to view target channel
    const callerPerms = targetChannel.permissionsFor?.(message.member);
    if (callerPerms && !callerPerms.has(PermissionFlagsBits.ViewChannel)) {
      await message.reply({ content: 'You do not have access to view that channel.' });
      return true;
    }
    if (callerPerms && !callerPerms.has(PermissionFlagsBits.SendMessages)) {
      await message.reply({ content: 'You cannot send messages in that channel, so I will not do it for you.' });
      return true;
    }

    // Permission check: bot must be able to send messages in target channel
    const botUser = client?.user;
    const botPerms = targetChannel.permissionsFor?.(botUser?.id || botUser);
    if (botPerms && (!botPerms.has(PermissionFlagsBits.ViewChannel) || !botPerms.has(PermissionFlagsBits.SendMessages))) {
      await message.reply({ content: 'I lack permissions to send messages in that channel.' });
      return true;
    }

    const canMentionEveryone = Boolean(
      isOwnerOrAdmin(message.member, message.guild, client) ||
      message.member?.permissions?.has(PermissionFlagsBits.MentionEveryone)
    );
    const allowedMentions = canMentionEveryone
      ? { parse: ['users', 'roles', 'everyone'] }
      : { parse: ['users'] };

    const payload = { allowedMentions };
    if (messageText) payload.content = messageText;
    if (attachments.length > 0) payload.files = attachments;

    await targetChannel.send(payload);
    await record('Say', { target: `<#${targetChannel.id}>`, details: messageText });

    if (targetChannel.id === message.channel.id) {
      await message.delete().catch(() => null);
    } else {
      await message.reply({ content: `Message sent to <#${targetChannel.id}>.` }).catch(() => null);
    }
    return true;
  }

  // !purge / ?purge <count>
  if (cmd === 'purge' || cmd === 'clear') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      await message.reply({ content: 'You need `ManageMessages` permission to purge messages.' });
      return true;
    }
    const count = parseInt(args[1], 10);
    if (isNaN(count) || count < 1 || count > 100) {
      await message.reply({ content: 'Usage: `!purge <1-100>`' });
      return true;
    }
    try {
      await message.delete().catch(() => null);
      const deleted = await message.channel.bulkDelete(count, true);
      await record('Purge messages', { target: `<#${message.channel.id}>`, details: `${deleted.size} message(s)` });
      const msg = await message.channel.send(`Cleared **${deleted.size}** messages.`);
      setTimeout(() => msg.delete().catch(() => null), 3000);
    } catch (err) {
      await message.channel.send(`Failed to purge: ${err.message}`);
    }
    return true;
  }

  // !timeout / ?timeout <@member> <minutes> [reason]
  if (cmd === 'timeout' || cmd === 'mute') {
    if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await message.reply({ content: 'You need `ModerateMembers` permission to timeout members.' });
      return true;
    }
    const target = message.mentions.members?.first();
    const mins = parseInt(args[2], 10);
    if (!target || isNaN(mins) || mins < 1 || mins > 40320) {
      await message.reply({ content: 'Usage: `!timeout <@member> <minutes> [reason]` (up to 40320 minutes = 28 days)' });
      return true;
    }
    const blocked = moderationBlock(message, target, 'timeout', 'moderatable');
    if (blocked) {
      await message.reply({ content: blocked });
      return true;
    }
    const reason = args.slice(3).join(' ') || 'Moderator timeout';
    try {
      await target.timeout(mins * 60 * 1000, reason);
    } catch (err) {
      await message.reply({ content: `Failed to timeout ${target.displayName}: ${err.message}` });
      return true;
    }
    await record('Timeout', { target, reason, details: `${mins} minute(s)` });
    await message.reply({ content: `Timed out ${target} for **${mins}** minute(s). Reason: ${reason}` });
    return true;
  }

  // !kick / ?kick <@member> [reason]
  if (cmd === 'kick') {
    if (!message.member.permissions.has(PermissionFlagsBits.KickMembers)) {
      await message.reply({ content: 'You need `KickMembers` permission to kick members.' });
      return true;
    }
    const target = message.mentions.members?.first();
    if (!target) {
      await message.reply({ content: 'Usage: `!kick <@member> [reason]`' });
      return true;
    }
    const blocked = moderationBlock(message, target, 'kick', 'kickable');
    if (blocked) {
      await message.reply({ content: blocked });
      return true;
    }
    const reason = args.slice(2).join(' ') || 'Moderator kick';
    try {
      await target.kick(reason);
    } catch (err) {
      await message.reply({ content: `Failed to kick ${target.displayName}: ${err.message}` });
      return true;
    }
    await record('Kick', { target, reason });
    await message.reply({ content: `Kicked ${target.user.tag}. Reason: ${reason}` });
    return true;
  }

  // !ban / ?ban <@member> [reason]
  if (cmd === 'ban') {
    if (!message.member.permissions.has(PermissionFlagsBits.BanMembers)) {
      await message.reply({ content: 'You need `BanMembers` permission to ban members.' });
      return true;
    }
    const target = message.mentions.members?.first();
    const outsiderId = !target && args[1]?.match(/^(?:<@!?)?(\d{17,20})>?$/)?.[1];
    if (outsiderId && !(await message.guild.members.fetch(outsiderId).catch(() => null))) {
      // Not in the server (e.g. left before the ban), so there is no role hierarchy to check.
      const reason = args.slice(2).join(' ') || 'Moderator ban';
      try {
        await message.guild.members.ban(outsiderId, { reason });
        await record('Ban', { target: { id: outsiderId }, reason, details: 'Not in the server' });
        await message.reply({ content: `Banned user ID \`${outsiderId}\`. Reason: ${reason}` });
      } catch (err) {
        await message.reply({ content: `Failed to ban user: ${err.message}` });
      }
      return true;
    }
    if (!target) {
      await message.reply({ content: 'Usage: `!ban <@member | user_id> [reason]`' });
      return true;
    }
    const blocked = moderationBlock(message, target, 'ban', 'bannable');
    if (blocked) {
      await message.reply({ content: blocked });
      return true;
    }
    const reason = args.slice(2).join(' ') || 'Moderator ban';
    try {
      await target.ban({ reason });
    } catch (err) {
      await message.reply({ content: `Failed to ban ${target.displayName}: ${err.message}` });
      return true;
    }
    await record('Ban', { target, reason });
    await message.reply({ content: `Banned ${target.user.tag}. Reason: ${reason}` });
    return true;
  }

  // !slowmode / ?slowmode <seconds | off>
  if (cmd === 'slowmode') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      await message.reply({ content: 'You need `ManageChannels` permission to set slowmode.' });
      return true;
    }
    if (args[1]?.toLowerCase() === 'off' || args[1] === '0') {
      await message.channel.setRateLimitPerUser(0);
      await record('Slowmode off', { target: `<#${message.channel.id}>` });
      await message.reply({ content: `Slowmode turned off in #${message.channel.name}.` });
      return true;
    }
    const secs = parseInt(args[1], 10);
    if (isNaN(secs) || secs < 0 || secs > 21600) {
      await message.reply({ content: 'Usage: `!slowmode <seconds | off>` (0 to 21600)' });
      return true;
    }
    await message.channel.setRateLimitPerUser(secs);
    await record('Slowmode', { target: `<#${message.channel.id}>`, details: `${secs}s` });
    await message.reply({ content: `Slowmode set to **${secs}s** in #${message.channel.name}.` });
    return true;
  }

  return false;
}
