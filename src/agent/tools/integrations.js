import { z } from 'zod';
import {
  listAutomodRulesOp,
  createAutomodRuleOp,
  editAutomodRuleOp,
  deleteAutomodRuleOp,
  listWebhooksOp,
  createWebhookOp,
  editWebhookOp,
  deleteWebhookOp,
  sendWebhookMessageOp,
  listIntegrationsOp
} from '../../discord/ops.js';
import { registerTool, identifierSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: list_automod_rules (Read)
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'list_automod_rules',
  description: 'List all auto-moderation rules configured in the server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async () => {
    try {
      const res = await listAutomodRulesOp();
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list auto-mod rules: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_automod_rule
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'create_automod_rule',
  description: 'Create an Auto-Moderation rule (e.g. blocking forbidden words, regex patterns, anti-spam, or mention spam).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Rule name (1-100 chars)' },
      trigger_type: {
        type: 'string',
        enum: ['keyword', 'harmful_link', 'spam', 'mention_spam', 'keyword_preset'],
        description: 'Trigger type'
      },
      keyword_filter: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of keyword string filters (wildcards allowed, e.g. "*badword*")'
      },
      regex_patterns: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of regex pattern strings (max 10)'
      },
      mention_total_limit: {
        type: 'integer',
        description: 'Total mention limit for mention_spam trigger (1-50)'
      },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['block_message', 'send_alert_message', 'timeout'] },
            channel_id: { type: 'string', description: 'Alert channel ID for send_alert_message action' },
            duration_seconds: { type: 'integer', description: 'Timeout duration in seconds for timeout action' }
          },
          required: ['type']
        },
        description: 'Array of actions to take when rule triggers'
      },
      enabled: { type: 'boolean', description: 'Whether rule is initially active (default true)' },
      exempt_roles: {
        type: 'array',
        items: { type: 'string' },
        description: 'Role IDs or names exempt from this rule'
      },
      exempt_channels: {
        type: 'array',
        items: { type: 'string' },
        description: 'Channel IDs or names exempt from this rule'
      },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['name', 'trigger_type'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(1).max(100),
    trigger_type: z.enum(['keyword', 'harmful_link', 'spam', 'mention_spam', 'keyword_preset']),
    keyword_filter: z.array(z.string()).optional(),
    regex_patterns: z.array(z.string()).optional(),
    presets: z.array(z.number().int()).optional(),
    mention_total_limit: z.number().int().min(1).max(50).optional(),
    actions: z.array(z.object({
      type: z.enum(['block_message', 'send_alert_message', 'timeout']),
      channel_id: identifierSchema.optional(),
      duration_seconds: z.number().int().optional()
    })).optional(),
    enabled: z.boolean().optional(),
    exempt_roles: z.array(identifierSchema).optional(),
    exempt_channels: z.array(identifierSchema).optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await createAutomodRuleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create auto-mod rule "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_automod_rule
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'edit_automod_rule',
  description: 'Edit an existing Auto-Moderation rule\'s name, status, filters, actions, or exemptions.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      rule_id: { type: 'string', description: 'ID or name of the auto-mod rule' },
      name: { type: 'string', description: 'New rule name' },
      enabled: { type: 'boolean', description: 'Enable or disable the rule' },
      keyword_filter: { type: 'array', items: { type: 'string' } },
      regex_patterns: { type: 'array', items: { type: 'string' } },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['block_message', 'send_alert_message', 'timeout'] },
            channel_id: { type: 'string' },
            duration_seconds: { type: 'integer' }
          },
          required: ['type']
        }
      },
      exempt_roles: { type: 'array', items: { type: 'string' } },
      exempt_channels: { type: 'array', items: { type: 'string' } },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['rule_id'],
    additionalProperties: false
  },
  schema: z.object({
    rule_id: identifierSchema,
    name: z.string().min(1).max(100).optional(),
    enabled: z.boolean().optional(),
    keyword_filter: z.array(z.string()).optional(),
    regex_patterns: z.array(z.string()).optional(),
    actions: z.array(z.object({
      type: z.enum(['block_message', 'send_alert_message', 'timeout']),
      channel_id: identifierSchema.optional(),
      duration_seconds: z.number().int().optional()
    })).optional(),
    exempt_roles: z.array(identifierSchema).optional(),
    exempt_channels: z.array(identifierSchema).optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await editAutomodRuleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit auto-mod rule ${args.rule_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_automod_rule (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'delete_automod_rule',
  description: 'Permanently delete an Auto-Moderation rule.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      rule_id: { type: 'string', description: 'ID or name of the auto-mod rule to delete' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['rule_id'],
    additionalProperties: false
  },
  schema: z.object({
    rule_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await deleteAutomodRuleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete auto-mod rule ${args.rule_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_webhooks (Read)
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'list_webhooks',
  description: 'List webhooks in the server or for a specific channel.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'Optional channel ID/name to filter webhooks' }
    },
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema.optional()
  }),
  handler: async (args) => {
    try {
      const res = await listWebhooksOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list webhooks: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_webhook
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'create_webhook',
  description: 'Create a new webhook for a text/announcement channel to enable external bot or API integrations.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'Channel ID or name to create the webhook in' },
      name: { type: 'string', description: 'Webhook name (1-80 chars)' },
      avatar: { type: 'string', description: 'Avatar HTTPS URL or data URI' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['channel_id', 'name'],
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema,
    name: z.string().min(1).max(80),
    avatar: z.string().optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await createWebhookOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create webhook "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_webhook
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'edit_webhook',
  description: 'Edit a webhook\'s name, avatar, or move it to a different channel.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      webhook_id: { type: 'string', description: 'Webhook ID or name' },
      name: { type: 'string', description: 'New webhook name (1-80 chars)' },
      avatar: { type: 'string', description: 'New avatar HTTPS URL or empty to remove' },
      channel_id: { type: 'string', description: 'New destination channel ID/name' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['webhook_id'],
    additionalProperties: false
  },
  schema: z.object({
    webhook_id: identifierSchema,
    name: z.string().min(1).max(80).optional(),
    avatar: z.string().nullable().optional(),
    channel_id: identifierSchema.optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await editWebhookOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit webhook ${args.webhook_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_webhook (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'delete_webhook',
  description: 'Permanently delete a webhook.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      webhook_id: { type: 'string', description: 'Webhook ID or name to delete' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['webhook_id'],
    additionalProperties: false
  },
  schema: z.object({
    webhook_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await deleteWebhookOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete webhook ${args.webhook_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: send_webhook_message
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'send_webhook_message',
  description: 'Send a message through a webhook with custom display name and avatar.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      webhook_id: { type: 'string', description: 'Webhook ID or name' },
      content: { type: 'string', description: 'Message content (1-2000 chars)' },
      username: { type: 'string', description: 'Override webhook username' },
      avatar_url: { type: 'string', description: 'Override webhook avatar URL' }
    },
    required: ['webhook_id', 'content'],
    additionalProperties: false
  },
  schema: z.object({
    webhook_id: identifierSchema,
    content: z.string().min(1).max(2000),
    username: z.string().optional(),
    avatar_url: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await sendWebhookMessageOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to send webhook message: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_integrations (Read)
// -------------------------------------------------------------
registerTool({
  group: 'integrations',
  name: 'list_integrations',
  description: 'List active integrations, bots, and connected apps in the server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async () => {
    try {
      const res = await listIntegrationsOp();
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list integrations: ${err.message}` };
    }
  }
});
