// Conversations are stored as whole turns (a request plus everything that
// answered it). Trimming only ever drops complete old turns, so the current
// request is never lost and tool results never lose their tool calls.
const conversations = new Map();
const CONVERSATION_TTL_MS = 30 * 60 * 1000;
const MAX_PAST_MESSAGES = 16;
const MAX_PAST_CHARS = 16_000;
const MAX_CURRENT_CHARS = 80_000;
const DROPPED_RESULT = '[older tool result removed to save space]';

const sizeOf = (messages) => messages.reduce(
  (total, m) => total + (m.content?.length || 0) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0),
  0
);

/** Past turns for a session, oldest first. */
export function getPastTurns(sessionKey, now = Date.now()) {
  for (const [key, entry] of conversations) {
    if (now - entry.updatedAt > CONVERSATION_TTL_MS) conversations.delete(key);
  }
  return conversations.get(sessionKey)?.turns || [];
}

export function saveTurn(sessionKey, turn, now = Date.now()) {
  const turns = [...getPastTurns(sessionKey, now), turn];
  const tooBig = () => turns.flat().length > MAX_PAST_MESSAGES || sizeOf(turns.flat()) > MAX_PAST_CHARS;
  while (turns.length > 1 && tooBig()) turns.shift();
  // A single huge turn is reduced to its request and final answer.
  if (tooBig()) {
    const last = turn.at(-1);
    turns[0] = last.role === 'assistant' && !last.tool_calls ? [turn[0], last] : [turn[0]];
  }
  conversations.set(sessionKey, { turns, updatedAt: now });
}

/** Blank out the oldest tool results of a long-running turn, keeping every call/result pair. */
export function shrinkCurrentTurn(turn) {
  let size = sizeOf(turn);
  for (const message of turn) {
    if (size <= MAX_CURRENT_CHARS) return;
    if (message.role !== 'tool' || message.content === DROPPED_RESULT) continue;
    size -= message.content.length - DROPPED_RESULT.length;
    message.content = DROPPED_RESULT;
  }
}
