import { AuditLogEvent, EmbedBuilder, Events } from 'discord.js';
import { getGuildModLog } from '../util/storage.js';
import { log, redactSensitive } from '../util/log.js';

const COLORS = { red: '#ED4245', orange: '#FFA500', green: '#57F287', blue: '#5865F2' };

function colorFor(action) {
  if (/^(un|clear)|lifted|removed/i.test(action)) return COLORS.green;
  if (/ban|kick|delete|nuke|purge|lockdown/i.test(action)) return COLORS.red;
  if (/warn|timeout|mute/i.test(action)) return COLORS.orange;
  return COLORS.blue;
}

const clip = (text, max = 1000) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function describe(who) {
  if (!who) return null;
  if (typeof who === 'string') return clip(who);
  const tag = who.user?.username || who.username;
  return `<@${who.id}>${tag ? ` (${tag}, \`${who.id}\`)` : ` (\`${who.id}\`)`}`;
}

/**
 * Post a moderation action to the server's mod-log channel, if one is set.
 * Never throws: a broken log channel must not break the action itself.
 */
export async function recordModAction(guild, { action, moderator, target, reason, details, via }) {
  try {
    const { channelId } = getGuildModLog(guild?.id);
    if (!channelId) return false;
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased?.()) return false;

    const fields = [
      ['Target', describe(target), true],
      ['By', describe(moderator), true],
      ['Via', via, true],
      ['Reason', reason && clip(String(reason)), false],
      ['Details', details && clip(String(details)), false]
    ].filter(([, value]) => value);

    const embed = new EmbedBuilder()
      .setColor(colorFor(action))
      .setTitle(clip(action, 250))
      .addFields(fields.map(([name, value, inline]) => ({ name, value, inline })))
      .setTimestamp();
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    return true;
  } catch (err) {
    log.warn('modlog', `Could not log "${action}": ${err.message}`);
    return false;
  }
}

// Read-only or personal tools that would only add noise to the log.
const UNLOGGED_TOOLS = new Set([
  'finish', 'load_tools', 'save_memory', 'forget_memory', 'summarize_channel', 'translate_message',
  'warn_member' // logs itself, together with any escalation
]);

/** Log a change the AI made on a member's behalf. */
export function recordToolAction(guild, member, toolName, args) {
  if (UNLOGGED_TOOLS.has(toolName)) return;
  const { reason, ...rest } = redactSensitive(args || {});
  const details = JSON.stringify(rest);
  return recordModAction(guild, {
    action: toolName.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    moderator: member,
    reason,
    details: details === '{}' ? null : `\`\`\`json\n${clip(details.replace(/`/g, "'"), 900)}\n\`\`\``,
    via: 'Bobby AI'
  });
}

const AUDIT_ACTIONS = {
  [AuditLogEvent.MemberKick]: 'Kick',
  [AuditLogEvent.MemberBanAdd]: 'Ban',
  [AuditLogEvent.MemberBanRemove]: 'Unban',
  [AuditLogEvent.MessageBulkDelete]: 'Purge messages',
  [AuditLogEvent.ChannelDelete]: 'Delete channel',
  [AuditLogEvent.RoleDelete]: 'Delete role'
};

/** Translate a Discord audit log entry into a mod-log record, or null if it is not moderation. */
export function auditEntryToAction(entry) {
  let action = AUDIT_ACTIONS[entry.action];
  let details = null;
  if (entry.action === AuditLogEvent.MemberUpdate) {
    const change = entry.changes?.find((c) => c.key === 'communication_disabled_until');
    if (!change) return null;
    action = change.new ? 'Timeout' : 'Untimeout';
    if (change.new) details = `Until <t:${Math.floor(Date.parse(change.new) / 1000)}:f>`;
  }
  if (!action) return null;

  const isMember = entry.targetType === 'User';
  const oldName = entry.changes?.find((c) => c.key === 'name')?.old;
  return {
    action,
    moderator: entry.executor || (entry.executorId ? { id: entry.executorId } : null),
    target: isMember && entry.targetId ? entry.target || { id: entry.targetId } : oldName || null,
    reason: entry.reason,
    details,
    via: 'Discord'
  };
}

/** Also log actions staff take directly in Discord. Bobby's own are logged where they happen. */
export function attachAuditLogListener(client) {
  client.on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
    if (entry.executorId === client.user?.id) return;
    const record = auditEntryToAction(entry);
    if (record) await recordModAction(guild, record);
  });
}
