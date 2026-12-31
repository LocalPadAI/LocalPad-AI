'use client';

import { useId } from 'react';
import { modelChoice } from '@/lib/engine/choice';
import { formatBytes, MODELS, PROCESSOR_MODEL, type ModelProfile } from '@/lib/engine/profiles';
import { useEngine, useRuntime } from './Runtime';

const LARGEST = Math.max(...MODELS.map((m) => m.bytes.total));
const memoryBytes = (m: ModelProfile) => (m.runsOn === 'processor' ? m.memory : m.gpu.webllmNeedsMB * 1e6);
export const memoryNeed = (m: ModelProfile) => formatBytes(memoryBytes(m));
export const memoryKind = (m: ModelProfile) => (m.runsOn === 'processor' ? 'memory' : 'graphics memory');

/**
 * Every model this site can run, and how each stands on this device. A model that cannot run here
 * says exactly why. Choosing one downloads nothing.
 */
export function ModelPicker({ selected, onPick }: { selected: ModelProfile; onPick?: () => void }) {
  const engine = useEngine();
  const { notify } = useRuntime();
  const name = useId();
  const busy = engine.phase === 'fetching' || engine.phase === 'compiling';

  const pick = (m: ModelProfile) => {
    if (m.modelId === selected.modelId || m.runsOn === 'processor') return; // the processor has one model, and it is picked by itself
    if (engine.phase === 'ready') notify(`${engine.profile!.family} was unloaded. Its files are still here.`);
    modelChoice.set(m.profile);
    onPick?.();
  };
  return (
    <fieldset className="models" disabled={busy || !engine.models}>
      <legend className="visually-hidden">Model</legend>
      {(engine.runsOn === 'processor' ? [PROCESSOR_MODEL, ...MODELS] : MODELS).map((m) => {
        const standing = engine.models?.[m.profile];
        const chosen = m.modelId === selected.modelId;
        const stored = standing?.stored ?? 0;
        const missing = m.bytes.total - stored;
        const id = `${name}-${m.profile}`;
        // A shortage of storage can be fixed, and the reason below says how much is missing.
        const blocked = Boolean(standing?.problem);
        return (
          <label key={m.profile} className="model" data-chosen={chosen || undefined} data-blocked={blocked || undefined}>
            <input type="radio" name={name} value={m.profile} checked={chosen} disabled={blocked && !chosen} onChange={() => pick(m)} aria-describedby={`${id}-about`} />
            <span className="model-name">{m.family}<span>{m.label}</span></span>
            <span className="model-here numeric">{!standing ? '' : missing <= 0 ? 'On this device' : stored ? `${formatBytes(stored)} of ${formatBytes(m.bytes.total)} here` : formatBytes(m.bytes.total)}</span>
            <ModelThreads model={m} stored={stored / m.bytes.total} />
            <span className="model-about" id={`${id}-about`}>
              <span>{m.precision}. {m.runsOn === 'processor' ? 'Takes' : 'Needs'} about {memoryNeed(m)} of {memoryKind(m)}.</span>
              {standing?.problem && <span className="field-error">{standing.problem.message}</span>}
              {!m.tested && <span className="model-untested">We haven’t run this one from start to finish yet.</span>}
            </span>
          </label>
        );
      })}
      <p className="field-hint">{busy ? 'Stop the start or download first to change the model.' : engine.runsOn === 'processor' ? 'A longer thread is a larger download, and a thicker one needs more memory. The other models need a graphics adapter, and this browser offers none.' : 'A longer thread is a larger download, and a thicker one needs more graphics memory. The memory figures are WebLLM’s. Browsers don’t tell a page how much this device has.'}</p>
    </fieldset>
  );
}

const W = 600;
const H = 30;
const LENS = 100;

/** As long as the download, with one strand for each 200 MB of memory. The part that is already here is lit. */
function ModelThreads({ model, stored }: { model: ModelProfile; stored: number }) {
  const id = useId();
  const end = (model.bytes.total / LARGEST) * W;
  const lens = end / Math.max(1, Math.round(end / LENS)); // whole openings only, so the thread ends closed
  const count = Math.round(memoryBytes(model) / 200e6) * 2;
  const paths = Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * 2 - 1;
    let d = '';
    for (let n = 0; n <= 100; n++) d += `${n ? 'L' : 'M'}${((n / 100) * end).toFixed(1)} ${(H / 2 + t * (H / 2 - 1) * Math.sin(((n / 100) * end * Math.PI) / lens)).toFixed(2)}`;
    return <path key={i} d={d} vectorEffect="non-scaling-stroke" />;
  });
  return (
    <svg className="model-threads" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <clipPath id={id}><rect width={end * Math.min(1, stored)} height={H} /></clipPath>
      <g>{paths}</g>
      {stored > 0 && <g className="lit" clipPath={`url(#${id})`}>{paths}</g>}
    </svg>
  );
}
