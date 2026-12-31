import type { TechMarkName } from '@/components/TechMark';
import lock from './engine/model-lock.json';
import processor from './engine/processor-lock.json';

/** What runs LocalPad. Every line is true of the code in this repository; change them together. */
export type Tech = {
  id: string;
  name: string;
  /** Pinned version, commit or licence, as shown to people. */
  version: string;
  by: string;
  /** What it does here, in one sentence. */
  does: string;
  href: string;
  mark: TechMarkName | null;
  where: 'device' | 'network' | 'site';
};

const compact = lock.profiles['compact-v1'];

export const STACK: Tech[] = [
  { id: 'qwen', name: 'Qwen3 0.6B', version: 'Apache 2.0', by: 'Alibaba Cloud', does: 'The open language model that writes the answers.', href: 'https://huggingface.co/Qwen/Qwen3-0.6B', mark: 'qwen', where: 'device' },
  { id: 'webllm', name: 'WebLLM', version: lock.webllm, by: 'MLC AI', does: 'Loads the model and runs it inside the browser tab.', href: 'https://github.com/mlc-ai/web-llm', mark: null, where: 'device' },
  { id: 'webgpu', name: 'WebGPU', version: 'W3C specification', by: 'Your browser', does: 'Lets the page use your own graphics chip.', href: 'https://www.w3.org/TR/webgpu/', mark: 'webgpu', where: 'device' },
  { id: 'wasm', name: 'WebAssembly', version: 'W3C standard', by: 'Your browser', does: 'Runs the compiled model code and the tokenizer.', href: 'https://webassembly.org', mark: 'webassembly', where: 'device' },
  { id: 'wllama', name: 'wllama', version: `${processor.wllama}, MIT`, by: 'The wllama project', does: 'Runs the model on your processor when the browser offers no graphics chip.', href: 'https://github.com/ngxson/wllama', mark: null, where: 'device' },
  { id: 'llamacpp', name: 'llama.cpp', version: `${processor.llamaCpp.split('-')[0]}, MIT`, by: 'ggml.org', does: 'The engine inside wllama, compiled to WebAssembly.', href: 'https://github.com/ggml-org/llama.cpp', mark: null, where: 'device' },
  { id: 'huggingface', name: 'Hugging Face', version: `commit ${compact.commit.slice(0, 7)}`, by: 'Hugging Face', does: 'Hosts the model weights and tokenizer your browser downloads once.', href: `https://huggingface.co/mlc-ai/${compact.modelId}/tree/${compact.commit}`, mark: 'huggingface', where: 'network' },
  { id: 'solana', name: 'Solana', version: 'web3.js 1.99.0', by: 'Solana Foundation', does: 'Holds the tokens and the record of who created each one.', href: 'https://solana.com/docs', mark: 'solana', where: 'network' },
  { id: 'pump', name: 'Pump', version: 'pump-sdk 4.3.2', by: 'Pump', does: 'The token program a launch is prepared for.', href: 'https://github.com/pump-fun/pump-public-docs', mark: null, where: 'network' },
  { id: 'next', name: 'Next.js', version: '16.5.3', by: 'Vercel', does: 'Serves the pages. It has no route that accepts a question.', href: 'https://nextjs.org', mark: 'nextdotjs', where: 'site' },
  { id: 'postgres', name: 'PostgreSQL', version: 'Off until publishing opens', by: 'PostgreSQL Global Development Group', does: 'Will hold the list of published agents.', href: 'https://www.postgresql.org', mark: 'postgresql', where: 'site' },
];
