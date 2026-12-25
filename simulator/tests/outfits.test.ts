import { expect, test } from 'vitest';
import { newBuild } from '../src/engine/build.ts';
import { wearProblem } from '../src/engine/rules.ts';
import { OUTFIT_SLOTS } from '../src/engine/slots.ts';
import { gameData } from './load.ts';

const data = gameData();
const items = new Map(data.items.map((i) => [i.id, i]));

test('every outfit has two to four pieces, each for its own slot, that one character can wear together', () => {
  expect(data.outfits.length).toBeGreaterThan(190);
  for (const o of data.outfits) {
    const slots = o.items.map((id) => OUTFIT_SLOTS.find((s) => items.get(id)!.slots.includes(s)));
    expect(slots, o.name).not.toContain(undefined);
    expect(new Set(slots).size, o.name).toBe(slots.length);
    expect(slots.length, o.name).toBeGreaterThan(1);
    const able = [1, 2, 3, 4].filter((c) => o.items.filter((id) => wearProblem(newBuild(c), items.get(id)!, data) === null).length > 1);
    expect(able.length, o.name).toBeGreaterThan(0);
  }
});

test('mistakes in the shop are put right', () => {
  const named = (name: string) => data.outfits.filter((o) => o.name === name).map((o) => o.items);
  // The shop sells a hat for Ami in place of the gloves, a piece twice, and a second jacket in place of gloves.
  expect(named('Dainty')).toEqual([[5438, 5439, 5440, 5441]]);
  expect(named('Sexy')).toEqual([[5446, 5447, 5448, 5449]]);
  expect(named('Seaman')).toEqual([[5387, 5388, 5389]]);
});

test('prices say what the shop sells', () => {
  const extra = (name: string) => data.outfits.filter((o) => o.name === name).flatMap((o) => o.extra);
  expect(extra('Dainty')).toEqual([5440]);
  expect(extra('Catacomb')).toEqual([5372]);
  for (const o of data.outfits) {
    for (const id of o.extra) expect(o.items, o.name).toContain(id);
    if (o.price === null) expect(o.extra, o.name).toEqual([]);
  }
});

test('fashion carries no stats', () => {
  for (const o of data.outfits) for (const id of o.items) expect({ ...items.get(id)!.flat, ...items.get(id)!.coef }).toEqual({});
});
