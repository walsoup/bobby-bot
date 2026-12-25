import { z } from 'zod';
import { getSnapshot } from '../../discord/snapshot.js';
import { WHITELISTED_PERMISSIONS } from '../../discord/permissions.js';
import {
  createCategoryOp,
  createChannelOp,
  editChannelOp,
  deleteChannelOp,
  moveChannelOp,
  reorderChannelsOp,
  setChannelPermissionsOp,
  editGuildOp,
  batchCreateStructureOp,
  batchCreateCategoriesOp,
  batchCreateChannelsOp,
  batchEditChannelsOp,
  batchDeleteChannelsOp,
  batchMoveChannelsOp,
  batchSetChannelPermissionsOp
} from '../../discord/ops.js';
import { registerTool, identifierSchema, permissionNameSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: get_guild_snapshot (Read)
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'get_guild_snapshot',
  description: 'Retrieve a compact, token-efficient snapshot of the entire guild structure, including roles, categories, channels, and non-default permission overwrites. Call this first before planning or modifying anything.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async (_args, context = {}) => {
    try {
      const snapshot = await getSnapshot(context.guildId || null, context.member || null);
      return { ok: true, result: snapshot };
    } catch (err) {
      return { ok: false, error: `Failed to get guild snapshot: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_category
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'create_category',
  description: 'Create a new channel category. Can optionally be made private with initial role access.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Category name (1-100 chars)' },
      position: { type: 'integer', description: 'Sorting position (0 is highest at top)' },
      private: { type: 'boolean', description: 'If true, denies ViewChannel for @everyone' },
      visible_to_role_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of role ID strings (or role names) allowed to view if private is true'
      }
    },
    required: ['name'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(1).max(100),
    position: z.number().int().min(0).optional(),
    private: z.boolean().optional(),
    visible_to_role_ids: z.array(identifierSchema).optional()
  }),
  handler: async (args) => {
    try {
      const res = await createCategoryOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create category "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_channel
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'create_channel',
  description: 'Create a new text, voice, announcement, forum, or stage channel. Announcement/forum/stage channels require the Community feature.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Channel name (1-100 chars, e.g. "general" or "voice-chat")' },
      type: {
        type: 'string',
        enum: ['text', 'voice', 'announcement', 'forum', 'stage'],
        description: 'Type of channel'
      },
      parent_id: { type: 'string', description: 'ID or name of the category to place this channel in' },
      topic: { type: 'string', description: 'Channel topic/description (max 1024 chars)' },
      slowmode_seconds: { type: 'integer', description: 'Slowmode delay per user in seconds (0-21600)' },
      nsfw: { type: 'boolean', description: 'Whether the channel is age-restricted (NSFW)' },
      position: { type: 'integer', description: 'Sorting position within category/server' }
    },
    required: ['name', 'type'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(1).max(100),
    type: z.enum(['text', 'voice', 'announcement', 'forum', 'stage']),
    parent_id: identifierSchema.optional(),
    topic: z.string().max(1024).optional(),
    slowmode_seconds: z.number().int().min(0).max(21600).optional(),
    nsfw: z.boolean().optional(),
    position: z.number().int().min(0).optional()
  }),
  handler: async (args) => {
    try {
      const res = await createChannelOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create channel "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_channel
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'edit_channel',
  description: 'Edit properties of an existing channel (name, topic, slowmode, nsfw).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel to edit' },
      name: { type: 'string', description: 'New channel name (1-100 chars)' },
      topic: { type: 'string', description: 'New topic (max 1024 chars)' },
      slowmode_seconds: { type: 'integer', description: 'Slowmode in seconds (0-21600)' },
      nsfw: { type: 'boolean', description: 'Age-restricted flag' }
    },
    required: ['channel_id'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    name: z.string().min(1).max(100).optional(),
    topic: z.string().max(1024).optional(),
    slowmode_seconds: z.number().int().min(0).max(21600).optional(),
    nsfw: z.boolean().optional()
  }),
  handler: async (args) => {
    try {
      const res = await editChannelOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit channel ${args.channel_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_channel (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'delete_channel',
  description: 'Permanently delete a channel or category.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID of the channel or category to delete' }
    },
    required: ['channel_id'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema
  }),
  handler: async (args) => {
    try {
      const res = await deleteChannelOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete channel ${args.channel_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: move_channel
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'move_channel',
  description: 'Move a channel into a category (or uncategorized) and set its position.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID of the channel to move' },
      parent_id: {
        type: 'string',
        description: 'ID or name of the destination category (empty or omit to make uncategorized)'
      },
      position: { type: 'integer', description: 'Target position within category or server' }
    },
    required: ['channel_id', 'position'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    parent_id: identifierSchema.nullable().optional(),
    position: z.number().int().min(0)
  }),
  handler: async (args) => {
    try {
      const res = await moveChannelOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to move channel ${args.channel_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: reorder_channels
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'reorder_channels',
  description: 'Reorder multiple channels at once within a category or at the root level.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      parent_id: {
        type: 'string',
        description: 'Category ID (empty or omit for uncategorized root channels)'
      },
      ordered_channel_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of channel IDs in desired order from top to bottom'
      }
    },
    required: ['ordered_channel_ids'],
    additionalProperties: false
  },
  schema: z.object({
    parent_id: identifierSchema.nullable().optional(),
    ordered_channel_ids: z.array(identifierSchema).min(1)
  }),
  handler: async (args) => {
    try {
      const res = await reorderChannelsOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to reorder channels: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: set_channel_permissions
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'set_channel_permissions',
  description: 'Set explicit permission overwrites on a channel or category for a specific role or member. Prefer setting on categories so channels inherit.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel or category' },
      target_id: { type: 'string', description: 'ID or name of the target role or member (for @everyone, use guild ID or "@everyone")' },
      target_type: { type: 'string', enum: ['role', 'member'], description: 'Whether target is a role or member' },
      allow: {
        type: 'array',
        items: { type: 'string', enum: WHITELISTED_PERMISSIONS },
        description: 'Array of whitelisted permissions to explicitly ALLOW'
      },
      deny: {
        type: 'array',
        items: { type: 'string', enum: WHITELISTED_PERMISSIONS },
        description: 'Array of whitelisted permissions to explicitly DENY'
      }
    },
    required: ['channel_id', 'target_id', 'target_type'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    target_id: identifierSchema,
    target_type: z.enum(['role', 'member']),
    allow: z.array(permissionNameSchema).optional(),
    deny: z.array(permissionNameSchema).optional()
  }),
  handler: async (args) => {
    try {
      const res = await setChannelPermissionsOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to set permissions on ${args.channel_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_edit_channels
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_edit_channels',
  description: 'Edit properties (names, topics, slowmode, nsfw) of multiple channels at once in a single command.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            channel_id: { type: 'string', description: 'ID or current name of the channel' },
            name: { type: 'string', description: 'New channel name' },
            topic: { type: 'string', description: 'New channel topic' },
            slowmode_seconds: { type: 'integer' },
            nsfw: { type: 'boolean' }
          },
          required: ['channel_id']
        },
        description: 'Array of channel updates'
      }
    },
    required: ['channels'],
    additionalProperties: false
  },
  schema: z.object({
    channels: z.array(z.object({
      channel_id: identifierSchema,
      name: z.string().min(1).max(100).optional(),
      topic: z.string().max(1024).optional(),
      slowmode_seconds: z.number().int().min(0).max(21600).optional(),
      nsfw: z.boolean().optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchEditChannelsOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch edit channels failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_delete_channels (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_delete_channels',
  description: 'Delete multiple channels or categories at once.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      channel_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of channel or category IDs (or names) to delete'
      }
    },
    required: ['channel_ids'],
    additionalProperties: false
  },
  schema: z.object({
    channel_ids: z.array(identifierSchema).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchDeleteChannelsOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch delete channels failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_move_channels
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_move_channels',
  description: 'Move, reparent, and position multiple channels at once in a single command.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      moves: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            channel_id: { type: 'string', description: 'Channel ID or name to move' },
            parent_id: { type: 'string', description: 'Destination category ID/name (empty or omit for root)' },
            position: { type: 'integer', description: 'Position within parent/server' }
          },
          required: ['channel_id']
        },
        description: 'Array of move operations'
      }
    },
    required: ['moves'],
    additionalProperties: false
  },
  schema: z.object({
    moves: z.array(z.object({
      channel_id: identifierSchema,
      parent_id: identifierSchema.nullable().optional(),
      position: z.number().int().min(0).optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchMoveChannelsOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch move channels failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_create_categories
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_create_categories',
  description: 'Create multiple channel categories at once in a single command. Reduces token use and turn overhead.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      categories: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Category name (1-100 chars)' },
            position: { type: 'integer', description: 'Sorting position (0 is top)' },
            private: { type: 'boolean', description: 'If true, denies ViewChannel for @everyone' },
            visible_to_role_ids: {
              type: 'array',
              items: { type: 'string' },
              description: 'Role IDs or names allowed to view if private'
            }
          },
          required: ['name']
        },
        description: 'Array of categories to create'
      }
    },
    required: ['categories'],
    additionalProperties: false
  },
  schema: z.object({
    categories: z.array(z.object({
      name: z.string().min(1).max(100),
      position: z.number().int().min(0).optional(),
      private: z.boolean().optional(),
      visible_to_role_ids: z.array(identifierSchema).optional(),
      visible_to_roles: z.array(identifierSchema).optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchCreateCategoriesOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch create categories failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_create_channels
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_create_channels',
  description: 'Create multiple channels at once in a single command. Reduces token use and turn overhead.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Channel name (1-100 chars)' },
            type: {
              type: 'string',
              enum: ['text', 'voice', 'announcement', 'forum', 'stage'],
              description: 'Channel type'
            },
            parent_id: { type: 'string', description: 'Category ID or category name' },
            topic: { type: 'string', description: 'Topic/description (max 1024 chars)' },
            slowmode_seconds: { type: 'integer', description: 'Slowmode delay in seconds (0-21600)' },
            nsfw: { type: 'boolean', description: 'Age-restricted flag' },
            position: { type: 'integer', description: 'Sorting position' }
          },
          required: ['name', 'type']
        },
        description: 'Array of channels to create'
      }
    },
    required: ['channels'],
    additionalProperties: false
  },
  schema: z.object({
    channels: z.array(z.object({
      name: z.string().min(1).max(100),
      type: z.enum(['text', 'voice', 'announcement', 'forum', 'stage']),
      parent_id: identifierSchema.optional(),
      topic: z.string().max(1024).optional(),
      slowmode_seconds: z.number().int().min(0).max(21600).optional(),
      nsfw: z.boolean().optional(),
      position: z.number().int().min(0).optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchCreateChannelsOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch create channels failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_set_channel_permissions
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_set_channel_permissions',
  description: 'Set explicit permission overwrites on multiple channels or categories for roles or members in a single command. Highly token efficient.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      overwrites: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            channel_id: { type: 'string', description: 'ID or name of channel or category' },
            target_id: { type: 'string', description: 'Target role/member ID or name ("@everyone" for default)' },
            target_type: { type: 'string', enum: ['role', 'member'] },
            allow: {
              type: 'array',
              items: { type: 'string', enum: WHITELISTED_PERMISSIONS },
              description: 'Permissions to explicitly ALLOW'
            },
            deny: {
              type: 'array',
              items: { type: 'string', enum: WHITELISTED_PERMISSIONS },
              description: 'Permissions to explicitly DENY'
            }
          },
          required: ['channel_id', 'target_id', 'target_type']
        },
        description: 'Array of permission overwrites'
      }
    },
    required: ['overwrites'],
    additionalProperties: false
  },
  schema: z.object({
    overwrites: z.array(z.object({
      channel_id: identifierSchema,
      target_id: identifierSchema,
      target_type: z.enum(['role', 'member']),
      allow: z.array(permissionNameSchema).optional(),
      deny: z.array(permissionNameSchema).optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchSetChannelPermissionsOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch set channel permissions failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_create_structure (All-in-one full server deployment)
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'batch_create_structure',
  description: 'Deploy an entire Discord server layout in a single high-efficiency command. Creates all specified roles, categories, and channels at once with proper permissions and relationships.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      roles: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Role name' },
            color: { type: 'string', description: 'Hex color string (e.g. #3498DB)' },
            hoist: { type: 'boolean' },
            mentionable: { type: 'boolean' },
            permissions: { type: 'array', items: { type: 'string' } }
          },
          required: ['name']
        },
        description: 'List of server roles to create'
      },
      categories: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Category name' },
            position: { type: 'integer' },
            private: { type: 'boolean', description: 'If true, hides from @everyone' },
            visible_to_roles: {
              type: 'array',
              items: { type: 'string' },
              description: 'Role names or IDs allowed to view if private'
            },
            channels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  type: { type: 'string', enum: ['text', 'voice', 'announcement', 'forum', 'stage'] },
                  topic: { type: 'string' },
                  slowmode_seconds: { type: 'integer' },
                  nsfw: { type: 'boolean' },
                  position: { type: 'integer' }
                },
                required: ['name']
              },
              description: 'Channels to create under this category'
            }
          },
          required: ['name']
        },
        description: 'Categories to create with their nested channels'
      },
      uncategorized_channels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            type: { type: 'string', enum: ['text', 'voice', 'announcement', 'forum', 'stage'] },
            topic: { type: 'string' }
          },
          required: ['name']
        },
        description: 'Uncategorized channels at root level'
      }
    },
    additionalProperties: false
  },
  schema: z.object({
    roles: z.array(z.object({
      name: z.string().min(1),
      color: z.string().optional(),
      hoist: z.boolean().optional(),
      mentionable: z.boolean().optional(),
      permissions: z.array(permissionNameSchema).optional()
    })).optional(),
    categories: z.array(z.object({
      name: z.string().min(1),
      position: z.number().int().optional(),
      private: z.boolean().optional(),
      visible_to_roles: z.array(z.string()).optional(),
      visible_to_role_ids: z.array(z.string()).optional(),
      channels: z.array(z.object({
        name: z.string().min(1),
        type: z.string().optional(),
        topic: z.string().optional(),
        slowmode_seconds: z.number().int().optional(),
        nsfw: z.boolean().optional(),
        position: z.number().int().optional()
      })).optional()
    })).optional(),
    uncategorized_channels: z.array(z.object({
      name: z.string().min(1),
      type: z.string().optional(),
      topic: z.string().optional()
    })).optional()
  }),
  handler: async (args, context) => {
    try {
      const res = await batchCreateStructureOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch creation failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_guild
// -------------------------------------------------------------
registerTool({
  group: 'channels',
  name: 'edit_guild',
  description: 'Edit server name, visual assets (icon, banner, splash), description, vanity URL code, system channel, rules channel, AFK channel/timeout, verification level, or moderation settings.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'New guild name (2-100 chars)' },
      icon: { type: 'string', description: 'Server icon image (HTTPS URL or base64 data URI, or empty to remove)' },
      banner: { type: 'string', description: 'Server banner image (HTTPS URL or base64 data URI, or empty to remove)' },
      splash: { type: 'string', description: 'Server invite splash image (HTTPS URL or base64 data URI, or empty to remove)' },
      description: { type: 'string', description: 'Server description for discovery / community (max 120 chars)' },
      vanity_code: { type: 'string', description: 'Custom vanity invite URL code (if server has sufficient boost level)' },
      system_channel_id: { type: 'string', description: 'System message channel ID or name (where welcome/boost messages go)' },
      rules_channel_id: { type: 'string', description: 'Rules channel ID or name' },
      afk_channel_id: { type: 'string', description: 'AFK voice channel ID or name' },
      afk_timeout: { type: 'integer', description: 'AFK timeout in seconds (60, 300, 900, 1800, or 3600)' },
      verification_level: { type: 'integer', description: '0=None, 1=Low, 2=Medium, 3=High, 4=VeryHigh' },
      explicit_content_filter: { type: 'integer', description: '0=Disabled, 1=MembersWithoutRoles, 2=AllMembers' },
      default_message_notifications: { type: 'integer', description: '0=AllMessages, 1=OnlyMentions' }
    },
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(2).max(100).optional(),
    icon: z.string().nullable().optional(),
    banner: z.string().nullable().optional(),
    splash: z.string().nullable().optional(),
    description: z.string().max(120).nullable().optional(),
    vanity_code: z.string().max(32).nullable().optional(),
    system_channel_id: identifierSchema.nullable().optional(),
    rules_channel_id: identifierSchema.nullable().optional(),
    afk_channel_id: identifierSchema.nullable().optional(),
    afk_timeout: z.number().int().optional(),
    verification_level: z.number().int().min(0).max(4).optional(),
    explicit_content_filter: z.number().int().min(0).max(2).optional(),
    default_message_notifications: z.number().int().min(0).max(1).optional()
  }),
  handler: async (args) => {
    try {
      const res = await editGuildOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit guild: ${err.message}` };
    }
  }
});
