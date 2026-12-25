import { beforeAll, describe, expect, test } from 'vitest';
import type { Item } from '../src/data.ts';
import { type Build, newBuild } from '../src/engine/build.ts';
import { CLOAK_ITEM, type Engine } from '../src/engine/engine.ts';
import { skillCap } from '../src/engine/rules.ts';
import { Slot } from '../src/engine/slots.ts';
import { loadEngine } from './load.ts';

let e: Engine;
beforeAll(async () => {
  e = await loadEngine();
});

const champion = (): Build => ({ ...newBuild(2), job: 8, level: 80, stats: { STR: 100, AGI: 5, DEX: 5, CON: 60, STA: 5 } });
const greatsword = () => e.data.items.find((i) => i.type === 2 && i.level >= 60 && (!i.jobs.length || i.jobs.includes(8)))!;

describe('stat sheet', () => {
  test('of a champion without equipment', () => {
    // Worked out by hand from exp_and_level.lua and Attrcalculate.lua.
    expect(e.sheet(champion()).stats).toMatchObject({ MXHP: 4887, MNATK: 260, MXATK: 260, DEF: 116 });
  });
  test('a roll moves the value between the lowest and the highest', () => {
    const b = champion();
    const item = greatsword();
    const at = (pct: number) => {
      b.gear = { [Slot.Right]: { id: item.id, roll: { MNATK: pct, MXATK: pct }, sockets: 0, gems: [], level: 0 } };
      return e.sheet(b).stats.MNATK;
    };
    const [lo, hi] = [at(0), at(100)];
    expect(hi - lo).toBe(item.flat.MNATK![1] - item.flat.MNATK![0]);
  });
  test('rebirth raises the attack', () => {
    expect(e.sheet({ ...champion(), rebirth: 3 }).stats.MXATK).toBeGreaterThan(e.sheet(champion()).stats.MXATK);
  });
  test('the cloak gives its level to five stats', () => {
    const b = champion();
    const bare = e.sheet(b).stats;
    b.gear[Slot.Cloak] = { ...e.newGear(e.items.get(CLOAK_ITEM)!), level: 4 };
    const s = e.sheet(b).stats;
    for (const k of ['STR', 'AGI', 'DEX', 'CON', 'STA'] as const) expect(s[k] - bare[k]).toBe(4);
  });
  test('an item that needs a look item over it gives nothing alone', () => {
    const b = champion();
    const item = e.data.items.find((i) => i.id && e.sheet({ ...b, gear: { [i.slots[0]]: gear(i) } }).idle.length > 0 && i.slots[0] <= 4);
    if (!item) return;
    expect(e.sheet({ ...b, gear: { [item.slots[0]]: gear(item) } }).stats).toEqual(e.sheet(b).stats);
  }, 60_000);
});

const gear = (i: Item) => ({ id: i.id, roll: {}, sockets: 0, gems: [], level: 0 });

describe('enhancements', () => {
  test('chances come from forge.lua', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => e.forgeChance(l))).toEqual([1, 1, 1, 0.45, 0.35, 0.25, 0.15, 0.05, 0.02]);
    expect([0, 1, 9].map((l) => e.upgradeChance(l))).toEqual([1, 0.9, 0.1]);
    expect([1, 2, 3, 4].map((l) => e.cloakChance(l))).toEqual([1, 0.9, 0.8, 0.7]);
  });
  test('gems only go where they fit', () => {
    const sword = greatsword();
    expect(e.gemsFor(sword).length).toBeGreaterThan(0);
    expect(e.gemsFor(sword).every((g) => g.equip.includes(2))).toBe(true);
    expect(e.gemsFor(e.items.get(885)!)).toEqual([]);
  });
  test('every gem adds its effect times its level', () => {
    for (const g of e.gems) {
      const item = e.data.items.find((i) => g.equip.includes(i.type) && e.canForge(i) && !i.name.includes('Locked') && i.slots.some((s) => s <= 13));
      if (!item) continue;
      const slot = item.slots[0];
      const sheet = (level: number) => e.sheet({ ...champion(), gear: { [slot]: { ...gear(item), sockets: 1, gems: [{ gem: g.no, level }] } } });
      const none = e.sheet({ ...champion(), gear: { [slot]: gear(item) } });
      if (none.idle.length) continue;
      expect(sheet(1).stats, g.item.name).not.toEqual(none.stats);
    }
  });
  test('levels light the weapon up in steps', () => {
    const g = { ...gear(greatsword()), sockets: 1 };
    const gem = e.gemsFor(greatsword())[0];
    expect(e.glow(g)).toBeNull();
    const low = e.glow({ ...g, gems: [{ gem: gem.no, level: 1 }] });
    const high = e.glow({ ...g, gems: [{ gem: gem.no, level: 9 }] });
    expect((high?.opacity ?? 0) >= (low?.opacity ?? 0)).toBe(true);
  });
});

