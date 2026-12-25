import { setGuildMemory, deleteGuildMemory } from '../../util/storage.js';
import { resolveDefaultMemoryScope } from '../../agent/tools.js';
import { isOwnerAdminOrManageGuild, visibleMemoriesForCaller } from './shared.js';

export async function handleMemoryCommand({ message, client, cmd, rest }) {
  // !remember / ?remember / !save / ?save [--staff] <key> <value>
  if (cmd === 'remember' || cmd === 'save') {
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can save server memories.' });
      return true;
    }
    let memoryRest = rest;
    let explicitScope = null;
    if (memoryRest === '--staff' || memoryRest.startsWith('--staff ')) {
      explicitScope = 'staff';
      memoryRest = memoryRest.slice('--staff'.length).trim();
    } else if (memoryRest.startsWith('staff:')) {
      explicitScope = 'staff';
      memoryRest = memoryRest.slice('staff:'.length).trim();
    } else if (memoryRest.startsWith('--public ')) {
      explicitScope = 'public';
      memoryRest = memoryRest.slice('--public'.length).trim();
    }
    const parts = memoryRest.split(/\s+/).filter(Boolean);
    if (parts.length < 2) {
      await message.reply({ content: 'Usage: `!remember [--staff] <key> <value>` (e.g. `!remember ip play.example.com`)' });
      return true;
    }
    const key = parts[0];
    const val = memoryRest.slice(key.length).trim();
    const scope = explicitScope || resolveDefaultMemoryScope({ channel: message.channel, guild: message.guild });
    setGuildMemory(message.guild.id, key, val, { scope, channelId: message.channel?.id || undefined });
    await message.reply({ content: `Remembered **${key.toLowerCase()}**: "${val}"${scope === 'staff' ? ' *(staff-only)*' : ''}` });
    return true;
  }

  // !recall / ?recall / !memory / ?memory [key]
  if (cmd === 'recall' || cmd === 'memory') {
    const memories = visibleMemoriesForCaller(message.guild.id, message.member, message.guild);
    if (!rest) {
      const keys = Object.keys(memories);
      if (keys.length === 0) {
        await message.reply({ content: 'No memories saved yet. Add some with `!remember <key> <value>`.' });
      } else {
        await message.reply({ content: `**Saved Memory Keys (${keys.length}):** \`${keys.join('`, `')}\`\nUse \`!recall <key>\` to view one.` });
      }
      return true;
    }
    const q = rest.trim().toLowerCase();
    if (memories[q]) {
      await message.reply({ content: `**${q}:** ${memories[q]}` });
    } else {
      const matched = Object.entries(memories).filter(([k, v]) => k.includes(q) || v.toLowerCase().includes(q));
      if (matched.length > 0) {
        const text = matched.map(([k, v]) => `• **${k}**: ${v}`).join('\n');
        await message.reply({ content: `**Matches for "${rest}":**\n${text}` });
      } else {
        await message.reply({ content: `No memory found matching "${rest}". Use \`!memories\` to see all keys.` });
      }
    }
    return true;
  }

  // !memories / ?memories / !listmemories
  if (cmd === 'memories' || cmd === 'listmemories') {
    const memories = visibleMemoriesForCaller(message.guild.id, message.member, message.guild);
    const keys = Object.keys(memories);
    if (keys.length === 0) {
      await message.reply({ content: 'No memories saved yet. Add some with `!remember <key> <value>`.' });
    } else {
      const list = keys.map((k) => `• **${k}**: ${memories[k].slice(0, 80)}`).join('\n');
      await message.reply({ content: `**Server Memories (${keys.length}):**\n${list}` });
    }
    return true;
  }

  // !forget / ?forget <key>
  if (cmd === 'forget') {
    if (!isOwnerAdminOrManageGuild(message.member, message.guild, client)) {
      await message.reply({ content: 'Only the Server Owner or an Administrator can delete server memories.' });
      return true;
    }
    if (!rest) {
      await message.reply({ content: 'Usage: `!forget <key>`' });
      return true;
    }
    const res = deleteGuildMemory(message.guild.id, rest);
    if (res.deleted) {
      await message.reply({ content: `Deleted memory for **${res.key}**.` });
    } else {
      await message.reply({ content: `Key "${rest}" was not found in memory.` });
    }
    return true;
  }

  return false;
}
