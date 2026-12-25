import { z } from 'zod';
import {
  listEmojisOp,
  createEmojiOp,
  editEmojiOp,
  deleteEmojiOp,
  listStickersOp,
  createStickerOp,
  editStickerOp,
  deleteStickerOp,
  listSoundboardSoundsOp,
  createSoundboardSoundOp,
  editSoundboardSoundOp,
  deleteSoundboardSoundOp
} from '../../discord/ops.js';
import { registerTool, identifierSchema } from './registry.js';

// -------------------------------------------------------------
// Tool: list_emojis (Read)
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'list_emojis',
  description: 'List all custom emojis in the server with IDs, names, animated flags, and URLs.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async () => {
    try {
      const res = await listEmojisOp();
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list emojis: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_emoji
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'create_emoji',
  description: 'Upload and create a new custom emoji for the server from an image URL or data URI.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Emoji name (2-32 alphanumeric/underscore characters)' },
      image: { type: 'string', description: 'HTTPS image URL or base64 data URI (PNG, JPEG, GIF)' },
      roles: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional list of role IDs or names allowed to use this emoji'
      },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['name', 'image'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(2).max(32),
    image: z.string().min(1),
    roles: z.array(identifierSchema).optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await createEmojiOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create emoji "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_emoji
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'edit_emoji',
  description: 'Edit a custom emoji\'s name or restricted roles.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      emoji_id: { type: 'string', description: 'ID or current name of the emoji' },
      name: { type: 'string', description: 'New emoji name (2-32 chars)' },
      roles: {
        type: 'array',
        items: { type: 'string' },
        description: 'List of role IDs/names allowed to use this emoji'
      },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['emoji_id'],
    additionalProperties: false
  },
  schema: z.object({
    emoji_id: identifierSchema,
    name: z.string().min(2).max(32).optional(),
    roles: z.array(identifierSchema).optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await editEmojiOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit emoji ${args.emoji_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_emoji (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'delete_emoji',
  description: 'Permanently delete a custom emoji.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      emoji_id: { type: 'string', description: 'ID or name of the emoji to delete' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['emoji_id'],
    additionalProperties: false
  },
  schema: z.object({
    emoji_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await deleteEmojiOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete emoji ${args.emoji_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_stickers (Read)
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'list_stickers',
  description: 'List all custom stickers in the server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async () => {
    try {
      const res = await listStickersOp();
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list stickers: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_sticker
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'create_sticker',
  description: 'Create a new custom sticker for the server (PNG, APNG, Lottie).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Sticker name (2-30 chars)' },
      file: { type: 'string', description: 'HTTPS file URL or data URI' },
      tags: { type: 'string', description: 'Related emoji string (e.g. "👍" or "wave")' },
      description: { type: 'string', description: 'Description of the sticker (max 100 chars)' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['name', 'file', 'tags'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(2).max(30),
    file: z.string().min(1),
    tags: z.string().min(1),
    description: z.string().max(100).optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await createStickerOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create sticker "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_sticker
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'edit_sticker',
  description: 'Edit a custom sticker\'s name, description, or tags.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      sticker_id: { type: 'string', description: 'ID or name of the sticker' },
      name: { type: 'string', description: 'New sticker name (2-30 chars)' },
      description: { type: 'string', description: 'New description (max 100 chars)' },
      tags: { type: 'string', description: 'New related emoji tags' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['sticker_id'],
    additionalProperties: false
  },
  schema: z.object({
    sticker_id: identifierSchema,
    name: z.string().min(2).max(30).optional(),
    description: z.string().max(100).optional(),
    tags: z.string().optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await editStickerOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit sticker ${args.sticker_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_sticker (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'delete_sticker',
  description: 'Permanently delete a custom sticker.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      sticker_id: { type: 'string', description: 'ID or name of the sticker to delete' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['sticker_id'],
    additionalProperties: false
  },
  schema: z.object({
    sticker_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await deleteStickerOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete sticker ${args.sticker_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: list_soundboard_sounds (Read)
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'list_soundboard_sounds',
  description: 'List all custom soundboard sounds in the server.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  schema: z.looseObject({}),
  handler: async () => {
    try {
      const res = await listSoundboardSoundsOp();
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to list soundboard sounds: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: create_soundboard_sound
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'create_soundboard_sound',
  description: 'Upload and create a new custom soundboard sound for the guild (MP3/OGG audio up to 512KB).',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Sound name (2-32 chars)' },
      sound: { type: 'string', description: 'Audio file HTTPS URL or base64 data URI' },
      volume: { type: 'number', description: 'Default playback volume (0.0 to 1.0, default 1.0)' },
      emoji_name: { type: 'string', description: 'Unicode emoji string (e.g. "👏")' },
      emoji_id: { type: 'string', description: 'Custom emoji ID' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['name', 'sound'],
    additionalProperties: false
  },
  schema: z.object({
    name: z.string().min(2).max(32),
    sound: z.string().min(1),
    volume: z.number().min(0).max(1).optional(),
    emoji_name: z.string().optional(),
    emoji_id: identifierSchema.optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await createSoundboardSoundOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to create soundboard sound "${args.name}": ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: edit_soundboard_sound
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'edit_soundboard_sound',
  description: 'Edit a soundboard sound\'s name, volume, or associated emoji.',
  destructive: false,
  parameters: {
    type: 'object',
    properties: {
      sound_id: { type: 'string', description: 'ID or name of the soundboard sound' },
      name: { type: 'string', description: 'New sound name (2-32 chars)' },
      volume: { type: 'number', description: 'New volume (0.0 to 1.0)' },
      emoji_name: { type: 'string', description: 'Unicode emoji string' },
      emoji_id: { type: 'string', description: 'Custom emoji ID' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['sound_id'],
    additionalProperties: false
  },
  schema: z.object({
    sound_id: identifierSchema,
    name: z.string().min(2).max(32).optional(),
    volume: z.number().min(0).max(1).optional(),
    emoji_name: z.string().nullable().optional(),
    emoji_id: identifierSchema.nullable().optional(),
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await editSoundboardSoundOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to edit soundboard sound ${args.sound_id}: ${err.message}` };
    }
  }
});

// -------------------------------------------------------------
// Tool: delete_soundboard_sound (Destructive)
// -------------------------------------------------------------
registerTool({
  group: 'expressions',
  name: 'delete_soundboard_sound',
  description: 'Permanently delete a soundboard sound.',
  destructive: true,
  parameters: {
    type: 'object',
    properties: {
      sound_id: { type: 'string', description: 'ID or name of the sound to delete' },
      reason: { type: 'string', description: 'Audit log reason' }
    },
    required: ['sound_id'],
    additionalProperties: false
  },
  schema: z.object({
    sound_id: identifierSchema,
    reason: z.string().optional()
  }),
  handler: async (args) => {
    try {
      const res = await deleteSoundboardSoundOp(args);
      return { ok: true, result: res };
    } catch (err) {
      return { ok: false, error: `Failed to delete soundboard sound ${args.sound_id}: ${err.message}` };
    }
  }
});
