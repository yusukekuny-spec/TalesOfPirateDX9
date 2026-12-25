import { expect, test } from 'vitest';
import { type Build, newBuild } from '../src/engine/build.ts';
import { decodeBuild, encodeBuild } from '../src/share.ts';

const full: Build = {
  ...newBuild(2), name: 'Größe “X”', job: 8, level: 80, rebirth: 3, stats: { STR: 100, AGI: 7, DEX: 5, CON: 40, STA: 9 }, hair: 2062,
  gear: { 9: { id: 1383, roll: { MNATK: 50, STR: 20 }, sockets: 3, gems: [{ gem: 2, level: 5 }, { gem: 14, level: 9 }], level: 10 }, 15: { id: 9604, roll: {}, sockets: 0, gems: [], level: 5 } },
  skills: { 62: 3, 82: 10 }, buffs: [84],
};

test('a build survives the way through a link', async () => {
  const code = await encodeBuild(full);
  expect(code).toMatch(/^[\w-]+$/);
  expect(code.length).toBeLessThan(400);
  expect(await decodeBuild(code)).toEqual(full);
});

test('damaged or foreign links are refused', async () => {
  const code = await encodeBuild(full);
  expect(await decodeBuild(code.slice(0, 20))).toBeNull();
  expect(await decodeBuild('hello')).toBeNull();
  expect(await decodeBuild('')).toBeNull();
  expect(await decodeBuild('A'.repeat(9000))).toBeNull();
});
