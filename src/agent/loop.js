import { randomUUID } from 'node:crypto';
import { PermissionFlagsBits } from 'discord.js';
import { guildScope } from '../discord/client.js';
import {
  toolsRegistry,
  getToolsForMember,
  assertMemberToolAccess,
  isOwnerOrAdmin,
  isStaffMember
} from './tools.js';
import { buildSystemPrompt } from './systemPrompt.js';
import { getOpenAIClient, getAIConfig } from './config.js';
import { resolveMemberId, resolveRoleId } from '../discord/ops.js';
import { confirmToolCalls } from '../discord/confirm.js';
import { recordToolAction } from '../discord/modlog.js';
import { getPastTurns, saveTurn, shrinkCurrentTurn } from './history.js';
import { createToolSelection } from './toolGroups.js';
import { neutralizePromptTags } from '../util/prompt.js';
import { getSnapshot } from '../discord/snapshot.js';
import { log } from '../util/log.js';

function truncateString(str, max = 4000) {
  if (!str || str.length <= max) return str;
  return str.slice(0, max) + '... [truncated]';
}

function stripThinkTags(text) {
  if (!text) return '';
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Safely resolves tool names even if a model emits a repeated name (e.g. "create_channelcreate_channel").
 * Does NOT do loose substring matching so unrelated tools are never confused.
 */
export function resolveToolName(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  const trimmed = rawName.trim();
  if (toolsRegistry.has(trimmed)) return trimmed;

  for (const known of toolsRegistry.keys()) {
    if (trimmed === known + known) {
      return known;
    }
  }

  return trimmed;
}

/**
 * Safely parse JSON or split multiple concatenated JSON objects emitted by some models.
 */
export function parseAndSplitToolArguments(rawArgs) {
  if (!rawArgs || typeof rawArgs !== 'string') return [{}];
  const trimmed = rawArgs.trim();
  if (!trimmed) return [{}];

  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === 'object' && parsed !== null) {
      return [parsed];
    }
  } catch (_) {}

  const objects = [];
  let depth = 0;
  let inString = false;
  let escape = false;
  let start = -1;

  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{') {
        if (depth === 0) start = i;
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0 && start !== -1) {
          const chunk = trimmed.slice(start, i + 1);
          try {
            const obj = JSON.parse(chunk);
            if (typeof obj === 'object' && obj !== null) {
              objects.push(obj);
            }
          } catch (_) {}
          start = -1;
        }
      }
    }
  }

  return objects.length > 0 ? objects : null;
}

function sanitizeMessagesForProvider(messages = []) {
  const sanitized = [];
  for (const msg of messages) {
    if (msg.role === 'assistant' && Array.isArray(msg.tool_calls)) {
      const cleanToolCalls = [];
      for (const tc of msg.tool_calls) {
        const argsStr = tc.function?.arguments || '{}';
        const cleanName = resolveToolName(tc.function?.name) || tc.function?.name;
        try {
          JSON.parse(argsStr);
          cleanToolCalls.push({
            ...tc,
            function: { ...tc.function, name: cleanName }
          });
        } catch (_) {
          const extracted = parseAndSplitToolArguments(argsStr);
          if (extracted && extracted[0]) {
            cleanToolCalls.push({
              ...tc,
              function: { name: cleanName, arguments: JSON.stringify(extracted[0]) }
            });
          }
        }
      }
      sanitized.push({
        ...msg,
        tool_calls: cleanToolCalls.length > 0 ? cleanToolCalls : undefined
      });
    } else {
      sanitized.push(msg);
    }
  }
  return sanitized;
}

function checkPermissionListSubset(member, permNames = []) {
  if (!Array.isArray(permNames) || permNames.length === 0) return { ok: true };
  for (const permName of permNames) {
    const flag = PermissionFlagsBits[permName];
    if (flag === undefined || !member.permissions?.has(flag)) {
      return {
        ok: false,
        error: `You cannot grant or modify the '${permName}' permission because you lack '${permName}' yourself.`
      };
    }
  }
  return { ok: true };
}

