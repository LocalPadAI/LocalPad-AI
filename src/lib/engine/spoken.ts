import type { EngineState } from './host';
import { formatBytes, type ModelProfile } from './profiles';

const PART = ['', 'A quarter of the model is downloaded.', 'Half of the model is downloaded.', 'Three quarters of the model are downloaded.'] as const;

/** The part of the whole model that is here. The figures on screen use the same sum. */
export const downloaded = (engine: Pick<EngineState, 'fraction'>, profile: ModelProfile): number | null =>
  (engine.fraction === null ? null : profile.bytes.total - profile.bytes.weights * (1 - engine.fraction));

/**
 * What a screen reader hears while a model starts. The figures on screen change many times a second,
 * so only the start, each quarter and the end are said.
 */
export function spoken(engine: Pick<EngineState, 'phase' | 'fraction' | 'cached' | 'loadedFrom' | 'error'>, profile: ModelProfile, name: string): string {
  switch (engine.phase) {
    case 'idle':
    case 'checking': return 'Checking this device.';
    case 'consent': return engine.cached ? `${name} is ready to start. The model is already in this browser.` : `${name} needs a model. Nothing is downloaded until you agree.`;
    case 'fetching': {
      const quarter = Math.min(3, Math.floor(((downloaded(engine, profile) ?? 0) / profile.bytes.total) * 4));
      return PART[quarter] || `Downloading the model, ${formatBytes(profile.bytes.total)}.`;
    }
    case 'compiling': return 'The model is on this device. Preparing it now.';
    case 'ready': return `${name} is ready. You can ask a question.`;
    case 'stopped': return 'Stopped.';
    case 'error':
    case 'unsupported': return engine.error?.message ?? 'The model did not start.';
  }
}
