import { z } from 'zod';
import {
  PermissionFlagsBits,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder
} from 'discord.js';
import { getGuild } from '../../discord/client.js';
import {
  getGuildReactionRoles,
  setReactionRole,
  setBatchReactionRoles,
  removeReactionRole
} from '../../util/storage.js';
import { resolveRoleId, resolveChannelId } from '../../discord/ops.js';
import { registerTool, identifierSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: add_reaction_role (Self-Assign Roles on Emoji Click)
// -------------------------------------------------------------
registerTool({
  group: 'roleMenus',
  name: 'add_reaction_role',
  description: 'Attach a reaction-role trigger to a specific message. When any member reacts with this emoji, Bobby will automatically grant the role, and remove it when unreacted. Bobby will also automatically add the initial emoji reaction to the message.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'Channel name, #mention, or ID where the message is located' },
      message_id: { type: 'string', description: 'Discord snowflake ID of the message to react to' },
      emoji: { type: 'string', description: 'Emoji to react with (e.g. "🎓", "🧪", or custom emoji name)' },
      role: { type: 'string', description: 'Target role name, @mention, or role ID to assign' }
    },
    required: ['channel_id', 'message_id', 'emoji', 'role'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    message_id: identifierSchema,
    emoji: z.string().min(1).max(100),
    role: identifierSchema
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const channelId = await resolveChannelId(guild, args.channel_id);
      if (!channelId) return { ok: false, error: `Could not find channel "${args.channel_id}".` };

      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) return { ok: false, error: `Channel "${args.channel_id}" is not a valid text channel.` };

      const roleId = await resolveRoleId(guild, args.role);
      if (!roleId) return { ok: false, error: `Could not find role "${args.role}".` };
      if (roleId === guild.id) return { ok: false, error: 'Cannot set @everyone as a reaction role.' };

      const role = await guild.roles.fetch(roleId).catch(() => null);
      if (!role) return { ok: false, error: `Role "${args.role}" does not exist in this server.` };
      if (role.permissions?.has(PermissionFlagsBits.Administrator)) {
        return { ok: false, error: `Cannot set "${role.name}" as a reaction role because it grants Administrator permission.` };
      }

      const client = guild.client;
      if (client?.user?.id) {
        const botMember = await guild.members.fetch(client.user.id).catch(() => null);
        if (botMember && botMember.roles?.highest && botMember.roles.highest.position <= role.position) {
          return {
            ok: false,
            error: `Bobby's highest role is positioned below or equal to "${role.name}". Discord prevents assigning roles above the bot.`
          };
        }
      }

      const message = await channel.messages.fetch(args.message_id).catch(() => null);
      if (!message) return { ok: false, error: `Could not find message "${args.message_id}" in channel #${channel.name}.` };

      // Add reaction to message
      await message.react(args.emoji).catch((e) => {
        console.warn(`[ReactionRole] Failed to react with ${args.emoji}:`, e.message);
      });

      setReactionRole(guild.id, message.id, args.emoji, role.id, channel.id);

      return {
        ok: true,
        message_id: message.id,
        channel: `#${channel.name}`,
        emoji: args.emoji,
        role: `@${role.name}`,
        role_id: role.id,
        status: `Attached reaction role ${args.emoji} -> @${role.name} on message ${message.id}.`
      };
    } catch (err) {
      return { ok: false, error: `Failed to add reaction role: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_add_reaction_roles (Multi-Role Emoji Reaction Setup)
// -------------------------------------------------------------
registerTool({
  group: 'roleMenus',
  name: 'batch_add_reaction_roles',
  description: 'Attach multiple reaction-role triggers to a specific message at once (e.g. for level or department selection). Bobby will react with all emojis in order and register the triggers.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'Channel name, #mention, or ID where the message is located' },
      message_id: { type: 'string', description: 'Discord snowflake ID of the message to react to' },
      mappings: {
        type: 'array',
        description: 'Array of emoji-to-role mappings',
        items: {
          type: 'object',
          properties: {
            emoji: { type: 'string', description: 'Emoji (e.g. "🎓", "1️⃣", "🧪")' },
            role: { type: 'string', description: 'Target role name, @mention, or role ID' }
          },
          required: ['emoji', 'role']
        }
      }
    },
    required: ['channel_id', 'message_id', 'mappings'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    message_id: identifierSchema,
    mappings: z.array(z.object({
      emoji: z.string().min(1).max(100),
      role: identifierSchema
    })).min(1).max(25)
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const channelId = await resolveChannelId(guild, args.channel_id);
      if (!channelId) return { ok: false, error: `Could not find channel "${args.channel_id}".` };

      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) return { ok: false, error: `Channel "${args.channel_id}" is not a valid text channel.` };

      const message = await channel.messages.fetch(args.message_id).catch(() => null);
      if (!message) return { ok: false, error: `Could not find message "${args.message_id}" in channel #${channel.name}.` };

      const client = guild.client;
      const botMember = client?.user?.id ? await guild.members.fetch(client.user.id).catch(() => null) : null;
      const validMappings = [];

      for (const item of args.mappings) {
        const roleId = await resolveRoleId(guild, item.role);
        if (!roleId || roleId === guild.id) continue;
        const role = await guild.roles.fetch(roleId).catch(() => null);
        if (!role || role.permissions?.has(PermissionFlagsBits.Administrator)) continue;
        if (botMember && botMember.roles?.highest && botMember.roles.highest.position <= role.position) continue;

        // React on the message
        await message.react(item.emoji).catch((e) => {
          console.warn(`[ReactionRole] Failed to react with ${item.emoji}:`, e.message);
        });

        validMappings.push({ emoji: item.emoji, roleId: role.id });
      }

      const res = setBatchReactionRoles(guild.id, message.id, validMappings, channel.id);

      return {
        ok: true,
        message_id: message.id,
        channel: `#${channel.name}`,
        configured_count: res.count,
        mappings: res.applied
      };
    } catch (err) {
      return { ok: false, error: `Failed to batch add reaction roles: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: remove_reaction_role
// -------------------------------------------------------------
registerTool({
  group: 'roleMenus',
  name: 'remove_reaction_role',
  description: 'Remove reaction-role trigger(s) from a message.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      message_id: { type: 'string', description: 'Discord snowflake ID of the message' },
      emoji: { type: 'string', description: 'Specific emoji to remove from triggers. If omitted, removes all reaction triggers for this message.' }
    },
    required: ['message_id'],
    additionalProperties: false
  },
  schema: z.object({
    message_id: identifierSchema,
    emoji: z.string().min(1).max(100).optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      const res = removeReactionRole(guildId, args.message_id, args.emoji);
      return {
        ok: true,
        message_id: args.message_id,
        deleted: res.deleted,
        message: res.deleted ? `Removed reaction role trigger(s) for message ${args.message_id}.` : `No triggers found for message ${args.message_id}.`
      };
    } catch (err) {
      return { ok: false, error: `Failed to remove reaction role: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_reaction_roles
// -------------------------------------------------------------
registerTool({
  group: 'roleMenus',
  name: 'list_reaction_roles',
  description: 'List all active reaction-role messages and their emoji-to-role mappings in this server.',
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
      const entries = getGuildReactionRoles(guild.id);
      const summary = {};

      for (const [msgId, data] of Object.entries(entries)) {
        summary[msgId] = {
          channel_id: data.channelId,
          mappings_count: Object.keys(data.mappings || {}).length,
          mappings: data.mappings
        };
      }

      return {
        ok: true,
        total_messages: Object.keys(summary).length,
        reaction_roles: summary
      };
    } catch (err) {
      return { ok: false, error: `Failed to list reaction roles: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_role_menu (Interactive Dropdown Menu)
// -------------------------------------------------------------
registerTool({
  group: 'roleMenus',
  name: 'create_role_menu',
  description: 'Create and send a modern interactive Discord Select Menu (dropdown) for self-assignable roles in a channel. Members click the dropdown to select their roles with instant ephemeral feedback.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'Target channel name, #mention, or ID' },
      title: { type: 'string', description: 'Title or heading for the role menu (e.g. "🎓 Choisis ton Niveau / Level")' },
      description: { type: 'string', description: 'Optional description or instructions' },
      placeholder: { type: 'string', description: 'Dropdown placeholder text (e.g. "Clique ici pour choisir ton niveau...")' },
      max_values: { type: 'integer', description: 'Maximum roles selectable (1-25, default 1)' },
      options: {
        type: 'array',
        description: 'List of role options in the dropdown menu (max 25)',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'Display name for this option (e.g. "L1 (Première année)")' },
            role: { type: 'string', description: 'Role name, @mention, or ID' },
            description: { type: 'string', description: 'Optional short description under the label' },
            emoji: { type: 'string', description: 'Optional emoji for this option' }
          },
          required: ['label', 'role']
        }
      }
    },
    required: ['channel_id', 'title', 'options'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    title: z.string().min(1).max(200),
    description: z.string().max(1000).optional(),
    placeholder: z.string().max(100).optional(),
    max_values: z.number().int().min(1).max(25).optional(),
    options: z.array(z.object({
      label: z.string().min(1).max(100),
      role: identifierSchema,
      description: z.string().max(100).optional(),
      emoji: z.string().max(100).optional()
    })).min(1).max(25)
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const channelId = await resolveChannelId(guild, args.channel_id);
      if (!channelId) return { ok: false, error: `Could not find channel "${args.channel_id}".` };

      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) return { ok: false, error: `Channel "${args.channel_id}" is not a text channel.` };

      const client = guild.client;
      const botMember = client?.user?.id ? await guild.members.fetch(client.user.id).catch(() => null) : null;

      const menuOptions = [];
      for (const opt of args.options) {
        const roleId = await resolveRoleId(guild, opt.role);
        if (!roleId || roleId === guild.id) continue;
        const role = await guild.roles.fetch(roleId).catch(() => null);
        if (!role || role.permissions?.has(PermissionFlagsBits.Administrator)) continue;
        if (botMember && botMember.roles?.highest && botMember.roles.highest.position <= role.position) continue;

        const optBuilder = new StringSelectMenuOptionBuilder()
          .setLabel(opt.label.slice(0, 100))
          .setValue(role.id);

        if (opt.description) optBuilder.setDescription(opt.description.slice(0, 100));
        if (opt.emoji) optBuilder.setEmoji(opt.emoji);

        menuOptions.push(optBuilder);
      }

      if (menuOptions.length === 0) {
        return { ok: false, error: 'None of the provided roles could be verified or managed by Bobby.' };
      }

      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId(`bobby_role_select_${Date.now()}`)
        .setPlaceholder(args.placeholder || 'Pick your roles...')
        .setMinValues(0)
        .setMaxValues(Math.min(args.max_values || 1, menuOptions.length))
        .addOptions(menuOptions);

      const row = new ActionRowBuilder().addComponents(selectMenu);
      let content = `### ${args.title}`;
      if (args.description) content += `\n${args.description}`;

      const sentMsg = await channel.send({
        content,
        components: [row]
      });

      return {
        ok: true,
        message_id: sentMsg.id,
        channel: `#${channel.name}`,
        options_count: menuOptions.length,
        status: `Created role menu in #${channel.name}.`
      };
    } catch (err) {
      return { ok: false, error: `Failed to create role menu: ${err.message}` };
    }
  }
});
