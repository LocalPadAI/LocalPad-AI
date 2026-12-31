/**
 * Next follows `history.pushState` only after its router has replaced the browser's version, which
 * happens shortly after the first buttons already work. An earlier change would alter the address
 * and nothing else, so it waits for the router.
 */
function change(method: 'pushState' | 'replaceState', url: URL | string, tries = 0): void {
  if (Object.hasOwn(history, method)) history[method](null, '', url);
  else if (tries < 120) setTimeout(() => change(method, url, tries + 1), 25);
  else location.assign(url);
}

export const pushUrl = (url: URL | string): void => change('pushState', url);
export const replaceUrl = (url: URL | string): void => change('replaceState', url);
