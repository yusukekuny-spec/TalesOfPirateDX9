import { useEffect, useState } from 'preact/hooks';

export interface Route {
  page: string;
  id: string;
  query: URLSearchParams;
}

export function parse(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [page = '', ...rest] = path.split('/');
  return { page: page || 'home', id: decodeURIComponent(rest.join('/')), query: new URLSearchParams(query) };
}

// Following a link starts at the top; going back returns to where the page stood.
const heights = new Map<string, number>();
let current = location.hash;
let followed = false;
addEventListener('scroll', () => heights.set(current, scrollY), { passive: true });
addEventListener('click', (e) => { if ((e.target as Element).closest?.('a[href^="#"]')) followed = true; }, true);
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

export const go = (hash: string) => {
  followed = true;
  location.hash = hash;
};
/** Changes the address without adding a step to the history. */
export const replace = (hash: string) => {
  current = hash;
  history.replaceState(history.state, '', hash);
};

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const change = () => {
      const y = followed ? 0 : (heights.get(location.hash) ?? 0);
      followed = false;
      current = location.hash;
      setRoute(parse(location.hash));
      requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, y)));
    };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  return route;
}

/** A setting of a list that stays while the page is open. */
const kept = new Map<string, unknown>();
export function useKept<T>(key: string, start: T): [T, (v: T) => void] {
  const [value, set] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : start));
  return [value, (v) => { kept.set(key, v); set(v); }];
}
