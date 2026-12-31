import type { RuntimeProfile } from '@/lib/manifest';
import lock from './model-lock.json';

/** Manifests can name the first two. The third is only ever a visitor's own choice. */
export type ModelKey = RuntimeProfile | 'compact-f16-v1';

export type ModelProfile = {
  profile: ModelKey;
  modelId: string;
  /** Short name people see. */
  label: string;
  family: string;
  /** How the weights are stored and calculated with, in a few words. */
  precision: string;
  /** Pinned to one commit, so an upstream change cannot swap the weights. */
  commit: string;
  base: string;
  wasm: string;
  quantization: string;
  contextWindow: number;
  bytes: { weights: number; tokenizer: number; wasm: number; metadata: number; total: number };
  /** Measured by scripts/measure-model.mjs, except the last, which is WebLLM's own figure. */
  gpu: { weights: number; largestTensor: { name: string; bytes: number }; webllmNeedsMB: number };
  integrity: { config: string; model_lib: string; tokenizer: Record<string, string> };
  requiresF16: boolean;
  /** We have run it from start to finish. The interface says so in plain words when we have not. */
  tested: boolean;
  license: string;
  source: string;
};

const make = (profile: ModelKey, rest: Pick<ModelProfile, 'label' | 'family' | 'precision' | 'tested'>): ModelProfile => {
  const pinned = lock.profiles[profile];
  return { ...pinned, ...rest, profile, requiresF16: pinned.requiredFeatures.includes('shader-f16' as never), license: 'Apache 2.0', source: `https://huggingface.co/mlc-ai/${pinned.modelId}` };
};

export const PROFILES: Record<ModelKey, ModelProfile> = {
  'compact-v1': make('compact-v1', { label: 'Compact', family: 'Qwen3 0.6B', precision: '4-bit weights, 32-bit maths', tested: true }),
  'compact-f16-v1': make('compact-f16-v1', { label: 'Compact, 16-bit', family: 'Qwen3 0.6B', precision: '4-bit weights, 16-bit maths', tested: false }),
  'balanced-v1': make('balanced-v1', { label: 'Balanced', family: 'Qwen3 1.7B', precision: '4-bit weights, 16-bit maths', tested: false }),
};
export const MODELS = Object.values(PROFILES);
export const DEFAULT_PROFILE = PROFILES['compact-v1'];

export type Resolved = {
  profile: ModelProfile;
  /** What the agent's manifest suggests. */
  suggested: ModelProfile;
  /** `untested`: the agent suggests a model we have not run, so the default runs unless someone picks it. */
  because: 'suggested' | 'chosen' | 'untested';
};

/** The model that will really run. When it is not the suggested one, the interface says so out loud. */
export function resolveProfile(requested: RuntimeProfile, choice: ModelKey | null = null): Resolved {
  const suggested = PROFILES[requested];
  if (choice) return { profile: PROFILES[choice], suggested, because: 'chosen' };
  return suggested.tested ? { profile: suggested, suggested, because: 'suggested' } : { profile: DEFAULT_PROFILE, suggested, because: 'untested' };
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
