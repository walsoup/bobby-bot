import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { getGuildGameScores, addGuildGameScore } from '../../util/storage.js';
import {
  generateTriviaQuestion,
  generateRiddle,
  FALLBACK_TRIVIA_QUESTIONS,
  FALLBACK_RIDDLES
} from '../../agent/aiServices.js';
import { onAiCooldown } from './shared.js';

export async function handleGamesCommand({ message, cmd, args, rest }) {
  // !trivia [topic]
  if (cmd === 'trivia' || cmd === 'triv') {
    const sub = args[1]?.toLowerCase();
    if (sub === 'top' || sub === 'leaderboard' || sub === 'scores') {
      const scores = getGuildGameScores(message.guild.id);
      const ranked = Object.entries(scores)
        .map(([uId, data]) => ({ userId: uId, ...data }))
        .sort((a, b) => (b.points || 0) - (a.points || 0));

      if (ranked.length === 0) {
        await message.reply({ content: 'No trivia or riddle games have been completed yet on this server vro! Start one with `!trivia` or `!riddle`.' });
        return true;
      }

      const medals = ['🥇', '🥈', '🥉'];
      const lines = ranked.slice(0, 10).map((u, i) => {
        const medal = medals[i] || `**${i + 1}.**`;
        return `${medal} <@${u.userId}> — **${u.points || 0} pts** (${u.triviaWins || 0} Trivia • ${u.riddleWins || 0} Riddles)`;
      });

      const embed = new EmbedBuilder()
        .setColor('#FEE75C')
        .setTitle('🏆 Bobby — Server Game Leaderboard')
        .setDescription(lines.join('\n'))
        .setFooter({ text: 'Earn points by solving !trivia (+10 pts) and !riddle (+15 pts)!' });
      await message.reply({ embeds: [embed] });
      return true;
    }

    let difficulty = 'Medium';
    let topicWords = [...args.slice(1)];
    const diffIdx = topicWords.findIndex(w => /^(easy|medium|hard)$/i.test(w));
    if (diffIdx !== -1) {
      difficulty = topicWords[diffIdx][0].toUpperCase() + topicWords[diffIdx].slice(1).toLowerCase();
      topicWords.splice(diffIdx, 1);
    }
    const topic = topicWords.join(' ').trim() || 'General Knowledge';

    if (await onAiCooldown(message)) return true;
    let trivia;
    try {
      trivia = await generateTriviaQuestion({ topic, difficulty, guildId: message.guild.id });
    } catch (_) {
      trivia = FALLBACK_TRIVIA_QUESTIONS[0];
    }

    const correctOption = trivia.options.find(o => o.key.toUpperCase() === trivia.correctKey.toUpperCase()) || trivia.options[0];

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle(`🧠 Trivia: ${trivia.topic || topic} (${trivia.difficulty || difficulty})`)
      .setDescription(`### ${trivia.question}\n\n` + trivia.options.map(o => `**${o.key})** ${o.text}`).join('\n'))
      .setFooter({ text: 'You have 30 seconds! Click a button or type your choice (A, B, C, D) in chat.' });

    const token = Math.random().toString(36).substring(2, 8);
    const row = new ActionRowBuilder().addComponents(
      trivia.options.map(o =>
        new ButtonBuilder()
          .setCustomId(`triv_${o.key}_${token}`)
          .setLabel(o.key)
          .setStyle(ButtonStyle.Primary)
      )
    );

    const triviaMsg = await message.reply({ embeds: [embed], components: [row] });

    let answered = false;

    const btnCollector = triviaMsg?.createMessageComponentCollector?.({
      time: 30000
    });

    const txtCollector = message.channel?.createMessageCollector?.({
      filter: (m) => !m.author?.bot,
      time: 30000
    });

    const handleCorrect = async (winner) => {
      if (answered) return;
      answered = true;
      btnCollector?.stop?.('correct');
      txtCollector?.stop?.('correct');

      addGuildGameScore(message.guild.id, winner.id, 10, 'trivia', winner.username);

      const winRow = new ActionRowBuilder().addComponents(
        trivia.options.map(o =>
          new ButtonBuilder()
            .setCustomId(`triv_end_${o.key}_${token}`)
            .setLabel(o.key)
            .setDisabled(true)
            .setStyle(o.key.toUpperCase() === trivia.correctKey.toUpperCase() ? ButtonStyle.Success : ButtonStyle.Secondary)
        )
      );

      const winEmbed = new EmbedBuilder()
        .setColor('#57F287')
        .setTitle(`🎉 Correct Answer! (${trivia.topic || topic})`)
        .setDescription(
          `**<@${winner.id}>** got it right! (+10 pts) 🧠\n\n` +
          `**Question:** ${trivia.question}\n` +
          `**Correct Answer:** **${trivia.correctKey}) ${correctOption.text}**\n\n` +
          `💡 *${trivia.explanation}*`
        );

      await triviaMsg.edit?.({ embeds: [winEmbed], components: [winRow] }).catch(() => null);
    };

    btnCollector?.on?.('collect', async (interaction) => {
      if (answered) return;
      const clickedKey = interaction.customId.split('_')[1];
      if (clickedKey.toUpperCase() === trivia.correctKey.toUpperCase()) {
        await interaction.deferUpdate?.().catch(() => null);
        await handleCorrect(interaction.user);
      } else {
        await interaction.reply?.({
          content: `❌ **${clickedKey}** is incorrect, <@${interaction.user.id}>! Other players can still guess.`,
          ephemeral: true
        }).catch(() => null);
      }
    });

    txtCollector?.on?.('collect', async (m) => {
      if (answered) return;
      const text = m.content.trim().toUpperCase();
      const isKeyMatch = text === trivia.correctKey.toUpperCase();
      const isTextMatch = text.toLowerCase() === correctOption.text.toLowerCase();
      if (isKeyMatch || isTextMatch) {
        await handleCorrect(m.author);
      }
    });

    btnCollector?.on?.('end', async (_, reason) => {
      if (answered || reason === 'correct') return;
      answered = true;
      txtCollector?.stop?.('timeout');

      const timeoutRow = new ActionRowBuilder().addComponents(
        trivia.options.map(o =>
          new ButtonBuilder()
            .setCustomId(`triv_timeout_${o.key}_${token}`)
            .setLabel(o.key)
            .setDisabled(true)
            .setStyle(o.key.toUpperCase() === trivia.correctKey.toUpperCase() ? ButtonStyle.Success : ButtonStyle.Secondary)
        )
      );

      const timeoutEmbed = new EmbedBuilder()
        .setColor('#ED4245')
        .setTitle(`⏰ Time's Up! (${trivia.topic || topic})`)
        .setDescription(
          `Nobody answered in time vro!\n\n` +
          `**Question:** ${trivia.question}\n` +
          `**Correct Answer:** **${trivia.correctKey}) ${correctOption.text}**\n\n` +
          `💡 *${trivia.explanation}*`
        );

      await triviaMsg.edit?.({ embeds: [timeoutEmbed], components: [timeoutRow] }).catch(() => null);
    });

    return true;
  }

  // !riddle [theme]
  if (cmd === 'riddle' || cmd === 'riddles') {
    const theme = rest || 'General';

    if (await onAiCooldown(message)) return true;
    let riddle;
    try {
      riddle = await generateRiddle({ theme, guildId: message.guild.id });
    } catch (_) {
      riddle = FALLBACK_RIDDLES[0];
    }

    const embed = new EmbedBuilder()
      .setColor('#9B59B6')
      .setTitle(`🧩 Bobby's AI Riddle (${riddle.theme || theme})`)
      .setDescription(`>>> *${riddle.riddle}*`)
      .setFooter({ text: 'Type your guess in chat! Hint in 25s • Round ends in 45s.' });

    await message.reply({ embeds: [embed] });

    let solved = false;

    const hintTimer = setTimeout(async () => {
      if (!solved) {
        await message.channel?.send?.({ content: `💡 **Riddle Hint:** *${riddle.hint}*` }).catch(() => null);
      }
    }, 25000);

    const acceptedClean = (riddle.acceptedAnswers || []).map(a => a.toLowerCase().replace(/[^a-z0-9]/g, ''));

    const collector = message.channel?.createMessageCollector?.({
      filter: (m) => !m.author?.bot,
      time: 45000
    });

    collector?.on?.('collect', async (m) => {
      if (solved) return;
      const guess = m.content.toLowerCase().replace(/[^a-z0-9]/g, '');
      const isMatch = acceptedClean.some(ans => guess === ans || (ans.length >= 4 && guess.includes(ans)));

      if (isMatch) {
        solved = true;
        clearTimeout(hintTimer);
        collector?.stop?.('solved');

        addGuildGameScore(message.guild.id, m.author.id, 15, 'riddle', m.author.username);

        const winEmbed = new EmbedBuilder()
          .setColor('#57F287')
          .setTitle('🎉 Riddle Solved!')
          .setDescription(
            `**<@${m.author.id}>** solved the riddle! (+15 pts) 🧠\n\n` +
            `**Answer:** **${riddle.acceptedAnswers[0]}**\n\n` +
            `💡 *${riddle.explanation}*`
          );
        await m.reply({ embeds: [winEmbed] }).catch(() => null);
      }
    });

    collector?.on?.('end', async (_, reason) => {
      clearTimeout(hintTimer);
      if (solved || reason === 'solved') return;
      solved = true;

      const timeoutEmbed = new EmbedBuilder()
        .setColor('#ED4245')
        .setTitle('⏰ Time\'s Up!')
        .setDescription(
          `Nobody solved the riddle vro!\n\n` +
          `**Answer:** **${riddle.acceptedAnswers[0]}**\n\n` +
          `💡 *${riddle.explanation}*`
        );
      await message.channel?.send?.({ embeds: [timeoutEmbed] }).catch(() => null);
    });

    return true;
  }

  // !leaderboard / !triviastats / !games
  if (cmd === 'leaderboard' || cmd === 'triviastats' || cmd === 'games' || cmd === 'gamescore') {
    const scores = getGuildGameScores(message.guild.id);
    const ranked = Object.entries(scores)
      .map(([uId, data]) => ({ userId: uId, ...data }))
      .sort((a, b) => (b.points || 0) - (a.points || 0));

    if (ranked.length === 0) {
      await message.reply({ content: 'No trivia or riddle games have been completed yet on this server vro! Start one with `!trivia` or `!riddle`.' });
      return true;
    }

    const medals = ['🥇', '🥈', '🥉'];
    const lines = ranked.slice(0, 10).map((u, i) => {
      const medal = medals[i] || `**${i + 1}.**`;
      return `${medal} <@${u.userId}> — **${u.points || 0} pts** (${u.triviaWins || 0} Trivia • ${u.riddleWins || 0} Riddles)`;
    });

    const embed = new EmbedBuilder()
      .setColor('#FEE75C')
      .setTitle('🏆 Bobby — Server Game Leaderboard')
      .setDescription(lines.join('\n'))
      .setFooter({ text: 'Earn points by solving !trivia (+10 pts) and !riddle (+15 pts)!' });
    await message.reply({ embeds: [embed] });
    return true;
  }

  return false;
}
