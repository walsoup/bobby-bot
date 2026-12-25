import { z } from 'zod';
import { WHITELISTED_PERMISSIONS } from '../../discord/permissions.js';

// Flexible snowflake or identifier schema (allows numeric snowflakes or name lookups)
export const identifierSchema = z.string().min(1).max(100);

export const permissionNameSchema = z.enum(WHITELISTED_PERMISSIONS);
export const hexColorSchema = z.string().regex(/^#([A-Fa-f0-9]{6})$/, 'Color must be a 6-digit hex string like #FF5733');

/**
 * Tool registry holding all tool definitions.
 */
export const toolsRegistry = new Map();

export function registerTool(toolDef) {
  toolsRegistry.set(toolDef.name, toolDef);
}
