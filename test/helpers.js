import './setup.js';
import http from 'node:http';
import { Collection, PermissionFlagsBits, PermissionsBitField } from 'discord.js';

export const id = (n) => String(100000000000000000n + BigInt(n));
export const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
export const perms = (...names) => new PermissionsBitField(names.map((name) => PermissionFlagsBits[name]));

/** Local OpenAI-compatible server. `reply(request, callNumber)` returns the assistant message. */
export async function startFakeModel() {
  const requests = [];
  const model = { requests, reply: () => ({ role: 'assistant', content: 'ok' }) };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const parsed = JSON.parse(body);
      requests.push(parsed);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        id: 'x', object: 'chat.completion',
        choices: [{ index: 0, message: model.reply(parsed, requests.length), finish_reason: 'stop' }]
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  model.close = () => { server.closeAllConnections(); server.close(); };
  return model;
}

export const toolCall = (name, args = {}, callId = `call_${name}`) => ({
  id: callId, type: 'function', function: { name, arguments: JSON.stringify(args) }
});
export const callTools = (...calls) => ({ role: 'assistant', content: null, tool_calls: calls });

export function makeRole(n, name, position, ...permissionNames) {
  return { id: id(n), name, position, permissions: perms(...permissionNames), managed: false };
}

export function makeChannel(n, name, guild) {
  const sent = [];
  const channel = {
    id: id(n), name, guild, sent,
    isTextBased: () => true,
    permissionsFor: () => perms('ViewChannel', 'ReadMessageHistory', 'SendMessages', 'EmbedLinks'),
    sendTyping: async () => {},
    send: async (payload) => {
      sent.push(payload);
      return { id: id(9000 + sent.length), edit: async () => {}, delete: async () => {} };
    },
    messages: { fetch: async () => new Collection() }
  };
  return channel;
}

export function makeGuild(n, { ownerId = id(1) } = {}) {
  const collectionManager = (cache) => ({
    cache,
    fetch: async (key) => (key ? cache.get(String(key)) || Promise.reject(new Error('Unknown')) : cache)
  });
  const guild = {
    id: id(n), name: `Guild ${n}`, ownerId,
    channels: collectionManager(new Collection()),
    roles: collectionManager(new Collection()),
    members: collectionManager(new Collection()),
    emojis: collectionManager(new Collection())
  };
  guild.roles.everyone = makeRole(n, '@everyone', 0);
  guild.addChannel = (num, name) => {
    const channel = makeChannel(num, name, guild);
    guild.channels.cache.set(channel.id, channel);
    return channel;
  };
  guild.addMember = (num, position = 0, ...permissionNames) => {
    const calls = [];
    const user = {
      id: id(num), username: `user${num}`, tag: `user${num}`, bot: false,
      displayAvatarURL: () => 'https://cdn.discordapp.com/a.png'
    };
    const act = (name) => async (...args) => { calls.push([name, ...args]); };
    const member = {
      id: user.id, user, guild, displayName: user.username, calls, permissions: perms(...permissionNames),
      roles: { highest: { position }, cache: new Collection() },
      moderatable: true, kickable: true, bannable: true,
      timeout: act('timeout'), kick: act('kick'), ban: act('ban')
    };
    guild.members.cache.set(member.id, member);
    return member;
  };
  return guild;
}

export function makeMessage(content, { member, channel, users = [], channels = [] }) {
  const replies = [];
  const message = {
    id: id(8000), content, guild: channel.guild, channel, member, author: member.user, replies,
    client: { user: { id: id(99) } }, createdTimestamp: Date.now(), deleted: false,
    attachments: new Collection(), embeds: [], reference: null,
    mentions: {
      users: new Collection(users.map((m) => [m.id, m.user])),
      members: new Collection(users.map((m) => [m.id, m])),
      channels: new Collection(channels.map((c) => [c.id, c]))
    },
    delete: async () => { message.deleted = true; },
    reply: async (payload) => { replies.push(payload); return { edit: async () => {} }; }
  };
  return message;
}
