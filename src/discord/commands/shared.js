import { PermissionFlagsBits } from 'discord.js';
import { getGuildMemoryEntries } from '../../util/storage.js';
import { isStaffMember, isOwnerOrAdmin } from '../../agent/tools.js';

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
