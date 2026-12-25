import { describe, expect, test } from 'vitest';
import type { Item, Skill } from '../src/data.ts';
import { newBuild } from '../src/engine/build.ts';
import { forgeValue, rolled } from '../src/engine/engine.ts';
import { displaced, learnProblem, mayBecome, repair, skillPoints, statPoints, usedStats, weaponProblem, wearProblem } from '../src/engine/rules.ts';
import { GEAR_SLOTS, Slot } from '../src/engine/slots.ts';
import { gameData } from './load.ts';

const data = gameData();
const items = new Map<number, Item>(data.items.map((i) => [i.id, i]));
const skills = new Map<number, Skill>(data.skills.map((s) => [s.id, s]));
const find = (test: (i: Item) => boolean) => data.items.find(test)!;

describe('points', () => {
  test('stat points add up as `Lifeup` gives them', () => {
    // 4 at creation, 1 per level, 5 instead on every tenth, 1 more from level 60.
    expect([1, 2, 9, 10, 20].map(statPoints)).toEqual([4, 5, 12, 17, 31]);
    expect(statPoints(80)).toBe(4 + 71 + 8 * 5 + 21);
  });
  test('skill points start at level 10', () => {
    expect([9, 10, 64, 65, 80].map(skillPoints)).toEqual([0, 1, 55, 57, 75]);
  });
});

describe('classes', () => {
  test('follow the character', () => {
    expect([1, 2, 3, 4].filter((c) => mayBecome(c, 8))).toEqual([2]);
    expect([1, 2, 3, 4].filter((c) => mayBecome(c, 12))).toEqual([1, 3]);
    expect([1, 2, 3, 4].filter((c) => mayBecome(c, 13))).toEqual([3, 4]);
  });
  test('a lower level takes the class back a step', () => {
    const b = { ...newBuild(2), job: 8, level: 30 };
    repair(b, items, skills, data);
    expect(b.job).toBe(1);
    b.level = 5;
    repair(b, items, skills, data);
    expect(b.job).toBe(0);
  });
});

describe('equipment', () => {
  test('body, class and level decide who can wear an item', () => {
    const item = find((i) => i.bodies.join() === '2' && i.jobs.includes(8) && i.level > 40);
    expect(wearProblem({ character: 1, job: 9, level: 80 }, item, data)).toMatch(/Only for/);
    expect(wearProblem({ character: 2, job: 8, level: item.level - 1 }, item, data)).toBe(`Needs level ${item.level}`);
    expect(wearProblem({ character: 2, job: 8, level: item.level }, item, data)).toBeNull();
  });
  test('a two-handed weapon and a shield do not go together', () => {
    const great = find((i) => i.type === 2);
    const shield = find((i) => i.type === 11);
    const b = newBuild(2);
    b.gear[Slot.Left] = { id: shield.id, roll: {}, sockets: 0, gems: [], level: 0 };
    expect(displaced(b, great, Slot.Right, items)).toEqual([Slot.Left]);
    b.gear = { [Slot.Right]: { id: great.id, roll: {}, sockets: 0, gems: [], level: 0 } };
    expect(displaced(b, shield, Slot.Left, items)).toEqual([Slot.Right]);
  });
  test('every slot has items for every character', () => {
    for (const slot of GEAR_SLOTS) {
      for (const c of [1, 2, 3, 4]) {
        const any = data.items.some((i) => i.slots.includes(slot) && (!i.bodies.length || i.bodies.includes(c)));
        expect(any, `slot ${slot}, character ${c}`).toBe(true);
      }
    }
  });
  test('rolled values are cut to whole numbers', () => {
    expect(rolled({ flat: { MNATK: [10, 15] } } as unknown as Item, 'MNATK', 50)).toBe(12);
  });
  test('sockets and gems are packed as in the item record', () => {
    expect(forgeValue({ id: 1, roll: {}, sockets: 3, gems: [{ gem: 2, level: 5 }, { gem: 14, level: 3 }], level: 0 })).toBe(3025143000);
  });
});

describe('skills', () => {
  const b = { ...newBuild(2), job: 8, level: 80 };
  test('need the class, the skills before and a level within reach', () => {
    const berserk = skills.get(84)!;
    expect(learnProblem({ ...b, job: 12, character: 1 }, berserk, 1, skills, data)).toMatch(/Not for/);
    const first = berserk.needs[0];
    if (first) expect(learnProblem(b, berserk, 1, skills, data)).toContain(skills.get(first.id)!.name);
    expect(learnProblem({ ...b, skills: Object.fromEntries(berserk.needs.map((n) => [n.id, n.level])) }, berserk, 1, skills, data)).toBeNull();
  });
  test('need the right weapon', () => {
    const shot = skills.get(90)!;
    const bow = find((i) => i.type === 3);
    expect(weaponProblem(b, shot, items, data)).toMatch(/Bow/);
    expect(weaponProblem({ ...b, gear: { [Slot.Left]: { id: bow.id, roll: {}, sockets: 0, gems: [], level: 0 } } }, shot, items, data)).toBeNull();
  });
});

test('repair always ends with a legal build', () => {
  const b = { ...newBuild(4), job: 8, level: 200, rebirth: 9, stats: { STR: 100, AGI: 100, DEX: 100, CON: 100, STA: 1 }, skills: { 84: 10, 99999: 3, 81: 40 }, buffs: [84] };
  b.gear = { [Slot.Head]: { id: 123456, roll: {}, sockets: 0, gems: [], level: 0 } };
  expect(repair(b, items, skills, data).length).toBeGreaterThan(3);
  expect(b.level).toBe(80);
  expect(b.job).not.toBe(8);
  expect(usedStats(b)).toBeLessThanOrEqual(statPoints(80));
  expect(b.gear).toEqual({});
  expect(b.buffs).toEqual([]);
  expect(repair(b, items, skills, data)).toEqual([]);
});

describe('repair', () => {
  const plain = (id: number) => ({ id, roll: {}, sockets: 0, gems: [], level: 0 });
  test('keeps a two-handed weapon and drops what the other hand holds', () => {
    const two = find((i) => i.name === 'Two Handed Sword');
    const shield = find((i) => i.name === 'Steel Shield');
    const b = { ...newBuild(1), job: 1, level: 80, gear: { [Slot.Left]: plain(shield.id), [Slot.Right]: plain(two.id) } };
    const gone = repair(b, items, skills, data);
    expect(Object.keys(b.gear)).toEqual([String(Slot.Right)]);
    expect(gone.join()).toContain(shield.name);
  });
  test('takes only hair for hair', () => {
    const vest = find((i) => i.type === 22 && i.models.every(Boolean));
    const b = { ...newBuild(1), hair: vest.id };
    repair(b, items, skills, data);
    expect(b.hair).toBe(data.defaults[0][0]);
  });
  test('gives only the rebirth that the server offers, and Phyllis is a Voyager only with it', () => {
    const b = { ...newBuild(1), job: 9, level: 80, rebirth: 3 };
    expect(repair(b, items, skills, data).join()).toContain('Rebirth');
    expect(b.rebirth).toBe(1);
    const voyager = { ...newBuild(3), job: 16, level: 80 };
    repair(voyager, items, skills, data);
    expect(voyager.rebirth).toBe(1);
  });
  test('says nothing odd', () => {
    const b = { ...newBuild(1), job: 99, skills: { 62: 0 } };
    expect(repair(b, items, skills, data).join()).not.toMatch(/null|undefined/);
  });
});
