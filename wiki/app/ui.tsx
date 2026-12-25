import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { BONUS, type Bonus } from '../../simulator/src/data.ts';
import { beings, game, items, maps, noIcon, npcs, quests } from './game.ts';
import { change, toggle, useOwn } from './own.ts';
import { replace, useKept } from './router.ts';
import type { Item, Range } from './types.ts';

export const whole = (n: number) => Math.round(n).toLocaleString('en-US');
export const gold = (n: number) => `${whole(n)} gold`;
/** Small chances keep two meaningful digits: 0.05% must not turn into 0%. */
export function percent(p: number): string {
  const v = p * 100;
  if (v === 0) return '0%';
  return `${v >= 10 ? Number(v.toFixed(1)) : Number(v.toPrecision(2))}%`;
}
export const span = ([a, b]: Range, show: (n: number) => string = whole) => (a === b ? show(a) : `${show(a)}–${show(b)}`);
export function time(s: number): string {
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [h ? `${h} h` : '', m ? `${m} min` : '', s % 60 ? `${s % 60} s` : ''].filter(Boolean).join(' ');
}
export const plural = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;

export const BODIES = ['', 'Lance', 'Carsise', 'Phyllis', 'Ami'];
export const className = (id: number) => game.systems.classes.find((c) => c.id === id)?.name ?? `class ${id}`;
/** Names of the classes that exist; the tables also carry numbers of classes that were never made. */
export const classNames = (ids: number[]) => ids.filter((id) => game.systems.classes.some((c) => c.id === id)).map(className).join(', ');
export const ATTR_NAMES: Record<string, string> = {
  STR: 'Strength', AGI: 'Agility', DEX: 'Accuracy', CON: 'Constitution', STA: 'Spirit', LUK: 'Luck', ASPD: 'Attack speed', ADIS: 'Attack range',
  MNATK: 'Min attack', MXATK: 'Max attack', DEF: 'Defense', MXHP: 'Max HP', MXSP: 'Max SP', FLEE: 'Dodge', HIT: 'Hit rate', CRT: 'Critical',
  MF: 'Drop rate', HREC: 'HP recovery', SREC: 'SP recovery', MSPD: 'Movement speed', COL: 'Pick-up range', PDEF: 'Physical resist', CDIS: 'Chase range',
};
export const SLOTS: Record<number, string> = {
  0: 'Head', 1: 'Face', 2: 'Body', 3: 'Gloves', 4: 'Shoes', 5: 'Necklace', 6: 'Left hand', 7: 'Ring', 8: 'Ring', 9: 'Right hand', 10: 'Bracelet', 11: 'Bracelet', 12: 'Belt',
  13: 'Handguard', 14: 'Wings', 15: 'Cloak', 16: 'Pet', 18: 'Mount', 19: 'Head look', 20: 'Face look', 21: 'Body look', 22: 'Gloves look', 23: 'Shoes look', 24: 'Mount',
  25: 'Aura', 26: 'Dagger look', 27: 'Gun look', 28: 'Sword look', 29: 'Greatsword look', 30: 'Staff look', 31: 'Bow look', 32: 'Left sword look', 33: 'Shield look',
};
export const typeName = (t: number) => game.itemTypes[t] ?? `Type ${t}`;

const sign = (n: number) => (n === 0 ? '0' : n > 0 ? `+${whole(n)}` : `−${whole(-n)}`);
export function bonusLines(i: Item): [string, string][] {
  const out: [string, string][] = [];
  for (const k of BONUS as readonly Bonus[]) {
    const f = i.flat[k];
    if (k === 'MNATK' && f && i.flat.MXATK) {
      out.push(['Attack', `${span(f)} to ${span(i.flat.MXATK)}`]);
      continue;
    }
    if (k === 'MXATK' && f && i.flat.MNATK) continue;
    if (f) out.push([ATTR_NAMES[k], f[0] === f[1] ? sign(f[0]) : `${sign(f[0])} to ${sign(f[1])}`]);
  }
  for (const k of BONUS as readonly Bonus[]) if (i.coef[k]) out.push([ATTR_NAMES[k], `${i.coef[k] > 0 ? '+' : '−'}${Math.abs(i.coef[k]) / 10}%`]);
  return out;
}

