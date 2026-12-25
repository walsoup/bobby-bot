import { z } from 'zod';
import {
  sendMessageOp,
  batchSendMessagesOp,
  getChannelMessagesOp,
  editMessageOp,
  deleteMessageOp,
  purgeMessagesOp,
  pinMessageOp
} from '../../discord/ops.js';
import { registerTool, identifierSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: send_message
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'send_message',
  description: 'Send a message to a text channel, e.g. for server rules, welcome info, or category guides. Optionally pin the message.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the text channel' },
      content: { type: 'string', description: 'Message content (1-2000 chars)' },
      pin: { type: 'boolean', description: 'Whether to pin the message in the channel' }
    },
    required: ['channel_id', 'content'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    content: z.string().min(1).max(2000),
    pin: z.boolean().optional()
  }),
  handler: async (args) => {
    try {
      const res = await sendMessageOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to send message to channel ${args.channel_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_send_messages
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'batch_send_messages',
  description: 'Send multiple messages to one or more text channels in a single command (e.g. posting server rules, welcome text, category guides). Highly token efficient.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      messages: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            channel_id: { type: 'string', description: 'ID or name of text channel' },
            content: { type: 'string', description: 'Message content (1-2000 chars)' },
            pin: { type: 'boolean', description: 'Whether to pin the message' }
          },
          required: ['channel_id', 'content']
        },
        description: 'Array of messages to send'
      }
    },
    required: ['messages'],
    additionalProperties: false
  },
  schema: z.object({
    messages: z.array(z.object({
      channel_id: identifierSchema,
      content: z.string().min(1).max(2000),
      pin: z.boolean().optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchSendMessagesOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch send messages failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: get_channel_messages (Read)
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'get_channel_messages',
  description: 'Read recent message history in a channel to analyze user activity, verify bot posts, or inspect discussions.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel' },
      limit: { type: 'integer', description: 'Number of messages to retrieve (1-100, default 50)' },
      before_id: { type: 'string', description: 'Snowflake message ID to fetch messages before' },
      after_id: { type: 'string', description: 'Snowflake message ID to fetch messages after' },
      around_id: { type: 'string', description: 'Snowflake message ID to fetch messages around' }
    },
    required: ['channel_id'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    limit: z.number().int().min(1).max(100).optional(),
    before_id: identifierSchema.optional(),
    after_id: identifierSchema.optional(),
    around_id: identifierSchema.optional()
  }),
  handler: async (args) => {
    try {
      const res = await getChannelMessagesOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to get channel messages: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_message
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'edit_message',
  description: 'Edit a previously sent message in a channel (e.g. updating server rules, welcome banners, or category guides).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel' },
      message_id: { type: 'string', description: 'ID of the message to edit' },
      content: { type: 'string', description: 'New message content (1-2000 chars)' }
    },
    required: ['channel_id', 'message_id', 'content'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    message_id: identifierSchema,
    content: z.string().min(1).max(2000)
  }),
  handler: async (args) => {
    try {
      const res = await editMessageOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit message: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_message (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'delete_message',
  description: 'Permanently delete a specific message from a channel.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel' },
      message_id: { type: 'string', description: 'ID of the message to delete' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['channel_id', 'message_id'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    message_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await deleteMessageOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete message: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: purge_messages (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'purge_messages',
  description: 'Bulk delete multiple messages (2-100) in a channel, optionally filtering by author or bot-only.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel' },
      count: { type: 'integer', description: 'Number of recent messages to inspect/delete (2-100, default 10)' },
      filter_user_id: { type: 'string', description: 'Only delete messages sent by this user ID or username' },
      bot_only: { type: 'boolean', description: 'If true, only deletes bot messages' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['channel_id', 'count'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    count: z.number().int().min(2).max(100),
    filter_user_id: identifierSchema.optional(),
    bot_only: z.boolean().optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await purgeMessagesOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to purge messages: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: pin_message
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'pin_message',
  description: 'Pin or unpin a message in a text channel.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'ID or name of the channel' },
      message_id: { type: 'string', description: 'ID of the message' },
      pinned: { type: 'boolean', description: 'True to pin, false to unpin (default true)' }
    },
    required: ['channel_id', 'message_id'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    message_id: identifierSchema,
    pinned: z.boolean().optional()
  }),
  handler: async (args) => {
    try {
      const res = await pinMessageOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to pin/unpin message: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: finish
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'finish',
  description: 'Call this tool when all requested actions are complete, providing a concise final summary for Discord.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Concise summary of the actions taken' }
    },
    required: ['summary'],
    additionalProperties: false
  },
  schema: z.object({
    summary: z.string().min(1)
  }),
  handler: async (args) => {
    return { ok: true, result: { finished: true, summary: args.summary } };
  }
});

// -------------------------------------------------------------
// Tool: read_channel_history (Safe Read-Only, bound to current channel or ViewChannel+ReadMessageHistory)
// -------------------------------------------------------------
registerTool({
  group: 'messages',
  name: 'read_channel_history',
  description: 'Read older messages in the current channel (beyond the default 25 attached messages) if you need more context to answer a question or summarize an earlier conversation. Pass before_id to paginate further back.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      limit: { type: 'integer', description: 'Number of messages to read (1-100, default 50)' },
      before_id: { type: 'string', description: 'Optional message ID to read messages older than that message' }
    },
    additionalProperties: false
  },
  schema: z.object({
    limit: z.number().int().min(1).max(100).optional(),
    before_id: identifierSchema.optional()
  }),
  handler: async (args, context = {}) => {
    try {
      if (!context.channelId) {
        return { ok: false, error: 'Current channel context is unavailable.' };
      }
      const res = await getChannelMessagesOp({
        channel_id: context.channelId,
        limit: Math.min(args.limit || 50, 100),
        before_id: args.before_id
      });
      return {
        ok: true,
        result: {
          channel_name: res.channel_name,
          count: res.count,
          messages: (res.messages || []).map((m) => ({
            id: m.id,
            author: m.author.displayName || m.author.username,
            content: m.content.slice(0, 400),
            created_at: m.created_at
          }))
        }
      };
    } catch (err) {
      return { ok: false, error: `Failed to read channel history: ${err.message}` };
    }
  }
});
