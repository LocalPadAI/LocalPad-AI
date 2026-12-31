import data from './architecture.json';
import type { ModelProfile } from './profiles';

/** The figures of a Qwen model, from its own config.json at a pinned commit. scripts/measure-model.mjs writes them. */
export type Architecture = (typeof data)[keyof typeof data];

export const architectureOf = (model: ModelProfile): Architecture => (model.family === 'Qwen3 1.7B' ? data['Qwen3-1.7B'] : data['Qwen3-0.6B']);

/** Every learned number in the model, counted from the config: the table of tokens, then each layer, then the last norm. */
export function parameters(a: Architecture): number {
  const attention = a.hiddenSize * a.headSize * (a.heads + 2 * a.keyValueHeads + a.heads) + 2 * a.headSize;
  const feedForward = 3 * a.hiddenSize * a.feedForwardSize;
  const layer = attention + feedForward + 2 * a.hiddenSize;
  return a.vocabulary * a.hiddenSize * (a.tiedEmbeddings ? 1 : 2) + a.layers * layer + a.hiddenSize;
}
/** What the model keeps in memory for each token it has read: a key and a value in every layer. */
export const rememberedPerToken = (a: Architecture) => a.layers * a.keyValueHeads * a.headSize * 2;
