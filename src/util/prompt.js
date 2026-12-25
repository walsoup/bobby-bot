const PROMPT_TAGS = /<(?=\s*\/?\s*(?:untrusted_channel_history|untrusted_tool_result|current_user_request)\b)/gi;

/** Stop user text from opening or closing the tags that mark trust boundaries. */
export function neutralizePromptTags(text) {
  return String(text ?? '').replace(PROMPT_TAGS, '&lt;');
}
