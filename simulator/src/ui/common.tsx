import type { ComponentChildren } from 'preact';
import { createContext } from 'preact';
import { useContext, useLayoutEffect, useState } from 'preact/hooks';
import type { Bonus, Item } from '../data.ts';
import { GAME } from '../viewer/assets.ts';
import type { Store } from './store.ts';

export const StoreContext = createContext<Store>(null!);
export const useStore = () => useContext(StoreContext);

let known = new Set<string>();
export const setIcons = (names: string[]) => (known = new Set(names));

/** Game icon; a letter stands in when the client has none. */
export function Icon({ name, label, size = 32 }: { name: string; label: string; size?: number }) {
  if (!known.has(name)) {
    return (
      <span class="icon none" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
        {label.slice(0, 1)}
      </span>
    );
  }
  return <img class="icon" src={`${GAME}icon/${encodeURIComponent(name)}.png`} width={size} height={size} alt="" loading="lazy" decoding="async" />;
}

export function Section({ title, side, children }: { title: string; side?: ComponentChildren; children: ComponentChildren }) {
  return (
    <section class="section">
      <header>
        <h2>{title}</h2>
        {side}
      </header>
      {children}
    </section>
  );
}

/** A number with buttons that keep counting while they are held down by repeated clicks or keys. */
export function Stepper({ label, value, min, max, onChange, wide }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void; wide?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useLayoutEffect(() => setText(String(value)), [value]);
  // Takes what stands in the field: on a busy page `text` can still be a key press behind.
  const commit = (typed: string) => {
    const v = Number.parseInt(typed, 10);
    if (Number.isFinite(v) && v !== value) onChange(Math.min(max, Math.max(min, v)));
    setText(String(value));
  };
  return (
    <span class={`stepper${wide ? ' wide' : ''}`}>
      <button type="button" aria-label={`Lower ${label}`} disabled={value <= min} onClick={(e) => onChange(Math.max(min, value - (e.shiftKey ? 10 : 1)))}>
        −
      </button>
      <input
        type="text" inputMode="numeric" aria-label={label} value={text}
        onInput={(e) => setText(e.currentTarget.value)} onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget.value);
          else if (e.key === 'ArrowUp' && value < max) onChange(value + 1);
          else if (e.key === 'ArrowDown' && value > min) onChange(value - 1);
          else return;
          e.preventDefault();
        }}
      />
      <button type="button" aria-label={`Raise ${label}`} disabled={value >= max} onClick={(e) => onChange(Math.min(max, value + (e.shiftKey ? 10 : 1)))}>
        +
      </button>
    </span>
  );
}

/** Arrow keys walk through a group of radio buttons and choose, as in a form. */
export function arrows(e: KeyboardEvent) {
  const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
  const here = e.currentTarget as HTMLElement;
  const all = [...(here.closest('[role=radiogroup]')?.querySelectorAll<HTMLButtonElement>('[role=radio]:not(:disabled)') ?? [])];
  const next = all[(all.indexOf(here as HTMLButtonElement) + step + all.length) % all.length];
  if (!step || !next) return;
  e.preventDefault();
  next.focus();
  if (next.getAttribute('aria-checked') !== 'true') next.click();
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; name: string; off?: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div class="choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={o.off !== undefined} title={o.off} onKeyDown={arrows}
          onClick={() => o.value !== value && onChange(o.value)}
        >
          {o.name}
        </button>
      ))}
    </div>
  );
}

export const percent = (p: number) => `${Number((p * 100).toFixed(p < 0.1 ? 1 : 0))}%`;
export const whole = (n: number) => Math.round(n).toLocaleString('en-US');
export const gold = (n: number) => `${n.toLocaleString('en-US')} gold`;

export const BONUS_NAMES: Record<Bonus, string> = {
  STR: 'Strength', AGI: 'Agility', DEX: 'Accuracy', CON: 'Constitution', STA: 'Spirit', LUK: 'Luck', ASPD: 'Attack speed', ADIS: 'Attack range',
  MNATK: 'Min attack', MXATK: 'Max attack', DEF: 'Defense', MXHP: 'Max HP', MXSP: 'Max SP', FLEE: 'Dodge', HIT: 'Hit rate', CRT: 'Critical',
  MF: 'Drop rate', HREC: 'HP recovery', SREC: 'SP recovery', MSPD: 'Movement speed', COL: 'Pick-up range', PDEF: 'Physical resist',
};

const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** What an item gives according to the table, one line per bonus. */
export function bonusLines(item: Item): string[] {
  const out: string[] = [];
  for (const [k, r] of Object.entries(item.flat) as [Bonus, [number, number]][]) {
    if (r[0] || r[1]) out.push(`${BONUS_NAMES[k]} ${r[0] === r[1] ? sign(r[0]) : `${sign(r[0])} to ${sign(r[1])}`}`);
  }
  for (const [k, v] of Object.entries(item.coef) as [Bonus, number][]) if (v) out.push(`${BONUS_NAMES[k]} ${sign(v / 10)}%`);
  return out;
}
