import { useSyncExternalStore } from 'react';

const subscribe = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => { window.removeEventListener('online', l); window.removeEventListener('offline', l); };
};
/** False only when the browser itself reports that it has no connection. */
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
