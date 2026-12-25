import { handleGeneralCommand } from './commands/general.js';
import { handleMemoryCommand } from './commands/memory.js';
import { handleConfigCommand } from './commands/config.js';
import { handleAiCommand } from './commands/ai.js';
import { handleCommunityCommand } from './commands/community.js';
import { handleModerationCommand } from './commands/moderation.js';
import { handleServerCommand } from './commands/server.js';
import { handleGamesCommand } from './commands/games.js';

export { validateExternalBaseURL } from '../agent/config.js';
export { sanitizeErrorForDiscord } from '../util/log.js';

const COMMAND_GROUPS = [
  handleGeneralCommand,
  handleMemoryCommand,
  handleConfigCommand,
  handleAiCommand,
  handleCommunityCommand,
  handleModerationCommand,
  handleServerCommand,
  handleGamesCommand
];

/**
 * Handle instant prefix commands (! or ?).
 * Returns:
 * - true: command handled instantly
 * - 'ROUTE_TO_AGENT': command was !ask or !bobby, route to agent loop
 * - false: not a recognized command
 */
export async function handlePrefixCommand(message, client) {
  const content = (message.content || '').trim();
  if (!message.guild) {
    return false;
  }
  if (!content.startsWith('!') && !content.startsWith('?')) {
    return false;
  }

  const prefix = content[0];
  const withoutPrefix = content.slice(1).trim();
  if (!withoutPrefix) return false;

  const args = withoutPrefix.split(/\s+/);
  const cmd = args[0].toLowerCase();
  const rest = withoutPrefix.slice(cmd.length).trim();

  const context = { message, client, cmd, args, rest };
  for (const handleGroup of COMMAND_GROUPS) {
    const result = await handleGroup(context);
    if (result) return result;
  }
  return false;
}
