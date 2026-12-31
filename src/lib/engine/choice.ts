import { useSyncExternalStore } from 'react';
import { PROFILES, type ModelKey } from './profiles';

/**
 * The model someone picked on this device, or null while they follow each agent's suggestion. Read
 * once per tab: a choice made in another tab must not change what is running in this one.
 */
const KEY = 'localpad-model';
let choice: ModelKey | null | undefined;
const listeners = new Set<() => void>();

const isKey = (value: string | null): value is ModelKey => value !== null && Object.hasOwn(PROFILES, value);

function read(): ModelKey | null {
  if (choice !== undefined) return choice;
  try {
    const kept = localStorage.getItem(KEY);
    choice = isKey(kept) ? kept : null;
  } catch {
    choice = null;
  }
  return choice;
}

export const modelChoice = {
  get: read,
  set(next: ModelKey | null) {
    choice = next;
    try {
      if (next) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY);
    } catch { /* storage is blocked, so the choice lasts as long as this tab */ }
    listeners.forEach((l) => l());
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function useModelChoice(): ModelKey | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
