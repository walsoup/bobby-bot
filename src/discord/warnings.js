import { addGuildWarning, getGuildEscalation } from '../util/storage.js';
import { recordModAction } from './modlog.js';

/** The step for this warning count. Past the last step, the last step repeats. */
export function escalationStepFor(count, { enabled, steps }) {
  if (!enabled || steps.length === 0) return null;
  const last = steps.at(-1);
  return steps.find((s) => s.warnings === count) || (count > last.warnings ? last : null);
}

export function describeStep(step) {
  if (step.action === 'timeout') return `timeout for ${step.minutes} minute(s)`;
  return step.action;
}

const CAN = { timeout: 'moderatable', kick: 'kickable', ban: 'bannable' };
const DONE = { timeout: 'Timed out', kick: 'Kicked', ban: 'Banned' };

async function applyStep(target, step, reason) {
  if (!target[CAN[step.action]]) {
    throw new Error('my role or permissions are not high enough');
  }
  if (step.action === 'timeout') await target.timeout(step.minutes * 60_000, reason);
  else if (step.action === 'kick') await target.kick(reason);
  else await target.ban({ reason });
}

/**
 * Warn a member and apply the server's escalation step for their new total.
 * Callers must have checked permissions and role hierarchy already.
 */
export async function warnMember({ guild, target, moderator, reason, via }) {
  const warnings = addGuildWarning(guild.id, target.id, { reason, moderatorId: moderator.id });
  const count = warnings.length;
  await recordModAction(guild, { action: 'Warn', moderator, target, reason, details: `Total warnings: ${count}`, via });

  const step = escalationStepFor(count, getGuildEscalation(guild.id));
  if (!step) return { count, note: '' };

  const stepReason = `Automatic: reached ${count} warnings`;
  try {
    await applyStep(target, step, stepReason);
    await recordModAction(guild, {
      action: `${step.action[0].toUpperCase()}${step.action.slice(1)} (escalation)`,
      moderator: guild.client?.user || 'Bobby',
      target,
      reason: stepReason,
      details: describeStep(step),
      via: 'Warning escalation'
    });
    return {
      count,
      escalated: step.action,
      note: `${DONE[step.action]} automatically${step.action === 'timeout' ? ` for ${step.minutes} minute(s)` : ''} after ${count} warnings.`
    };
  } catch (err) {
    return { count, note: `Escalation (${describeStep(step)}) failed: ${err.message}.` };
  }
}
