import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { isOwnerOrAdmin } from '../../agent/tools.js';
import { fetchRemoteFile } from '../../util/network.js';
import { recordModAction } from '../modlog.js';

export async function handleServerCommand({ message, client, cmd, args, rest }) {
  // !audit
  if (cmd === 'audit') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can run server security audit.' });
      return true;
    }
    const g = message.guild;
    const members = await g.members.fetch().catch(() => new Map());
    const admins = members.filter((m) => m.permissions.has(PermissionFlagsBits.Administrator) && !m.user.bot);
    const botAdmins = members.filter((m) => m.permissions.has(PermissionFlagsBits.Administrator) && m.user.bot);
    const botMe = g.members.me;

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Security Audit — ${g.name}`)
      .addFields(
        { name: 'Human Administrators', value: admins.map((m) => `<@${m.id}>`).join(', ') || 'Owner only', inline: false },
        { name: 'Bot Administrators', value: botAdmins.map((m) => `<@${m.id}>`).join(', ') || 'None', inline: false },
        { name: 'Bobby Role Position', value: `Position ${botMe?.roles.highest.position || 0} (${botMe?.roles.highest.name || 'None'})`, inline: true },
        { name: '2FA Requirement', value: g.mfaLevel === 1 ? 'Enabled' : 'Disabled', inline: true }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !emojis / !emojilist
  if (cmd === 'emojis' || cmd === 'emojilist') {
    const emojis = await message.guild.emojis.fetch();
    if (emojis.size === 0) {
      await message.reply({ content: 'No custom emojis uploaded on this server yet.' });
      return true;
    }
    const staticList = emojis.filter((e) => !e.animated);
    const animatedList = emojis.filter((e) => Boolean(e.animated));
    const preview = emojis.map((e) => `${e}`).slice(0, 50).join(' ');

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Server Emojis — ${message.guild.name}`)
      .setDescription(preview || 'None')
      .addFields(
        { name: 'Total', value: `${emojis.size}`, inline: true },
        { name: 'Static', value: `${staticList.size}`, inline: true },
        { name: 'Animated', value: `${animatedList.size}`, inline: true }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !enlarge / !jumbo <emoji>
  if (cmd === 'enlarge' || cmd === 'jumbo') {
    if (!rest) {
      await message.reply({ content: 'Usage: `!enlarge <:emojiname:id>`' });
      return true;
    }
    const match = rest.match(/<(a?):(\w+):(\d+)>/);
    if (!match) {
      await message.reply({ content: 'Please provide a valid custom Discord emoji (e.g. `!enlarge :meimei_vro:`).' });
      return true;
    }
    const isAnimated = Boolean(match[1]);
    const emojiName = match[2];
    const emojiId = match[3];
    const ext = isAnimated ? 'gif' : 'png';
    const url = `https://cdn.discordapp.com/emojis/${emojiId}.${ext}?size=1024`;

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Emoji: :${emojiName}:`)
      .setImage(url)
      .setDescription(`[Direct Link](${url})`);
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !addemoji / !uploademoji <name> <url>
  if (cmd === 'addemoji' || cmd === 'uploademoji') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuildExpressions)) {
      await message.reply({ content: 'You need `ManageGuildExpressions` permission to add emojis.' });
      return true;
    }
    let name = args[1];
    let imageUrl = args[2] || message.attachments?.first()?.url;
    if (!name || !imageUrl) {
      await message.reply({ content: 'Usage: `!addemoji <name> <image_url_or_attachment>`' });
      return true;
    }
    name = name.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32);
    if (name.length < 2) {
      await message.reply({ content: 'Emoji name must be between 2 and 32 alphanumeric/underscore characters.' });
      return true;
    }
    try {
      const created = await message.guild.emojis.create({
        attachment: await fetchRemoteFile(imageUrl, { maxBytes: 256 * 1024 }),
        name,
        reason: `Added by ${message.author.tag} via !addemoji`
      });
      await message.reply({ content: `Uploaded custom emoji: ${created} (\`:${created.name}:\`)` });
    } catch (err) {
      await message.reply({ content: `Failed to create emoji: ${err.message}` });
    }
    return true;
  }

  // !roles / !rolelist
  if (cmd === 'roles' || cmd === 'rolelist') {
    const roles = await message.guild.roles.fetch();
    const sorted = roles
      .filter((r) => r.id !== message.guild.id)
      .sort((a, b) => b.position - a.position);

    if (sorted.size === 0) {
      await message.reply({ content: 'No custom roles found on this server.' });
      return true;
    }

    const lines = sorted.map((r) => `<@&${r.id}> (${r.members.size} members)`).slice(0, 35);
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Server Roles (${sorted.size}) — ${message.guild.name}`)
      .setDescription(lines.join('\n') + (sorted.size > 35 ? `\n*...and ${sorted.size - 35} more*` : ''));
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !roleinfo <role>
  if (cmd === 'roleinfo') {
    if (!rest) {
      await message.reply({ content: 'Usage: `!roleinfo <@role | role_name | role_id>`' });
      return true;
    }
    const roles = await message.guild.roles.fetch();
    const cleanQuery = rest.replace(/[<@&>]/g, '').trim().toLowerCase();
    const role = roles.get(cleanQuery) || roles.find((r) => r.name.toLowerCase() === cleanQuery || r.name.toLowerCase().includes(cleanQuery));

    if (!role) {
      await message.reply({ content: `Role "${rest}" not found.` });
      return true;
    }

    const embed = new EmbedBuilder()
      .setColor(role.hexColor === '#000000' ? '#5865F2' : role.hexColor)
      .setTitle(`Role Info — ${role.name}`)
      .addFields(
        { name: 'ID', value: role.id, inline: true },
        { name: 'Color', value: role.hexColor, inline: true },
        { name: 'Position', value: `${role.position}`, inline: true },
        { name: 'Members', value: `${role.members.size}`, inline: true },
        { name: 'Hoisted', value: role.hoist ? 'Yes' : 'No', inline: true },
        { name: 'Mentionable', value: role.mentionable ? 'Yes' : 'No', inline: true },
        { name: 'Created', value: `<t:${Math.floor(role.createdTimestamp / 1000)}:R>`, inline: true }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !giverole <@member> <role>
  if (cmd === 'giverole' || cmd === 'addrole') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await message.reply({ content: 'You need `ManageRoles` permission to assign roles.' });
      return true;
    }
    const target = message.mentions.members?.first();
    const roleArg = args.slice(2).join(' ').trim();
    if (!target || !roleArg) {
      await message.reply({ content: 'Usage: `!giverole <@member> <@role | role_name>`' });
      return true;
    }
    const cleanRoleId = roleArg.replace(/[<@&>]/g, '').trim().toLowerCase();
    const roles = await message.guild.roles.fetch();
    const role = roles.get(cleanRoleId) || roles.find((r) => r.name.toLowerCase() === cleanRoleId || r.name.toLowerCase().includes(cleanRoleId));
    if (!role) {
      await message.reply({ content: `Role "${roleArg}" was not found.` });
      return true;
    }
    if (role.permissions.has(PermissionFlagsBits.Administrator)) {
      await message.reply({ content: 'Cannot assign Administrator role via command.' });
      return true;
    }
    const botMe = message.guild.members.me;
    if (botMe && botMe.roles.highest.position <= role.position) {
      await message.reply({ content: `Cannot assign ${role.name} because it is higher than or equal to my highest role.` });
      return true;
    }
    if (message.member.roles.highest.position <= role.position && message.guild.ownerId !== message.member.id) {
      await message.reply({ content: `Cannot assign ${role.name} because it is higher than or equal to your highest role.` });
      return true;
    }
    await target.roles.add(role, `Assigned by ${message.author.tag} via !giverole`);
    await recordModAction(message.guild, { action: 'Give role', moderator: message.author, target, details: `<@&${role.id}>`, via: 'Command' });
    await message.reply({ content: `Added role **${role.name}** to ${target.displayName}.` });
    return true;
  }

  // !takerole <@member> <role>
  if (cmd === 'takerole' || cmd === 'removerole') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await message.reply({ content: 'You need `ManageRoles` permission to remove roles.' });
      return true;
    }
    const target = message.mentions.members?.first();
    const roleArg = args.slice(2).join(' ').trim();
    if (!target || !roleArg) {
      await message.reply({ content: 'Usage: `!takerole <@member> <@role | role_name>`' });
      return true;
    }
    const cleanRoleId = roleArg.replace(/[<@&>]/g, '').trim().toLowerCase();
    const roles = await message.guild.roles.fetch();
    const role = roles.get(cleanRoleId) || roles.find((r) => r.name.toLowerCase() === cleanRoleId || r.name.toLowerCase().includes(cleanRoleId));
    if (!role) {
      await message.reply({ content: `Role "${roleArg}" was not found.` });
      return true;
    }
    const botMe = message.guild.members.me;
    if (botMe && botMe.roles.highest.position <= role.position) {
      await message.reply({ content: `Cannot remove ${role.name} due to role hierarchy.` });
      return true;
    }
    if (message.member.roles.highest.position <= role.position && message.guild.ownerId !== message.member.id) {
      await message.reply({ content: `Cannot remove ${role.name} because it is higher than or equal to your highest role.` });
      return true;
    }
    await target.roles.remove(role, `Removed by ${message.author.tag} via !takerole`);
    await recordModAction(message.guild, { action: 'Take role', moderator: message.author, target, details: `<@&${role.id}>`, via: 'Command' });
    await message.reply({ content: `Removed role **${role.name}** from ${target.displayName}.` });
    return true;
  }

  // !channelinfo [#channel]
  if (cmd === 'channelinfo') {
    const ch = message.mentions.channels?.first() || message.channel;
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Channel Info — #${ch.name}`)
      .addFields(
        { name: 'ID', value: ch.id, inline: true },
        { name: 'Type', value: `${ch.type}`, inline: true },
        { name: 'Category', value: ch.parent ? ch.parent.name : 'None', inline: true },
        { name: 'Topic', value: ch.topic || 'No topic set', inline: false },
        { name: 'Slowmode', value: ch.rateLimitPerUser ? `${ch.rateLimitPerUser}s` : 'None', inline: true },
        { name: 'Created', value: `<t:${Math.floor(ch.createdTimestamp / 1000)}:R>`, inline: true }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !members / !membercount
  if (cmd === 'members' || cmd === 'membercount') {
    const g = message.guild;
    const total = g.memberCount;
    const cachedMembers = g.members.cache;
    const bots = cachedMembers.filter((m) => m.user.bot).size;
    const humans = Math.max(total - bots, 0);

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Member Statistics — ${g.name}`)
      .addFields(
        { name: 'Total Members', value: `${total}`, inline: true },
        { name: 'Humans', value: `${humans}`, inline: true },
        { name: 'Bots', value: `${bots}`, inline: true }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !serverinfo / ?serverinfo
  if (cmd === 'serverinfo') {
    const g = message.guild;
    const channels = await g.channels.fetch().catch(() => new Map());
    const roles = await g.roles.fetch().catch(() => new Map());

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(g.name)
      .setThumbnail(g.iconURL({ dynamic: true }))
      .addFields(
        { name: 'Owner', value: `<@${g.ownerId}>`, inline: true },
        { name: 'Members', value: `${g.memberCount}`, inline: true },
        { name: 'Created', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:R>`, inline: true },
        { name: 'Channels', value: `${channels.size}`, inline: true },
        { name: 'Roles', value: `${roles.size}`, inline: true },
        { name: 'Boost Level', value: `Tier ${g.premiumTier} (${g.premiumSubscriptionCount || 0} boosts)`, inline: true }
      );

    await message.reply({ embeds: [embed] });
    return true;
  }

  // !userinfo / ?userinfo [@user]
  if (cmd === 'userinfo' || cmd === 'whois') {
    const target = message.mentions.members?.first() || message.member;
    const u = target.user;
    const roles = target.roles.cache.filter((r) => r.id !== message.guild.id).map((r) => `<@&${r.id}>`).join(' ') || 'None';

    const embed = new EmbedBuilder()
      .setColor(target.displayHexColor || '#5865F2')
      .setTitle(u.username)
      .setThumbnail(u.displayAvatarURL({ dynamic: true }))
      .addFields(
        { name: 'ID', value: u.id, inline: true },
        { name: 'Nickname', value: target.displayName, inline: true },
        { name: 'Joined Server', value: `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>`, inline: true },
        { name: 'Created Account', value: `<t:${Math.floor(u.createdTimestamp / 1000)}:R>`, inline: true },
        { name: 'Highest Role', value: target.roles.highest.name, inline: true },
        { name: 'Bot?', value: u.bot ? 'Yes' : 'No', inline: true },
        { name: 'Roles', value: roles.slice(0, 1024), inline: false }
      );

    await message.reply({ embeds: [embed] });
    return true;
  }

  return false;
}
