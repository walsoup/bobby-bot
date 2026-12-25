import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getGuildModmail, setGuildModmail } from '../../util/storage.js';
import { isStaffMember } from '../../agent/tools.js';
import { sanitizeErrorForDiscord } from '../../util/log.js';
import { summarizeMessages, translateText } from '../../agent/aiServices.js';
import { isOwnerAdminOrManageGuild, onAiCooldown } from './shared.js';

export async function handleAiCommand({ message, client, cmd, args }) {
  // !summarize / !tldr [#channel] [count]
  if (cmd === 'summarize' || cmd === 'tldr') {
    let targetChannel = message.mentions.channels?.first() || message.channel;
    let count = 30;
    for (const a of args.slice(1)) {
      const num = parseInt(a, 10);
      if (!isNaN(num) && num >= 10 && num <= 100) {
        count = num;
      }
    }

    if (typeof targetChannel.isTextBased === 'function' && !targetChannel.isTextBased()) {
      await message.reply({ content: 'Channel must be a text channel.' });
      return true;
    }

    const targetPerms = targetChannel.permissionsFor?.(message.member);
    if (!targetPerms?.has?.(PermissionFlagsBits.ViewChannel) || !targetPerms?.has?.(PermissionFlagsBits.ReadMessageHistory)) {
      await message.reply({ content: 'You do not have permission to view and read that channel.' });
      return true;
    }

    if (await onAiCooldown(message)) return true;
    const waitMsg = await message.reply({ content: `Reading and summarizing last ${count} messages in #${targetChannel.name}...` });

    try {
      const fetched = await targetChannel.messages.fetch({ limit: count, before: message.id });
      const ordered = Array.from(fetched.values()).reverse().map((m) => ({
        author: m.author.username,
        content: m.content,
        timestamp: m.createdTimestamp
      })).filter((m) => m.content && m.content.trim());

      if (ordered.length === 0) {
        await waitMsg.edit({ content: `No text messages found in #${targetChannel.name} to summarize.` });
        return true;
      }

      const summary = await summarizeMessages({ messages: ordered, guildId: message.guild.id });

      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(`Channel Summary — #${targetChannel.name}`)
        .setDescription(summary)
        .setFooter({ text: `Summarized ${ordered.length} messages` });

      await waitMsg.edit({ content: '', embeds: [embed] });
    } catch (err) {
      await waitMsg.edit({ content: `Failed to summarize: ${sanitizeErrorForDiscord(err)}` });
    }
    return true;
  }

  // !translate / !tr <target_lang> [text]
  if (cmd === 'translate' || cmd === 'tr') {
    const targetLang = args[1];
    if (!targetLang) {
      await message.reply({ content: 'Usage: `!translate <language> <text>` or reply to a message with `!translate <language>`' });
      return true;
    }

    let textToTranslate = args.slice(2).join(' ').trim();
    if (!textToTranslate && message.reference?.messageId) {
      const refMsg = await message.fetchReference().catch(() => null);
      if (refMsg) textToTranslate = refMsg.content;
    }

    if (!textToTranslate) {
      await message.reply({ content: 'Please provide text to translate or reply to a message.' });
      return true;
    }

    if (await onAiCooldown(message)) return true;
    const waitMsg = await message.reply({ content: `Translating to **${targetLang}**...` });
    try {
      const translated = await translateText({
        text: textToTranslate,
        targetLang,
        guildId: message.guild.id
      });

      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(`Translation (${targetLang})`)
        .addFields(
          { name: 'Original', value: textToTranslate.slice(0, 1024), inline: false },
          { name: 'Translated', value: translated.slice(0, 1024), inline: false }
        );

      await waitMsg.edit({ content: '', embeds: [embed] });
    } catch (err) {
      await waitMsg.edit({ content: `Translation failed: ${sanitizeErrorForDiscord(err)}` });
    }
    return true;
  }

  // !modmail <setup #channel | off>
  if (cmd === 'modmail') {
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can configure modmail.' });
      return true;
    }
    const sub = args[1]?.toLowerCase();
    if (sub === 'off' || sub === 'disable') {
      setGuildModmail(message.guild.id, { enabled: false, channelId: null });
      await message.reply({ content: 'Modmail disabled for this server.' });
      return true;
    }
    const targetChannel = message.mentions.channels?.first() || (args[2] ? await message.guild.channels.fetch(args[2]).catch(() => null) : null);
    if (!targetChannel) {
      const cfg = getGuildModmail(message.guild.id);
      await message.reply({
        content: `Modmail Status: ${cfg.enabled && cfg.channelId ? `Active in <#${cfg.channelId}>` : 'Disabled'}\nUsage: \`!modmail setup #staff-channel\` or \`!modmail off\``
      });
      return true;
    }
    setGuildModmail(message.guild.id, { enabled: true, channelId: targetChannel.id });
    await message.reply({ content: `Modmail enabled! Member DMs will be forwarded to <#${targetChannel.id}> with AI triage.` });
    return true;
  }

  // !reply <user_id> <message>
  if (cmd === 'reply' || cmd === 'dm') {
    if (!isStaffMember(message.member, message.guild)) {
      await message.reply({ content: 'You need staff permissions to reply to modmail.' });
      return true;
    }
    const targetId = args[1]?.replace(/[<@!>]/g, '');
    const replyText = args.slice(2).join(' ').trim();
    if (!targetId || !replyText) {
      await message.reply({ content: 'Usage: `!reply <user_id> <message>`' });
      return true;
    }
    try {
      const targetUser = await client.users.fetch(targetId);
      const dmChannel = await targetUser.createDM();
      await dmChannel.send({
        content: `**Staff Response from ${message.guild.name}:**\n${replyText}`
      });
      await message.reply({ content: `Sent reply to <@${targetUser.id}> (${targetUser.username}).` });
    } catch (err) {
      await message.reply({ content: `Failed to deliver DM to user: ${err.message}` });
    }
    return true;
  }

  return false;
}
