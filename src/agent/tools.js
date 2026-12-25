// Public entry point for Bobby's tool system. Importing the feature modules
// registers their tools; the registry keeps insertion order.
import './tools/channels.js';
import './tools/roles.js';
import './tools/messages.js';
import './tools/members.js';
import './tools/expressions.js';
import './tools/integrations.js';
import './tools/serverConfig.js';
import './tools/memory.js';
import './tools/ai.js';
import './tools/roleMenus.js';

export { toolsRegistry, identifierSchema } from './tools/registry.js';
export { resolveDefaultMemoryScope } from './tools/memory.js';
export { safeEvaluateMath } from '../util/math.js';
export * from './tools/access.js';