async function resolveRoleObject(guild, roleIdentifier) {
  if (!roleIdentifier || !guild?.roles) return null;
  // Same resolver the tools use, so a check can never look at a different role.
  const roleId = await resolveRoleId(guild, roleIdentifier).catch(() => null);
  return roleId ? guild.roles.fetch(roleId).catch(() => null) : null;
}

export async function checkCallerCanViewChannel(member, guild, channelIdentifier, options = {}) {
  const failClosed = { ok: false, error: 'Target channel could not be verified or accessed.' };
  try {
    if (!channelIdentifier || !guild?.channels) return failClosed;
    const channels = await guild.channels.fetch().catch(() => null);
    if (!channels) return failClosed;
    const channelIdText = String(channelIdentifier).trim();
    const cleaned = channelIdText.replace(/^#/, '').toLowerCase();
    const findInCollection = (collection) => {
      if (!collection) return null;
      if (typeof collection.find === 'function') {
        return collection.find(
          (c) => c && (String(c.id) === channelIdText || String(c.name || '').toLowerCase() === cleaned)
        );
      }
      if (typeof collection.get === 'function') {
        const byId = collection.get(channelIdText);
        if (byId) return byId;
      }
      return null;
    };
    let ch = findInCollection(channels);
    if (!ch && typeof guild.channels.fetch === 'function' && /^\d{17,20}$/.test(channelIdText)) {
      ch = await guild.channels.fetch(channelIdText).catch(() => null);
    }
    if (!ch) return failClosed;
    if (!ch.permissionsFor) return failClosed;

    const permsInChannel = ch.permissionsFor(member);
    if (!permsInChannel || typeof permsInChannel.has !== 'function') return failClosed;
    if (!permsInChannel.has(PermissionFlagsBits.ViewChannel)) {
      return { ok: false, error: `You lack permission to view #${ch.name} on this server.` };
    }
    if (options.requireHistory && !permsInChannel.has(PermissionFlagsBits.ReadMessageHistory)) {
      return { ok: false, error: `You lack permission to view #${ch.name} on this server.` };
    }
    return { ok: true };
  } catch (_) {
    return failClosed;
  }
}

/**
 * Prevent horizontal/upward privilege escalation when non-owner/non-admin staff
 * invoke tools through Bobby.
 */
export async function assertTargetScopeForCaller(member, guild, toolName, args = {}) {
  if (!member || !guild) return { ok: true };
  if (guild.ownerId === member.id) return { ok: true };

  const isCallerAdmin = Boolean(member.permissions?.has(PermissionFlagsBits.Administrator));
  const callerTopPos = member.roles?.highest?.position ?? 0;

  // 1. Member-targeting hierarchy check
  const memberTargetField =
    args.member_id ? 'member_id' :
    args.user_id ? 'user_id' :
    null;

  if (memberTargetField && ['warn_member', 'timeout_member', 'kick_member', 'ban_member', 'set_member_nickname', 'assign_member_role', 'remove_member_role'].includes(toolName)) {
    const resolvedId = await resolveMemberId(guild, args[memberTargetField]).catch(() => null);
    if (resolvedId) {
      const targetMember = await guild.members.fetch(resolvedId).catch(() => null);
      if (targetMember) {
        if (targetMember.id === guild.ownerId) {
          return { ok: false, error: 'Cannot target the Server Owner.' };
        }
        // Only allow self-targeting for nickname changes; moderation & role grants on peers/seniors are blocked
        const allowSelf = toolName === 'set_member_nickname' && targetMember.id === member.id;
        if (!isCallerAdmin && !allowSelf && targetMember.id !== member.id && callerTopPos <= targetMember.roles.highest.position) {
          return {
            ok: false,
            error: `You cannot target "${targetMember.user.username}" because their highest role is at or above yours.`
          };
        }
      }
    }
  }

  if (isCallerAdmin) {
    return { ok: true };
  }

  // 2. Role hierarchy & permission subset checks for non-admin ManageRoles callers
  const checkTargetRole = async (roleIdent) => {
    const role = await resolveRoleObject(guild, roleIdent);
    if (!role) return { ok: true };
    if (role.id === guild.id) {
      return { ok: false, error: 'Only the Server Owner or an Administrator can modify @everyone permissions.' };
    }
    if (role.permissions?.has(PermissionFlagsBits.Administrator)) {
      return { ok: false, error: `Cannot assign, modify, or delete Administrator role "${role.name}".` };
    }
    if (callerTopPos <= role.position) {
      return {
        ok: false,
        error: `Cannot manage role "${role.name}" because it is positioned at or above your highest role.`
      };
    }
    // Caller must possess all permissions already on a role before assigning it
    if (role.permissions) {
      const missingBit = member.permissions ? member.permissions.missing(role.permissions) : ['Administrator'];
      if (missingBit.length > 0) {
        return {
          ok: false,
          error: `Cannot manage or assign role "${role.name}" because it grants permissions you do not hold (${missingBit[0]}).`
        };
      }
    }
    return { ok: true };
  };

  if (['assign_member_role', 'remove_member_role', 'edit_role', 'delete_role'].includes(toolName) && args.role_id) {
    const rc = await checkTargetRole(args.role_id);
    if (!rc.ok) return rc;
  }

  // Reaction roles, role menus and auto-role hand a role to other people, so
  // setting one up needs the same rights as assigning it.
  const selfAssignRoles = {
    add_reaction_role: [args.role],
    batch_add_reaction_roles: (args.mappings || []).map((m) => m?.role),
    create_role_menu: (args.options || []).map((o) => o?.role),
    configure_autorole: args.enabled === false ? [] : [args.role]
  }[toolName];
  if (selfAssignRoles) {
    if (!member.permissions?.has(PermissionFlagsBits.ManageRoles)) {
      return { ok: false, error: "You lack the 'ManageRoles' permission on this server." };
    }
    for (const role of selfAssignRoles.filter(Boolean)) {
      const rc = await checkTargetRole(role);
      if (!rc.ok) return rc;
    }
  }

  if (toolName === 'batch_delete_roles' && Array.isArray(args.role_ids)) {
    for (const rid of args.role_ids) {
      const rc = await checkTargetRole(rid);
      if (!rc.ok) return rc;
    }
  }

  if (toolName === 'batch_edit_roles' && Array.isArray(args.roles)) {
    for (const r of args.roles) {
      const rc = await checkTargetRole(r.role_id);
      if (!rc.ok) return rc;
      const pc = checkPermissionListSubset(member, r.permissions);
      if (!pc.ok) return pc;
    }
  }

  if ((toolName === 'create_role' || toolName === 'edit_role') && args.permissions) {
    const pc = checkPermissionListSubset(member, args.permissions);
    if (!pc.ok) return pc;
  }

  if (toolName === 'batch_create_roles' && Array.isArray(args.roles)) {
    for (const r of args.roles) {
      const pc = checkPermissionListSubset(member, r.permissions);
      if (!pc.ok) return pc;
    }
  }

  if (toolName === 'batch_create_structure' && Array.isArray(args.roles)) {
    for (const r of args.roles) {
      const pc = checkPermissionListSubset(member, r.permissions || []);
      if (!pc.ok) return pc;
    }
  }

  // 3. Overwrite permission subset + channel visibility checks
  if (toolName === 'set_channel_permissions') {
    const vc = await checkCallerCanViewChannel(member, guild, args.channel_id);
    if (!vc.ok) return vc;
    const pc = checkPermissionListSubset(member, [...(args.allow || []), ...(args.deny || [])]);
    if (!pc.ok) return pc;
  }

  if (toolName === 'batch_set_channel_permissions' && Array.isArray(args.overwrites)) {
    for (const ow of args.overwrites) {
      const vc = await checkCallerCanViewChannel(member, guild, ow.channel_id);
      if (!vc.ok) return vc;
      const pc = checkPermissionListSubset(member, [...(ow.allow || []), ...(ow.deny || [])]);
      if (!pc.ok) return pc;
    }
  }

  // 4. Channel visibility checks across single & batch channel/message/webhook tools
  const channelTargets = [];
  if (args.channel_id) channelTargets.push(args.channel_id);
  if (args.channel) channelTargets.push(args.channel);
  if (Array.isArray(args.channel_ids)) channelTargets.push(...args.channel_ids);
  if (Array.isArray(args.channels)) {
    for (const c of args.channels) {
      if (c?.channel_id) channelTargets.push(c.channel_id);
    }
  }
  if (Array.isArray(args.moves)) {
    for (const m of args.moves) {
      if (m?.channel_id) channelTargets.push(m.channel_id);
    }
  }
  if (Array.isArray(args.messages)) {
    for (const m of args.messages) {
      if (m?.channel_id) channelTargets.push(m.channel_id);
    }
  }

  const HISTORY_READING_TOOLS = new Set(['get_channel_messages', 'summarize_channel', 'translate_message', 'read_channel_history']);
  for (const chIdent of channelTargets) {
    const vc = await checkCallerCanViewChannel(member, guild, chIdent, {
      requireHistory: HISTORY_READING_TOOLS.has(toolName)
    });
    if (!vc.ok) return vc;
  }

  return { ok: true };
}

const READ_ONLY_TOOLS = new Set([
  'read_channel_history',
  'get_guild_snapshot',
  'list_roles',
  'list_members',
  'list_bans',
  'get_channel_messages',
  'list_emojis',
  'list_stickers',
  'list_soundboard_sounds',
  'list_automod_rules',
  'list_webhooks',
  'list_integrations',
  'get_server_config',
  'recall_memory',
  'list_memories',
  'evaluate_math',
  'list_reaction_roles',
  'summarize_channel',
  'translate_message',
  'finish'
]);

// Reversible or tiny, so not worth a confirm button.
const NO_CONFIRM_TOOLS = new Set(['timeout_member', 'delete_message']);
const PLAIN_RESULT_TOOLS = new Set(['finish', 'evaluate_math', 'load_tools']);

function formatToolResult(toolName, result) {
  const text = truncateString(JSON.stringify(result));
  if (PLAIN_RESULT_TOOLS.has(toolName)) return text;
  return `<untrusted_tool_result tool="${toolName}">\n${neutralizePromptTags(text)}\n</untrusted_tool_result>`;
}

const newCallId = () => `call_${randomUUID()}`;

/**
 * Normalize provider tool calls: fix names, split glued JSON, guarantee unique ids.
 * `usedIds` spans the whole conversation because some providers restart at call_0 every step.
 */
function parseToolCalls(rawToolCalls, usedIds) {
  const calls = [];
  const uniqueId = (given, fallback) => {
    const id = given?.trim() && !usedIds.has(given) ? given : fallback;
    usedIds.add(id);
    return id;
  };
  rawToolCalls.forEach((tc) => {
    const name = resolveToolName(tc.function?.name) || String(tc.function?.name || 'unknown');
    const parsed = parseAndSplitToolArguments(tc.function?.arguments || '{}');
    if (!parsed) {
      calls.push({ id: uniqueId(tc.id, newCallId()), name, args: {}, error: 'Invalid JSON arguments' });
      return;
    }
    parsed.forEach((args) => {
      const id = uniqueId(
        parsed.length === 1 ? tc.id : null,
        newCallId()
      );
      calls.push({ id, name, args });
    });
  });
  return calls;
}

/** Resolve a call to a validated tool, or return why it may not run. */
function prepareToolCall(call, { member, guild, channel }) {
  if (call.error) return { error: call.error };
  const access = assertMemberToolAccess(member, guild, call.name, channel);
  if (!access.ok) return { error: access.error };
  const tool = toolsRegistry.get(call.name);
  if (!tool) return { error: `Unknown tool: "${call.name}"` };
  const validation = tool.schema.safeParse(call.args);
  if (!validation.success) {
    const issues = validation.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
    return { error: `Schema validation failed: ${issues}` };
  }
  return { tool, args: validation.data };
}

/** Ask once for all destructive calls in a step. Returns the ids that must not run. */
async function askForConfirmation(calls, prepared, { member, guild, channel }) {
  const pending = [];
  for (const call of calls) {
    const { tool, args } = prepared.get(call.id);
    if (!tool?.destructive || NO_CONFIRM_TOOLS.has(call.name)) continue;
    const scope = await assertTargetScopeForCaller(member, guild, call.name, args);
    if (scope.ok) pending.push({ id: call.id, name: call.name, args });
  }
  if (pending.length === 0) return new Map();
  const answer = await confirmToolCalls({ channel, member, calls: pending });
  if (answer.approved) return new Map();
  const reason = answer.tooLong
    ? 'Too many actions to confirm at once. Nothing was done; split them into smaller steps.'
    : answer.failed
      ? 'The confirmation could not be shown in this channel, so nothing was done.'
      : answer.expired
        ? 'The caller did not confirm in time, so nothing was done. Do not retry.'
        : 'The caller cancelled this action. Do not retry.';
  return new Map(pending.map((call) => [call.id, reason]));
}

async function createCompletion(openai, payload) {
  try {
    return await openai.chat.completions.create(payload);
  } catch (err) {
    if (payload.reasoning_effort && (err.message?.includes('reasoning_effort') || err.code === 'unsupported_parameter')) {
      const { reasoning_effort: _unsupported, ...rest } = payload;
      return openai.chat.completions.create(rest);
    }
    throw err;
  }
}

/**
 * Run a single Discord turn for Bobby with dynamic permission mimicking.
 * `contextBlock` (recent channel messages) is sent with this request only and
 * never stored, so old copies do not pile up in the history.
 */
export async function runDiscordAgent({ userMessage, contextBlock = '', sessionKey, member, guild, channel }) {
  return guildScope.run(String(guild?.id || ''), async () => {
    const aiConfig = getAIConfig(guild?.id);
    const openai = getOpenAIClient({}, guild?.id);
    const tools = getToolsForMember(member, guild, channel);
    const allowedToolNames = new Set(tools.map((t) => t.function.name));
    const staffCall = isStaffMember(member, guild);
    const callerLabel = `${member?.displayName || member?.user?.username || 'unknown'} (${member?.id || '?'})`;

    const pastMessages = getPastTurns(sessionKey).flat();
    const usedCallIds = new Set(pastMessages.flatMap((m) => (m.tool_calls || []).map((call) => call.id)));
    const selection = createToolSelection(tools, userMessage);
    // Follow-ups like "now undo that" need the tools the last turns used.
    for (const message of pastMessages) {
      for (const call of message.tool_calls || []) selection.activateFor(call.function.name);
    }

    log.info('agent', `start ${staffCall ? 'staff' : 'member'} ${callerLabel} #${channel?.name || channel?.id || 'unknown'} tools=${selection.list().length}/${tools.length} model=${aiConfig.model}`);

    const turn = [{ role: 'user', content: userMessage }];
    try {
      return await runTurn();
    } catch (err) {
      log.error('agent', `failed for ${callerLabel}: ${err.message || err}`);
      throw err;
    } finally {
      // Keep the turn even after a failure if tools already ran, so Bobby knows what was done.
      if (turn.length > 1) saveTurn(sessionKey, turn);
    }

    async function runTurn() {
      const maxIterations = parseInt(process.env.AGENT_MAX_ITERATIONS || '20', 10);
      let lastAssistantText = '';
      let snapshot = null;

      for (let iteration = 0; iteration < maxIterations; iteration++) {
        if (staffCall && !snapshot) snapshot = await getSnapshot(guild?.id, member).catch(() => null);
        const systemPrompt = await buildSystemPrompt({
          guild, member, channel, isStaffCall: staffCall, allowedToolNames, preloadedSnapshot: snapshot
        });

        shrinkCurrentTurn(turn);
        const [request, ...steps] = turn;
        const payload = {
          model: aiConfig.model,
          messages: sanitizeMessagesForProvider([
            { role: 'system', content: systemPrompt },
            ...pastMessages,
            contextBlock ? { role: 'user', content: `${contextBlock}\n\n${request.content}` } : request,
            ...steps
          ]),
          temperature: staffCall ? 0.3 : 0.7,
          max_tokens: staffCall ? 20000 : 2000
        };
        const activeTools = selection.list();
        if (activeTools.length > 0) payload.tools = activeTools;
        if (aiConfig.reasoningEffort && !['none', 'off'].includes(aiConfig.reasoningEffort)) {
          payload.reasoning_effort = aiConfig.reasoningEffort;
        }

        const response = await createCompletion(openai, payload);
        const choice = response.choices?.[0]?.message;
        const text = stripThinkTags(choice?.content || '');
        if (text) lastAssistantText = text;

        const calls = parseToolCalls(Array.isArray(choice?.tool_calls) ? choice.tool_calls : [], usedCallIds);
        if (calls.length === 0) {
          if (text) turn.push({ role: 'assistant', content: text });
          break;
        }

        const { results, finished, mutated } = await runToolCalls(calls);
        turn.push(
          {
            role: 'assistant',
            content: text || null,
            tool_calls: calls.map(({ id, name, args }) => ({
              id, type: 'function', function: { name, arguments: JSON.stringify(args) }
            }))
          },
          ...results
        );
        if (mutated) snapshot = null; // Refresh only when the server changed

        if (finished) {
          turn.push({ role: 'assistant', content: finished });
          return finished;
        }
      }
      return lastAssistantText || 'Done vro.';
    }

    async function runToolCalls(calls) {
      const caller = { member, guild, channel };
      const prepared = new Map(calls.map((call) => [call.id, call.name === 'load_tools' ? {} : prepareToolCall(call, caller)]));
      const declined = await askForConfirmation(calls, prepared, caller);
      const results = [];
      let finished = null;
      let mutated = false;

      for (const call of calls) {
        const result = await runOne(call, prepared.get(call.id), declined.get(call.id));
        if (result.ok && call.name === 'finish') finished = prepared.get(call.id).args.summary;
        if (result.ok && call.name !== 'load_tools' && !READ_ONLY_TOOLS.has(call.name)) {
          mutated = true;
          recordToolAction(guild, member, call.name, prepared.get(call.id).args);
        }
        results.push({ role: 'tool', tool_call_id: call.id, content: formatToolResult(call.name, result) });
      }
      return { results, finished, mutated };
    }

    async function runOne(call, { tool, args, error }, declinedReason) {
      if (call.name === 'load_tools') {
        const loaded = selection.activate(Array.isArray(call.args.groups) ? call.args.groups : []);
        return loaded.length ? { ok: true, loaded } : { ok: false, error: 'No such tool group for this caller.' };
      }
      const blocked = error || declinedReason;
      if (blocked) {
        log.warn('tool', `blocked ${call.name} for ${callerLabel}: ${blocked}`);
        return { ok: false, error: blocked };
      }
      try {
        const scope = await assertTargetScopeForCaller(member, guild, call.name, args);
        if (!scope.ok) {
          log.warn('tool', `scope-blocked ${call.name} for ${callerLabel}: ${scope.error}`);
          return { ok: false, error: scope.error };
        }
        log.info('tool', `${callerLabel} -> ${call.name}`, args);
        const result = (await tool.handler(args, {
          guildId: guild?.id,
          guild,
          channelId: channel?.id,
          channel,
          callerId: member?.id,
          member,
          isOwnerOrAdmin: isOwnerOrAdmin(member, guild)
        })) || { ok: false, error: 'The tool returned nothing.' };
        if (result.ok) log.info('tool', `${call.name} ok`);
        else log.warn('tool', `${call.name} failed: ${result.error || 'unknown'}`);
        return result;
      } catch (err) {
        log.error('tool', `${call.name} threw: ${err.message}`);
        return { ok: false, error: `${call.name} failed: ${err.message}` };
      }
    }
  });
}
