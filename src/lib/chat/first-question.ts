import { useSyncExternalStore } from 'react';

/**
 * A question someone picked before the model was ready. It waits in memory, is asked once by the
 * conversation, and is dropped when the run sheet closes.
 */
type Waiting = { agentKey: string; text: string };
let waiting: Waiting | null = null;
const listeners = new Set<() => void>();
const set = (next: Waiting | null) => {
  waiting = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const read = (agentKey: string) => (waiting?.agentKey === agentKey ? waiting.text : null);

export const firstQuestion = {
  read,
  choose: (agentKey: string, text: string) => set({ agentKey, text }),
  drop: () => { if (waiting) set(null); },
};

export function useFirstQuestion(agentKey: string): string | null {
  return useSyncExternalStore(subscribe, () => read(agentKey), () => null);
}