/** The lines that tell most, for lists: attack, defense and HP come before the attributes that an item may roll. */
export function mainBonuses(i: Item): string {
  const first = ['Attack', ATTR_NAMES.DEF, ATTR_NAMES.PDEF, ATTR_NAMES.MXHP];
  const lines = bonusLines(i);
  return [...lines.filter(([k]) => first.includes(k)), ...lines.filter(([k]) => !first.includes(k))].slice(0, 3).map(([k, v]) => `${k} ${v}`).join(', ');
}

export function Icon({ name, label, size = 32 }: { name: string; label: string; size?: number }) {
  const style = { width: `${size}px`, height: `${size}px` };
  if (!name || noIcon.has(name)) return <span class="icon none" style={style} aria-hidden="true">{label.slice(0, 1)}</span>;
  return <img class="icon" src={`icon/${encodeURIComponent(name)}.png`} style={style} alt="" loading="lazy" decoding="async" />;
}

export const itemUrl = (id: number) => `#/item/${id}`;
export function ItemLink({ id, count, size = 28 }: { id: number; count?: number | string; size?: number }) {
  const i = items.get(id);
  if (!i) return <span class="gone">Unknown item {id}</span>;
  return (
    <a class="thing" href={itemUrl(id)}>
      <Icon name={i.icon} label={i.name} size={size} />
      <span>{count !== undefined && count !== 1 && count !== '1' ? `${typeof count === 'number' ? whole(count) : count} × ` : ''}{i.name}</span>
    </a>
  );
}
export function BeingLink({ id, level = true }: { id: number; level?: boolean }) {
  const b = beings.get(id);
  if (!b) return <span class="gone">Unknown creature {id}</span>;
  return <a class="thing" href={`#/monster/${id}`}>{b.name}{level && b.kind === 5 ? <small class="lv"> Lv {b.level}</small> : null}</a>;
}
export function NpcLink({ id, place = true }: { id: number; place?: boolean }) {
  const n = npcs.get(id);
  if (!n) return <span class="gone">Unknown NPC {id}</span>;
  return <span class="thing"><a href={`#/npc/${id}`}>{n.name}</a>{place ? <> <Spot map={n.map} x={n.x} y={n.y} mark={`npc:${id}`} /></> : null}</span>;
}
export function QuestLink({ id }: { id: number }) {
  const q = quests.get(id);
  const { done } = useOwn();
  if (!q) return <span class="gone">Unknown quest {id}</span>;
  return <a class={`thing${done.includes(id) ? ' done' : ''}`} href={`#/quest/${id}`}>{q.name}{q.level[0] ? <small class="lv"> Lv {q.level[0]}</small> : null}</a>;
}
export function SkillLink({ id }: { id: number }) {
  const s = game.skills.find((x) => x.id === id);
  if (!s) return <span class="gone">Unknown skill {id}</span>;
  return <a class="thing" href={`#/skill/${id}`}><Icon name={s.icon} label={s.name} size={24} /><span>{s.name}</span></a>;
}
export const mapName = (id: string) => maps.get(id)?.name ?? id;
/** Coordinates as the game shows them, opening the map there. */
export function Spot({ map, x, y, mark }: { map: string; x: number; y: number; mark?: string }) {
  const at = `${Math.floor(x)}, ${Math.floor(y)}`;
  if (!maps.has(map)) return <span class="spot">{map} {at}</span>;
  return <a class="spot" title="Show on the map" href={`#/map/${map}?x=${Math.round(x)}&y=${Math.round(y)}${mark ? `&mark=${mark}` : ''}`}>{mapName(map)} {at}</a>;
}

