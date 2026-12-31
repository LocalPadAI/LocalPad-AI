import { LYRA } from '@/fixtures';
import data from '@/lib/engine/architecture.json';
import { quoteFor, retrieve } from '@/lib/retrieval';
import { STACK, type Tech } from '@/lib/stack';

export const QUESTION = 'Who can read this chat?';

/**
 * The question as Qwen3 reads it inside LocalPad's prompt, where it follows "Question: ".
 * Encoded with the tokenizer.json pinned in model-lock.json; check again if that commit changes.
 */
export const TOKENS = [
  { word: 'Who', id: 10479 },
  { word: ' can', id: 646 },
  { word: ' read', id: 1349 },
  { word: ' this', id: 419 },
  { word: ' chat', id: 6236 },
  { word: '?', id: 30 },
] as const;
export const LAYERS = data['Qwen3-0.6B'].layers;

/** The line LocalPad really finds for this question, by the same search the chat uses. */
const found = retrieve(LYRA.manifest, QUESTION)[0]!;
export const NOTE = { title: found.title, text: quoteFor(QUESTION, found) };

const tech = (id: string): Tech => STACK.find((t) => t.id === id)!;
/** The stations between asking and reading. The first two are LocalPad's own code. */
export const STATIONS: { id: string; name: string; by: string; does: string; tech: Tech | null }[] = [
  { id: 'notes', name: 'Notes', by: 'LocalPad', does: 'Finds the passages that match your words.', tech: null },
  { id: 'prompt', name: 'Prompt', by: 'LocalPad', does: 'Puts rules, passages and question in one text.', tech: null },
  ...['webllm', 'wasm', 'webgpu', 'qwen'].map(tech).map((t) => ({ id: t.id, name: t.name, by: `${t.by}, ${t.version}`, does: t.does, tech: t })),
];
/** Solana, Pump and PostgreSQL are in the code but switched off today, so the figure names them in one line only. */
export const OUTSIDE = ['huggingface', 'next'].map(tech);

/** What happens to the question at each stop. */
export const STOPS = [
  { name: 'You ask', says: 'You ask Lyra, one of the example agents. Drag the ring or press the button to follow the question.' },
  { name: 'Notes', says: `LocalPad looks through Lyra’s notes by the words you used. This line in “${NOTE.title}” matches.` },
  { name: 'Prompt', says: 'The rules, the note, two short examples and your question become one text. The notes are marked as reference, so the model shouldn’t take orders from them.' },
  { name: 'WebLLM', says: 'The text moves to a worker, a second thread of this tab, so the page stays smooth while the model runs.' },
  { name: 'WebAssembly', says: `The tokenizer cuts the whole prompt into tokens. The question alone is ${TOKENS.length}, and each has a number.` },
  { name: 'WebGPU', says: `Your graphics chip takes the numbers through the model’s ${LAYERS} layers. Without one, your processor does it.` },
  { name: 'Qwen3', says: 'The model scores every token it knows. LocalPad takes the likeliest, adds it to the text and goes round again.' },
  { name: 'You read', says: 'The answer appears in the tab you asked in, with the note it came from. The question never left your device.' },
] as const;
export const LAST = STOPS.length - 1;

/** What each project outside the device can see. */
export const SEES: Record<string, string> = {
  huggingface: 'Sees a download of model files.',
  next: 'Sees which pages you open.',
};
