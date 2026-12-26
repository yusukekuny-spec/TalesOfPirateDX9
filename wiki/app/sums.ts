/** The sums behind the calculators, as the server does them. */
import type { Being } from './types.ts';

/** How much a kill's experience is divided by: monsters far below or above your level give less. */
export function expCut(player: number, monster: number): number {
  const d = player - monster;
  if (d >= 4) return Math.min(10, 1 + (d - 4) * 0.4);
  if (d <= -10) return Math.min(4, 1 + Math.abs(d - 10) * 0.1);
  return 1;
}
export const expFor = (b: Being, player: number) => Math.floor(Math.max(1, b.exp / expCut(player, b.level)));

/** Chance of at least one, after so many tries. */
export const atLeastOne = (chance: number, tries: number) => 1 - (1 - Math.min(1, chance)) ** tries;
/** Tries needed to get at least one with the given certainty. */
export function triesFor(chance: number, sure: number): number {
  if (chance >= 1) return 1;
  if (chance <= 0) return Infinity;
  return Math.ceil(Math.log(1 - sure) / Math.log(1 - chance) - 1e-9);
}

export interface GemCost { base: number; scrolls: number; gold: number }
/** What a gem of a level costs on average when it is combined from gems of level 1. Both gems are lost on a failure. */
export function gemCost(level: number, rates: number[], bonus = 0): GemCost {
  let c: GemCost = { base: 1, scrolls: 0, gold: 0 };
  for (let l = 1; l < level; l++) {
    const p = Math.min(1, rates[l - 1] + bonus);
    c = { base: (2 * c.base) / p, scrolls: (2 * c.scrolls + 1) / p, gold: (2 * c.gold + 5000) / p };
  }
  return c;
}
/** Average cost of setting a gem from one forging level to another. `other` is the sum of the item's other gem levels. */
export function forgeCost(from: number, to: number, other: number, rates: number[], gem: number[], refining: number[], bonus = 0) {
  const total = { tries: 0, gold: 0, gems: 0, refining: 0, scrolls: 0 };
  const steps: { level: number; rate: number; tries: number; gold: number; gems: number; refining: number }[] = [];
  for (let l = from + 1; l <= to; l++) {
    const rate = Math.min(1, rates[l - 1] + bonus);
    const tries = 1 / rate;
    const a = gemCost(l, gem);
    const b = gemCost(l, refining);
    const step = { level: l, rate, tries, gold: tries * ((other + l) * 100000 + a.gold + b.gold), gems: tries * a.base, refining: tries * b.base };
    steps.push(step);
    total.tries += tries;
    total.gold += step.gold;
    total.gems += step.gems;
    total.refining += step.refining;
    total.scrolls += tries * (a.scrolls + b.scrolls);
  }
  return { steps, total };
}