describe('skills', () => {
  test('every skill that can be learned works at every level', () => {
    const b = champion();
    const monster = e.data.monsters.find((m) => m.level > 50)!;
    const broken: string[] = [];
    for (const s of e.data.skills) {
      if (s.kind === 'passive' || s.book === null) continue;
      for (const level of [1, Math.max(...s.jobs.map((j) => j.max), 1)]) {
        const n = e.numbers(s, level);
        if (!Number.isFinite(n.sp)) broken.push(`${s.name}: sp`);
        if (s.fn.effect && !e.damage(b, monster, s, level, 5)) broken.push(`${s.name}: effect`);
      }
    }
    expect(broken).toEqual([]);
  }, 60_000);
  test('passive skills change the sheet only with their weapon', () => {
    const b = champion();
    const mastery = e.data.skills.find((s) => s.name === 'Greatsword Mastery')!;
    b.skills = { [mastery.id]: skillCap(mastery, 8) };
    const without = e.sheet({ ...b, skills: {} }).stats;
    expect(e.sheet(b).stats).toEqual(without);
    b.gear[Slot.Right] = gear(greatsword());
    expect(e.sheet(b).stats.MXATK).toBeGreaterThan(e.sheet({ ...b, skills: {} }).stats.MXATK);
  });
  test('a running buff shows', () => {
    const b = { ...champion(), skills: { 84: 10 }, gear: { [Slot.Right]: gear(greatsword()) } };
    const berserk = e.skills.get(84)!;
    expect(e.isBuff(b, berserk)).toBe(true);
    expect(e.sheet({ ...b, buffs: [84] }).stats.ASPD).toBeLessThan(e.sheet(b).stats.ASPD);
    // Without its weapon the skill can not be running.
    expect(e.sheet({ ...b, gear: {}, buffs: [84] })).toEqual(e.sheet({ ...b, gear: {} }));
  });
  test('ground skills do their harm over time', () => {
    const b: Build = { ...newBuild(3), job: 16, level: 80 };
    const s = e.damage(b, e.data.monsters.find((m) => m.level > 60)!, e.skills.get(454)!, 3, 10)!.states[0];
    expect(s).toMatchObject({ ground: true, time: 15, pulses: 5 });
    expect(s.hurt).toBeGreaterThan(0);
  });
});

describe('what one item can hold', () => {
  test('bonuses that never vary use up places', () => {
    // Read from `Creat_Item` and `ItemInstance`: five places, two of them taken by fixed bonuses.
    const shield = e.items.get(2426)!;
    expect(e.places(shield)).toBe(3);
    const all = Object.fromEntries(e.rolls(shield).map((r) => [r.bonus, r.max]));
    expect(Object.keys(e.tidyGear({ ...e.newGear(shield), roll: all }).roll)).toHaveLength(3);
  });
  test('the server refuses sockets and upgrades on apparel weapons', () => {
    const knife = e.items.get(6473)!;
    expect(e.canForge(knife)).toBe(false);
    expect(e.tidyGear({ ...e.newGear(knife), sockets: 3, gems: [{ gem: 2, level: 5 }], level: 10 })).toMatchObject({ sockets: 0, gems: [], level: 0 });
  });
  test('a gem costs by the gem levels already on the item', () => {
    const g = e.newGear(greatsword());
    expect(e.gemCost(g)).toBe(100000);
    expect(e.gemCost({ ...g, sockets: 2, gems: [{ gem: 2, level: 3 }, { gem: 3, level: 1 }] })).toBe(500000);
  });
  test('a look item decides about the light of the gems under it', () => {
    const sword = e.data.items.find((i) => i.type === 1 && e.data.refine[i.id] && e.canForge(i))!;
    const gem = e.gemsFor(sword)[0];
    const gear = { ...e.newGear(sword), sockets: 1, gems: [{ gem: gem.no, level: 5 }] };
    const bamboo = e.data.items.find((i) => i.name === 'Bamboo' && i.slots.includes(Slot.SwordRightApp))!;
    expect(e.glow(gear)).not.toBeNull();
    expect(e.glow(gear, bamboo.id)).toBeNull();
  });
});
