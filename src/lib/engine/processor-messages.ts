import type { ProcessorModel } from './profiles';
import type { ChatMessage, EngineErrorCode, PrepareProgress } from './types';

/** What the page asks of processor-worker.ts. Every ask but `stop` ends a reading ahead, waits its turn and gets one `end` or `error` with its id. */
export type Ask =
  | { id: number; do: 'start'; model: ProcessorModel }
  | { id: number; do: 'count'; text: string }
  | { id: number; do: 'stream'; messages: ChatMessage[]; maxTokens: number; temperature: number }
  | { id: number; do: 'read'; messages: ChatMessage[] }
  | { id: number; do: 'clear' }
  | { id: number; do: 'stop' };

/** llama.cpp's own figures for one answer. */
export type Timings = { cache_n: number; prompt_n: number; prompt_ms: number; prompt_per_second: number; predicted_n: number; predicted_per_second: number };
export type Finished = { reason: 'stop' | 'length' | 'interrupted'; timings: Timings | null };

export type Tell =
  | { id: number; is: 'progress'; progress: PrepareProgress }
  | { id: number; is: 'text'; text: string }
  | { id: number; is: 'end'; value: number | Finished | null }
  | { id: number; is: 'error'; code: EngineErrorCode; message: string; retryable: boolean };
