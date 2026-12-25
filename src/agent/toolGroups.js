import { toolsRegistry } from './tools/registry.js';

// Sending all tool schemas costs ~13k tokens per LLM call, so each request only
// carries the groups its wording suggests. The model can pull in the rest with
// load_tools, which means a missed keyword costs one extra step, not a failure.
const GROUPS = {
  channels: {
    about: 'create, edit, move, delete channels/categories and their permissions; server settings',
    match: /chann?el|categor|salon|catégor|slowmode|topic|forum|stage|voice|thread|private|hide|lock|structure|layout|server (name|icon|setting)|permission|perms|overwrite|reorder/i
  },
  roles: {
    about: 'create, edit, delete and assign roles',
    match: /role|rôle|rank|colou?r|permission|perms|admin|\bmod\b|assign|promote|demote|structure/i
  },
  members: {
    about: 'list, warn, timeout, kick, ban, unban and rename members',
    match: /ban|kick|mute|time ?out|warn|avert|expuls|exclu|nick|renam|member|membre|user|who|fight|spam|stfu|raid|toxic|jail|pardon|<@!?\d+>/i
  },
  messages: {
    about: 'send, read, edit, delete, purge and pin messages',
    match: /messag|send|say|post|announce|annonce|envoi|purge|clear|clean|delete|suppr|pin|épingl|read|history|chat|fight|spam|edit|what (did|happened)|<#\d+>/i
  },
  roleMenus: {
    about: 'reaction roles and dropdown role menus',
    match: /react|role ?menu|menu|dropdown|self.?(assign|role)|pick.*role|emoji/i
  },
  expressions: {
    about: 'custom emojis, stickers and soundboard sounds',
    match: /emoji|émoji|sticker|soundboard|sound/i
  },
  integrations: {
    about: 'AutoMod rules, webhooks and integrations',
    match: /auto.?mod|webhook|integration|filter|banned word|blocked word|keyword/i
  },
  serverConfig: {
    about: 'welcome messages, auto-role, modmail, mod log, warning escalation, chatter and AI chat channel',
    match: /welcome|bienvenue|auto.?role|join|modmail|mod.?log|escalat|chatter|yap|ai channel|auto.?chat|config|setup|set up|setting/i
  }
};

const CORE = new Set([
  'finish', 'get_guild_snapshot', 'read_channel_history', 'get_channel_messages', 'list_members', 'list_roles', 'get_server_config'
]);
const ALWAYS_GROUPS = new Set(['memory', 'ai']);
const SMALL_TOOLSET = 25;

const groupOf = (name) => toolsRegistry.get(name)?.group;

/**
 * Track which tools one request is carrying. `tools` is the caller's permitted
 * list, so nothing here can widen access.
 */
export function createToolSelection(tools, requestText) {
  const active = new Set();
  const available = new Set(tools.map((t) => groupOf(t.function.name)).filter((g) => GROUPS[g]));
  const loadAll = tools.length <= SMALL_TOOLSET;
  for (const group of available) {
    if (loadAll || GROUPS[group].match.test(requestText)) active.add(group);
  }

  return {
    activate(groups) {
      const added = groups.filter((g) => available.has(g));
      added.forEach((g) => active.add(g));
      return added;
    },
    activateFor(toolName) {
      this.activate([groupOf(toolName)]);
    },
    list() {
      const picked = tools.filter(({ function: { name } }) => {
        const group = groupOf(name);
        return CORE.has(name) || ALWAYS_GROUPS.has(group) || active.has(group);
      });
      const missing = [...available].filter((g) => !active.has(g));
      if (missing.length > 0) {
        picked.push({
          type: 'function',
          function: {
            name: 'load_tools',
            description: `Load more tools for this request. Call this before saying you cannot do something. Groups: ${missing.map((g) => `${g} (${GROUPS[g].about})`).join('; ')}`,
            parameters: {
              type: 'object',
              properties: { groups: { type: 'array', items: { type: 'string', enum: missing } } },
              required: ['groups'],
              additionalProperties: false
            }
          }
        });
      }
      return picked;
    }
  };
}
