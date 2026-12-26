/** One search over everything. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { beings, game, KINDS, items } from './game.ts';
import { GUIDES } from './guides.tsx';
import { go, type Route } from './router.ts';
import { Icon, mapName, Page, plainText, Section, typeName } from './ui.tsx';

export interface Entry { kind: string; id: number | string; name: string; url: string; about: string; icon: string; words: string; weight: number }
let entries: Entry[] | null = null;
export function index(): Entry[] {
  if (entries) return entries;
  const out: Entry[] = [];
  const add = (kind: string, id: number | string, name: string, url: string, about = '', icon = '', weight = 0) => { if (name) out.push({ kind, id, name, url, about, icon, words: ` ${plainText(name)}`, weight }); };
  for (const i of game.items) add('Items', i.id, i.name, `#/item/${i.id}`, `${typeName(i.type)}${i.level ? `, level ${i.level}` : ''}`, i.icon);
  for (const b of game.beings) add('Creatures', b.id, b.name, `#/monster/${b.id}`, `${KINDS[b.kind] ?? 'Creature'}, level ${b.level}`, '', b.kind === 5 ? 1 : -1);
  for (const n of game.npcs) add('NPCs', n.id, n.name, `#/npc/${n.id}`, `${mapName(n.map)} ${Math.floor(n.x)}, ${Math.floor(n.y)}`);
  for (const q of game.quests) add('Quests', q.id, q.name, `#/quest/${q.id}`, q.level[0] ? `level ${q.level[0]}` : '');
  for (const s of game.skills) add('Skills', s.id, s.name, `#/skill/${s.id}`, s.books.length ? 'players learn it' : '', s.icon, s.books.length ? 1 : -1);
  for (const s of game.states) add('Effects', s.id, s.name, `#/states?find=${encodeURIComponent(s.name)}`, s.text, s.icon);
  for (const m of game.maps) add('Maps', m.id, m.name, `#/map/${m.id}`, m.on ? '' : 'switched off', '', 1);
  for (const m of game.maps) for (const [id, x, y] of m.areas) add('Places', id, game.areas[id], `#/map/${m.id}?x=${x}&y=${y}`, m.name);
  for (const s of game.ships) add('Ships', s.id, s.name, `#/ships?ship=${s.id}`, `level ${s.level}`);
  for (const g of PAGES) add('Pages', g.url, g.name, g.url, '', '', 2);
  for (const g of GUIDES) add('Pages', g.id, g.name, `#/guide/${g.id}`, g.about, '', 2);
  return (entries = out);
}
export const PAGES: { name: string; url: string; group: string; page: string }[] = [
  { name: 'Items', url: '#/items', group: 'World', page: 'items' }, { name: 'Creatures', url: '#/monsters', group: 'World', page: 'monsters' }, { name: 'NPCs', url: '#/npcs', group: 'World', page: 'npcs' },
  { name: 'Quests', url: '#/quests', group: 'World', page: 'quests' }, { name: 'Maps', url: '#/maps', group: 'World', page: 'maps' },
  { name: 'Classes', url: '#/classes', group: 'Character', page: 'classes' }, { name: 'Skills', url: '#/skills', group: 'Character', page: 'skills' }, { name: 'Effects', url: '#/states', group: 'Character', page: 'states' },
  { name: 'Pets', url: '#/pets', group: 'Character', page: 'pets' }, { name: 'Mounts', url: '#/mounts', group: 'Character', page: 'mounts' }, { name: 'Hairstyles', url: '#/hair', group: 'Character', page: 'hair' }, { name: 'Ships', url: '#/ships', group: 'Character', page: 'ships' },
  { name: 'Recipes', url: '#/recipes', group: 'Making and buying', page: 'recipes' }, { name: 'Gems', url: '#/gems', group: 'Making and buying', page: 'gems' }, { name: 'Chests and boxes', url: '#/chests', group: 'Making and buying', page: 'chests' }, { name: 'Item mall', url: '#/mall', group: 'Making and buying', page: 'mall' },
  { name: 'Experience and hunting', url: '#/exp', group: 'Calculators', page: 'exp' }, { name: 'Drop chances', url: '#/drops', group: 'Calculators', page: 'drops' }, { name: 'Forging costs', url: '#/forge', group: 'Calculators', page: 'forge' }, { name: 'Compare items', url: '#/compare', group: 'Calculators', page: 'compare' },
  { name: 'Guides', url: '#/guide', group: 'Knowledge', page: 'guide' }, { name: 'Help and tips', url: '#/help', group: 'Knowledge', page: 'help' }, { name: 'Music', url: '#/music', group: 'Knowledge', page: 'music' }, { name: 'Gaps in the game files', url: '#/report', group: 'Knowledge', page: 'report' },
  { name: 'My wiki', url: '#/mine', group: 'Yours', page: 'mine' },
];

/** Best first: the ID or whole name, then names that begin with the text, then any order of the words. */
export function search(text: string, limit = Infinity): Entry[] {
  const q = plainText(text);
  if (!q) return [];
  const words = q.split(' ');
  const hits: { e: Entry; score: number }[] = [];
  for (const e of index()) {
    let score = -1;
    if (String(e.id) === q && words.length === 1) score = 60;
    else if (e.words === ` ${q}`) score = 100;
    else if (e.words.startsWith(` ${q}`)) score = 80 - Math.min(20, e.words.length - q.length);
    else if (words.every((w) => e.words.includes(` ${w}`))) score = 50 - Math.min(20, e.words.length / 3);
    else if (q.length > 2 && words.every((w) => e.words.includes(w))) score = 20 - Math.min(10, e.words.length / 4);
    if (score >= 0) hits.push({ e, score: score + e.weight * 3 });
  }
  hits.sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name) || String(a.e.id).localeCompare(String(b.e.id), 'en', { numeric: true }));
  return hits.slice(0, limit).map((h) => h.e);
}

