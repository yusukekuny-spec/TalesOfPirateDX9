/** The data: texts that can be read, sums that agree with the server's rules, and values looked up by hand in the tables. */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { atLeastOne, expCut, forgeCost, gemCost, triesFor } from '../app/sums.ts';
import type { Game } from '../app/types.ts';
import { readable } from '../build/text.ts';

const text = readFileSync(new URL('../site/data/game.js', import.meta.url), 'utf8');
const game: Game = JSON.parse(JSON.parse(text.slice(text.indexOf('=') + 1, -1)));
const item = (id: number) => game.items.find((i) => i.id === id)!;

test('leftover Chinese becomes readable, English stays as it is', () => {
  expect(readable('Short Sword')).toBe('Short Sword');
  expect(readable('ÌìÏÉÅä´«Ææ')).toBe('天仙配传奇');
  expect(readable('The ruby glows dimly\u00c2\u00a1\u00c2\u00ad')).toBe('The ruby glows dimly…');
  expect(readable('donï¿½ï¿½t go')).toBe('don’t go');
  expect(readable('Hmmï¿½ï¿½I better run')).toBe('Hmm…I better run');
  expect(readable('ï¿½ï¿½ï¿½ï¿½V5')).toBe('(unreadable)');
});

test('no text in the data is damaged', () => {
  const bad: string[] = [];
  const walk = (v: unknown, at: string) => {
    if (typeof v === 'string') { if (/ï¿½|\ufffd|[\u0080-\u009f]|[ÂÃ][\u0080-\u00bf]|undefined|\[object/.test(v)) bad.push(`${at}: ${v.slice(0, 60)}`); }
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? at : `${at}.${k}`);
  };
  walk(game, '');
  expect(bad).toEqual([]);
});

test('everything that is linked exists, or stands in the list of gaps', () => {
  const items = new Set(game.items.map((i) => i.id));
  const beings = new Set(game.beings.map((b) => b.id));
  const skills = new Set(game.skills.map((s) => s.id));
  const states = new Set(game.states.map((s) => s.id));
  const gaps = game.report.notes.flatMap((n) => n.list).join('\n');
  const lost: string[] = [];
  const need = (set: Set<number>, id: number, where: string) => { if (!set.has(id) && !new RegExp(`(item|monster|skill) ${id}$`, 'm').test(gaps)) lost.push(`${where}: ${id}`); };
  for (const b of game.beings) { for (const [i] of [...b.drops, ...b.questDrops]) need(items, i, `drop of ${b.id}`); for (const [s, share] of b.skills) if (share > 0) need(skills, s, `skill of ${b.id}`); }
  for (const i of game.items) {
    for (const o of i.opens) for (const [x] of o.items) if (x > 0) need(items, x, `opened from ${i.id}`);
    for (const d of i.does) for (const [, kind, id] of d.matchAll(/\{(item|skill|state|being):(\d+)\}/g)) need({ item: items, skill: skills, state: states, being: beings }[kind]!, +id, `text of ${i.id}`);
  }
  for (const n of game.npcs) { for (const t of n.trades) for (const [x] of [...t.takes, ...t.gives]) if (x > 0) need(items, x, `trade of ${n.id}`); for (const t of n.shop?.tabs ?? []) for (const g of t.goods) need(items, g.id, `shop of ${n.id}`); }
  for (const r of game.recipes) for (const i of [r.makes, ...r.needs.map(([x]) => x)]) if (i > 0) need(items, i, 'recipe');
  for (const m of game.maps) for (const [b] of m.spawns) need(beings, b, `monster on ${m.id}`);
  expect(lost).toEqual([]);
});

test('chances are chances', () => {
  for (const b of game.beings) for (const [i, chance] of b.drops) expect(chance > 0 && chance <= 1, `${b.id} drops ${i}: ${chance}`).toBe(true);
  for (const i of game.items) for (const o of i.opens) for (const [x, , chance] of o.items) expect(chance > 0 && chance <= 1.000001, `${i.id} gives ${x}: ${chance}`).toBe(true);
});

test('values from the tables', () => {
  const sword = item(1);
  expect(sword.name).toBe('Short Sword');
  expect(sword.level).toBe(10);
  expect(game.systems.forge.map((p) => Math.round(p * 100))).toEqual([100, 100, 100, 45, 35, 25, 15, 5, 2]);
  expect(game.skills.find((s) => s.id === 84)).toMatchObject({ name: 'Berserk', bookLevel: 60 });
  expect(game.states.find((s) => s.skills.includes(84))?.name).toBe('Berserk');
});

test('sums of the calculators', () => {
  expect(expCut(20, 20)).toBe(1);
  expect(expCut(24, 20)).toBe(1);
  expect(expCut(26, 20)).toBeCloseTo(1.8);
  expect(expCut(99, 1)).toBe(10);
  expect(triesFor(0.5, 0.99)).toBe(7);
  expect(atLeastOne(0.5, 2)).toBe(0.75);
  // Two gems of level 1 at 100%: 5,000 gold. At 50% twice of everything.
  expect(gemCost(2, [1])).toEqual({ base: 2, scrolls: 1, gold: 5000 });
  expect(gemCost(2, [0.5])).toEqual({ base: 4, scrolls: 2, gold: 10000 });
  // Level 0 to 1: one try, one gem of each kind, 100,000 gold.
  expect(forgeCost(0, 1, 0, [1], [1], [1]).total).toEqual({ tries: 1, gold: 100000, gems: 1, refining: 1, scrolls: 0 });
});
