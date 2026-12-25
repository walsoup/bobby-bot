import { z } from 'zod';
import {
  listMembersOp,
  setMemberNicknameOp,
  timeoutMemberOp,
  kickMemberOp,
  banMemberOp,
  unbanMemberOp,
  listBansOp,
  resolveMemberId
} from '../../discord/ops.js';
import { getGuild } from '../../discord/client.js';
import { warnMember } from '../../discord/warnings.js';
import { registerTool, identifierSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: list_members (Read)
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'list_members',
  description: 'Search or list server members with their roles, nicknames, joined dates, and moderation status. Use this to find member IDs before managing roles or moderating.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query to filter members by username or nickname' },
      limit: { type: 'integer', description: 'Max number of members to return (1-100, default 50)' },
      after: { type: 'string', description: 'Snowflake ID to paginate after' }
    },
    additionalProperties: false
  },
  schema: z.object({
    query: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    after: identifierSchema.optional()
  }),
  handler: async (args) => {
    try {
      const res = await listMembersOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list members: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: set_member_nickname
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'set_member_nickname',
  description: 'Change or reset a member\'s nickname in the server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      member_id: { type: 'string', description: 'ID, username, or nickname of the member' },
      nickname: { type: 'string', description: 'New nickname (empty string or omit to reset to default username)' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['member_id'],
    additionalProperties: false
  },
  schema: z.object({
    member_id: identifierSchema,
    nickname: z.string().nullable().optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await setMemberNicknameOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to set nickname: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: warn_member
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'warn_member',
  description: 'Give a member a formal, stored warning. Reaching the configured number of warnings triggers the automatic escalation (e.g. a timeout).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      member_id: { type: 'string', description: 'ID, username, or nickname of the member' },
      reason: { type: 'string', description: 'Why the member is being warned' }
    },
    required: ['member_id', 'reason'],
    additionalProperties: false
  },
  schema: z.object({
    member_id: identifierSchema,
    reason: z.string().min(1).max(500)
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const target = await guild.members.fetch(await resolveMemberId(guild, args.member_id)).catch(() => null);
      if (!target) return { ok: false, error: `Member "${args.member_id}" is not in this server.` };
      if (target.user?.bot) return { ok: false, error: 'Bots cannot be warned.' };
      const result = await warnMember({ guild, target, moderator: context.member, reason: args.reason, via: 'Bobby AI' });
      return { ok: true, member: target.displayName, total_warnings: result.count, escalation: result.note || null };
    } catch (err) {
      return { ok: false, error: `Failed to warn member: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: timeout_member (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'timeout_member',
  description: 'Temporarily timeout/mute a member or remove an existing timeout.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      member_id: { type: 'string', description: 'ID, username, or nickname of the member' },
      duration_minutes: { type: 'integer', description: 'Duration in minutes (1 to 40320 = 28 days, or 0 to remove timeout)' },
      reason: { type: 'string', description: 'Audit log reason for timeout' }
    },
    required: ['member_id'],
    additionalProperties: false
  },
  schema: z.object({
    member_id: identifierSchema,
    duration_minutes: z.number().int().min(0).max(40320).nullable().optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await timeoutMemberOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to timeout member: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: kick_member (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'kick_member',
  description: 'Kick a member from the server.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      member_id: { type: 'string', description: 'ID, username, or nickname of the member to kick' },
      reason: { type: 'string', description: 'Reason for kicking the member' }
    },
    required: ['member_id'],
    additionalProperties: false
  },
  schema: z.object({
    member_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await kickMemberOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to kick member: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: ban_member (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'ban_member',
  description: 'Permanently ban a user from the server and optionally delete their recent messages.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      user_id: { type: 'string', description: 'ID, username, or nickname of the user to ban' },
      delete_message_seconds: { type: 'integer', description: 'Number of seconds of message history to delete (0 to 604800 = 7 days, e.g. 86400 for 1 day)' },
      reason: { type: 'string', description: 'Reason for the ban' }
    },
    required: ['user_id'],
    additionalProperties: false
  },
  schema: z.object({
    user_id: identifierSchema,
    delete_message_seconds: z.number().int().min(0).max(604800).optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await banMemberOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to ban user: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: unban_member
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'unban_member',
  description: 'Unban a previously banned user by their user ID.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      user_id: { type: 'string', description: 'ID of the banned user' },
      reason: { type: 'string', description: 'Reason for unbanning' }
    },
    required: ['user_id'],
    additionalProperties: false
  },
  schema: z.object({
    user_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await unbanMemberOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to unban user: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_bans (Read)
// -------------------------------------------------------------
registerTool({
  group: 'members',
  name: 'list_bans',
  description: 'List all banned users in the server with their recorded ban reasons.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      limit: { type: 'integer', description: 'Maximum number of bans to fetch (1-100, default 50)' }
    },
    additionalProperties: false
  },
  schema: z.object({
    limit: z.number().int().min(1).max(100).optional()
  }),
  handler: async (args) => {
    try {
      const res = await listBansOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list bans: ${err.message}` };
    }
  }
});
