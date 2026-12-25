import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } from 'discord.js';
import { log } from '../util/log.js';

const CONFIRM_WINDOW_MS = 60_000;
const SNOWFLAKE = /^\d{17,20}$/;

function describeValue(key, value) {
  if (Array.isArray(value)) return value.map((v) => describeValue(key, v)).join(', ');
  const text = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
  if (SNOWFLAKE.test(text)) {
    if (/member|user/.test(key)) return `<@${text}> (\`${text}\`)`;
    if (/channel/.test(key)) return `<#${text}>`;
    if (/role/.test(key)) return `<@&${text}>`;
  }
  return `\`${text.replace(/`/g, "'").slice(0, 200)}\``;
}

export function describeToolCall({ name, args }) {
  const parts = Object.entries(args || {})
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key.replace(/_/g, ' ')}: ${describeValue(key, value)}`);
  return `**${name.replace(/_/g, ' ')}**${parts.length ? ` — ${parts.join(', ')}` : ''}`;
}

/**
 * Ask the caller to approve destructive tool calls with a button. Only that
 * caller can answer. No answer, no channel or any error counts as "no".
 */
export async function confirmToolCalls({ channel, member, calls, timeoutMs = CONFIRM_WINDOW_MS }) {
  try {
    const lines = calls.map((call) => `• ${describeToolCall(call)}`);
    const shown = [];
    let length = 0;
    for (const line of lines) {
      if (length + line.length > 3500) break;
      shown.push(line);
      length += line.length + 1;
    }
    // Never let someone approve something they could not see.
    if (shown.length < lines.length) return { approved: false, tooLong: true };

    const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    const prompt = await channel.send({
      content: `<@${member.id}>`,
      embeds: [
        new EmbedBuilder()
          .setColor('#ED4245')
          .setTitle(calls.length === 1 ? 'Confirm this action' : `Confirm these ${calls.length} actions`)
          .setDescription(shown.join('\n'))
          .setFooter({ text: `Expires in ${Math.round(timeoutMs / 1000)}s` })
      ],
      components: [
        new ActionRowBuilder().addComponents(
          button('bobby_confirm_yes', 'Confirm', ButtonStyle.Danger),
          button('bobby_confirm_no', 'Cancel', ButtonStyle.Secondary)
        )
      ],
      allowedMentions: { users: [member.id] }
    });

    const press = await prompt
      .awaitMessageComponent({
        componentType: ComponentType.Button,
        time: timeoutMs,
        filter: (interaction) => {
          if (interaction.user.id === member.id) return true;
          interaction
            .reply({ content: 'Only the person who asked can confirm this.', flags: MessageFlags.Ephemeral })
            .catch(() => null);
          return false;
        }
      })
      .catch(() => null);

    const approved = press?.customId === 'bobby_confirm_yes';
    const status = approved ? 'Confirmed' : press ? 'Cancelled' : 'Expired, nothing was done';
    const closed = {
      content: '',
      embeds: [new EmbedBuilder().setColor(approved ? '#57F287' : '#99AAB5').setTitle(status).setDescription(shown.join('\n'))],
      components: []
    };
    await (press ? press.update(closed) : prompt.edit(closed)).catch(() => null);
    return { approved, expired: !press };
  } catch (err) {
    log.warn('confirm', `Could not ask for confirmation: ${err.message}`);
    return { approved: false, failed: true };
  }
}
