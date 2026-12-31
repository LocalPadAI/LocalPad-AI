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

export type AdapterLimits = {
  maxBufferSize: number;
  maxStorageBufferBindingSize: number;
  maxComputeWorkgroupStorageSize: number;
  maxStorageBuffersPerShaderStage: number;
  maxComputeInvocationsPerWorkgroup: number;
};
/** The graphics adapter exactly as the browser describes it. Many leave the names blank. */
export type AdapterFacts = { vendor: string; architecture: string; device: string; description: string; features: string[]; limits: AdapterLimits };
export type DeviceFacts = { secure: boolean; webgpu: boolean; adapter: AdapterFacts | null; storage: { usage: number; quota: number } | null };

/** Times measured by WebLLM and this page during one answer. A null was not measured. */
export type RunTiming = {
  /** Reading the prompt and picking the first token. */
  firstTokenSeconds: number | null;
  promptPerSecond: number | null;
  replyPerSecond: number | null;
  /** Tokens of the context window in use when the answer ended. */
  contextTokens: number | null;
};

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
  | { type: 'end'; reason: 'stop' | 'length' | 'interrupted'; promptTokens: number | null; replyTokens: number | null; timing: RunTiming | null }
);

export interface LocalEngine {
  readonly kind: 'webllm' | 'simulated';
  /** What the browser says about this device. Downloads nothing. */
  look(): Promise<DeviceFacts>;
  /** Bytes of this model already in the browser's cache. */
  stored(profile: ModelProfile): Promise<number>;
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
  /** Addresses of the site's own code that only the engine loaded, for the offline copy. */
  files(): Promise<string[]>;
}
