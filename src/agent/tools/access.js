import { PermissionFlagsBits } from 'discord.js';
import { toolsRegistry } from './registry.js';

/**
 * Dynamic Permission Mimicking Map:
 * - If a tool maps to an array of permission names, ANY of those permissions grants access
 *   (and the first one is reported if missing).
 * - Server Owner (guild.ownerId === member.id) or Administrator bypasses per-tool perm checks
 *   (while Administrator role creation remains blocked in permissions.js).
 */
export const STAFF_PERMISSION_FLAGS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageNicknames,
  PermissionFlagsBits.ManageGuildExpressions,
  PermissionFlagsBits.ManageWebhooks
];

export const TOOL_REQUIRED_PERMS = {
  // Safe current-channel history pagination (requires ReadMessageHistory, which normal members have)
  read_channel_history: ['ReadMessageHistory'],

  // Inspection / Read tools
  get_guild_snapshot: ['ManageChannels', 'ManageRoles', 'ManageGuild', 'ModerateMembers', 'BanMembers', 'KickMembers', 'ManageMessages'],
  list_roles: ['ManageRoles', 'ManageChannels'],
  list_members: ['ModerateMembers', 'KickMembers', 'BanMembers', 'ManageRoles', 'ManageNicknames', 'ManageMessages'],
  list_bans: ['BanMembers'],
  get_channel_messages: ['ManageMessages', 'ModerateMembers', 'KickMembers', 'BanMembers', 'ManageChannels'],
  list_emojis: ['ManageGuildExpressions'],
  list_stickers: ['ManageGuildExpressions'],
  list_soundboard_sounds: ['ManageGuildExpressions'],
  list_automod_rules: ['ManageGuild'],
  list_webhooks: ['ManageWebhooks'],
  list_integrations: ['ManageGuild'],

  // Channel management (ManageChannels)
  create_category: ['ManageChannels'],
  create_channel: ['ManageChannels'],
  edit_channel: ['ManageChannels'],
  delete_channel: ['ManageChannels'],
  move_channel: ['ManageChannels'],
  reorder_channels: ['ManageChannels'],
  batch_create_categories: ['ManageChannels'],
  batch_create_channels: ['ManageChannels'],
  batch_edit_channels: ['ManageChannels'],
  batch_delete_channels: ['ManageChannels'],
  batch_move_channels: ['ManageChannels'],

  // Channel overwrites (ManageRoles + ManageChannels, or ManageRoles)
  set_channel_permissions: ['ManageRoles'],
  batch_set_channel_permissions: ['ManageRoles'],

  // Role management (ManageRoles)
  create_role: ['ManageRoles'],
  edit_role: ['ManageRoles'],
  delete_role: ['ManageRoles'],
  assign_member_role: ['ManageRoles'],
  remove_member_role: ['ManageRoles'],
  batch_create_roles: ['ManageRoles'],
  batch_edit_roles: ['ManageRoles'],
  batch_delete_roles: ['ManageRoles'],

  // Full server deployment (Owner / Administrator only)
  batch_create_structure: ['Administrator'],

  // Member moderation
  warn_member: ['ModerateMembers'],
  timeout_member: ['ModerateMembers'],
  kick_member: ['KickMembers'],
  ban_member: ['BanMembers'],
  unban_member: ['BanMembers'],
  set_member_nickname: ['ManageNicknames'],

  // Message management (ManageMessages)
  send_message: ['ManageMessages'],
  edit_message: ['ManageMessages'],
  delete_message: ['ManageMessages'],
  purge_messages: ['ManageMessages'],
  pin_message: ['ManageMessages'],
  batch_send_messages: ['ManageMessages'],

  // Guild settings & AutoMod (ManageGuild)
  edit_guild: ['ManageGuild'],
  create_automod_rule: ['ManageGuild'],
  edit_automod_rule: ['ManageGuild'],
  delete_automod_rule: ['ManageGuild'],

  // Expressions (ManageGuildExpressions)
  create_emoji: ['ManageGuildExpressions'],
  edit_emoji: ['ManageGuildExpressions'],
  delete_emoji: ['ManageGuildExpressions'],
  create_sticker: ['ManageGuildExpressions'],
  edit_sticker: ['ManageGuildExpressions'],
  delete_sticker: ['ManageGuildExpressions'],
  create_soundboard_sound: ['ManageGuildExpressions'],
  edit_soundboard_sound: ['ManageGuildExpressions'],
  delete_soundboard_sound: ['ManageGuildExpressions'],

  // Webhooks (ManageWebhooks)
  create_webhook: ['ManageWebhooks'],
  edit_webhook: ['ManageWebhooks'],
  delete_webhook: ['ManageWebhooks'],
  send_webhook_message: ['ManageWebhooks'],

  // Server Config & Memory tools
  configure_welcome: ['ManageGuild', 'ManageChannels'],
  configure_autorole: ['ManageRoles', 'ManageGuild'],
  get_server_config: ['ManageGuild', 'ManageChannels', 'ManageRoles', 'ModerateMembers'],
  save_memory: ['ManageGuild', 'ManageMessages', 'ModerateMembers'],
  forget_memory: ['ManageGuild', 'ManageMessages', 'ModerateMembers'],
  recall_memory: ['ReadMessageHistory'],
  list_memories: ['ReadMessageHistory'],
  evaluate_math: ['ReadMessageHistory'],

  // Reaction Roles & Role Menus
  add_reaction_role: ['ManageRoles', 'ManageGuild'],
  batch_add_reaction_roles: ['ManageRoles', 'ManageGuild'],
  remove_reaction_role: ['ManageRoles', 'ManageGuild'],
  list_reaction_roles: ['ManageRoles', 'ManageGuild', 'ModerateMembers'],
  create_role_menu: ['ManageRoles', 'ManageGuild'],

  // AI & Persona Configuration
  set_ai_model: ['Administrator', 'ManageGuild'],
  set_persona_mode: ['ManageGuild'],

  // AI Superpowers
  summarize_channel: ['ReadMessageHistory', 'ManageMessages'],
  translate_message: ['ReadMessageHistory'],
  configure_modmail: ['ManageGuild'],
  configure_mod_log: ['ManageGuild'],
  configure_warning_escalation: ['Administrator'],
  configure_chatter: ['ManageGuild'],
  configure_auto_chat_channel: ['ManageGuild']
};

