import { z } from 'zod';
import { PermissionFlagsBits } from 'discord.js';
import {
  getGuild,
  parseTimeString,
  formatMinutesToTime,
  calculateNextTriggers,
  scheduleGuildChatter,
  clearGuildChatterTimers
} from '../../discord/client.js';
import {
  getGuildConfig,
  updateGuildConfig,
  setGuildModmail,
  setGuildChatter,
  setGuildAutoChatChannel,
  getGuildModLog,
  setGuildModLog,
  getGuildEscalation,
  setGuildEscalation
} from '../../util/storage.js';
import { resolveRoleId, resolveChannelId } from '../../discord/ops.js';
import { registerTool, identifierSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: configure_welcome (Carl-bot Replacement)
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_welcome',
  description: 'Configure or update the server welcome message and the welcome channel. When a new member joins, Bobby will automatically announce them in this channel with dynamic placeholders: {user}, {username}, {server}, {count}.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel: { type: 'string', description: 'Target welcome channel (name, #mention, or channel ID)' },
      message: { type: 'string', description: 'Custom welcome message template. Supports {user}, {username}, {server}, {count}.' },
      enabled: { type: 'boolean', description: 'Whether the welcome announcement is enabled (default: true)' }
    },
    required: ['channel'],
    additionalProperties: false
  },
  schema: z.object({
    channel: identifierSchema,
    message: z.string().min(1).max(2000).optional(),
    enabled: z.boolean().optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const channelId = await resolveChannelId(guild, args.channel);
      if (!channelId) {
        return { ok: false, error: `Could not find channel "${args.channel}".` };
      }
      const ch = await guild.channels.fetch(channelId).catch(() => null);
      if (!ch) {
        return { ok: false, error: `Channel "${args.channel}" does not exist in this server.` };
      }
      if (!ch.isTextBased()) {
        return { ok: false, error: `Channel "${ch.name}" is not a text channel.` };
      }

      const enabled = args.enabled !== false;
      const defaultMsg = 'Welcome {user} to {server}! 🎉 You are member #{count}.';
      const updated = updateGuildConfig(guild.id, (cfg) => {
        cfg.welcome = {
          enabled,
          channelId: ch.id,
          message: args.message || cfg.welcome?.message || defaultMsg
        };
      });

      return {
        ok: true,
        welcome: {
          enabled: updated.welcome.enabled,
          channel: `<#${ch.id}>`,
          channel_name: ch.name,
          message_template: updated.welcome.message
        },
        message: `Welcome messages ${enabled ? 'enabled' : 'disabled'} in #${ch.name}.`
      };
    } catch (err) {
      return { ok: false, error: `Failed to configure welcome settings: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: configure_autorole (Carl-bot Replacement)
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_autorole',
  description: 'Configure or update the default auto-role automatically assigned to every new member when they join the server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      role: { type: 'string', description: 'Target auto-role (name, @mention, or role ID)' },
      enabled: { type: 'boolean', description: 'Whether auto-role on join is enabled (default: true)' }
    },
    required: ['role'],
    additionalProperties: false
  },
  schema: z.object({
    role: identifierSchema,
    enabled: z.boolean().optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const roleId = await resolveRoleId(guild, args.role);
      if (!roleId) {
        return { ok: false, error: `Could not find role "${args.role}".` };
      }
      if (roleId === guild.id) {
        return { ok: false, error: 'Cannot set @everyone as an auto-role.' };
      }

      const role = await guild.roles.fetch(roleId).catch(() => null);
      if (!role) {
        return { ok: false, error: `Role "${args.role}" does not exist in this server.` };
      }

      if (role.permissions?.has(PermissionFlagsBits.Administrator)) {
        return { ok: false, error: `Cannot set "${role.name}" as an auto-role because it grants Administrator permission.` };
      }

      const client = guild.client;
      if (client?.user?.id) {
        const botMember = await guild.members.fetch(client.user.id).catch(() => null);
        if (botMember && botMember.roles?.highest && botMember.roles.highest.position <= role.position) {
          return {
            ok: false,
            error: `Bobby's highest role "${botMember.roles.highest.name}" is positioned below or equal to "${role.name}". Discord prevents assigning roles above the bot. Please reorder Bobby's role higher in Server Settings > Roles.`
          };
        }
      }

      if (context.member && !context.isOwnerOrAdmin) {
        if (context.member.roles?.highest && context.member.roles.highest.position <= role.position) {
          return {
            ok: false,
            error: `Cannot configure auto-role "${role.name}" because it is positioned at or above your highest role.`
          };
        }
      }

      const enabled = args.enabled !== false;
      const updated = updateGuildConfig(guild.id, (cfg) => {
        cfg.autorole = {
          enabled,
          roleId: role.id
        };
      });

      return {
        ok: true,
        autorole: {
          enabled: updated.autorole.enabled,
          role: `@${role.name}`,
          role_id: role.id
        },
        message: `Auto-role ${enabled ? 'enabled' : 'disabled'} for @${role.name}.`
      };
    } catch (err) {
      return { ok: false, error: `Failed to configure auto-role: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: get_server_config (Inspection)
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'get_server_config',
  description: 'Retrieve the current server configuration including welcome message settings, auto-roles, and stored scratchpad memories.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.object({}).optional(),
  handler: async (_args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const cfg = getGuildConfig(guild.id);
      let welcomeChannelName = null;
      if (cfg?.welcome?.channelId) {
        const ch = await guild.channels.fetch(cfg.welcome.channelId).catch(() => null);
        welcomeChannelName = ch ? `#${ch.name}` : cfg.welcome.channelId;
      }
      let autoRoleName = null;
      if (cfg?.autorole?.roleId) {
        const r = await guild.roles.fetch(cfg.autorole.roleId).catch(() => null);
        autoRoleName = r ? `@${r.name}` : cfg.autorole.roleId;
      }

      return {
        ok: true,
        server_id: guild.id,
        server_name: guild.name,
        welcome: {
          enabled: Boolean(cfg?.welcome?.enabled),
          channel: welcomeChannelName,
          channel_id: cfg?.welcome?.channelId || null,
          message: cfg?.welcome?.message || null
        },
        autorole: {
          enabled: Boolean(cfg?.autorole?.enabled),
          role: autoRoleName,
          role_id: cfg?.autorole?.roleId || null
        },
        mod_log_channel_id: getGuildModLog(guild.id).channelId,
        warning_escalation: getGuildEscalation(guild.id),
        memories_count: Object.keys(cfg?.memories || {}).length,
        memory_keys: Object.keys(cfg?.memories || {})
      };
    } catch (err) {
      return { ok: false, error: `Failed to get server config: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: configure_modmail
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_modmail',
  description: 'Configure DM modmail forwarding to a staff channel.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      enabled: { type: 'boolean', description: 'Whether modmail is enabled' },
      channel_id: { type: 'string', description: 'Staff channel ID where incoming DMs are forwarded' }
    },
    required: ['enabled'],
    additionalProperties: false
  },
  schema: z.object({
    enabled: z.boolean(),
    channel_id: identifierSchema.optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      let channelId = null;
      if (args.enabled) {
        if (!args.channel_id) {
          return { ok: false, error: 'A staff channel_id is required when enabling modmail.' };
        }
        channelId = await resolveChannelId(guild, args.channel_id);
      }
      setGuildModmail(guild.id, { enabled: args.enabled, channelId });
      return {
        ok: true,
        enabled: args.enabled,
        channel_id: channelId,
        status: args.enabled ? `Modmail enabled in <#${channelId}>.` : 'Modmail disabled.'
      };
    } catch (err) {
      return { ok: false, error: `Failed to configure modmail: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: configure_mod_log
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_mod_log',
  description: 'Set the channel where every moderation action (by staff or by Bobby) is logged, or turn the log off.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      enabled: { type: 'boolean', description: 'Whether the mod log is on' },
      channel_id: { type: 'string', description: 'Channel name, #mention, or ID (required when enabling)' }
    },
    required: ['enabled'],
    additionalProperties: false
  },
  schema: z.object({ enabled: z.boolean(), channel_id: identifierSchema.optional() }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      if (!args.enabled) {
        setGuildModLog(guild.id, null);
        return { ok: true, enabled: false };
      }
      if (!args.channel_id) return { ok: false, error: 'channel_id is required when enabling the mod log.' };
      const channel = await guild.channels.fetch(await resolveChannelId(guild, args.channel_id)).catch(() => null);
      if (!channel?.isTextBased()) return { ok: false, error: `"${args.channel_id}" is not a text channel.` };
      setGuildModLog(guild.id, channel.id);
      return { ok: true, enabled: true, channel: `#${channel.name}`, channel_id: channel.id };
    } catch (err) {
      return { ok: false, error: `Failed to configure mod log: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: configure_warning_escalation
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_warning_escalation',
  description: 'Replace the automatic punishments applied when a member reaches a number of warnings, e.g. 3 warnings -> 60 minute timeout, 5 warnings -> kick.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      enabled: { type: 'boolean', description: 'Whether warnings escalate automatically' },
      steps: {
        type: 'array',
        description: 'The complete list of steps. Omit to keep the current ones.',
        items: {
          type: 'object',
          properties: {
            warnings: { type: 'integer', description: 'Warning count that triggers this step (1-100)' },
            action: { type: 'string', enum: ['timeout', 'kick', 'ban'] },
            minutes: { type: 'integer', description: 'Timeout length in minutes (timeout only, default 60)' }
          },
          required: ['warnings', 'action']
        }
      }
    },
    required: ['enabled'],
    additionalProperties: false
  },
  schema: z.object({
    enabled: z.boolean(),
    steps: z.array(z.object({
      warnings: z.number().int().min(1).max(100),
      action: z.enum(['timeout', 'kick', 'ban']),
      minutes: z.number().int().min(1).max(40320).optional()
    })).min(1).max(10).optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const steps = args.steps || getGuildEscalation(guild.id).steps;
      return { ok: true, escalation: setGuildEscalation(guild.id, { enabled: args.enabled, steps }) };
    } catch (err) {
      return { ok: false, error: `Failed to configure escalation: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: configure_chatter
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_chatter',
  description: 'Configure random chat chatter where Bobby periodically reads recent chat context and drops a casual, natural message in the channel between specified hours.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      enabled: { type: 'boolean', description: 'Whether random chatter is enabled' },
      channel_id: { type: 'string', description: 'Target channel ID for chatter' },
      count: { type: 'integer', description: 'Number of messages to drop per day (1-20)' },
      start_time: { type: 'string', description: 'Start of active window (e.g. "10:00" or "10am")' },
      end_time: { type: 'string', description: 'End of active window (e.g. "23:00" or "11pm")' }
    },
    required: ['enabled'],
    additionalProperties: false
  },
  schema: z.object({
    enabled: z.boolean(),
    channel_id: identifierSchema.optional(),
    count: z.number().int().min(1).max(20).optional(),
    start_time: z.string().optional(),
    end_time: z.string().optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      if (!args.enabled) {
        setGuildChatter(guild.id, { enabled: false, triggers: [] });
        clearGuildChatterTimers(guild.id);
        return { ok: true, enabled: false, message: 'Random chatter disabled.' };
      }

      const channelId = args.channel_id ? await resolveChannelId(guild, args.channel_id) : context.channel?.id;
      if (!channelId) {
        return { ok: false, error: 'A valid text channel_id is required.' };
      }

      const count = args.count || 2;
      const startParsed = parseTimeString(args.start_time || '10:00');
      const endParsed = parseTimeString(args.end_time || '23:00');

      if (!startParsed || !endParsed || startParsed.totalMinutes >= endParsed.totalMinutes) {
        return { ok: false, error: 'Invalid time range. Start time must be before end time.' };
      }

      const triggers = calculateNextTriggers(startParsed.totalMinutes, endParsed.totalMinutes, count);
      const chatterData = {
        enabled: true,
        channelId,
        count,
        startMinutes: startParsed.totalMinutes,
        endMinutes: endParsed.totalMinutes,
        startStr: formatMinutesToTime(startParsed.totalMinutes),
        endStr: formatMinutesToTime(endParsed.totalMinutes),
        triggers
      };

      setGuildChatter(guild.id, chatterData);
      const client = context.client || guild.client;
      if (client) {
        scheduleGuildChatter(client, guild.id);
      }

      return {
        ok: true,
        enabled: true,
        channel_id: channelId,
        count,
        window: `${chatterData.startStr} - ${chatterData.endStr}`,
        scheduled_triggers_count: triggers.length,
        message: `Configured random chatter in <#${channelId}>: ${count} message(s)/day between ${chatterData.startStr} and ${chatterData.endStr}.`
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }
});

// -------------------------------------------------------------
// Tool: configure_auto_chat_channel
// -------------------------------------------------------------
registerTool({
  group: 'serverConfig',
  name: 'configure_auto_chat_channel',
  description: 'Configure a dedicated text channel where Bobby automatically responds to every message without needing to be mentioned.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      enabled: { type: 'boolean', description: 'Whether auto-chat in a dedicated channel is enabled' },
      channel_id: { type: 'string', description: 'Text channel ID where Bobby responds to all messages' }
    },
    required: ['enabled'],
    additionalProperties: false
  },
  schema: z.object({
    enabled: z.boolean(),
    channel_id: identifierSchema.optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      if (!args.enabled) {
        setGuildAutoChatChannel(guild.id, null);
        return { ok: true, enabled: false, message: 'Dedicated auto-response channel disabled.' };
      }

      const channelId = args.channel_id ? await resolveChannelId(guild, args.channel_id) : context.channel?.id;
      if (!channelId) {
        return { ok: false, error: 'A valid text channel_id is required.' };
      }

      setGuildAutoChatChannel(guild.id, channelId);
      return {
        ok: true,
        enabled: true,
        channel_id: channelId,
        message: `Set dedicated auto-response channel to <#${channelId}>. Bobby will respond to every message there.`
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }
});
