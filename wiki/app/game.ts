/** The data that `data/game.js` hands over, with quick look-ups and all links turned round. */
import type { Being, Game, GameMap, Item, Npc, Quest, Rule, Trade } from './types.ts';

declare global {
  interface Window { GAME_DATA: string }
}

export type Source =
  | { by: 'drop'; being: number; chance: number; quest: boolean }
  | { by: 'shop'; npc: number; price: number; port: string; range: number }
  | { by: 'trade'; npc: number; trade: Trade; chance: number }
  | { by: 'quest'; quest: number; count: number; pick: boolean; when: 'prize' | 'start' | 'bonus'; chance: number }
  | { by: 'mall'; pack: number; count: number }
  | { by: 'chest'; item: number; count: number; chance: number }
  | { by: 'recipe'; recipe: number }
  | { by: 'find'; map: string; find: number }
  | { by: 'analyze'; catalyst: number; level: number };
export type Use =
  | { by: 'quest'; quest: number; count: number }
  | { by: 'recipe'; recipe: number; count: [number, number] }
  | { by: 'trade'; npc: number; trade: Trade; count: number }
  | { by: 'sell'; npc: number; price: number; port: string; range: number }
  | { by: 'hair'; hair: number; count: number }
  | { by: 'text'; text: string };

export interface Place {
  map: string;
  /** Creatures placed one by one, and creatures per spawn area. */
  points: number;
  zones: { zone: number; count: number; seconds: number }[];
}

export const byId = <T extends { id: number }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
};

export function link(game: Game) {
  const sources = new Map<number, Source[]>();
  const uses = new Map<number, Use[]>();
  const places = new Map<number, Place[]>();
  const hunts = new Map<number, number[]>();
  const npcsOf = new Map<number, number[]>();
  const books = new Map<number, number[]>();
  const packs = new Map<number, number>();
  const once = <T>(m: Map<number, T[]>, k: number, v: T, same: (a: T) => boolean) => {
    if (!m.get(k)?.some(same)) push(m, k, v);
  };

  for (const b of game.beings) {
    for (const [i, chance] of b.drops) push(sources, i, { by: 'drop', being: b.id, chance, quest: false });
    for (const [i, chance] of b.questDrops) push(sources, i, { by: 'drop', being: b.id, chance, quest: true });
  }
  for (const n of game.npcs) {
    push(npcsOf, n.being, n.id);
    for (const t of n.shop?.tabs ?? []) {
      for (const g of t.goods) {
        const entry = { npc: n.id, price: g.price, port: n.shop!.berth, range: g.range ?? 0 };
        if (t.name === 'You can sell') push(uses, g.id, { by: 'sell', ...entry });
        else push(sources, g.id, { by: 'shop', ...entry });
      }
    }
    for (const t of n.trades) {
      for (const [i, , chance] of t.gives) push(sources, i, { by: 'trade', npc: n.id, trade: t, chance });
      for (const [i, count] of t.takes) push(uses, i, { by: 'trade', npc: n.id, trade: t, count });
    }
  }
  for (const q of game.quests) {
    const give = (acts: Rule[], when: 'prize' | 'start', pick: boolean) => {
      for (const a of acts) {
        if ((a[0] !== 'GiveItem' && a[0] !== 'GiveFor') || typeof a[1] !== 'number') continue;
        const id = a[1];
        const count = Number(a[2]) || 1;
        once(sources, id, { by: 'quest', quest: q.id, count, pick, when, chance: 1 }, (s) => s.by === 'quest' && s.quest === q.id && s.when === when);
      }
    };
    give(q.prize, 'prize', q.pick);
    for (const e of q.ends) give(e.acts, 'prize', false);
    for (const s of q.starts) give(s.acts, 'start', false);
    for (const r of q.rounds) {
      for (const b of r.bonus) for (const [i, chance] of b.items) once(sources, i, { by: 'quest', quest: q.id, count: 1, pick: false, when: 'bonus', chance }, (s) => s.by === 'quest' && s.quest === q.id);
    }
    for (const g of [...q.goals, ...q.rounds.flatMap((r) => r.goals)]) {
      if (g.kind === 'item' && g.id) once(uses, g.id, { by: 'quest', quest: q.id, count: g.count }, (u) => u.by === 'quest' && u.quest === q.id);
      if (g.kind === 'kill' && g.id && !hunts.get(g.id)?.includes(q.id)) push(hunts, g.id, q.id);
    }
    for (const e of q.ends) {
      for (const a of e.acts) if (a[0] === 'TakeItem' && typeof a[1] === 'number') once(uses, a[1], { by: 'quest', quest: q.id, count: Number(a[2]) || 1 }, (u) => u.by === 'quest' && u.quest === q.id);
    }
  }
  game.mall.forEach((p) => {
    packs.set(p.id, p.id);
    if (p.on) for (const [i, count] of p.items) push(sources, i, { by: 'mall', pack: p.id, count });
  });
  for (const c of game.items) {
    for (const o of c.opens) {
      for (const [i, count, chance] of o.items) once(sources, i, { by: 'chest', item: c.id, count, chance }, (s) => s.by === 'chest' && s.item === c.id && s.count === count);
    }
  }
  game.recipes.forEach((r, index) => {
    push(sources, r.makes, { by: 'recipe', recipe: index });
    for (const [i, a, b] of r.needs) push(uses, i, { by: 'recipe', recipe: index, count: [a, b] });
  });
  for (const a of game.systems.analyze) for (const i of new Set(a.items)) push(sources, i, { by: 'analyze', catalyst: a.catalyst, level: a.level });
  for (const h of game.hairs) for (const [i, count] of h.needs) push(uses, i, { by: 'hair', hair: h.id, count });
  for (const [i, n] of game.systems.guild.items) push(uses, i, { by: 'text', text: `Founding a guild takes ${n}.` });
  for (const s of game.skills) for (const b of s.books) push(books, b, s.id);

  for (const m of game.maps) {
    const count = new Map<number, number>();
    for (const [b] of m.spawns) count.set(b, (count.get(b) ?? 0) + 1);
    const at = new Map<number, Place>();
    const place = (b: number) => {
      let p = at.get(b);
      if (!p) at.set(b, (p = { map: m.id, points: count.get(b) ?? 0, zones: [] }));
      return p;
    };
    for (const b of count.keys()) place(b);
    m.zones.forEach((z, i) => z.beings.forEach(([b, n, seconds]) => place(b).zones.push({ zone: i, count: n, seconds })));
    m.finds.forEach((f, i) => { if (f.item) push(sources, f.item, { by: 'find', map: m.id, find: i }); });
    for (const [b, p] of at) push(places, b, p);
  }

  // Quests in a row: one leaves a record behind, the next asks for it.
  const after = new Map<number, number[]>();
  const before = new Map<number, number[]>();
  for (const q of game.quests) {
    for (const s of q.starts) {
      for (const r of s.rules) {
        if (r[0] !== 'HasRecord') continue;
        for (const p of game.records[r[1] as number] ?? []) {
          if (p === q.id) continue;
          if (!before.get(q.id)?.includes(p)) push(before, q.id, p);
          if (!after.get(p)?.includes(q.id)) push(after, p, q.id);
        }
      }
    }
    for (const e of q.ends) {
      for (const a of e.acts) {
        if (a[0] !== 'ObligeAcceptMission' || typeof a[1] !== 'number' || a[1] === q.id) continue;
        if (!before.get(a[1])?.includes(q.id)) push(before, a[1], q.id);
        if (!after.get(q.id)?.includes(a[1])) push(after, q.id, a[1]);
      }
    }
  }
  return { sources, uses, places, hunts, npcsOf, books, before, after };
}

