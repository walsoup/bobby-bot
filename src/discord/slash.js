import {
  ActionRowBuilder,
  ChannelType,
  Collection,
  InteractionContextType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits as P,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle
} from 'discord.js';
import { handlePrefixCommand } from './commands.js';
import { applyAIConfig } from './commands/config.js';
import { handleBotInteraction } from './moderator.js';
import { isBotOwner } from '../agent/tools.js';
import { log } from '../util/log.js';

const API_MODAL_ID = 'bobby_apiconfig';

// Option shorthands: [type, name, description, extra]
const member = (description, required = true) => ['User', 'member', description, { required }];
const reason = ['String', 'reason', 'Why', { max: 400 }];
const channel = (description, required = false) => ['Channel', 'channel', description, { required }];
const text = (name, description, required = true, extra = {}) => ['String', name, description, { required, ...extra }];
const integer = (name, description, min, max, required = true) => ['Integer', name, description, { required, min, max }];

/**
 * Slash commands are a front end for the prefix commands: `run` turns the
 * options into the equivalent command line, so permission checks, cooldowns
 * and mod logging live in one place. `perms` only controls who sees the
 * command in Discord; the handlers check permissions themselves.
 */
const COMMANDS = {
  // Moderation
  warn: { about: 'Warn a member', perms: P.ModerateMembers, options: [member('Who to warn'), reason], run: (o) => `warn ${o.member} ${o.reason}` },
  warnings: { about: 'Show warnings', options: [member('Whose warnings (default: yours)', false)], private: true, run: (o) => `warnings ${o.member}` },
  clearwarns: { about: "Clear a member's warnings", perms: P.ModerateMembers, options: [member('Whose warnings to clear')], run: (o) => `clearwarns ${o.member}` },
  history: { about: "Show a member's moderation history", perms: P.ModerateMembers, options: [member('Whose history')], private: true, run: (o) => `history ${o.member}` },
  timeout: { about: 'Time a member out', perms: P.ModerateMembers, options: [member('Who to time out'), integer('minutes', 'How long, in minutes', 1, 40320), reason], run: (o) => `timeout ${o.member} ${o.minutes} ${o.reason}` },
  untimeout: { about: 'Remove a timeout', perms: P.ModerateMembers, options: [member('Whose timeout to remove'), reason], run: (o) => `untimeout ${o.member} ${o.reason}` },
  kick: { about: 'Kick a member', perms: P.KickMembers, options: [member('Who to kick'), reason], run: (o) => `kick ${o.member} ${o.reason}` },
  ban: { about: 'Ban a user', perms: P.BanMembers, options: [member('Who to ban (an ID works too)'), reason], run: (o) => `ban ${o.member} ${o.reason}` },
  unban: { about: 'Unban a user by ID', perms: P.BanMembers, options: [text('user_id', 'The banned user ID'), reason], run: (o) => `unban ${o.user_id} ${o.reason}` },
  softban: { about: 'Kick a member and delete 7 days of their messages', perms: P.BanMembers, options: [member('Who to softban'), reason], run: (o) => `softban ${o.member} ${o.reason}` },
  nick: { about: "Change or reset a member's nickname", perms: P.ManageNicknames, options: [member('Whose nickname'), text('nickname', 'New nickname (empty resets it)', false, { max: 32 })], run: (o) => `nick ${o.member} ${o.nickname || 'reset'}` },
  purge: { about: 'Delete recent messages in this channel', perms: P.ManageMessages, options: [integer('count', 'How many messages', 1, 100)], private: true, run: (o) => `purge ${o.count}` },
  slowmode: { about: 'Set slowmode in this channel', perms: P.ManageChannels, options: [integer('seconds', 'Seconds between messages (0 turns it off)', 0, 21600)], run: (o) => `slowmode ${o.seconds}` },
  lock: { about: 'Stop members from sending messages here', perms: P.ManageChannels, run: () => 'lock' },
  unlock: { about: 'Let members send messages here again', perms: P.ManageChannels, run: () => 'unlock' },
  hide: { about: 'Hide a channel from everyone', perms: P.ManageChannels, options: [channel('Channel (default: this one)')], run: (o) => `hide ${o.channel}` },
  unhide: { about: 'Show a hidden channel again', perms: P.ManageChannels, options: [channel('Channel (default: this one)')], run: (o) => `unhide ${o.channel}` },
  lockdown: { about: 'Lock every public channel', perms: P.Administrator, run: () => 'lockdown' },
  unlockall: { about: 'Lift a server lockdown', perms: P.Administrator, run: () => 'unlockall' },
  say: { about: 'Send a message as Bobby', perms: P.ManageMessages, options: [text('message', 'What to say', true, { max: 2000 }), channel('Channel (default: this one)')], private: true, run: (o, i) => `say ${o.channel || `<#${i.channelId}>`} ${o.message}` },

  // Configuration
  config: { about: 'Show the server configuration', perms: P.Administrator, private: true, run: () => 'config' },
  modlog: { about: 'Choose where mod actions are logged', perms: P.ManageGuild, options: [channel('Log channel (empty shows the current one)'), ['Boolean', 'off', 'Turn the mod log off']], private: true, run: (o) => `modlog ${o.off ? 'off' : o.channel}` },
  escalation: {
    about: 'Automatic punishments for repeated warnings', perms: P.Administrator, private: true,
    subcommands: {
      show: { about: 'Show the current steps', run: () => 'escalation' },
      set: {
        about: 'Add or replace a step',
        options: [integer('warnings', 'Warning count that triggers it', 1, 100), text('action', 'What happens', true, { choices: ['timeout', 'kick', 'ban'] }), integer('minutes', 'Timeout length (default 60)', 1, 40320, false)],
        run: (o) => `escalation set ${o.warnings} ${o.action} ${o.minutes}`
      },
      remove: { about: 'Remove a step', options: [integer('warnings', 'Warning count of the step', 1, 100)], run: (o) => `escalation remove ${o.warnings}` },
      on: { about: 'Turn escalation on', run: () => 'escalation on' },
      off: { about: 'Turn escalation off', run: () => 'escalation off' }
    }
  },
  modmail: { about: 'Forward DMs to a staff channel', perms: P.ManageGuild, options: [channel('Staff channel (empty shows the status)'), ['Boolean', 'off', 'Turn modmail off']], private: true, run: (o) => `modmail ${o.off ? 'off' : `setup ${o.channel}`}` },
  starboard: { about: 'Configure the starboard', perms: P.ManageGuild, options: [channel('Starboard channel (empty shows the status)'), integer('stars', 'Stars needed (default 3)', 1, 100, false), ['Boolean', 'off', 'Turn the starboard off']], private: true, run: (o) => `starboard ${o.off ? 'off' : o.channel ? `setup ${o.channel} ${o.stars}` : ''}` },
  aichannel: { about: 'Set a channel where Bobby answers every message', perms: P.ManageGuild, options: [channel('Channel (empty shows the status)'), ['Boolean', 'off', 'Turn it off']], private: true, run: (o) => `aichannel ${o.off ? 'off' : o.channel}` },
  timezone: { about: 'Show or set the server timezone', perms: P.ManageGuild, options: [text('zone', 'For example Europe/London', false)], private: true, run: (o) => (o.zone ? `timezone set ${o.zone}` : 'timezone') },
  persona: { about: "Change Bobby's personality", perms: P.ManageGuild, options: [text('mode', 'Personality', true, { choices: ['vro', 'serious', 'pirate'] })], run: (o) => `mode ${o.mode}` },
  backup: { about: 'Export the server configuration', perms: P.Administrator, private: true, run: () => 'backup' },
  apiconfig: { about: 'Set the AI provider and key privately (bot owner only)', perms: P.Administrator, modal: true },

  // Everyone
  ask: { about: 'Ask Bobby anything', options: [text('prompt', 'Your question or request', true, { max: 2000 })], run: (o) => `ask ${o.prompt}` },
  help: { about: 'List commands', options: [text('category', 'Which commands', false, { choices: ['mod', 'community', 'server', 'util', 'ai'] })], private: true, run: (o) => `help ${o.category}` },
  ping: { about: 'Check that Bobby is alive', private: true, run: () => 'ping' },
  summarize: { about: 'Summarize recent messages', options: [channel('Channel (default: this one)'), integer('count', 'How many messages (default 30)', 10, 100, false)], private: true, run: (o) => `summarize ${o.channel} ${o.count}` },
  translate: { about: 'Translate text', options: [text('language', 'Target language, one word'), text('content', 'Text to translate', true, { max: 2000 })], run: (o) => `translate ${o.language.trim().replace(/\s+/g, '-')} ${o.content}` },
  remind: { about: 'Set a reminder', options: [text('when', 'For example 10m, 2h or 1d'), text('note', 'What to remind you about', true, { max: 1000 })], run: (o) => `remind ${o.when.replace(/\s+/g, '')} ${o.note}` },
  suggest: { about: 'Submit a suggestion', options: [text('idea', 'Your suggestion', true, { max: 2000 })], private: true, run: (o) => `suggest ${o.idea}` },
  ticket: { about: 'Open a private support ticket', options: [text('reason', 'What you need help with', false, { max: 300 })], private: true, run: (o) => `ticket ${o.reason}` },
  trivia: { about: 'Play trivia', options: [text('topic', 'Topic', false, { max: 80 }), text('difficulty', 'How hard', false, { choices: ['easy', 'medium', 'hard'] })], run: (o) => `trivia ${o.difficulty} ${o.topic}` },
  riddle: { about: 'Solve a riddle', options: [text('theme', 'Theme', false, { max: 80 })], run: (o) => `riddle ${o.theme}` },
  leaderboard: { about: 'Show game scores', run: () => 'leaderboard' }
};

function addOptions(builder, options = []) {
  // Discord requires required options to come first.
  const ordered = [...options].sort((a, b) => Number(Boolean(b[3]?.required)) - Number(Boolean(a[3]?.required)));
  for (const [type, name, description, { required = false, min, max, choices } = {}] of ordered) {
    builder[`add${type}Option`]((option) => {
      option.setName(name).setDescription(description).setRequired(required);
      if (type === 'Integer') option.setMinValue(min).setMaxValue(max);
      if (type === 'Channel') option.addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
      if (type === 'String' && max) option.setMaxLength(max);
      if (choices) option.addChoices(...choices.map((value) => ({ name: value, value })));
      return option;
    });
  }
  return builder;
}

export function buildSlashCommands() {
  return Object.entries(COMMANDS).map(([name, def]) => {
    const builder = new SlashCommandBuilder()
      .setName(name)
      .setDescription(def.about)
      .setContexts(InteractionContextType.Guild);
    if (def.perms) builder.setDefaultMemberPermissions(def.perms);
    for (const [subName, subDef] of Object.entries(def.subcommands || {})) {
      builder.addSubcommand((sub) => addOptions(sub.setName(subName).setDescription(subDef.about), subDef.options));
    }
    return addOptions(builder, def.options).toJSON();
  });
}

/** Publish the command list to Discord. Failure only costs slash commands, not the bot. */
export async function registerSlashCommands(client) {
  try {
    const registered = await client.application.commands.set(buildSlashCommands());
    log.info('boot', `Registered ${registered.size} slash commands.`);
  } catch (err) {
    log.error('boot', `Could not register slash commands: ${err.message}`);
  }
}

/** Command-line form of every option; missing options become an empty string. */
function readOptions(interaction, options = []) {
  const values = {};
  const mentions = { users: new Collection(), members: new Collection(), channels: new Collection(), roles: new Collection(), everyone: false };
  for (const [type, name] of options) {
    if (type === 'User') {
      const user = interaction.options.getUser(name);
      const guildMember = interaction.options.getMember(name);
      values[name] = user ? `<@${user.id}>` : '';
      if (user) mentions.users.set(user.id, user);
      if (guildMember) mentions.members.set(user.id, guildMember);
    } else if (type === 'Channel') {
      const picked = interaction.options.getChannel(name);
      values[name] = picked ? `<#${picked.id}>` : '';
      if (picked) mentions.channels.set(picked.id, picked);
    } else {
      values[name] = interaction.options.get(name)?.value ?? '';
    }
  }
  return { values, mentions };
}

/** Present an interaction as the message the prefix commands expect. */
function messageFromInteraction(interaction, targetChannel, content, mentions) {
  let answered = false;
  return {
    id: interaction.id,
    content,
    client: interaction.client,
    guild: interaction.guild,
    channel: targetChannel,
    member: interaction.member,
    author: interaction.user,
    createdTimestamp: interaction.createdTimestamp,
    mentions,
    attachments: new Collection(),
    embeds: [],
    reference: null,
    fetchReference: async () => null,
    delete: async () => null,
    react: async () => null,
    get answered() {
      return answered;
    },
    async reply(payload) {
      const body = typeof payload === 'string' ? { content: payload } : payload;
      const sent = answered ? await interaction.followUp(body) : await interaction.editReply(body);
      answered = true;
      // Private replies are invisible to the normal message API, so edits must go through the interaction.
      if (sent) sent.edit = (changes) => interaction.editReply({ ...changes, message: sent.id });
      return sent;
    }
  };
}

function apiConfigModal() {
  const field = (id, label, placeholder) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(TextInputStyle.Short).setRequired(false)
    );
  return new ModalBuilder()
    .setCustomId(API_MODAL_ID)
    .setTitle('AI provider')
    .addComponents(
      field('baseURL', 'Base URL (empty keeps the current one)', 'https://openrouter.ai/api/v1'),
      field('apiKey', 'API key (empty keeps the current one)', 'Only stored for this server'),
      field('model', 'Model (empty keeps the current one)', 'deepseek/deepseek-chat')
    );
}

