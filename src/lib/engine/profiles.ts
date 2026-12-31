import type { RuntimeProfile } from '@/lib/manifest';
import lock from './model-lock.json';

export type ModelProfile = {
  profile: RuntimeProfile;
  modelId: string;
  /** Short name people see. */
  label: string;
  family: string;
  /** Pinned to one commit, so an upstream change cannot swap the weights. */
  base: string;
  wasm: string;
  contextWindow: number;
  bytes: { weights: number; total: number };
  integrity: { config: string; model_lib: string; tokenizer: Record<string, string> };
  requiresF16: boolean;
  /** Only a profile we have run end to end is offered. */
  offered: boolean;
  license: string;
  source: string;
};

const p = lock.profiles;
export const PROFILES: Record<RuntimeProfile, ModelProfile> = {
  'compact-v1': { profile: 'compact-v1', label: 'Compact', family: 'Qwen3 0.6B', requiresF16: false, offered: true, license: 'Apache 2.0', source: 'https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f32_1-MLC', ...p['compact-v1'] },
  'balanced-v1': { profile: 'balanced-v1', label: 'Balanced', family: 'Qwen3 1.7B', requiresF16: true, offered: false, license: 'Apache 2.0', source: 'https://huggingface.co/mlc-ai/Qwen3-1.7B-q4f16_1-MLC', ...p['balanced-v1'] },
};

export const DEFAULT_PROFILE = PROFILES['compact-v1'];

/** The profile that will really run. `substituted` tells the interface to say so out loud. */
export function resolveProfile(requested: RuntimeProfile): { profile: ModelProfile; substituted: boolean } {
  const wanted = PROFILES[requested];
  return wanted.offered ? { profile: wanted, substituted: false } : { profile: DEFAULT_PROFILE, substituted: true };
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
