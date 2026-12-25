import { z } from 'zod';
import { PermissionFlagsBits } from 'discord.js';
import { getGuild } from '../../discord/client.js';
import { getGuildMemoryEntries, setGuildMemory, deleteGuildMemory } from '../../util/storage.js';
import { registerTool } from './registry.js';
import { isStaffMember } from './access.js';

export function resolveDefaultMemoryScope(context = {}) {
  const channel = context.channel;
  const guild = context.guild;
  if (!channel?.permissionsFor || !guild?.id || !guild?.roles) return 'public';
  try {
    const everyone = guild.roles.everyone || guild.roles.cache?.get?.(guild.id) || { id: guild.id };
    const perms = channel.permissionsFor(everyone);
    if (perms && typeof perms.has === 'function' && !perms.has(PermissionFlagsBits.ViewChannel)) {
      return 'staff';
    }
  } catch (_) {}
  return 'public';
}

function callerIsStaffForMemories(context = {}) {
  if (context.isStaff === true || context.isStaffMember === true || context.staff === true) return true;
  if (context.member) return isStaffMember(context.member, context.guild || null);
  return false;
}

function visibleMemoriesForContext(guildId, context = {}) {
  const entries = getGuildMemoryEntries(guildId);
  const staff = callerIsStaffForMemories(context);
  const visible = {};
  for (const [key, entry] of Object.entries(entries)) {
    if (entry.scope === 'staff' && !staff) continue;
    visible[key] = entry.value;
  }
  return visible;
}

// -------------------------------------------------------------
// Tool: save_memory (Persistent Scratchpad)
// -------------------------------------------------------------
registerTool({
  group: 'memory',
  name: 'save_memory',
  description: 'Save a key-value fact, note, or piece of server information to Bobby’s persistent scratchpad memory for this server. Use scope "staff" for staff-only facts saved from private channels; defaults to "staff" in private channels and "public" elsewhere.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Unique identifier or topic name for this memory (e.g. "rules_summary", "faq", "stream_schedule")' },
      value: { type: 'string', description: 'Content or information to remember' },
      scope: { type: 'string', enum: ['public', 'staff'], description: 'Visibility scope. "staff" memories are hidden from non-staff callers.' }
    },
    required: ['key', 'value'],
    additionalProperties: false
  },
  schema: z.object({
    key: z.string().min(1).max(100),
    value: z.string().min(1).max(2000),
    scope: z.enum(['public', 'staff']).optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      const scope = args.scope || resolveDefaultMemoryScope(context);
      const channelId = context.channelId || context.channel?.id || undefined;
      const memory = setGuildMemory(guildId, args.key, args.value, { scope, channelId });
      return {
        ok: true,
        key: memory.key,
        value: memory.value,
        scope: memory.scope,
        message: `Saved memory for "${memory.key}".`
      };
    } catch (err) {
      return { ok: false, error: `Failed to save memory: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: recall_memory (Persistent Scratchpad - Available to all members)
// -------------------------------------------------------------
registerTool({
  group: 'memory',
  name: 'recall_memory',
  description: 'Search or retrieve saved facts, notes, or server information from Bobby’s scratchpad memory.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Key or topic to look up. If omitted, returns all memories.' }
    },
    additionalProperties: false
  },
  schema: z.object({
    key: z.string().min(1).max(100).optional()
  }),
  handler: async (args, context = {}) => {
    try {
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      const memories = visibleMemoriesForContext(guildId, context);
      if (!memories || Object.keys(memories).length === 0) {
        return { ok: true, count: 0, memories: {}, message: 'No memories saved yet for this server.' };
      }

      if (!args.key || args.key.trim() === '') {
        return { ok: true, count: Object.keys(memories).length, memories };
      }

      const q = args.key.trim().toLowerCase();
      if (memories[q] !== undefined) {
        return { ok: true, match: 'exact', key: q, value: memories[q] };
      }

      const matched = {};
      for (const [k, v] of Object.entries(memories)) {
        if (k.includes(q) || v.toLowerCase().includes(q)) {
          matched[k] = v;
        }
      }

      if (Object.keys(matched).length > 0) {
        return { ok: true, match: 'partial', count: Object.keys(matched).length, results: matched };
      }

      return {
        ok: true,
        match: 'none',
        count: 0,
        message: `No memory found matching "${args.key}". Available keys: ${Object.keys(memories).join(', ')}`
      };
    } catch (err) {
      return { ok: false, error: `Failed to recall memory: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: forget_memory (Persistent Scratchpad)
// -------------------------------------------------------------
registerTool({
  group: 'memory',
  name: 'forget_memory',
  description: 'Delete a fact, note, or key from Bobby’s scratchpad memory for this server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Key or topic to delete from memory' }
    },
    required: ['key'],
    additionalProperties: false
  },
  schema: z.object({
    key: z.string().min(1).max(100)
  }),
  handler: async (args, context = {}) => {
    try {
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      const res = deleteGuildMemory(guildId, args.key);
      return {
        ok: true,
        key: res.key,
        deleted: res.deleted,
        message: res.deleted ? `Forgotten memory "${res.key}".` : `Key "${res.key}" was not found in memory.`
      };
    } catch (err) {
      return { ok: false, error: `Failed to forget memory: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_memories (Persistent Scratchpad - Available to all members)
// -------------------------------------------------------------
registerTool({
  group: 'memory',
  name: 'list_memories',
  description: 'List all saved memory keys and facts currently stored in Bobby’s scratchpad for this server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.object({}).optional(),
  handler: async (_args, context = {}) => {
    try {
      const guildId = context.guildId || context.guild?.id || (await getGuild()).id;
      const memories = visibleMemoriesForContext(guildId, context);
      const keys = Object.keys(memories);
      return {
        ok: true,
        count: keys.length,
        keys,
        memories
      };
    } catch (err) {
      return { ok: false, error: `Failed to list memories: ${err.message}` };
    }
  }
});
