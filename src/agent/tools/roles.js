import { z } from 'zod';
import { getGuild } from '../../discord/client.js';
import { bitfieldToKeyNames, WHITELISTED_PERMISSIONS } from '../../discord/permissions.js';
import {
  createRoleOp,
  editRoleOp,
  deleteRoleOp,
  batchCreateRolesOp,
  batchEditRolesOp,
  batchDeleteRolesOp,
  assignMemberRoleOp,
  removeMemberRoleOp
} from '../../discord/ops.js';
import { registerTool, identifierSchema, permissionNameSchema, hexColorSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: list_roles (Read)
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'list_roles',
  description: 'Get an updated list of all server roles with their IDs, names, positions, colors, and key permissions.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async (_args, context = {}) => {
    try {
      const guild = await getGuild(context.guildId || null);
      const rolesCache = await guild.roles.fetch();
      const roles = rolesCache
        .map((r) => ({
          id: String(r.id),
          name: r.name,
          position: r.position,
          color: r.hexColor,
          hoist: r.hoist,
          keyPerms: bitfieldToKeyNames(r.permissions)
        }))
        .sort((a, b) => b.position - a.position);
      return { ok: true, result: { roles } };
    } catch (err) {
      return { ok: false, error: `Failed to list roles: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_role
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'create_role',
  description: 'Create a new server role with optional color, hoist, mentionable status, and whitelisted permissions.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Role name (1-100 chars)' },
      color: { type: 'string', description: 'Hex color string (e.g. "#FF5733")' },
      hoist: { type: 'boolean', description: 'Whether role is displayed separately in the member list' },
      mentionable: { type: 'boolean', description: 'Whether anyone can @mention this role' },
      permissions: {
        type: 'array',
        items: {
          type: 'string',
          enum: WHITELISTED_PERMISSIONS
        },
        description: 'Array of whitelisted permission name strings'
      }
    },
    required: ['name'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(1).max(100),
    color: hexColorSchema.optional(),
    hoist: z.boolean().optional(),
    mentionable: z.boolean().optional(),
    permissions: z.array(permissionNameSchema).optional()
  }),
  handler: async (args) => {
    try {
      const res = await createRoleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create role "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_role
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'edit_role',
  description: 'Edit properties and permissions of an existing role. Cannot edit roles higher than bot highest role.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      role_id: { type: 'string', description: 'ID or name of the role to edit' },
      name: { type: 'string', description: 'New role name (cannot rename @everyone)' },
      color: { type: 'string', description: 'Hex color string (e.g. "#5865F2")' },
      hoist: { type: 'boolean', description: 'Hoist in member sidebar' },
      mentionable: { type: 'boolean', description: 'Mentionable by all members' },
      permissions: {
        type: 'array',
        items: {
          type: 'string',
          enum: WHITELISTED_PERMISSIONS
        },
        description: 'Array of whitelisted permission names'
      }
    },
    required: ['role_id'],
    additionalProperties: false
  },
  schema: z.object({
    role_id: identifierSchema,
    name: z.string().min(1).max(100).optional(),
    color: hexColorSchema.optional(),
    hoist: z.boolean().optional(),
    mentionable: z.boolean().optional(),
    permissions: z.array(permissionNameSchema).optional()
  }),
  handler: async (args) => {
    try {
      const res = await editRoleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit role ${args.role_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_role (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'delete_role',
  description: 'Permanently delete a role.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      role_id: { type: 'string', description: 'ID or name of the role to delete' }
    },
    required: ['role_id'],
    additionalProperties: false
  },
  schema: z.object({
    role_id: identifierSchema
  }),
  handler: async (args) => {
    try {
      const res = await deleteRoleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete role ${args.role_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_edit_roles
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'batch_edit_roles',
  description: 'Edit properties (names, colors, hoist, mentionable, permissions) of multiple roles at once.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      roles: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            role_id: { type: 'string', description: 'Role ID or name' },
            name: { type: 'string' },
            color: { type: 'string' },
            hoist: { type: 'boolean' },
            mentionable: { type: 'boolean' },
            permissions: { type: 'array', items: { type: 'string' } }
          },
          required: ['role_id']
        },
        description: 'Array of role edits'
      }
    },
    required: ['roles'],
    additionalProperties: false
  },
  schema: z.object({
    roles: z.array(z.object({
      role_id: identifierSchema,
      name: z.string().min(1).max(100).optional(),
      color: hexColorSchema.optional(),
      hoist: z.boolean().optional(),
      mentionable: z.boolean().optional(),
      permissions: z.array(permissionNameSchema).optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchEditRolesOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch edit roles failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_delete_roles (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'batch_delete_roles',
  description: 'Delete multiple roles at once.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      role_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of role IDs (or names) to delete'
      }
    },
    required: ['role_ids'],
    additionalProperties: false
  },
  schema: z.object({
    role_ids: z.array(identifierSchema).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchDeleteRolesOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch delete roles failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: batch_create_roles
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'batch_create_roles',
  description: 'Create multiple server roles at once with optional colors, hoist, mentionable status, and permissions. Highly token efficient.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      roles: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Role name (1-100 chars)' },
            color: { type: 'string', description: 'Hex color string (e.g. "#FF5733")' },
            hoist: { type: 'boolean', description: 'Display separately in member list' },
            mentionable: { type: 'boolean', description: 'Mentionable by all members' },
            permissions: {
              type: 'array',
              items: { type: 'string', enum: WHITELISTED_PERMISSIONS },
              description: 'Array of whitelisted permission names'
            }
          },
          required: ['name']
        },
        description: 'Array of roles to create'
      }
    },
    required: ['roles'],
    additionalProperties: false
  },
  schema: z.object({
    roles: z.array(z.object({
      name: z.string().min(1).max(100),
      color: hexColorSchema.optional(),
      hoist: z.boolean().optional(),
      mentionable: z.boolean().optional(),
      permissions: z.array(permissionNameSchema).optional()
    })).min(1)
  }),
  handler: async (args, context) => {
    try {
      const res = await batchCreateRolesOp(args, context);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Batch create roles failed: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: assign_member_role
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'assign_member_role',
  description: 'Assign a role to a specific guild member.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      member_id: { type: 'string', description: 'ID, username, or nickname of the member' },
      role_id: { type: 'string', description: 'ID or name of the role to assign' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['member_id', 'role_id'],
    additionalProperties: false
  },
  schema: z.object({
    member_id: identifierSchema,
    role_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await assignMemberRoleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to assign role: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: remove_member_role
// -------------------------------------------------------------
registerTool({
  group: 'roles',
  name: 'remove_member_role',
  description: 'Remove a role from a specific guild member.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      member_id: { type: 'string', description: 'ID, username, or nickname of the member' },
      role_id: { type: 'string', description: 'ID or name of the role to remove' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['member_id', 'role_id'],
    additionalProperties: false
  },
  schema: z.object({
    member_id: identifierSchema,
    role_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await removeMemberRoleOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to remove role: ${err.message}` };
    }
  }
});
