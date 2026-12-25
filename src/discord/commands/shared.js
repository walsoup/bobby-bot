import { PermissionFlagsBits } from 'discord.js';
import { getGuildMemoryEntries } from '../../util/storage.js';
import { isStaffMember, isOwnerOrAdmin } from '../../agent/tools.js';
import { takeCooldown } from '../../util/cooldown.js';

// Benign server-config commands may explicitly allow ManageGuild in addition
// to the strict owner/administrator check. Destructive commands (restore,
// nuke, lockdown, unlockall, backup, audit, config) stay isOwnerOrAdmin-only.
export function isOwnerAdminOrManageGuild(member, guild, client = null) {
  return Boolean(
    isOwnerOrAdmin(member, guild, client) ||
    member?.permissions?.has?.(PermissionFlagsBits.ManageGuild)
  );
}

export function visibleMemoriesForCaller(guildId, member, guild) {
  const entries = getGuildMemoryEntries(guildId);
  const staff = isStaffMember(member, guild);
  const visible = {};
  for (const [key, entry] of Object.entries(entries)) {
    if (entry.scope === 'staff' && !staff) continue;
    visible[key] = entry.value;
  }
  return visible;
}

const AI_COMMAND_LIMIT = { limit: 5, windowMs: 60_000 };

/** Rate-limit AI-backed commands for regular members. Returns true if the command must stop. */
export async function onAiCooldown(message) {
  if (isStaffMember(message.member, message.guild)) return false;
  const cooldown = takeCooldown(`ai-command:${message.guild.id}`, message.author.id, AI_COMMAND_LIMIT);
  if (cooldown.ok) return false;
  if (cooldown.firstBlock) {
    await message.reply({ content: `Slow down vro, try that again in ${cooldown.waitSeconds}s.` });
  }
  return true;
}

/**
 * Why the caller may not moderate this member, or null if they may.
 * `ability` is the discord.js flag that says whether Bobby itself can do it.
 */
export function moderationBlock(message, target, verb, ability = null) {
  const { guild, member } = message;
  if (target.id === member.id) return `You cannot ${verb} yourself.`;
  if (target.id === guild.ownerId) return `Cannot ${verb} the server owner.`;
  const outranked = guild.ownerId !== member.id && member.roles.highest.position <= target.roles.highest.position;
  if (outranked) return `Cannot ${verb} ${target.displayName} due to role hierarchy.`;
  if (ability && !target[ability]) return `I cannot ${verb} ${target.displayName}: my role or permissions are not high enough.`;
  return null;
}
