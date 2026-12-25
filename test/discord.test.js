import { startFakeModel, makeGuild, makeMessage, makeRole, id, perms, settle } from './helpers.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { AuditLogEvent, Collection, GatewayIntentBits, MessageFlags } from 'discord.js';
import { BASE_INTENTS, PRIVILEGED_INTENTS, fetchAllReactors, handleReaction, resolveGiveaway } from '../src/discord/client.js';
import { handlePrefixCommand } from '../src/discord/commands.js';
import { handleDirectMessage, handleModmailPick } from '../src/discord/modmail.js';
import { auditEntryToAction } from '../src/discord/modlog.js';
import { escalationStepFor } from '../src/discord/warnings.js';
import { buildSlashCommands, handleSlashInteraction } from '../src/discord/slash.js';
import { setCachedBotOwnerId } from '../src/agent/tools.js';
import * as storage from '../src/util/storage.js';

const model = await startFakeModel();
after(() => model.close());
const textOf = (payload) => (typeof payload === 'string' ? payload : payload?.content || '');

test('Bobby subscribes to direct messages', () => {
  for (const intents of [PRIVILEGED_INTENTS, BASE_INTENTS]) assert.ok(intents.includes(GatewayIntentBits.DirectMessages));
});

test('starboard posts once when stars arrive together, then updates', async () => {
  const guild = makeGuild(510);
  const board = guild.addChannel(610, 'starboard');
  let edits = 0;
  board.messages.fetch = async () => ({ id: id(9001), edit: async () => { edits++; } });
  storage.setGuildStarboard(guild.id, { channelId: board.id, threshold: 2 });
  const message = {
    id: id(55), guild, url: 'https://discord.com/x', content: 'hi', channelId: id(611),
    createdTimestamp: Date.now(), attachments: new Collection()
  };
  const star = (count) => handleReaction({ user: { id: id(99) } }, { emoji: { name: '⭐', id: null }, count, message }, { id: id(2), bot: false }, true);
  await star(1);
  assert.equal(board.sent.length, 0);
  await Promise.all([star(2), star(3)]);
  assert.equal(board.sent.length, 1);
  assert.equal(edits, 1);
});

function makeGiveaway(guildNumber, reactorCount) {
  const guild = makeGuild(guildNumber);
  const channel = guild.addChannel(guildNumber + 100, 'giveaways');
  const users = Array.from({ length: reactorCount }, (_, n) => ({ id: id(20_000 + n), bot: n === 0 }));
  const reaction = {
    users: {
      fetch: async ({ limit, after: last }) => {
        const start = last ? users.findIndex((u) => u.id === last) + 1 : 0;
        return new Collection(users.slice(start, start + limit).map((u) => [u.id, u]));
      }
    }
  };
  channel.messages.fetch = async () => ({ reactions: { cache: new Map([['🎉', reaction]]) }, edit: async () => {} });
  const entry = { guildId: guild.id, channelId: channel.id, messageId: id(70), prize: 'Nitro', winnersCount: 1, endsAt: Date.now() };
  storage.addGuildGiveaway(guild.id, entry.messageId, entry);
  return { guild, reaction, entry, client: { guilds: { fetch: async () => guild } } };
}

test('giveaways count every entrant and rerolls exclude earlier winners', async () => {
  const { client, entry, reaction } = makeGiveaway(520, 251);
  assert.equal((await fetchAllReactors(reaction)).length, 251);
  assert.equal((await resolveGiveaway(client, entry)).length, 1);
  const ended = { ...entry, winners: Array.from({ length: 249 }, (_, n) => id(20_001 + n)) };
  assert.deepEqual(await resolveGiveaway(client, ended, { reroll: true }), [id(20_250)]);
});