export let game: Game;
export let links: ReturnType<typeof link>;
export let items: Map<number, Item>;
export let beings: Map<number, Being>;
export let npcs: Map<number, Npc>;
export let quests: Map<number, Quest>;
export let maps: Map<string, GameMap>;
export let noIcon: Set<string>;

export function load(data: Game) {
  game = data;
  items = byId(game.items);
  beings = byId(game.beings);
  npcs = byId(game.npcs);
  quests = byId(game.quests);
  maps = new Map(game.maps.map((m) => [m.id, m]));
  noIcon = new Set(game.missing.icons);
  links = link(game);
}

/** Who a creature is, by the way the server runs it. */
export const KINDS: Record<number, string> = { 1: 'Player', 2: 'NPC', 3: 'Event NPC', 5: 'Monster', 6: 'Tree', 7: 'Ore', 8: 'Fish', 9: 'Wreck', 10: 'Pet', 17: 'Building' };
export const GATHER = new Set([6, 7, 8, 9]);

export type Group = 'Weapons' | 'Armor' | 'Accessories' | 'Looks' | 'Gems' | 'Pets and mounts' | 'Skill books' | 'Usable items' | 'Materials and goods' | 'Quest items' | 'Ships' | 'Hair' | 'Other';
export const GROUPS: Group[] = ['Weapons', 'Armor', 'Accessories', 'Looks', 'Gems', 'Usable items', 'Skill books', 'Materials and goods', 'Quest items', 'Pets and mounts', 'Ships', 'Hair', 'Other'];
export function groupOf(i: Item): Group {
  if (i.slots.length && i.slots.every((s) => s >= 19) && i.slots[0] !== 24) return 'Looks';
  if ([1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 17, 18, 19, 29].includes(i.type)) return 'Weapons';
  if (i.type === 28 || (i.type === 20 && !i.slots.length)) return 'Hair';
  if ([20, 22, 23, 24, 27].includes(i.type)) return 'Armor';
  if ([25, 26, 81, 82, 83, 88].includes(i.type)) return 'Accessories';
  if (i.type === 44) return 'Looks';
  if ([49, 50].includes(i.type)) return 'Gems';
  if ([57, 58, 59, 67, 77, 78, 90].includes(i.type)) return 'Pets and mounts';
  if ([34, 35].includes(i.type)) return 'Skill books';
  if ([51, 52, 53, 55, 56, 64, 43].includes(i.type) && i.id !== 890 && i.id !== 891) return 'Ships';
  if (i.type === 42) return 'Quest items';
  if ([0, 21].includes(i.type)) return 'Other';
  if ([31, 36].includes(i.type)) return 'Usable items';
  return 'Materials and goods';
}