export const SAFE_MEMBER_TOOLS = new Set([
  'read_channel_history',
  'recall_memory',
  'list_memories',
  'evaluate_math'
]);

let cachedBotOwnerIds = new Set();

export function clearCachedBotOwnerIds() {
  cachedBotOwnerIds.clear();
}

export function setCachedBotOwnerId(id) {
  if (id) cachedBotOwnerIds.add(String(id));
}

export function isBotOwner(userOrMember, client = null) {
  const userId = String(userOrMember?.id || userOrMember?.user?.id || userOrMember || '');
  if (!userId) return false;
  if (process.env.OWNER_DISCORD_ID && userId === process.env.OWNER_DISCORD_ID.trim()) return true;
  if (cachedBotOwnerIds.has(userId)) return true;
  if (client?.application?.owner) {
    if (client.application.owner.id === userId) {
      cachedBotOwnerIds.add(userId);
      return true;
    }
    if (client.application.owner.members?.has?.(userId)) {
      cachedBotOwnerIds.add(userId);
      return true;
    }
  }
  return false;
}

export function isServerOwner(member, guild, client = null) {
  if (!member) return false;
  if (isBotOwner(member, client)) return true;
  if (guild && guild.ownerId === member.id) return true;
  return false;
}

export function isOwnerOrAdmin(member, guild, client = null) {
  if (!member) return false;
  if (isServerOwner(member, guild, client)) return true;
  if (member.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  return false;
}

export function isStaffMember(member, guild) {
  if (!member) return false;
  if (isOwnerOrAdmin(member, guild)) return true;
  return STAFF_PERMISSION_FLAGS.some((flag) => member.permissions?.has(flag));
}

/**
 * Assert whether a Discord member has permission to execute a specific tool.
 * Returns { ok: true } or { ok: false, error: "You lack the '...' permission on this server." }
 */
export function assertMemberToolAccess(member, guild, toolName, channel = null) {
  if (!member) {
    return { ok: false, error: "You lack the 'Administrator' permission on this server." };
  }

  if (isOwnerOrAdmin(member, guild)) {
    return { ok: true };
  }

  if (SAFE_MEMBER_TOOLS.has(toolName)) {
    const perms = channel?.permissionsFor ? channel.permissionsFor(member) : member.permissions;
    const canRead = Boolean(
      perms?.has(PermissionFlagsBits.ViewChannel) &&
      perms?.has(PermissionFlagsBits.ReadMessageHistory)
    );
    if (!canRead) {
      return { ok: false, error: "You lack the 'ReadMessageHistory' permission on this server." };
    }
    return { ok: true };
  }

  if (toolName === 'finish') {
    if (isStaffMember(member, guild)) return { ok: true };
    return { ok: false, error: "You lack the 'Administrator' permission on this server." };
  }

  const requiredPerms = TOOL_REQUIRED_PERMS[toolName];
  if (!requiredPerms || requiredPerms.length === 0) {
    return { ok: false, error: "You lack the 'Administrator' permission on this server." };
  }

  const hasAny = requiredPerms.some((permName) => {
    const flag = PermissionFlagsBits[permName];
    return flag !== undefined && member.permissions?.has(flag);
  });

  if (!hasAny) {
    return {
      ok: false,
      error: `You lack the '${requiredPerms[0]}' permission on this server.`
    };
  }

  return { ok: true };
}

/**
 * Compute the set of tool names a Discord member is permitted to invoke.
 * - Regular members with ReadMessageHistory get safe utility tools:
 *   read_channel_history, recall_memory, list_memories, evaluate_math (strictly zero mutation tools).
 * - Members without even ReadMessageHistory get an empty Set.
 */
export function getAllowedToolNamesForMember(member, guild, channel = null) {
  const allowed = new Set();
  if (!member) return allowed;

  const ownerOrAdmin = isOwnerOrAdmin(member, guild);
  const staff = isStaffMember(member, guild);

  if (!staff) {
    const perms = channel?.permissionsFor ? channel.permissionsFor(member) : member.permissions;
    if (perms?.has(PermissionFlagsBits.ViewChannel) && perms?.has(PermissionFlagsBits.ReadMessageHistory)) {
      for (const tool of SAFE_MEMBER_TOOLS) {
        allowed.add(tool);
      }
    }
    return allowed;
  }

  for (const toolName of toolsRegistry.keys()) {
    if (toolName === 'finish' || toolName === 'read_channel_history') continue;
    if (ownerOrAdmin) {
      allowed.add(toolName);
      continue;
    }

    const requiredPerms = TOOL_REQUIRED_PERMS[toolName];
    if (!requiredPerms) continue;

    const hasAny = requiredPerms.some((permName) => {
      const flag = PermissionFlagsBits[permName];
      return flag !== undefined && member.permissions?.has(flag);
    });
    if (hasAny) {
      allowed.add(toolName);
    }
  }

  // Every staff member also gets current-channel history reading if they don't already have get_channel_messages
  if (!allowed.has('get_channel_messages')) {
    allowed.add('read_channel_history');
  }

  // Safe tools are always available to all staff members
  for (const tool of SAFE_MEMBER_TOOLS) {
    if (tool !== 'read_channel_history' || !allowed.has('get_channel_messages')) {
      allowed.add(tool);
    }
  }

  if (allowed.size > 0) {
    allowed.add('finish');
  }

  return allowed;
}

/**
 * Recursively cleans JSON schema so that upstream OpenAI/Gemini providers
 * never reject tool definitions with invalid enum types or union type arrays.
 */
function sanitizeJsonSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) {
    return schema.map(sanitizeJsonSchema);
  }

  const clean = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'type' && Array.isArray(value)) {
      const primaryType = value.find((t) => t !== 'null') || 'string';
      clean.type = primaryType;
    } else if (key === 'enum' && Array.isArray(value)) {
      clean.enum = value.map((v) => String(v));
    } else if (typeof value === 'object' && value !== null) {
      clean[key] = sanitizeJsonSchema(value);
    } else {
      clean[key] = value;
    }
  }

  // Gemini and OpenAPI require all enum values to be strings.
  // If property is integer or number, delete enum to avoid type mismatch errors.
  if ((clean.type === 'integer' || clean.type === 'number') && clean.enum) {
    delete clean.enum;
  }

  return clean;
}

/**
 * Returns OpenAI-formatted tools array dynamically filtered to the caller's Discord permissions.
 * Returns [] for regular members without staff permissions.
 */
export function getToolsForMember(member, guild, channel = null) {
  const allowedNames = getAllowedToolNamesForMember(member, guild, channel);
  if (allowedNames.size === 0) {
    return [];
  }

  return Array.from(toolsRegistry.values())
    .filter((tool) => allowedNames.has(tool.name))
    .map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: sanitizeJsonSchema(tool.parameters)
      }
    }));
}

/**
 * Returns all OpenAI-formatted tools (unfiltered).
 */
export function getOpenAITools() {
  return Array.from(toolsRegistry.values()).map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: sanitizeJsonSchema(tool.parameters)
    }
  }));
}
