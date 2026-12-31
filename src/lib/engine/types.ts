import type { ModelProfile } from './profiles';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type EngineErrorCode =
  | 'insecure' | 'no-webgpu' | 'no-adapter' | 'no-f16' | 'limits' | 'network' | 'integrity' | 'storage' | 'memory' | 'device-lost' | 'too-long' | 'unknown';

export class EngineError extends Error {
  constructor(readonly code: EngineErrorCode, message: string, readonly retryable = true) {
    super(message);
    this.name = 'EngineError';
  }
}

export type DeviceInfo = { vendor: string; architecture: string; shaderF16: boolean };

export type ProbeResult =
  | { ok: true; device: DeviceInfo; cached: boolean; storage: { usage: number; quota: number } | null }
  | { ok: false; error: EngineError; cached: boolean };

export type PrepareProgress =
  | { phase: 'fetching'; fraction: number | null }
  | { phase: 'compiling'; step: 'weights' | 'shaders' | 'start'; fraction: number | null };

export type StreamRequest = {
  sessionId: string;
  requestId: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature: number;
};

/** Every chunk names the session and request it belongs to, so a late one can be dropped. */
export type StreamChunk = { sessionId: string; requestId: string } & (
  | { type: 'text'; text: string }
  | { type: 'end'; reason: 'stop' | 'length' | 'interrupted'; promptTokens: number | null; replyTokens: number | null }
);

export interface LocalEngine {
  readonly kind: 'webllm' | 'simulated';
  probe(profile: ModelProfile): Promise<ProbeResult>;
  /** Rejects with an AbortError when the signal fires. Safe to call again afterwards. */
  prepare(profile: ModelProfile, options: { onProgress: (p: PrepareProgress) => void; signal: AbortSignal }): Promise<void>;
  countTokens(text: string): Promise<number>;
  stream(request: StreamRequest): AsyncIterable<StreamChunk>;
  interrupt(): Promise<void>;
  /** Clears the conversation held in the model. */
  reset(): Promise<void>;
  unload(): Promise<void>;
  isCached(profile: ModelProfile): Promise<boolean>;
  clearCache(profile: ModelProfile): Promise<void>;
}