async function handleApiConfigModal(interaction, client) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!isBotOwner(interaction.user, client)) {
    await interaction.editReply({ content: 'Only the Bot Owner can change the AI provider.' });
    return;
  }
  const update = {};
  for (const key of ['baseURL', 'apiKey', 'model']) {
    const value = interaction.fields.getTextInputValue(key).trim();
    if (value) update[key] = value;
  }
  const content = Object.keys(update).length ? await applyAIConfig(interaction.guild.id, update) : 'Nothing changed.';
  await interaction.editReply({ content });
}

export async function handleSlashInteraction(interaction, client) {
  if (!interaction.guild) return;
  if (interaction.isModalSubmit()) {
    if (interaction.customId === API_MODAL_ID) await handleApiConfigModal(interaction, client);
    return;
  }

  const command = COMMANDS[interaction.commandName];
  if (!command) return;
  if (command.modal) {
    if (isBotOwner(interaction.user, client)) await interaction.showModal(apiConfigModal());
    else await interaction.reply({ content: 'Only the Bot Owner can change the AI provider.', flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferReply(command.private ? { flags: MessageFlags.Ephemeral } : {});
  const targetChannel = interaction.channel || (await client.channels.fetch(interaction.channelId));
  const definition = command.subcommands ? command.subcommands[interaction.options.getSubcommand()] : command;
  const { values, mentions } = readOptions(interaction, definition.options);
  const commandLine = definition.run(values, interaction).trim();
  const message = messageFromInteraction(interaction, targetChannel, `!${commandLine}`, mentions);

  const result = await handlePrefixCommand(message, client);
  if (result === 'ROUTE_TO_AGENT') await handleBotInteraction(message, client, values.prompt);
  if (!message.answered) await interaction.editReply({ content: 'Done.' });
}
