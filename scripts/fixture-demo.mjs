import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PermissionsBitField, PermissionFlagsBits } from 'discord.js';
import { handlePrefixCommand } from '../src/discord/commands.js';
import { isImmune } from '../src/discord/moderator.js';
import { getToolsForMember, assertMemberToolAccess } from '../src/agent/tools.js';
import { addGuildWarning, getGuildWarnings, clearGuildWarnings } from '../src/util/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SETTINGS_FILE = path.resolve(__dirname, '../data/settings.json');
const settingsBackup = fs.existsSync(SETTINGS_FILE) ? fs.readFileSync(SETTINGS_FILE, 'utf8') : null;
process.on('exit', () => {
  try {
    if (settingsBackup === null) {
      if (fs.existsSync(SETTINGS_FILE)) fs.unlinkSync(SETTINGS_FILE);
    } else {
      fs.writeFileSync(SETTINGS_FILE, settingsBackup, 'utf8');
    }
  } catch { /* best effort restore */ }
});

function mockMember({ id = '200000000000000001', displayName = 'TestUser', perms = [] } = {}) {
  const bitfield = new PermissionsBitField(perms.map((p) => PermissionFlagsBits[p]));
  return {
    id,
    displayName,
    user: { id, username: displayName.toLowerCase(), bot: false },
    permissions: bitfield,
    roles: { highest: { id: '300000000000000001', name: 'MockRole', position: 5 } }
  };
}

function mockGuild() {
  return {
    id: '100000000000000001',
    name: 'Fixture Guild',
    ownerId: '900000000000000099',
    roles: { fetch: async () => new Map(), cache: new Map() },
    channels: { fetch: async () => new Map(), cache: new Map() },
    members: { search: async () => new Map(), fetch: async () => null, cache: new Map() }
  };
}

const mockClient = { ws: { ping: 42 }, user: { id: '999999999999999999' } };

function line(text = '') {
  console.log(text);
}

function replyText(reply) {
  if (!reply) return '(no reply)';
  if (reply.content) return reply.content.split('\n').slice(0, 3).join(' / ');
  if (reply.embeds?.length > 0) return `[embed] ${reply.embeds[0].data?.title || 'untitled'}`;
  if (reply.files?.length > 0) return `[file] ${reply.files[0].name || 'attachment'}`;
  return '(empty reply)';
}

async function runCommand(content, perms = []) {
  let replyData = null;
  const mem = mockMember({ perms });
  const msg = {
    content,
    author: mem.user,
    member: mem,
    guild: mockGuild(),
    createdTimestamp: Date.now() - 25,
    reply: async (data) => {
      replyData = typeof data === 'string' ? { content: data } : data;
      return data;
    }
  };
  const result = await handlePrefixCommand(msg, mockClient);
  line(`> ${content}`);
  line(`  handled=${result}  ${replyText(replyData)}`);
}

line('bobby-bot fixture demo');
line('discord connection: off (in-memory mocks, no tokens)');
line('');

await runCommand('!ping');
await runCommand('!math (20 * 5) + Math.sqrt(100)');
await runCommand('!choose apple | orange');
await runCommand('!help mod');
await runCommand('!ask what are the server rules?');
line('');

const guild = mockGuild();
const regular = mockMember({ id: '200000000000000011', displayName: 'RegularJoe', perms: ['SendMessages', 'ViewChannel', 'ReadMessageHistory'] });
const mod = mockMember({ id: '200000000000000012', displayName: 'ModMoe', perms: ['SendMessages', 'ViewChannel', 'ReadMessageHistory', 'ModerateMembers', 'ManageMessages'] });
line('permission-gated AI tools');
line(`  regular member: ${getToolsForMember(regular, guild).length} tools`);
line(`  moderator: ${getToolsForMember(mod, guild).length} tools`);
line(`  regular + timeout_member: ${assertMemberToolAccess(regular, guild, 'timeout_member').error}`);
line('');

line('automod immunity');
line(`  admin isImmune=${isImmune(mockMember({ perms: ['Administrator'] }), guild)}`);
line(`  member isImmune=${isImmune(regular, guild)}`);
line('');

const gid = 'fixture_guild_warn';
const mid = 'fixture_member_warn';
clearGuildWarnings(gid, mid);
addGuildWarning(gid, mid, { reason: 'Spamming links', moderatorId: 'mod_123' });
addGuildWarning(gid, mid, { reason: 'Inappropriate language', moderatorId: 'mod_123' });
const warns = getGuildWarnings(gid, mid);
line(`warnings: stored=${warns.length} latest="${warns[warns.length - 1].reason}"`);
line(`warnings: cleared=${clearGuildWarnings(gid, mid)}`);
