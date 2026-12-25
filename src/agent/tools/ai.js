import { z } from 'zod';
import { getGuild } from '../../discord/client.js';
import { setGuildAIConfig, resetGuildAIConfig, setGuildPersona } from '../../util/storage.js';
import { summarizeMessages, translateText } from '../aiServices.js';
import { resolveChannelId } from '../../discord/ops.js';
import { registerTool, identifierSchema } from './registry.js';
import { isBotOwner } from './access.js';
import { safeEvaluateMath } from '../../util/math.js';

// -------------------------------------------------------------
// Tool: evaluate_math (Sandboxed Math Sandbox - Available to all members)
// -------------------------------------------------------------
registerTool({
  group: 'ai',
  name: 'evaluate_math',
  description: 'Safely calculate a mathematical expression with a pure arithmetic parser. Supports + - * / % ** ^, parentheses, PI/E, and allowlisted Math.* functions such as Math.sqrt, Math.sin, Math.log and Math.max.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      expression: { type: 'string', description: 'Mathematical expression to calculate, e.g. "Math.sqrt(144) + 10 * 5", "2 ** 10", "Math.sin(Math.PI / 4)"' }
    },
    required: ['expression'],
    additionalProperties: false
  },
  schema: z.object({
    expression: z.string().min(1).max(300)
  }),
  handler: async (args) => {
    return safeEvaluateMath(args.expression);
  }
});

// -------------------------------------------------------------
// Tool: set_ai_model (On-the-fly Model Switcher)
// -------------------------------------------------------------
registerTool({
  group: 'ai',
  name: 'set_ai_model',
  description: 'Change the AI model used by Bobby for this server (e.g. "deepseek-v4.1-flash-1017", "gpt-4o-mini", "claude-3-5-haiku", "llama-3.3-70b-instruct"). Pass "reset" to revert to default.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      model: { type: 'string', description: 'Name of the model to switch to, or "reset" to restore default' }
    },
    required: ['model'],
    additionalProperties: false
  },
  schema: z.object({
    model: z.string().min(1).max(100)
  }),
  handler: async (args, context = {}) => {
    try {
      if (!isBotOwner(context.member?.user || context.member, context.client)) {
        return { ok: false, error: "Only the Bot Owner can change the AI model." };
      }
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      if (args.model.toLowerCase() === 'reset') {
        resetGuildAIConfig(guildId);
        return { ok: true, status: 'Reset AI model to default (.env).' };
      }
      setGuildAIConfig(guildId, { model: args.model.trim() });
      return { ok: true, model: args.model.trim(), status: `Switched AI model to "${args.model.trim()}".` };
    } catch (err) {
      return { ok: false, error: `Failed to set AI model: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: set_persona_mode (Persona Customization)
// -------------------------------------------------------------
registerTool({
  group: 'ai',
  name: 'set_persona_mode',
  description: 'Change Bobby’s personality/persona mode for this server. Options: "vro" (default casual Mei Mei cat), "serious" (professional server executive), "pirate" (witty pirate captain).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      mode: { type: 'string', enum: ['vro', 'serious', 'pirate'], description: 'Persona mode to activate' }
    },
    required: ['mode'],
    additionalProperties: false
  },
  schema: z.object({
    mode: z.enum(['vro', 'serious', 'pirate'])
  }),
  handler: async (args, context = {}) => {
    try {
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      setGuildPersona(guildId, args.mode);
      return { ok: true, mode: args.mode, status: `Bobby persona set to ${args.mode.toUpperCase()} mode.` };
    } catch (err) {
      return { ok: false, error: `Failed to set persona mode: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: summarize_channel
// -------------------------------------------------------------
registerTool({
  group: 'ai',
  name: 'summarize_channel',
  description: 'Summarize recent messages from a channel or thread using AI.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      channel_id: { type: 'string', description: 'Target channel or thread ID (defaults to current channel)' },
      message_count: { type: 'integer', description: 'Number of messages to summarize (10 to 100, default 30)' }
    },
    additionalProperties: false
  },
  schema: z.object({
    channel_id: identifierSchema.optional(),
    message_count: z.number().int().min(10).max(100).optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      const targetChannelId = args.channel_id
        ? await resolveChannelId(guild, args.channel_id)
        : (context.channel?.id || (await getGuild()).channels.cache.first()?.id);

      const ch = await guild.channels.fetch(targetChannelId);
      if (!ch || !ch.isTextBased()) {
        return { ok: false, error: 'Target channel was not found or is not a text channel.' };
      }

      const limit = args.message_count || 30;
      const fetched = await ch.messages.fetch({ limit });
      const ordered = Array.from(fetched.values()).reverse().map((m) => ({
        author: m.author.username,
        content: m.content,
        timestamp: m.createdTimestamp
      }));

      const summary = await summarizeMessages({ messages: ordered, guildId: guild.id });
      return { ok: true, channel: ch.name, count: ordered.length, summary };
    } catch (err) {
      return { ok: false, error: `Failed to summarize channel: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: translate_message
// -------------------------------------------------------------
registerTool({
  group: 'ai',
  name: 'translate_message',
  description: 'Translate a message or text into a target language using AI.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'Text to translate' },
      message_id: { type: 'string', description: 'Optional message ID to fetch and translate' },
      channel_id: { type: 'string', description: 'Channel ID if message_id is provided' },
      target_language: { type: 'string', description: 'Target language (e.g. "French", "English", "Spanish", "Arabic")' }
    },
    required: ['target_language'],
    additionalProperties: false
  },
  schema: z.object({
    text: z.string().optional(),
    message_id: identifierSchema.optional(),
    channel_id: identifierSchema.optional(),
    target_language: z.string().min(2).max(50)
  }),
  handler: async (args, context = {}) => {
    try {
      const guild = context.guild || (await getGuild(context.guildId));
      let textToTranslate = args.text;

      if (!textToTranslate && args.message_id) {
        const targetChannelId = args.channel_id
          ? await resolveChannelId(guild, args.channel_id)
          : context.channel?.id;
        const ch = await guild.channels.fetch(targetChannelId);
        const msg = await ch?.messages.fetch(args.message_id);
        if (msg) textToTranslate = msg.content;
      }

      if (!textToTranslate || !textToTranslate.trim()) {
        return { ok: false, error: 'No text or message found to translate.' };
      }

      const translation = await translateText({
        text: textToTranslate,
        targetLang: args.target_language,
        guildId: guild.id
      });

      return {
        ok: true,
        original_text: textToTranslate,
        target_language: args.target_language,
        translation
      };
    } catch (err) {
      return { ok: false, error: `Failed to translate: ${err.message}` };
    }
  }
});
