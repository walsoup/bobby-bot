import { EmbedBuilder } from 'discord.js';
import { addGuildReminder, removeGuildReminder } from '../../util/storage.js';
import { safeEvaluateMath } from '../../agent/tools.js';
import { getAIConfig } from '../../agent/config.js';

export async function handleGeneralCommand({ message, client, cmd, args, rest }) {
  if (cmd === 'ping') {
    const wsPing = client.ws.ping;
    const restPing = Date.now() - message.createdTimestamp;
    const memUsageMB = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1);
    const uptimeSec = Math.floor(process.uptime());
    const hours = Math.floor(uptimeSec / 3600);
    const mins = Math.floor((uptimeSec % 3600) / 60);
    const secs = uptimeSec % 60;

    await message.reply({
      content: `**Pong!**\n- Gateway: \`${wsPing >= 0 ? wsPing : 0}ms\`\n- REST: \`${restPing}ms\`\n- Uptime: \`${hours}h ${mins}m ${secs}s\`\n- RAM Usage: \`${memUsageMB} MB / 100 MB\``
    });
    return true;
  }

  // !about / ?about
  if (cmd === 'about') {
    const ai = getAIConfig(message.guild.id);
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('Bobby')
      .setDescription('just bobby vro.')
      .addFields(
        { name: 'Model', value: `\`${ai.model}\``, inline: true }
      );
    await message.reply({ embeds: [embed] });
    return true;
  }

  // !help / ?help [category]
  if (cmd === 'help') {
    const sub = args[1]?.toLowerCase();

    if (sub === 'mod' || sub === 'moderation') {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — Moderation Commands')
        .setDescription('Moderation commands require appropriate server permissions.')
        .addFields(
          { name: 'Infractions & History', value: '`!warn <@user> [reason]` — Issue formal warning.\n`!warnings <@user>` — View warning history.\n`!clearwarns <@user>` — Clear user warnings.\n`!history <@user>` — Full infraction & timeout history.\n`!escalation` — Automatic punishments per warning count.\n`!modlog #channel` / `!modlog off` — Log every mod action.' },
          { name: 'Member Discipline', value: '`!timeout <@user> <mins> [reason]` — Mute member.\n`!untimeout <@user>` — Remove timeout.\n`!kick <@user> [reason]` — Kick member.\n`!ban <@user> [reason]` — Ban member.\n`!unban <id> [reason]` — Unban user by ID.\n`!softban <@user>` — Kick + delete 7 days of messages.\n`!nick <@user> <newname|reset>` — Change nickname.' },
          { name: 'Channel Controls', value: '`!say [#ch] <msg>` — Send message through Bobby (also `!send`).\n`!purge <1-100>` — Bulk delete messages.\n`!slowmode <secs|off>` — Set or disable slowmode.\n`!lock` / `!unlock` — Lockdown current channel.\n`!hide` / `!unhide` — Hide channel from @everyone.\n`!nuke` — Clone and clear entire channel.\n`!lockdown` / `!unlockall` — Emergency server-wide lockdown.' }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (sub === 'server' || sub === 'roles') {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — Server & Roles')
        .addFields(
          { name: 'Roles', value: '`!roles` — List roles in hierarchy order.\n`!roleinfo <role>` — Detailed role statistics.\n`!giverole <@user> <role>` — Assign role.\n`!takerole <@user> <role>` — Remove role.' },
          { name: 'Custom Emojis', value: '`!emojis` — List custom server emojis.\n`!enlarge <emoji>` — Full-res image link.\n`!addemoji <name> <url>` — Fast emoji upload.' },
          { name: 'Server & Channels', value: '`!serverinfo` — Server statistics.\n`!channelinfo [#ch]` — Channel information.\n`!members` — Total, humans, and bots counts.\n`!audit` — Audit admin permissions & bot hierarchy.' },
          { name: 'Config & Backup', value: '`!config` — Active welcome & reaction roles.\n`!timezone [#tz]` — Server timezone (also `!tz`).\n`!backup` — Export complete JSON backup.\n`!restore` — Restore configuration from JSON.' }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (sub === 'util' || sub === 'fun') {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — Utility & Fun')
        .addFields(
          { name: 'Utilities', value: '`!remind <time> <note>` — Persistent reminder (e.g. `10m`, `2h`, `1d`).\n`!poll <question> [| opt1 | opt2]` — Reaction poll.\n`!choose <opt1> | <opt2>` — Random decision maker.\n`!userinfo [@user]` — Member card.\n`!avatar [@user]` — Avatar direct link.' },
          { name: 'AI Games & Fun', value: '`!trivia [topic]` — AI multiple-choice trivia with buttons.\n`!riddle [theme]` — AI riddle challenge with live chat hints.\n`!leaderboard` — Server game scores (also `!triviastats`).\n`!math <expression>` — Safe math runner.\n`!roll [sides]` — Dice roll.\n`!flip` — Coin flip.\n`!8ball <question>` — Magic 8-ball.\n`!tole` — Mei Mei quotes.' }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (sub === 'ai') {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — AI Commands')
        .addFields(
          { name: 'AI Tools', value: '`!summarize [#ch] [count]` — Channel summary (also `!tldr`).\n`!translate <lang> <text|reply>` — Translation (also `!tr`).\n`!modmail setup #staff` / `!modmail off` — User DM triage forwarding.\n`!reply <user_id> <msg>` — Reply to user DM.\n`!aichannel [#ch|off]` — Dedicated channel where Bobby responds to every message.' },
          { name: 'Chat', value: '`@Bobby <message>` or `!ask <prompt>` — Natural chat and management.' },
          { name: 'Model & Provider', value: '`!model [model_name]` — Switch model.\n`/apiconfig` — Modify provider & key privately.\n`!mode <vro|serious|pirate>` — Persona switch.\n`!about` — Bot info.' }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    if (sub === 'community' || sub === 'carl') {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('Bobby — Community')
        .addFields(
          { name: 'Tags', value: '`!tag <name>` — View tag.\n`!tag add <name> <content>` — Create tag.\n`!tag edit <name> <content>` — Edit tag.\n`!tag delete <name>` — Delete tag.\n`!tags` — List all tags.' },
          { name: 'Suggestions', value: '`!suggest <idea>` — Submit suggestion with votes.\n`!suggest channel [#ch|off]` — Configure suggestion channel.\n`!approve <id> [reason]` — Approve suggestion.\n`!deny <id> [reason]` — Deny suggestion.' },
          { name: 'Support Tickets', value: '`!ticket [reason]` — Open private support channel.\n`!close [reason]` — Close ticket.\n`!transcript` — Save ticket history to txt file.' },
          { name: 'Giveaways & Starboard', value: '`!gway <time> <winners> <prize>` — Persistent giveaway.\n`!reroll <msgID>` — Pick new winner.\n`!starboard setup #ch [stars]` — Starboard configuration.\n`!starboard off` — Disable starboard.' },
          { name: 'Random Chatter', value: '`!chatter set [#ch] <count> <start> <end>` — Random contextual chatter.\n`!chatter status` — View upcoming chatter schedule.\n`!chatter off` — Disable chatter.\n`!chatter trigger [#ch]` — Instant chatter test.' }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    // Default overview
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('Bobby')
      .setDescription('Slash commands: type `/`. Prefixes: `!` or `?`\nType `!help <category>` (mod, community, server, util, ai)')
      .addFields(
        { name: 'Moderation (`!help mod`)', value: '`!warn`, `!history`, `!timeout`, `!untimeout`, `!kick`, `!ban`, `!unban`, `!softban`, `!nick`, `!modlog`, `!escalation`, `!say`, `!purge`, `!slowmode`, `!lock`, `!unlock`, `!hide`, `!nuke`, `!lockdown`' },
        { name: 'Community (`!help community`)', value: '`!tag`, `!tags`, `!suggest`, `!approve`, `!deny`, `!ticket`, `!close`, `!transcript`, `!gway`, `!reroll`, `!starboard`, `!chatter`' },
        { name: 'Server & Roles (`!help server`)', value: '`!roles`, `!roleinfo`, `!giverole`, `!takerole`, `!emojis`, `!enlarge`, `!addemoji`, `!serverinfo`, `!channelinfo`, `!members`, `!audit`, `!config`, `!timezone`, `!backup`, `!restore`' },
        { name: 'Utility & Fun (`!help util`)', value: '`!trivia`, `!riddle`, `!leaderboard`, `!remind`, `!poll`, `!choose`, `!math`, `!userinfo`, `!avatar`, `!roll`, `!flip`, `!8ball`, `!tole`' },
        { name: 'AI & Chat (`!help ai`)', value: '`!summarize`, `!translate`, `!modmail`, `!reply`, `!aichannel`, `!ask`, `!model`, `!apiconfig`, `!mode`, `!remember`, `!recall`, `!memories`, `!forget`, `!about`' }
      );

    await message.reply({ embeds: [embed] });
    return true;
  }

  // !math / ?math <expression>
  if (cmd === 'math' || cmd === 'calc') {
    if (!rest) {
      await message.reply({ content: 'Usage: `!math <expression>` (e.g. `!math (100 * 5) + Math.sqrt(144)`)' });
      return true;
    }
    const evalRes = safeEvaluateMath(rest);
    if (!evalRes.ok) {
      await message.reply({ content: `Error: ${evalRes.error}` });
    } else {
      await message.reply({ content: `**Result:** \`${evalRes.result}\`` });
    }
    return true;
  }

  // !poll <question> [| opt1 | opt2]
  if (cmd === 'poll') {
    if (!rest) {
      await message.reply({ content: 'Usage: `!poll <question>` or `!poll <question> | <option 1> | <option 2> | ...`' });
      return true;
    }
    if (rest.includes('|')) {
      const parts = rest.split('|').map((s) => s.trim()).filter(Boolean);
      const question = parts[0];
      const options = parts.slice(1, 10);
      if (options.length < 2) {
        await message.reply({ content: 'Please provide at least 2 options when using `|`.' });
        return true;
      }
      const numberEmojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
      const desc = options.map((opt, i) => `${numberEmojis[i]} ${opt}`).join('\n\n');
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(question)
        .setDescription(desc)
        .setFooter({ text: `Poll started by ${message.author.username}` });

      const pollMsg = await message.channel.send({ embeds: [embed] });
      for (let i = 0; i < options.length; i++) {
        await pollMsg.react(numberEmojis[i]).catch(() => null);
      }
    } else {
      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(rest)
        .setFooter({ text: `Poll started by ${message.author.username}` });

      const pollMsg = await message.channel.send({ embeds: [embed] });
      await pollMsg.react('👍').catch(() => null);
      await pollMsg.react('👎').catch(() => null);
    }
    return true;
  }

  // !choose <opt1> | <opt2>
  if (cmd === 'choose' || cmd === 'pick') {
    if (!rest) {
      await message.reply({ content: 'Usage: `!choose <opt1> | <opt2> | <opt3>`' });
      return true;
    }
    const sep = rest.includes('|') ? '|' : ',';
    const items = rest.split(sep).map((s) => s.trim()).filter(Boolean);
    if (items.length < 2) {
      await message.reply({ content: 'Please give at least two choices separated by `|`.' });
      return true;
    }
    const chosen = items[Math.floor(Math.random() * items.length)];
    await message.reply({ content: `I choose: **${chosen}**` });
    return true;
  }

  // !remind <duration> <note> (Persistent across bot restarts)
  if (cmd === 'remind' || cmd === 'remindme') {
    const timeStr = args[1];
    const reminderNote = args.slice(2).join(' ').trim();
    if (!timeStr || !reminderNote) {
      await message.reply({ content: 'Usage: `!remind <duration> <message>` (e.g. `!remind 10m study MI`, `!remind 1h check bot`)' });
      return true;
    }
    const match = timeStr.match(/^(\d+)([smhd])$/i);
    if (!match) {
      await message.reply({ content: 'Invalid time format. Use `30s`, `10m`, `2h`, or `1d`.' });
      return true;
    }
    const num = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();
    const multipliers = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };
    const delayMs = num * multipliers[unit];

    if (delayMs > 7 * 24 * 60 * 60 * 1000) {
      await message.reply({ content: 'Maximum reminder time is 7 days.' });
      return true;
    }

    const reminderId = 'rem_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const dueAt = Date.now() + delayMs;

    addGuildReminder(message.guild.id, {
      id: reminderId,
      channelId: message.channel.id,
      userId: message.author.id,
      note: reminderNote,
      dueAt
    });

    await message.reply({ content: `Reminder set for ${timeStr}: "${reminderNote}". Persisted across restarts.` });

    const channelId = message.channel.id;
    const authorId = message.author.id;
    const guildId = message.guild.id;

    setTimeout(async () => {
      try {
        const ch = await client.channels.fetch(channelId).catch(() => null);
        if (ch && ch.isTextBased()) {
          await ch.send({
            content: `<@${authorId}> **Reminder:** ${reminderNote}`,
            allowedMentions: { users: [authorId] }
          });
        }
      } catch (err) {
        console.error('[Reminder Error]', err.message);
      } finally {
        removeGuildReminder(guildId, reminderId);
      }
    }, delayMs);

    return true;
  }

  // !tole / !vro
  if (cmd === 'tole' || cmd === 'vro') {
    const quotes = [
      'vro...',
      'Zero thoughts, maximum visual contact.',
      'Looking respectfully at the server.',
      'Tole tole paws up in the air.',
      'Saucer eyes locked onto target vro.',
      'No thoughts head empty just tole tole.',
      'Purrito mode activated.',
      'Running at full speed into VC with tragic music playing.'
    ];
    const quote = quotes[Math.floor(Math.random() * quotes.length)];
    const meimeiEmojis = message.guild.emojis?.cache?.filter((e) => e.name.startsWith('meimei_'));
    const chosenEmoji = meimeiEmojis && meimeiEmojis.size > 0
      ? Array.from(meimeiEmojis.values())[Math.floor(Math.random() * meimeiEmojis.size)]
      : message.guild.emojis?.cache?.first?.();
    const prefix = chosenEmoji ? `${chosenEmoji} ` : '';
    await message.reply({ content: `${prefix}${quote}` });
    return true;
  }

  // !avatar / ?avatar [@user]
  if (cmd === 'avatar') {
    const target = message.mentions.users?.first() || message.author;
    const url = target.displayAvatarURL({ dynamic: true, size: 1024 });
    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`Avatar of ${target.username}`)
      .setImage(url)
      .setDescription(`[Direct Link](${url})`);

    await message.reply({ embeds: [embed] });
    return true;
  }

  // !flip / ?flip
  if (cmd === 'flip') {
    const coin = Math.random() < 0.5 ? '**Heads**' : '**Tails**';
    await message.reply({ content: coin });
    return true;
  }

  // !roll / ?roll [sides]
  if (cmd === 'roll') {
    const sides = Math.max(parseInt(args[1], 10) || 6, 1);
    const roll = Math.floor(Math.random() * sides) + 1;
    await message.reply({ content: `You rolled a **${roll}** (1-${sides}).` });
    return true;
  }

  // !8ball / ?8ball <question>
  if (cmd === '8ball') {
    if (!rest) {
      await message.reply({ content: 'Ask a question. E.g. `!8ball will I pass my exams?`' });
      return true;
    }
    const answers = [
      'It is certain.',
      'Without a doubt.',
      'Yes, absolutely.',
      'Signs point to yes.',
      'Reply hazy, ask again.',
      'Better not tell you now.',
      'Cannot predict now.',
      'Don\'t count on it.',
      'My sources say no.',
      'Outlook not so good.',
      'Very doubtful.'
    ];
    const pick = answers[Math.floor(Math.random() * answers.length)];
    await message.reply({ content: pick });
    return true;
  }

  // !ask / ?ask / !bobby / ?bobby <query>
  if (cmd === 'ask' || cmd === 'bobby') {
    if (!rest) {
      await message.reply({ content: 'Usage: `!ask <your question or order>`' });
      return true;
    }
    return 'ROUTE_TO_AGENT';
  }

  return false;
}