test('an outage leaves the giveaway pending', async () => {
  const { guild, entry } = makeGiveaway(521, 3);
  const client = { guilds: { fetch: async () => { throw new Error('503'); } } };
  assert.equal(await resolveGiveaway(client, entry), null);
  assert.ok(storage.getAllPendingGiveaways().some((g) => g.guildId === guild.id));
});

test('modmail asks which server, delivers the pending DM, and rate-limits', async () => {
  model.reply = () => ({ role: 'assistant', content: '{"severity":"Low","category":"Other","summary":"s","recommendedAction":"r"}' });
  const guilds = [makeGuild(530), makeGuild(531)];
  const staff = guilds.map((guild, n) => {
    const channel = guild.addChannel(630 + n, 'staff');
    storage.setGuildModmail(guild.id, { enabled: true, channelId: channel.id });
    return channel;
  });
  const members = guilds.map((guild) => guild.addMember(40));
  const client = { guilds: { cache: new Collection(guilds.map((g) => [g.id, g])) } };
  const replies = [];
  const dm = (content) => handleDirectMessage(
    { content, author: members[0].user, attachments: new Collection(), reply: async (p) => { replies.push(p); } }, client
  );
  await dm('help me');
  assert.equal(replies[0].components.length, 1);
  assert.equal(staff[0].sent.length + staff[1].sent.length, 0);

  const edits = [];
  await handleModmailPick({ user: members[0].user, values: [guilds[1].id], deferUpdate: async () => {}, editReply: async (p) => edits.push(p) }, client);
  assert.equal(staff[0].sent.length, 0);
  assert.equal(staff[1].sent[0].embeds[0].data.description, 'help me');
  assert.match(edits[0].content, /delivered/);

  await dm('and another');
  assert.equal(staff[1].sent.length, 2);
  for (let n = 0; n < 5; n++) await dm('spam');
  assert.equal(staff[1].sent.length, 4);
  assert.equal(replies.filter((r) => /Slow down/.test(r.content)).length, 1);
});

test('escalation steps', () => {
  const steps = [{ warnings: 3, action: 'timeout', minutes: 60 }, { warnings: 5, action: 'kick' }];
  const at = (count, enabled = true) => escalationStepFor(count, { enabled, steps })?.action;
  assert.deepEqual([at(2), at(3), at(4), at(5), at(6), at(3, false)], [undefined, 'timeout', undefined, 'kick', 'kick', undefined]);
});

test('!warn escalates, logs both actions, and respects hierarchy', async () => {
  const guild = makeGuild(540);
  const channel = guild.addChannel(640, 'general');
  const log = guild.addChannel(641, 'log');
  const mod = guild.addMember(41, 5, 'ModerateMembers');
  const target = guild.addMember(42, 1);
  const senior = guild.addMember(43, 9);
  storage.setGuildModLog(guild.id, log.id);
  const warn = async (who) => {
    const message = makeMessage(`!warn <@${who.id}> being loud`, { member: mod, channel, users: [who] });
    await handlePrefixCommand(message, message.client);
    return textOf(message.replies[0]);
  };
  await warn(target);
  await warn(target);
  assert.equal(target.calls.length, 0);
  assert.match(await warn(target), /Timed out automatically/);
  assert.deepEqual(target.calls[0].slice(0, 2), ['timeout', 60 * 60_000]);
  assert.equal(log.sent.length, 4);
  assert.match(await warn(senior), /hierarchy/);
  assert.equal(storage.getGuildWarnings(guild.id, senior.id).length, 0);
});

test('audit log entries by staff become mod-log records', () => {
  const ban = auditEntryToAction({ action: AuditLogEvent.MemberBanAdd, targetType: 'User', targetId: id(5), executorId: id(6), reason: 'spam' });
  assert.equal(ban.action, 'Ban');
  assert.equal(ban.target.id, id(5));
  const update = (change) => auditEntryToAction({ action: AuditLogEvent.MemberUpdate, targetType: 'User', targetId: id(5), changes: [change] });
  assert.equal(update({ key: 'nick', new: 'x' }), null);
  assert.equal(update({ key: 'communication_disabled_until', new: '2030-01-01T00:00:00Z' }).action, 'Timeout');
  assert.equal(update({ key: 'communication_disabled_until' }).action, 'Untimeout');
});

