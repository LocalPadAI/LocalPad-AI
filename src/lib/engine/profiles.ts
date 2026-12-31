import type { RuntimeProfile } from '@/lib/manifest';
import lock from './model-lock.json';
import { buildHere } from './processor';
import processor from './processor-lock.json';

/** Manifests can name the first two. The third is only ever a visitor's own choice. */
export type ModelKey = RuntimeProfile | 'compact-f16-v1';

type Pinned = {
  modelId: string;
  /** Short name people see. */
  label: string;
  family: string;
  /** How the weights are stored and calculated with, in a few words. */
  precision: string;
  /** Pinned to one commit, so an upstream change cannot swap the weights. */
  commit: string;
  base: string;
  /** The compiled code, served from public/models. */
  wasm: string;
  quantization: string;
  contextWindow: number;
  bytes: { weights: number; tokenizer: number; wasm: number; metadata: number; total: number };
  /** We have run it from start to finish. The interface says so in plain words when we have not. */
  tested: boolean;
  license: string;
  source: string;
};
export type GraphicsModel = Pinned & {
  runsOn: 'graphics';
  profile: ModelKey;
  /** Measured by scripts/measure-model.mjs, except the last, which is WebLLM's own figure. */
  gpu: { weights: number; largestTensor: { name: string; bytes: number }; webllmNeedsMB: number };
  integrity: { config: string; model_lib: string; tokenizer: Record<string, string> };
  requiresF16: boolean;
};
/** Runs where the browser offers no graphics adapter. Pinned by scripts/measure-processor-model.mjs. */
export type ProcessorModel = Pinned & {
  runsOn: 'processor';
  profile: 'compact-processor-v1';
  file: string;
  /** Of the whole file. The browser checks it in parts, listed in processor-parts.json. */
  sha256: string;
  build: 'main' | 'compat';
  wasmIntegrity: string;
  /** Bytes of memory the runtime holds after an answer. */
  memory: number;
};
export type ModelProfile = GraphicsModel | ProcessorModel;

const make = (profile: ModelKey, rest: Pick<ModelProfile, 'label' | 'family' | 'precision' | 'tested'>): GraphicsModel => {
  const pinned = lock.profiles[profile];
  return { ...pinned, ...rest, runsOn: 'graphics', profile, requiresF16: pinned.requiredFeatures.includes('shader-f16' as never), license: 'Apache 2.0', source: `https://huggingface.co/mlc-ai/${pinned.modelId}` };
};

export const PROFILES: Record<ModelKey, GraphicsModel> = {
  'compact-v1': make('compact-v1', { label: 'Compact', family: 'Qwen3 0.6B', precision: '4-bit weights, 32-bit maths', tested: true }),
  'compact-f16-v1': make('compact-f16-v1', { label: 'Compact, 16-bit', family: 'Qwen3 0.6B', precision: '4-bit weights, 16-bit maths', tested: false }),
  'balanced-v1': make('balanced-v1', { label: 'Balanced', family: 'Qwen3 1.7B', precision: '4-bit weights, 16-bit maths', tested: false }),
};
export const MODELS = Object.values(PROFILES);
export const DEFAULT_PROFILE = PROFILES['compact-v1'];

function forProcessor(build: ProcessorModel['build']): ProcessorModel {
  const { file: wasm, bytes, integrity, memory } = processor.runtime[build];
  return {
    runsOn: 'processor', profile: 'compact-processor-v1', modelId: processor.modelId, label: 'Compact, for processors', family: 'Qwen3 0.6B', precision: '4-bit weights',
    commit: processor.commit, base: processor.base, file: processor.file, sha256: processor.sha256, quantization: processor.quantization, contextWindow: processor.contextWindow,
    build, wasm, wasmIntegrity: integrity, memory, bytes: { weights: processor.bytes, tokenizer: 0, wasm: bytes, metadata: 0, total: processor.bytes + bytes }, // the file holds the tokenizer too
    tested: true, license: 'Apache 2.0', source: `https://huggingface.co/${processor.repository}`,
  };
}
/** The model for a browser without a graphics adapter. Its compiled code comes in two builds, and only one fits a browser. */
export const PROCESSOR_MODEL = forProcessor(buildHere());
export const ALL_MODELS: readonly ModelProfile[] = [...MODELS, PROCESSOR_MODEL];
/** The same request on this kind of hardware. */
export const fitting = (profile: ModelProfile, runsOn: ModelProfile['runsOn']): ModelProfile => (profile.runsOn === runsOn ? profile : runsOn === 'processor' ? PROCESSOR_MODEL : DEFAULT_PROFILE);

export type Resolved = {
  profile: ModelProfile;
  /** What the agent's manifest suggests. */
  suggested: ModelProfile;
  /**
   * `untested`: the agent suggests a model we have not run, so the default runs unless someone picks it.
   * `processor`: there is no graphics adapter, and one model runs without.
   */
  because: 'suggested' | 'chosen' | 'untested' | 'processor';
};

/** The model that will really run. When it is not the suggested one, the interface says so out loud. */
export function resolveProfile(requested: RuntimeProfile, choice: ModelKey | null = null, runsOn: ModelProfile['runsOn'] | null = null): Resolved {
  const suggested = PROFILES[requested];
  if (runsOn === 'processor') return { profile: PROCESSOR_MODEL, suggested, because: 'processor' };
  if (choice) return { profile: PROFILES[choice], suggested, because: 'chosen' };
  return suggested.tested ? { profile: suggested, suggested, because: 'suggested' } : { profile: DEFAULT_PROFILE, suggested, because: 'untested' };
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
