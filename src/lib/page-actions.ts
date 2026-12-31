import { useEffect, useRef } from 'react';
import type { IconName } from '@/components/Icon';

/** Opens or closes the runtime inspector of the conversation in front. */
export const INSPECT_EVENT = 'localpad:inspect';

export type PageAction = { id: string; label: string; icon: IconName; run: () => void };

const live = new Map<string, () => PageAction>();

/** Offers something this page can do in the command menu, for as long as the caller is on screen. */
export function usePageAction(action: PageAction) {
  const latest = useRef(action);
  useEffect(() => { latest.current = action; });
  const { id } = action;
  useEffect(() => {
    const read = () => latest.current;
    live.set(id, read);
    return () => { if (live.get(id) === read) live.delete(id); };
  }, [id]);
}

export const pageActions = (): PageAction[] => [...live.values()].map((read) => read());
