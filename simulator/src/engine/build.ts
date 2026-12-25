import type { Bonus } from '../data.ts';
import type { SlotId } from './slots.ts';

export interface SocketGem {
  /** Number in the server's gem list. */
  gem: number;
  level: number;
}

export interface Gear {
  id: number;
  /** Percentage (0-100) between the lowest and highest value per rolled bonus. */
  roll: Partial<Record<Bonus, number>>;
  sockets: number;
  gems: SocketGem[];
  /** Upgrade level. */
  level: number;
}

export const STAT_KEYS = ['STR', 'AGI', 'DEX', 'CON', 'STA'] as const;
export type StatKey = (typeof STAT_KEYS)[number];

export interface Build {
  name: string;
  /** 1 Lance, 2 Carsise, 3 Phyllis, 4 Ami. */
  character: number;
  job: number;
  level: number;
  rebirth: number;
  /** Base values, 5-100. */
  stats: Record<StatKey, number>;
  /** Item id of the hair. */
  hair: number;
  gear: Partial<Record<SlotId, Gear>>;
  skills: Record<number, number>;
  /** Own supporting skills that are running. */
  buffs: number[];
}

export const CHARACTERS = ['Lance', 'Carsise', 'Phyllis', 'Ami'] as const;

export function newBuild(character = 1): Build {
  return {
    name: 'New build', character, job: 0, level: 1, rebirth: 0,
    stats: { STR: 5, AGI: 5, DEX: 5, CON: 5, STA: 5 },
    hair: [2000, 2062, 2124, 2246][character - 1], gear: {}, skills: {}, buffs: [],
  };
}

export const cloneBuild = (b: Build): Build => structuredClone(b);