test('tickets: one per user, visible to mod roles but not to everyone', async () => {
  const guild = makeGuild(550);
  const channel = guild.addChannel(650, 'general');
  const user = guild.addMember(44);
  const modRole = makeRole(250, 'Mods', 5, 'ModerateMembers');
  const plainRole = makeRole(251, 'Blue', 1);
  for (const role of [modRole, plainRole]) guild.roles.cache.set(role.id, role);
  const created = [];
  guild.channels.create = async (options) => {
    created.push(options);
    await settle(5);
    return guild.addChannel(651, options.name);
  };
  const open = () => {
    const message = makeMessage('!ticket help', { member: user, channel });
    return handlePrefixCommand(message, message.client).then(() => message);
  };
  await Promise.all([open(), open()]);
  assert.match(textOf((await open()).replies[0]), /already have an open ticket/);
  assert.equal(created.length, 1);
  const allowed = created[0].permissionOverwrites.filter((o) => o.allow).map((o) => o.id);
  assert.ok(allowed.includes(modRole.id) && allowed.includes(user.id) && !allowed.includes(plainRole.id));
});

test('!apiconfig never leaves a key in the channel', async () => {
  const guild = makeGuild(560);
  const channel = guild.addChannel(660, 'general');
  const owner = guild.addMember(77, 9);
  setCachedBotOwnerId(owner.id);
  const send = async (canDelete) => {
    const message = makeMessage('!apiconfig key sk-secret-value model m', { member: owner, channel });
    if (!canDelete) message.delete = async () => { throw new Error('Missing Permissions'); };
    await handlePrefixCommand(message, message.client);
    return message;
  };
  await send(false);
  assert.equal(storage.getGuildConfig(guild.id).ai_config?.apiKey, undefined);
  assert.match(textOf(channel.sent[0]), /did \*\*not\*\* save/);
  const message = await send(true);
  assert.ok(message.deleted);
  assert.equal(message.replies.length, 0, 'replying to a deleted message fails');
  assert.equal(storage.getGuildConfig(guild.id).ai_config.apiKey, 'sk-secret-value');
  assert.doesNotMatch(JSON.stringify(channel.sent), /sk-secret/);
});

test('slash command definitions are valid', () => {
  const commands = buildSlashCommands(); // throws on anything Discord's builders reject
  assert.ok(commands.length > 30 && commands.length <= 100);
  assert.ok(commands.every((c) => c.contexts.length === 1 && c.contexts[0] === 0));
  const permissionOf = (name) => commands.find((c) => c.name === name).default_member_permissions;
  assert.equal(permissionOf('ban'), String(perms('BanMembers').bitfield));
  assert.equal(permissionOf('ping'), undefined);
});

function makeInteraction(commandName, { member, channel, options = {}, sub }) {
  const log = [];
  const respond = (kind) => async (payload) => { log.push([kind, payload]); return { id: id(9500 + log.length) }; };
  return {
    log, commandName, guild: channel.guild, channel, channelId: channel.id, member, user: member.user, id: id(8001),
    createdTimestamp: Date.now(), client: {},
    isModalSubmit: () => false,
    options: {
      get: (name) => (name in options ? { value: options[name] } : null),
      getUser: (name) => options[name]?.user || null,
      getMember: (name) => options[name] || null,
      getChannel: (name) => options[name] || null,
      getSubcommand: () => sub
    },
    deferReply: respond('defer'), editReply: respond('edit'), followUp: respond('followUp'), reply: respond('reply'), showModal: respond('modal')
  };
}

