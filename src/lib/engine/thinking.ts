/** Qwen3 can emit an empty thinking block even with thinking off. People should never see it. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>\s*|$)/g, '').replace(/^\s+/, '');
}
