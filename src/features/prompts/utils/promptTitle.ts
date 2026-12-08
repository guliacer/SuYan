export const automaticPromptTitleLimits = {
  cjk: 25,
  latin: 40,
} as const;

/** Select the first physical line before normalizing whitespace; never skip a blank line. */
export function getPromptTitleFirstLine(value: string): string {
  return value.split(/\r\n|[\n\r\u2028\u2029]/u, 1)[0].replace(/\s+/g, " ").trim();
}

/** Repair only recognizable old automatic titles copied from a multi-line prompt prefix. */
export function repairLegacyAutomaticPromptTitle(title: string, prompt: string): string {
  return /[\n\r\u2028\u2029]/u.test(title) && prompt.startsWith(title)
    ? getPromptTitleFirstLine(title)
    : title;
}

/**
 * Keep generated titles compact without changing user-authored titles.
 * CJK titles are denser in the card header, so they use the shorter limit.
 */
export function compactAutomaticPromptTitle(value: string, fallback = "未命名提示词"): string {
  const cleaned = getPromptTitleFirstLine(value);

  if (!cleaned) {
    return fallback;
  }

  const limit = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(cleaned)
    ? automaticPromptTitleLimits.cjk
    : automaticPromptTitleLimits.latin;
  const characters = Array.from(cleaned);

  return characters.length <= limit
    ? cleaned
    : `${characters.slice(0, limit - 1).join("")}…`;
}