test('slash commands run the same handlers and permission checks', async () => {
  const guild = makeGuild(570);
  const channel = guild.addChannel(670, 'general');
  const mod = guild.addMember(45, 5, 'ModerateMembers');
  const target = guild.addMember(46, 1);
  const client = { user: { id: id(99) }, ws: { ping: 1 } };
  const run = async (name, setup) => {
    const interaction = makeInteraction(name, { member: mod, channel, ...setup });
    await handleSlashInteraction(interaction, client);
    return interaction.log;
  };

  await run('timeout', { options: { member: target, minutes: 5, reason: 'calm down' } });
  assert.deepEqual(target.calls[0], ['timeout', 300_000, 'calm down']);

  const denied = await run('ban', { options: { member: target } });
  assert.match(denied.at(-1)[1].content, /BanMembers/);
  assert.equal(target.calls.length, 1);

  const ping = await run('ping', {});
  assert.equal(ping[0][1].flags, MessageFlags.Ephemeral);
  assert.deepEqual(ping.map(([kind]) => kind), ['defer', 'edit']);

  const admin = guild.addMember(47, 9, 'Administrator');
  await run('escalation', { member: admin, sub: 'set', options: { warnings: 5, action: 'ban' } });
  assert.deepEqual(storage.getGuildEscalation(guild.id).steps.at(-1), { warnings: 5, action: 'ban' });

  const said = await run('say', { member: admin, options: { message: 'hello there' } });
  assert.equal(channel.sent.at(-1).content, 'hello there');
  assert.equal(said.at(-1)[1].content, 'Done.');
});

test('edits of a private slash reply go through the interaction', async () => {
  const guild = makeGuild(571);
  const channel = guild.addChannel(671, 'general');
  const interaction = makeInteraction('summarize', { member: guild.addMember(48), channel });
  await handleSlashInteraction(interaction, { user: { id: id(99) } });
  assert.match(interaction.log.at(-1)[1].content, /No text messages/);
  assert.ok(interaction.log.at(-1)[1].message);
});

test('/ask reaches the agent', async () => {
  const guild = makeGuild(572);
  const channel = guild.addChannel(672, 'general');
  model.reply = () => ({ role: 'assistant', content: 'yo' });
  const interaction = makeInteraction('ask', { member: guild.addMember(49), channel, options: { prompt: 'sup' } });
  await handleSlashInteraction(interaction, { user: { id: id(99) } });
  assert.equal(interaction.log.at(-1)[1].content, 'yo');
  assert.match(JSON.stringify(model.requests.at(-1).messages), /sup/);
});

test('/apiconfig opens a modal for the bot owner only', async () => {
  const guild = makeGuild(573);
  const channel = guild.addChannel(673, 'general');
  const owner = guild.addMember(78, 9);
  setCachedBotOwnerId(owner.id);
  const open = async (member) => {
    const interaction = makeInteraction('apiconfig', { member, channel });
    await handleSlashInteraction(interaction, {});
    return interaction.log.map(([kind]) => kind);
  };
  assert.deepEqual(await open(owner), ['modal']);
  assert.deepEqual(await open(guild.addMember(50, 5, 'Administrator')), ['reply']);

  const submit = async (member, fields) => {
    const interaction = {
      ...makeInteraction(null, { member, channel }), isModalSubmit: () => true, customId: 'bobby_apiconfig',
      fields: { getTextInputValue: (key) => fields[key] || '' }
    };
    await handleSlashInteraction(interaction, {});
    return interaction.log.at(-1)[1].content;
  };
  assert.match(await submit(guild.addMember(51), { apiKey: 'evil' }), /Only the Bot Owner/);
  assert.match(await submit(owner, { baseURL: 'https://127.0.0.1/v1' }), /Invalid base URL/);
  assert.doesNotMatch(await submit(owner, { apiKey: 'sk-modal-key' }), /sk-modal/);
  assert.equal(storage.getGuildConfig(guild.id).ai_config.apiKey, 'sk-modal-key');
});
