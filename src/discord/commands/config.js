import { EmbedBuilder } from 'discord.js';
import {
  getGuildConfig,
  getGuildModLog,
  getGuildEscalation,
  getGuildReactionRoles,
  exportGuildConfig,
  importGuildConfig,
  setGuildAIConfig,
  resetGuildAIConfig,
  setGuildPersona,
  getGuildChatter,
  setGuildChatter,
  getGuildAutoChatChannel,
  setGuildAutoChatChannel,
  getGuildTimezone,
  setGuildTimezone
} from '../../util/storage.js';
import { isOwnerOrAdmin, isBotOwner } from '../../agent/tools.js';
import { getAIConfig, validateExternalBaseURL } from '../../agent/config.js';
import { sanitizeErrorForDiscord } from '../../util/log.js';
import {
  parseTimeString,
  formatMinutesToTime,
  calculateNextTriggers,
  scheduleGuildChatter,
  clearGuildChatterTimers,
  executeChatterTrigger,
  formatGuildTime
} from '../client.js';
import { isOwnerAdminOrManageGuild } from './shared.js';

/** Validate and save AI provider settings. Returns the text to show the caller. */
export async function applyAIConfig(guildId, update) {
  if (update.baseURL !== undefined) {
    const validation = await validateExternalBaseURL(update.baseURL);
    if (!validation.ok) return `Invalid base URL: ${validation.error}`;
    update = { ...update, baseURL: validation.url };
  }
  setGuildAIConfig(guildId, update);
  const lines = ['**AI Provider Updated**'];
  if (update.model) lines.push(`• Model: \`${update.model}\``);
  if (update.baseURL) lines.push(`• Base URL: \`${update.baseURL}\``);
  if (update.apiKey) lines.push('• API Key: `Updated`');
  if (update.reasoningEffort) lines.push(`• Reasoning: \`${update.reasoningEffort}\``);
  if (!getAIConfig(guildId).hasApiKey) {
    lines.push('No API key is set for this provider. The default key is never sent to a different provider, so add one with `/apiconfig`.');
  }
  return lines.join('\n');
}

