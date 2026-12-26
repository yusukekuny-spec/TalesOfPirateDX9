/** Favourites, notes and finished quests: kept by the browser, and exchanged as a file. */
import { useEffect, useState } from 'preact/hooks';

export interface Own {
  stars: string[];
  done: number[];
  notes: Record<string, string>;
  compare: number[];
  level: number;
}
const KEY = 'top-wiki';
const empty = (): Own => ({ stars: [], done: [], notes: {}, compare: [], level: 1 });

export function check(raw: unknown): Own {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Own>;
  const list = <T>(v: unknown, type: string) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === type))] : []) as T[];
  return {
    stars: list<string>(o.stars, 'string'), done: list<number>(o.done, 'number'), compare: list<number>(o.compare, 'number').slice(0, 5),
    notes: Object.fromEntries(Object.entries(o.notes && typeof o.notes === 'object' ? o.notes : {}).filter(([, v]) => typeof v === 'string' && v)),
    level: typeof o.level === 'number' && o.level >= 1 && o.level <= 100 ? Math.floor(o.level) : 1,
  };
}

let own = empty();
/** False when the browser does not let this page keep anything. */
export let keeps = true;
try {
  own = check(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  localStorage.setItem(`${KEY}-test`, '1');
  localStorage.removeItem(`${KEY}-test`);
} catch {
  keeps = false;
}
const watchers = new Set<() => void>();
export function change(edit: (o: Own) => Partial<Own>) {
  own = { ...own, ...edit(own) };
  try {
    localStorage.setItem(KEY, JSON.stringify(own));
  } catch {
    keeps = false;
  }
  for (const w of watchers) w();
}
// Another tab of the wiki changed something.
addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  try { own = check(JSON.parse(e.newValue ?? '{}')); } catch { return; }
  for (const w of watchers) w();
});

export function useOwn(): Own {
  const [, redraw] = useState({});
  useEffect(() => {
    const w = () => redraw({});
    watchers.add(w);
    return () => void watchers.delete(w);
  }, []);
  return own;
}
export const toggle = <T>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