export function SearchBox() {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useMemo(() => (text ? search(text, 12) : []), [text]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as Element).closest?.('input, textarea, select');
      if ((e.key === '/' && !typing) || (e.key === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); input.current?.focus(); input.current?.select(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const leave = (url: string) => { setOpen(false); setText(''); input.current?.blur(); go(url); };
  return (
    <form class="search" role="search" onSubmit={(e) => { e.preventDefault(); if (list[at]) leave(at === 0 && !open ? `#/search?q=${encodeURIComponent(text)}` : list[at].url); }} onFocusOut={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <input
        ref={input} type="text" role="combobox" aria-expanded={open && list.length > 0} aria-controls="found" aria-activedescendant={open && list[at] ? `found-${at}` : undefined} aria-label="Search everything by name or ID" placeholder="Search everything by name or ID  ( / )" autocomplete="off" value={text}
        onFocus={() => setOpen(true)} onInput={(e) => { setText(e.currentTarget.value); setAt(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(list.length - 1, at + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && text ? (
        <div class="found" id="found" role="listbox">
          {list.map((e, i) => (
            <a key={`${e.kind}${e.id}${e.url}`} id={`found-${i}`} role="option" aria-selected={i === at} href={e.url} tabIndex={-1} onMouseDown={(x) => x.preventDefault()} onClick={(x) => { if (x.ctrlKey || x.metaKey || x.shiftKey) return; x.preventDefault(); leave(e.url); }} onMouseEnter={() => setAt(i)}>
              {e.icon ? <Icon name={e.icon} label={e.name} size={28} /> : <span class="icon none" style={{ width: '28px', height: '28px' }}>{e.kind.slice(0, 1)}</span>}
              <span>{e.name}<small>{e.kind}{e.about ? ` · ${e.about.slice(0, 60)}` : ''}</small></span>
            </a>
          ))}
          {list.length ? <a class="all" href={`#/search?q=${encodeURIComponent(text)}`} tabIndex={-1} onMouseDown={(x) => x.preventDefault()} onClick={(x) => { x.preventDefault(); leave(`#/search?q=${encodeURIComponent(text)}`); }}>Show everything that matches</a> : <p>Nothing is called “{text}”. Try a part of the name or an ID.</p>}
        </div>
      ) : null}
    </form>
  );
}

export function SearchPage({ route }: { route: Route }) {
  const q = route.query.get('q') ?? '';
  const list = useMemo(() => search(q), [q]);
  const groups = [...new Set(list.map((e) => e.kind))];
  return (
    <Page title={`Search: ${q}`} sub={`${list.length} matches`}>
      {!list.length ? <p class="empty">Nothing is called “{q}”. Try a part of the name or an ID.</p> : null}
      {groups.map((k) => {
        const own = list.filter((e) => e.kind === k);
        return <Section key={k} title={`${k} (${own.length})`}><ul class="hits">{own.slice(0, 120).map((e) => <li key={e.url + e.id}><a href={e.url}>{e.icon ? <Icon name={e.icon} label={e.name} size={28} /> : null}<span>{e.name}<small>{e.about || `ID ${e.id}`}</small></span></a></li>)}</ul>{own.length > 120 ? <p class="fog">and {own.length - 120} more; add a word to narrow it down</p> : null}</Section>;
      })}
    </Page>
  );
}
/** Name and link of something starred or noted, such as item:12. */
export function named(key: string): { name: string; url: string; kind: string; icon: string } | null {
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  const url = `#/${kind}/${id}`;
  switch (kind) {
    case 'item': { const i = items.get(+id); return i ? { name: i.name, url, kind: 'Items', icon: i.icon } : null; }
    case 'monster': { const b = beings.get(+id); return b ? { name: b.name, url, kind: 'Creatures', icon: '' } : null; }
    case 'npc': { const n = game.npcs.find((x) => x.id === +id); return n ? { name: n.name, url, kind: 'NPCs', icon: '' } : null; }
    case 'quest': { const q = game.quests.find((x) => x.id === +id); return q ? { name: q.name, url, kind: 'Quests', icon: '' } : null; }
    case 'skill': { const s = game.skills.find((x) => x.id === +id); return s ? { name: s.name, url, kind: 'Skills', icon: s.icon } : null; }
    case 'map': { const m = game.maps.find((x) => x.id === id); return m ? { name: m.name, url, kind: 'Maps', icon: '' } : null; }
    default: return null;
  }
}