export async function handleConfigCommand({ message, client, cmd, args, rest }) {
  // !config / ?config
  if (cmd === 'config') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can view server configuration.' });
      return true;
    }
    const cfg = getGuildConfig(message.guild.id);
    const rrs = getGuildReactionRoles(message.guild.id);

    const welcomeStr = cfg?.welcome?.enabled && cfg?.welcome?.channelId
      ? `Enabled in <#${cfg.welcome.channelId}>\nMessage: \`${cfg.welcome.message?.slice(0, 60)}...\``
      : 'Disabled';

    const autoroleStr = cfg?.autorole?.enabled && cfg?.autorole?.roleId
      ? `Enabled (<@&${cfg.autorole.roleId}>)`
      : 'Disabled';

    const rrCount = Object.keys(rrs).length;
    const memCount = Object.keys(cfg?.memories || {}).length;

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Server Config — ${message.guild.name}`)
      .addFields(
        { name: 'Welcome System', value: welcomeStr, inline: false },
        { name: 'Join Auto-Role', value: autoroleStr, inline: false },
        { name: 'Reaction Roles', value: `${rrCount} message(s) active`, inline: true },
        { name: 'Mod Log', value: getGuildModLog(message.guild.id).channelId ? `<#${getGuildModLog(message.guild.id).channelId}>` : 'Off', inline: true },
        { name: 'Warning Escalation', value: getGuildEscalation(message.guild.id).enabled ? 'On' : 'Off', inline: true },
        { name: 'Memories Saved', value: `${memCount} fact(s) stored`, inline: true }
      );

    await message.reply({ embeds: [embed] });
    return true;
  }

  // !backup / ?backup / !export
  if (cmd === 'backup' || cmd === 'export') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can back up server config.' });
      return true;
    }
    const config = exportGuildConfig(message.guild.id);
    const buffer = Buffer.from(JSON.stringify(config, null, 2), 'utf8');
    await message.reply({
      content: `**Server Backup Created for ${message.guild.name}**\nContains welcome settings, auto-roles, reaction role mappings, and memories.\nTo restore anytime, attach this file and run \`!restore\`.`,
      files: [{
        attachment: buffer,
        name: `bobby-backup-${message.guild.id}.json`
      }]
    });
    return true;
  }

  // !restore / ?restore / !import
  if (cmd === 'restore' || cmd === 'import') {
    if (!isOwnerOrAdmin(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can restore configuration.' });
      return true;
    }

    let rawJson = null;
    const attachment = message.attachments?.first?.();
    if (attachment && (attachment.name?.endsWith('.json') || attachment.contentType?.includes('json'))) {
      let downloadUrl = null;
      try {
        downloadUrl = new URL(attachment.url);
      } catch (_) {
        await message.reply({ content: 'Failed to download attachment: invalid attachment URL.' });
        return true;
      }
      const allowedRestoreHosts = ['cdn.discordapp.com', 'media.discordapp.net'];
      if (downloadUrl.protocol !== 'https:' || !allowedRestoreHosts.includes(downloadUrl.hostname.toLowerCase())) {
        await message.reply({ content: 'Refusing to download restore file from an untrusted URL.' });
        return true;
      }
      try {
        const res = await fetch(attachment.url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
        if (!res.ok) {
          throw new Error(`Download failed with status ${res.status}.`);
        }
        const contentLength = Number(res.headers?.get?.('content-length'));
        if (Number.isFinite(contentLength) && contentLength > 1024 * 1024) {
          throw new Error('Backup file exceeds the 1 MB size limit.');
        }
        if (typeof res.arrayBuffer === 'function') {
          const buffer = await res.arrayBuffer();
          if (buffer.byteLength > 1024 * 1024) {
            throw new Error('Backup file exceeds the 1 MB size limit.');
          }
          rawJson = new TextDecoder('utf-8').decode(buffer);
        } else if (typeof res.text === 'function') {
          rawJson = await res.text();
          if (rawJson.length > 1024 * 1024) {
            throw new Error('Backup file exceeds the 1 MB size limit.');
          }
        } else {
          throw new Error('Download failed: empty response body.');
        }
      } catch (err) {
        await message.reply({ content: `Failed to download attachment: ${sanitizeErrorForDiscord(err)}` });
        return true;
      }
    } else if (rest) {
      rawJson = rest;
    }

    if (!rawJson) {
      await message.reply({ content: 'Usage: Attach your `bobby-backup.json` file and type `!restore`, or paste the JSON text after the command.' });
      return true;
    }

    try {
      const parsed = JSON.parse(rawJson);
      importGuildConfig(message.guild.id, parsed);
      const rrCount = Object.keys(parsed.reaction_roles || {}).length;
      const memCount = Object.keys(parsed.memories || {}).length;

      await message.reply({
        content: `**Configuration Restored Successfully**\n- Welcome System: ${parsed.welcome?.enabled ? 'Active' : 'Disabled'}\n- Auto-Role: ${parsed.autorole?.enabled ? 'Active' : 'Disabled'}\n- Reaction Roles: **${rrCount}** message(s)\n- Memories: **${memCount}** fact(s)`
      });
    } catch (err) {
      await message.reply({ content: `Invalid backup JSON: ${sanitizeErrorForDiscord(err)}` });
    }
    return true;
  }

  // !model / ?model [model_name]
  if (cmd === 'model') {
    if (!isBotOwner(message.author, client)) {
      await message.reply({ content: 'Only the Bot Owner can change the AI model or preset.' });
      return true;
    }

    const current = getAIConfig(message.guild.id);
    if (!rest) {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — AI Model Settings')
        .setDescription(`Current model: **\`${current.model}\`**\nStatus: ${current.isCustom ? 'Custom Guild Override' : 'Default (.env)'}`)
        .addFields(
          { name: 'Provider Endpoint', value: `\`${current.baseURL || 'https://api.openai.com/v1'}\``, inline: false },
          { name: 'To Change Model', value: '`!model <model_name>`\n*Examples:* `!model gpt-4o-mini`, `!model deepseek-v4.1-flash-1017`, `!model claude-3-5-haiku`, `!model llama-3.3-70b`', inline: false },
          { name: 'To Reset', value: '`!model reset` (reverts back to .env default)', inline: false }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (rest.toLowerCase() === 'reset') {
      resetGuildAIConfig(message.guild.id);
      const def = getAIConfig();
      await message.reply({ content: `Reset AI model to default: **\`${def.model}\`**` });
      return true;
    }

    const newModel = rest.split(/\s+/)[0];
    setGuildAIConfig(message.guild.id, { model: newModel });
    await message.reply({ content: `AI model switched to **\`${newModel}\`** for this server.` });
    return true;
  }

  // !apiconfig / ?apiconfig
  if (cmd === 'apiconfig' || cmd === 'ai') {
    if (!isBotOwner(message.author, client)) {
      await message.reply({ content: 'Only the Bot Owner can view or modify AI provider credentials and presets.' });
      return true;
    }

    const current = getAIConfig(message.guild.id);
    if (!rest) {
      const maskedKey = current.apiKey
        ? `${current.apiKey.slice(0, 4)}...${current.apiKey.slice(-4)}`
        : 'None';
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — AI Provider Configuration')
        .addFields(
          { name: 'Model', value: `\`${current.model}\``, inline: true },
          { name: 'Base URL', value: `\`${current.baseURL || 'https://api.openai.com/v1'}\``, inline: true },
          { name: 'API Key', value: `\`${maskedKey}\``, inline: true },
          { name: 'Source', value: current.isCustom ? 'Custom Guild Override' : 'Default (.env)', inline: true },
          { name: 'Reasoning Effort', value: `\`${current.reasoningEffort || 'none'}\``, inline: true }
        )
        .setDescription(
          '**How to configure on the fly (Owner / Admin only):**\n' +
          '• Switch model: `!model <name>`\n' +
          '• Switch provider: `/apiconfig` (keeps the key private) or `!apiconfig url <url> [model <model>]`\n' +
          '• Revert to default: `!apiconfig reset`'
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (rest.toLowerCase() === 'reset') {
      resetGuildAIConfig(message.guild.id);
      await message.reply({ content: 'Reverted AI provider configuration to `.env` defaults.' });
      return true;
    }

    const update = {};
    const tokens = rest.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      const k = tokens[i].toLowerCase();
      if (k === 'url' && tokens[i + 1]) {
        update.baseURL = tokens[++i];
      } else if (k === 'key' && tokens[i + 1]) {
        update.apiKey = tokens[++i];
      } else if (k === 'model' && tokens[i + 1]) {
        update.model = tokens[++i];
      } else if (k === 'reasoning' && tokens[i + 1]) {
        update.reasoningEffort = tokens[++i];
      }
    }

    if (Object.keys(update).length === 0) {
      await message.reply({ content: 'Usage: `!apiconfig url <baseURL> [key <apiKey>] [model <modelName>]` or `!apiconfig reset`. Use `/apiconfig` to enter a key privately.' });
      return true;
    }

    let respond = (payload) => message.reply(payload);
    if (update.apiKey !== undefined) {
      // Do not leave the key readable in the channel.
      respond = (payload) => message.channel.send(payload);
      const removed = await message.delete().then(() => true, () => false);
      if (!removed) {
        await respond({
          content: 'I could not delete your message, so that API key is still visible here and I did **not** save it. Delete the message, revoke the key, and use `/apiconfig` instead.'
        });
        return true;
      }
    }
    await respond({ content: await applyAIConfig(message.guild.id, update) });
    return true;
  }

  // !mode / ?mode <vro|serious|pirate>
  if (cmd === 'mode' || cmd === 'persona') {
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: "Only the Server Owner or an Administrator can change Bobby's persona." });
      return true;
    }
    const mode = rest.toLowerCase();
    if (!['vro', 'chill', 'serious', 'pro', 'pirate'].includes(mode)) {
      await message.reply({
        content: "Available modes:\n• `!mode vro` (Default casual Mei Mei vro vibe)\n• `!mode serious` (Professional, concise server executive)\n• `!mode pirate` (Salty witty pirate captain)"
      });
      return true;
    }
    const mapped = (mode === 'chill') ? 'vro' : (mode === 'pro') ? 'serious' : mode;
    setGuildPersona(message.guild.id, mapped);
    await message.reply({ content: `Bobby's persona set to **${mapped}** mode.` });
    return true;
  }

  // !chatter / !yap / !roam
  if (cmd === 'chatter' || cmd === 'yap' || cmd === 'roam') {
    const sub = args[1]?.toLowerCase();

    if (!sub || sub === 'help') {
      await message.reply({
        content: '**Bobby Random Chatter / Yap Scheduler**\n' +
          '- `!chatter set [#channel] <count> <startTime> <endTime>` — Schedule random contextual messages.\n' +
          '  *Example:* `!chatter set #general 2 10am 11pm`\n' +
          '- `!chatter status` — View active schedule and upcoming trigger times.\n' +
          '- `!chatter off` — Disable random chatter.\n' +
          '- `!chatter trigger [#channel]` — Trigger an instant contextual message now.'
      });
      return true;
    }

    if (sub === 'set') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can configure random chatter.' });
        return true;
      }

      // Parse tokens
      let targetChannel = message.mentions?.channels?.first?.();
      let rawTokens = args.slice(2);

      if (targetChannel) {
        rawTokens = rawTokens.filter((t) => !t.includes(targetChannel.id) && !t.startsWith('<#'));
      } else {
        const firstToken = rawTokens[0];
        const chCandidate = message.guild?.channels?.cache?.get?.(firstToken) ||
          message.guild?.channels?.cache?.find?.((c) => c.name.toLowerCase() === firstToken?.toLowerCase().replace(/^#/, ''));
        if (chCandidate && (typeof chCandidate.isTextBased !== 'function' || chCandidate.isTextBased())) {
          targetChannel = chCandidate;
          rawTokens = rawTokens.slice(1);
        } else {
          targetChannel = message.channel;
        }
      }

      if (rawTokens.length < 3) {
        await message.reply({
          content: 'Usage: `!chatter set [#channel] <count> <startTime> <endTime>`\n*Example:* `!chatter set #general 2 10am 11pm`'
        });
        return true;
      }

      const count = parseInt(rawTokens[0], 10);
      if (isNaN(count) || count < 1 || count > 20) {
        await message.reply({ content: 'Message count must be a number between 1 and 20.' });
        return true;
      }

      const startParsed = parseTimeString(rawTokens[1]);
      const endParsed = parseTimeString(rawTokens[2]);

      if (!startParsed || !endParsed) {
        await message.reply({ content: 'Invalid time format. Use format like `10am`, `11pm`, `10:00`, or `23:00`.' });
        return true;
      }

      if (startParsed.totalMinutes >= endParsed.totalMinutes) {
        await message.reply({ content: 'Start time must be strictly before end time.' });
        return true;
      }

      const triggers = calculateNextTriggers(startParsed.totalMinutes, endParsed.totalMinutes, count);
      const chatterData = {
        enabled: true,
        channelId: targetChannel.id,
        channelName: targetChannel.name,
        count,
        startMinutes: startParsed.totalMinutes,
        endMinutes: endParsed.totalMinutes,
        startStr: formatMinutesToTime(startParsed.totalMinutes),
        endStr: formatMinutesToTime(endParsed.totalMinutes),
        triggers
      };

      setGuildChatter(message.guild.id, chatterData);
      scheduleGuildChatter(client, message.guild.id);

      const triggerLines = triggers.map((ts) => `• <t:${Math.floor(ts / 1000)}:t> (<t:${Math.floor(ts / 1000)}:R>)`).join('\n');

      await message.reply({
        content: `**Random Chatter Configured for <#${targetChannel.id}>**\n` +
          `- Messages per day: **${count}**\n` +
          `- Time Window: **${chatterData.startStr}** – **${chatterData.endStr}**\n` +
          `- Next scheduled messages:\n${triggerLines}`
      });
      return true;
    }

    if (sub === 'status' || sub === 'list') {
      const chatter = getGuildChatter(message.guild.id);
      if (!chatter.enabled || !chatter.channelId) {
        await message.reply({ content: 'Random chatter is currently disabled. Use `!chatter set` to configure.' });
        return true;
      }

      const upcoming = (chatter.triggers || []).filter((t) => t > Date.now());
      const triggerLines = upcoming.length > 0
        ? upcoming.map((ts) => `• <t:${Math.floor(ts / 1000)}:t> (<t:${Math.floor(ts / 1000)}:R>)`).join('\n')
        : '• *Rolling over for next cycle*';

      await message.reply({
        content: `**Random Chatter Status — ${message.guild.name}**\n` +
          `- Status: **Active**\n` +
          `- Channel: <#${chatter.channelId}>\n` +
          `- Messages per day: **${chatter.count || 2}**\n` +
          `- Time Window: **${chatter.startStr || formatMinutesToTime(chatter.startMinutes || 600)}** – **${chatter.endStr || formatMinutesToTime(chatter.endMinutes || 1380)}**\n` +
          `- Next upcoming times:\n${triggerLines}`
      });
      return true;
    }

    if (sub === 'off' || sub === 'cancel' || sub === 'disable') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can disable random chatter.' });
        return true;
      }

      setGuildChatter(message.guild.id, { enabled: false, triggers: [] });
      clearGuildChatterTimers(message.guild.id);
      await message.reply({ content: 'Random chatter disabled.' });
      return true;
    }

    if (sub === 'trigger' || sub === 'now') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can trigger random chatter.' });
        return true;
      }

      const target = message.mentions?.channels?.first?.() || message.channel;
      await message.reply({ content: `Triggering chatter message in <#${target.id}>...` });
      await executeChatterTrigger(client, message.guild.id, target.id);
      return true;
    }

    await message.reply({ content: 'Unknown chatter subcommand. Use `!chatter help` for usage.' });
    return true;
  }

  // !timezone / !tz [set <zone> | reset | list [filter] | status]
  if (cmd === 'timezone' || cmd === 'tz') {
    const sub = args[1]?.toLowerCase();

    if (!sub || sub === 'status') {
      const currentTz = getGuildTimezone(message.guild.id);
      const localFormatted = formatGuildTime(new Date(), currentTz);
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — Server Timezone')
        .addFields(
          { name: 'Configured Timezone', value: `**\`${currentTz}\`**`, inline: true },
          { name: 'Current Local Time', value: `\`${localFormatted}\``, inline: true }
        )
        .setDescription(
          '**Timezone Commands (Admin only):**\n' +
          '• Set timezone: `!timezone set <IANA_zone>` (e.g. `!tz set America/New_York`)\n' +
          '• Reset timezone: `!timezone reset` (reverts to `UTC`)\n' +
          '• Browse timezones: `!timezone list [search]` (e.g. `!tz list Europe`)'
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (sub === 'set') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can change the server timezone.' });
        return true;
      }
      const targetZone = args[2]?.trim();
      if (!targetZone) {
        await message.reply({ content: 'Usage: `!timezone set <IANA_Timezone>`\n*Examples:* `!tz set America/New_York`, `!tz set Europe/London`, `!tz set Asia/Tokyo`, `!tz set UTC`' });
        return true;
      }
      try {
        setGuildTimezone(message.guild.id, targetZone);
        scheduleGuildChatter(client, message.guild.id);
        const localFormatted = formatGuildTime(new Date(), targetZone);
        await message.reply({
          content: `Server timezone successfully set to **\`${targetZone}\`**.\nCurrent local time: **${localFormatted}**`
        });
      } catch (err) {
        await message.reply({ content: `Failed to set timezone: ${err.message}` });
      }
      return true;
    }

    if (sub === 'reset' || sub === 'clear') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
        await message.reply({ content: 'Only the Server Owner or an Administrator can reset the server timezone.' });
        return true;
      }
      setGuildTimezone(message.guild.id, 'UTC');
      scheduleGuildChatter(client, message.guild.id);
      await message.reply({ content: 'Server timezone reset to default: **`UTC`**.' });
      return true;
    }

    if (sub === 'list' || sub === 'search') {
      const query = args[2]?.toLowerCase();
      let zones = [];
      try {
        zones = Intl.supportedValuesOf('timeZone');
      } catch (_) {
        zones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Tokyo', 'Asia/Dubai', 'Africa/Casablanca', 'Australia/Sydney'];
      }

      if (query) {
        zones = zones.filter((z) => z.toLowerCase().includes(query));
      } else {
        zones = zones.slice(0, 25);
      }

      const displayList = zones.slice(0, 25).map((z) => `• \`${z}\``).join('\n') || 'No matching timezones found.';
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(`Bobby — Supported Timezones ${query ? `(Filter: "${query}")` : '(Sample)'}`)
        .setDescription(displayList + (zones.length > 25 ? `\n*...and ${zones.length - 25} more.*`: ''))
        .setFooter({ text: 'Use !timezone set <zone> to apply a timezone.' });
      await message.reply({ embeds: [embed] });
      return true;
    }

    await message.reply({ content: 'Unknown timezone subcommand. Use `!timezone` to view status, or `!timezone set <zone>` to configure.' });
    return true;
  }

  // !aichannel / !autochat / !botchannel / !chatchannel
  if (cmd === 'aichannel' || cmd === 'autochat' || cmd === 'botchannel' || cmd === 'chatchannel') {
    const sub = args[1]?.toLowerCase();

    if (!sub || sub === 'status') {
      const current = getGuildAutoChatChannel(message.guild.id);
      if (current) {
        await message.reply({
          content: `**Auto-Response Channel:** <#${current}>\nBobby responds to every message sent in this channel without needing to be mentioned.`
        });
      } else {
        await message.reply({
          content: 'No auto-response channel is currently set.\nUse `!aichannel #channel` to configure one, or `!aichannel off` to disable.'
        });
      }
      return true;
    }

    if (sub === 'off' || sub === 'disable' || sub === 'clear') {
      if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can configure the auto-response channel.' });
      return true;
    }
      setGuildAutoChatChannel(message.guild.id, null);
      await message.reply({ content: 'Auto-response channel disabled. Bobby will only respond when mentioned or via `!ask`.' });
      return true;
    }

    // Set auto-response channel
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can configure the auto-response channel.' });
      return true;
    }

    let targetChannel = message.mentions?.channels?.first?.();
    if (!targetChannel) {
      if (sub === 'set' || sub === 'here') {
        const nextArg = args[2];
        if (nextArg) {
          const candId = nextArg.replace(/[<#>]/g, '');
          targetChannel = message.guild?.channels?.cache?.get?.(candId) ||
            message.guild?.channels?.cache?.find?.((c) => c.name.toLowerCase() === nextArg.toLowerCase().replace(/^#/, ''));
        }
        if (!targetChannel) {
          targetChannel = message.channel;
        }
      } else {
        const candidateId = args[1]?.replace(/[<#>]/g, '');
        targetChannel = message.guild?.channels?.cache?.get?.(candidateId) ||
          message.guild?.channels?.cache?.find?.((c) => c.name.toLowerCase() === args[1]?.toLowerCase().replace(/^#/, '')) ||
          message.channel;
      }
    }

    if (typeof targetChannel.isTextBased === 'function' && !targetChannel.isTextBased()) {
      await message.reply({ content: 'The auto-response channel must be a text-based channel.' });
      return true;
    }

    setGuildAutoChatChannel(message.guild.id, targetChannel.id);
    await message.reply({
      content: `**Auto-Response Channel Set to <#${targetChannel.id}>**\nBobby will now respond to every message sent in this channel.`
    });
    return true;
  }

  return false;
}