/** Text from the builder and from the game: {item:1} and its like become links, and so do coordinates of known NPCs. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(\{\w+:[\d.]+\}|\(\s*\d{1,4}\s*,\s*\d{1,4}\s*\))/);
  return (
    <>
      {parts.map((p, i) => {
        const link = p.match(/^\{(\w+):([\d.]+)\}$/);
        if (link) {
          const id = Number.parseInt(link[2], 10);
          if (link[1] === 'item') return <ItemLink key={i} id={id} size={20} />;
          if (link[1] === 'skill') return <SkillLink key={i} id={id} />;
          if (link[1] === 'state') return <StateName key={i} id={id} />;
          if (link[1] === 'pet') return <span key={i}>{PET_SKILLS[id] ?? 'a skill'} level {link[2].split('.')[1]}</span>;
        }
        const spot = p.match(/^\(\s*(\d+)\s*,\s*(\d+)\s*\)$/);
        if (spot) {
          const n = nearNpc(+spot[1], +spot[2], text);
          if (n) return <a key={i} class="spot" href={`#/map/${n.map}?x=${spot[1]}&y=${spot[2]}&mark=npc:${n.id}`}>{p}</a>;
        }
        return p.split('\n').map((line, k) => (k ? [<br key={`${i}-${k}`} />, line] : line));
      })}
    </>
  );
}
function nearNpc(x: number, y: number, text: string) {
  const near = game.npcs.map((n) => ({ n, d: Math.hypot(n.x - x, n.y - y) })).filter((c) => c.d <= 15).sort((a, b) => a.d - b.d);
  const named = near.find(({ n }) => n.name.split(/[\s-]+/).some((w) => w.length > 2 && text.includes(w)));
  return (named ?? near[0])?.n;
}
export const PET_SKILLS: Record<number, string> = {
  1: 'Protection', 2: 'Berserk', 3: 'Magic', 4: 'Recover', 5: 'Meditation', 13: 'Manufacturing', 14: 'Crafting', 15: 'Analyze', 16: 'Cooking',
};
export function StateName({ id }: { id: number }) {
  const s = game.states.find((x) => x.id === id);
  return s ? <a href={`#/states?find=${encodeURIComponent(s.name)}`}>{s.name}</a> : <span>effect {id}</span>;
}

export function Page({ title, sub, icon, star, children }: { title: string; sub?: ComponentChildren; icon?: ComponentChildren; star?: string; children: ComponentChildren }) {
  useEffect(() => { document.title = `${title} – Tales of Pirates wiki`; }, [title]);
  return (
    <article class="page">
      <header class="head">
        {icon}
        <div>
          <h1>{title}</h1>
          {sub ? <p class="sub">{sub}</p> : null}
        </div>
        {star ? <Star id={star} name={title} /> : null}
      </header>
      {children}
    </article>
  );
}
function Star({ id, name }: { id: string; name: string }) {
  const { stars } = useOwn();
  const on = stars.includes(id);
  return (
    <button type="button" class="star" aria-pressed={on} title={on ? 'Remove from favourites' : 'Add to favourites'} aria-label={`Favourite: ${name}`} onClick={() => change((o) => ({ stars: toggle(o.stars, id) }))}>
      {on ? '★' : '☆'}
    </button>
  );
}
export function Note({ id }: { id: string }) {
  const { notes } = useOwn();
  const text = notes[id] ?? '';
  const [open, setOpen] = useState(false);
  if (!open && !text) return <button type="button" class="quiet" onClick={() => setOpen(true)}>Write a note</button>;
  return (
    <label class="own-note">
      <span>Your note</span>
      <textarea
        rows={3} value={text}
        onInput={(e) => {
          const value = e.currentTarget.value;
          change((o) => {
            const next = { ...o.notes, [id]: value };
            if (!value) delete next[id];
            return { notes: next };
          });
        }}
      />
    </label>
  );
}
export function Section({ title, note, children, id }: { title: string; note?: ComponentChildren; children: ComponentChildren; id?: string }) {
  return <section class="section" id={id}><h2>{title}</h2>{note ? <p class="note">{note}</p> : null}{children}</section>;
}
export function Facts({ list }: { list: (readonly [string, ComponentChildren] | null | false | '' | 0 | undefined)[] }) {
  const rows = list.filter((x): x is readonly [string, ComponentChildren] => Boolean(x));
  if (!rows.length) return null;
  return <dl class="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string }[]; onChange: (v: T) => void }) {
  return (
    <div class="choice" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.name}</button>)}
    </div>
  );
}
export function Select<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string }[]; onChange: (v: T) => void }) {
  return (
    <label class="field">
      <span>{label}</span>
      <select value={String(value)} onChange={(e) => { const o = options.find((x) => String(x.value) === e.currentTarget.value); if (o) onChange(o.value); }}>
        {options.map((o) => <option key={o.value} value={String(o.value)}>{o.name}</option>)}
      </select>
    </label>
  );
}
export function NumberField({ label, value, min, max, onChange }: { label: string; value: number | null; min: number; max: number; onChange: (v: number | null) => void }) {
  return (
    <label class="field small">
      <span>{label}</span>
      <input
        type="number" min={min} max={max} value={value ?? ''}
        onInput={(e) => { const v = Number.parseInt(e.currentTarget.value, 10); onChange(Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null); }}
      />
    </label>
  );
}

export interface Column<T> {
  key: string;
  name: string;
  show: (row: T) => ComponentChildren;
  /** Value to sort by; without it the column cannot be sorted. */
  sort?: (row: T) => number | string;
  num?: boolean;
  title?: string;
}
/** A table that sorts by its headings and shows long lists in portions. */
export function Table<T>({ id, columns, rows, start, down, empty = 'Nothing here.', step = 100, rowKey }: {
  id: string; columns: Column<T>[]; rows: T[]; start?: string; down?: boolean; empty?: string; step?: number; rowKey?: (row: T) => string | number;
}) {
  const [order, setOrder] = useKept<{ key: string; down: boolean }>(`${id}.order`, { key: start ?? '', down: down ?? false });
  const [shown, setShown] = useKept(`${id}.shown`, step);
  const sorted = useMemo(() => {
    const by = columns.find((c) => c.key === order.key)?.sort;
    if (!by) return rows;
    const list = rows.map((row, i) => ({ row, i, v: by(row) }));
    list.sort((a, b) => (typeof a.v === 'string' || typeof b.v === 'string' ? String(a.v).localeCompare(String(b.v), 'en', { numeric: true }) : a.v - b.v) * (order.down ? -1 : 1) || a.i - b.i);
    return list.map((x) => x.row);
  }, [rows, order.key, order.down]);
  if (!rows.length) return <p class="empty">{empty}</p>;
  return (
    <>
      <div class="table-box">
        <table class="table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} class={c.num ? 'num' : ''} title={c.title} aria-sort={order.key === c.key ? (order.down ? 'descending' : 'ascending') : undefined}>
                  {c.sort ? (
                    <button type="button" onClick={() => setOrder({ key: c.key, down: order.key === c.key ? !order.down : Boolean(c.num) })}>
                      {c.name}<i aria-hidden="true">{order.key === c.key ? (order.down ? '▾' : '▴') : ''}</i>
                    </button>
                  ) : c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((row, i) => <tr key={rowKey?.(row) ?? i}>{columns.map((c) => <td key={c.key} class={c.num ? 'num' : ''}>{c.show(row)}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {sorted.length > shown ? (
        <p class="more">
          <button type="button" onClick={() => setShown(shown + step * 2)}>Show {Math.min(step * 2, sorted.length - shown)} more</button>
          <span>{whole(shown)} of {whole(sorted.length)}</span>
        </p>
      ) : null}
    </>
  );
}
/** Text box that narrows a list, kept in the address so that it can be linked to. */
export function useFind(page: string, query: URLSearchParams): [string, JSX.Element] {
  const [text, setText] = useKept(`${page}.find`, query.get('find') ?? '');
  const asked = query.get('find');
  useEffect(() => { if (asked !== null && asked !== text) setText(asked); }, [asked]);
  const box = (
    <label class="field grow">
      <span>Find</span>
      <input
        type="search" value={text} placeholder="Name or ID"
        onInput={(e) => { setText(e.currentTarget.value); replace(`#/${page}${e.currentTarget.value ? `?find=${encodeURIComponent(e.currentTarget.value)}` : ''}`); }}
      />
    </label>
  );
  return [text, box];
}
const plainText = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
/** Every word must begin a word of the name (or be the ID). */
export function finder(text: string): (name: string, id?: number | string) => boolean {
  const words = plainText(text).split(' ').filter(Boolean);
  if (!words.length) return () => true;
  return (name, id) => {
    if (words.length === 1 && String(id) === words[0]) return true;
    const n = ` ${plainText(name)}`;
    return words.every((w) => n.includes(` ${w}`));
  };
}
export { plainText };
