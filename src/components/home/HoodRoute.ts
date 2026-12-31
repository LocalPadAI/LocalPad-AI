import { LYRA } from '@/fixtures';
import { quoteFor, retrieve } from '@/lib/retrieval';
import { STACK, type Tech } from '@/lib/stack';

export const QUESTION = 'When are office hours?';

/**
 * The question as Qwen3 reads it inside LocalPad's prompt, where it follows "Question: ".
 * Encoded with the tokenizer.json pinned in model-lock.json; check again if that commit changes.
 */
export const TOKENS = [
  { word: 'When', id: 3197 },
  { word: ' are', id: 525 },
  { word: ' office', id: 5163 },
  { word: ' hours', id: 4115 },
  { word: '?', id: 30 },
] as const;
/** num_hidden_layers in the config of Qwen/Qwen3-0.6B. */
const LAYERS = 28;

/** The line LocalPad really finds for this question, by the same search the chat uses. */
const found = retrieve(LYRA.manifest, QUESTION)[0];
const note = found ? quoteFor(QUESTION, found) : '';

/** The order in which a question meets them. */
const ORDER = ['webllm', 'wasm', 'webgpu', 'qwen'];
export const DEVICE: Tech[] = STACK.filter((t) => t.where === 'device').sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
export const NETWORK = STACK.filter((t) => t.where === 'network');
export const SITE = STACK.filter((t) => t.where === 'site');

const NUMBERS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const inWords = (n: number) => NUMBERS[n] ?? String(n);

/** What happens to the question at each stop: the start, the four on the device, the end. */
export const STOPS = [
  { name: 'You ask', says: 'You ask Lyra, one of the example agents. Drag the ring or press the button to follow the question.' },
  { name: 'WebLLM', says: `LocalPad adds the matching note: “${note}” WebLLM hands both to the model.` },
  { name: 'WebAssembly', says: `WebAssembly runs the tokenizer, which cuts the question into ${TOKENS.length} tokens. Each one has a number.` },
  { name: 'WebGPU', says: `WebGPU gives the numbers to your graphics chip, which works through the model’s ${LAYERS} layers.` },
  { name: 'Qwen3', says: 'Qwen3 picks the next token of the answer, and goes round again until the answer is complete.' },
  { name: 'You read', says: 'The answer appears in the tab you asked in. The question stayed on your device the whole way.' },
] as const;
export const LAST = STOPS.length - 1;

/** What each project outside the device can see. */
export const SEES: Record<string, string> = {
  huggingface: 'Sees a download of model files.',
  solana: 'Sees the mint addresses you look up.',
  pump: 'Sees nothing. LocalPad can’t send a launch yet.',
  next: 'Sees which pages you open.',
  postgres: 'Sees nothing. It isn’t connected yet.',
};
