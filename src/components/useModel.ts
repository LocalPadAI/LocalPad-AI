'use client';

import { useEffect } from 'react';
import { useModelChoice } from '@/lib/engine/choice';
import { engineHost } from '@/lib/engine/host';
import { resolveProfile, type Resolved } from '@/lib/engine/profiles';
import type { RuntimeProfile } from '@/lib/manifest';
import { useEngine } from './Runtime';

/** The model that will run here: the visitor's own choice, or what the agent suggests if we have tested it. */
export function useModel(requested: RuntimeProfile = 'compact-v1'): Resolved & { ready: boolean } {
  const engine = useEngine();
  const resolved = resolveProfile(requested, useModelChoice(), engine.runsOn);
  return { ...resolved, ready: engine.phase === 'ready' && engine.profile?.modelId === resolved.profile.modelId };
}

/** Looks at the device for this model, and lets go of another one when the choice changes. */
export function useModelCheck({ profile }: Resolved): void {
  const { phase } = useEngine();
  useEffect(() => {
    if (phase === 'idle') void engineHost().check(profile);
  }, [phase, profile]);
  useEffect(() => {
    const now = engineHost().getState();
    if (now.phase !== 'idle' && now.profile && now.profile.modelId !== profile.modelId) void engineHost().switchTo(profile);
  }, [profile]);
}
