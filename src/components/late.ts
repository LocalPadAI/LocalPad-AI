import { useCallback, useEffect, useState, type ComponentType } from 'react';

/**
 * A component whose code arrives when it is first wanted. `next/dynamic` takes the whole page down
 * when that request fails, and people do lose their connection here. This one reports it instead.
 */
export function late<P>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  const fetchCode = async () => (loaded ??= await load());

  function useLate(wanted: boolean, onFail?: () => void) {
    const [Part, setPart] = useState<ComponentType<P> | null>(() => loaded);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!wanted || Part || failed) return;
      let live = true;
      fetchCode().then(
        (part) => live && setPart(() => part),
        () => { if (live) { if (onFail) onFail(); else setFailed(true); } },
      );
      return () => { live = false; };
    }, [wanted, Part, failed, onFail]);
    return { Part, failed, retry: useCallback(() => setFailed(false), []) };
  }
  return { fetchCode, useLate };
}
