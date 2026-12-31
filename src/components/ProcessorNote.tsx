'use client';

import type { EngineState } from '@/lib/engine/host';
import { useEngine } from './Runtime';

/** Why the model runs on the processor here. Null on devices where it doesn't. */
export function processorReason(engine: EngineState): string | null {
  if (engine.runsOn !== 'processor') return null;
  const none = engine.models?.['compact-v1'].problem?.code === 'no-webgpu';
  return `${none ? 'This browser has no WebGPU' : 'No graphics chip found'}, so the model will run on your processor. It’s slower.`;
}

/** Shown on every screen between "Run locally" and a conversation, except the one that says it can't run. */
export function ProcessorNote() {
  const engine = useEngine();
  const reason = processorReason(engine);
  if (!reason || engine.phase === 'unsupported') return null;
  const died = engine.processor?.diedLoading && (engine.phase === 'consent' || engine.phase === 'stopped' || engine.phase === 'error');
  return (
    <>
      <p className="field-hint">{reason}</p>
      {died && <p className="notice warn"><strong>The last start didn’t finish</strong>This page closed or reloaded while the model was loading. That often means the device ran out of memory. Close other tabs and apps before you try again.</p>}
    </>
  );
}
