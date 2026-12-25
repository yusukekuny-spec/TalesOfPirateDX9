/** Shapes of the JSON files that the converter writes and the page reads. */

/** Order of the bonus columns in the item table. */
export const BONUS = [
  'STR', 'AGI', 'DEX', 'CON', 'STA', 'LUK', 'ASPD', 'ADIS', 'MNATK', 'MXATK', 'DEF',
  'MXHP', 'MXSP', 'FLEE', 'HIT', 'CRT', 'MF', 'HREC', 'SREC', 'MSPD', 'COL', 'PDEF',
] as const;
export type Bonus = (typeof BONUS)[number];

export interface Item {
  id: number;
  name: string;
  icon: string;
  type: number;
  /** Equipment slots the item may go to. */
  slots: number[];
  /** Slots that must be free or are taken too (two-handed weapons). */
  uses: number[];
  /** Model name per character (Lance, Carsise, Phyllis, Ami); empty when there is none. */
  models: [string, string, string, string];
  /** Characters allowed to wear it (1-4); empty means everybody. */
  bodies: number[];
  /** Classes allowed to wear it; empty means everybody. */
  jobs: number[];
  level: number;
  /** Percentage bonuses in the table's own unit. */
  coef: Partial<Record<Bonus, number>>;
  /** Flat bonuses as [min, max]. */
  flat: Partial<Record<Bonus, [number, number]>>;
  leftHand: number;
  energy: [number, number];
  durability: [number, number];
  sockets: number;
  forge: number;
  instanced: boolean;
  price: number;
  set: number;
  /** Attached effect: [effect id, attachment point]. Wings, cloaks and rear items are drawn this way. */
  effect: [number, number] | null;
  text: string;
}

export interface Skill {
  id: number;
  name: string;
  icon: string;
  kind: 'inborn' | 'active' | 'passive';
  fightType: number;
  helpful: number;
  /** Highest level per class. */
  jobs: { job: number; max: number }[];
  level: number;
  needs: { id: number; level: number }[];
  points: number;
  left: SkillNeed[];
  right: SkillNeed[];
  body: SkillNeed[];
  /** Coral that must be worn; empty when none is needed. */
  coral: CoralNeed[];
  phase: number;
  srcType: number;
  tarType: number;
  distance: number;
  target: number;
  applyType: number;
  angle: number;
  radius: number;
  shape: number;
  fn: {
    /** Leaves a state on the ground. */
    area: string;
    sp: string; endure: string; energy: string; range: string; use: string; effect: string; active: string; inactive: string; cooldown: string;
  };
  state: number;
  /** When a hit shows: 0 never, 1 at a key frame, 2 when the missile lands. */
  harm: number;
  playType: number;
  poses: number[];
  keyFrame: number;
  actionDummies: number[];
  actionEffects: number[];
  actionEffectTypes: number[];
  itemDummy: number;
  itemEffects: [number, number][];
  skyKeyFrame: number;
  skyActionDummy: number;
  skyItemDummy: number;
  skyEffect: number;
  skySpeed: number;
  targetDummy: number;
  targetEffect: number;
  effectTime: number;
  groundEffect: number;
  splashEffect: number;
  splash: number;
  playCount: number;
  text: string;
  effectText: string;
  costText: string;
  /** Item id of the book that teaches it on this server, null when there is none. */
  book: number | null;
}

/** kind 1: by item type, kind 2: by item id; -1 accepts anything. */
export interface SkillNeed {
  kind: number;
  value: number;
}

export interface CoralNeed {
  slot: number;
  kind: number;
  value: number;
}

export interface State {
  id: number;
  name: string;
  add: string;
  remove: string;
  interval: number;
  addType: number;
  canMove: boolean;
  effect: number;
  dummy: number;
  areaEffect: number;
  icon: string;
  text: string;
}

export interface Monster {
  id: number;
  name: string;
  icon: string;
  model: number;
  modelType: number;
  parts: number[];
  suit: number;
  ctrl: number;
  action: number;
  level: number;
  /** Values by server attribute name. */
  attr: Record<string, number>;
  scale: [number, number, number];
}

export interface Hair {
  id: number;
  name: string;
  colour: string;
  characters: number[];
  item: number;
}

export interface EffectInfo {
  id: number;
  file: string;
  effType: number;
  objType: number;
  dummies: number[];
  dummy2: number;
  height: number;
  /** 1 = plays once. */
  playTime: number;
  baseSize: number;
}

/** Flying effect built from models and particle trails. */
export interface MagicSingle {
  id: number;
  /** `.eff` files. */
  models: string[];
  velocity: number;
  /** `.par` files and the model dummy each follows (-1: the object itself). */
  particles: { file: string; dummy: number }[];
  /** 0 drop, 1 fly, 2 trace, 3 shade, 4 arc, 5 light, 6 spread. */
  motion: number;
  /** `.par` played on impact. */
  result: string;
}

export interface MagicGroup {
  id: number;
  types: number[];
  counts: number[];
  /** 0 fan, 1 one after another. */
  emission: number;
}

export interface ItemRefine {
  /** Index into `refineEffects` per combination returned by the glow script (1-14). */
  values: number[];
  /** Effect size per character. */
  scale: number[];
}

export interface RefineEffect {
  light: number;
  groups: { effects: number[]; dummy: number }[];
}

export interface Stone {
  id: number;
  item: number;
  equip: number[];
  type: number;
  hint: string;
}

export interface LitTexture {
  file: string;
  anim: number;
  blend: number;
  opacity: number;
}

/** Clothes that belong together, one for each look slot at most. */
export interface Outfit {
  name: string;
  /** Crystals in the server's shop; null when the shop does not sell it. */
  price: number | null;
  items: number[];
  /** Pieces that belong to the outfit but are not in the shop's pack. */
  extra: number[];
}

export interface GameData {
  items: Item[];
  outfits: Outfit[];
  skills: Skill[];
  states: State[];
  monsters: Monster[];
  hairs: Hair[];
  effects: EffectInfo[];
  magicSingles: MagicSingle[];
  magicGroups: MagicGroup[];
  refine: Record<number, ItemRefine>;
  refineEffects: Record<number, RefineEffect>;
  stones: Stone[];
  lit: LitTexture[][];
  /** Pose number → real action per weapon stance. */
  poses: Record<number, number[]>;
  poseNames: Record<number, string>;
  /** Default hair, face, body, gloves, shoes item per character. */
  defaults: number[][];
  characters: Monster[];
  itemTypes: Record<number, string>;
  classNames: Record<number, string>;
}

/** Files that exist in converted form, and what is missing. */
export interface Manifest {
  icons: string[];
  models: { character: string[]; item: string[]; effect: string[] };
  /** Problems found in the texture of a model that was converted: model → texture → reason. */
  untextured: { character: Record<string, string>; item: Record<string, string> };
  effects: string[];
  skeletons: string[];
}
