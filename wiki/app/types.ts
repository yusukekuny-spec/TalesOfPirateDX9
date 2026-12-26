/** Everything the page knows, as the builder writes it to `data/game.js`. */
export interface Game {
  items: Item[];
  beings: Being[];
  npcs: Npc[];
  quests: Quest[];
  skills: Skill[];
  states: State[];
  maps: GameMap[];
  areas: Record<number, string>;
  recipes: Recipe[];
  mall: MallPack[];
  ships: Ship[];
  shipParts: ShipPart[];
  hairs: Hair[];
  mounts: { id: number; name: string; item: number }[];
  gems: Gem[];
  itemTypes: Record<number, string>;
  records: Record<number, number[]>;
  systems: Systems;
  help: { title: string; text: string }[];
  tips: string[];
  music: { file: string; name: string }[];
  missing: { icons: string[] };
  report: Report;
}

export type Range = [number, number];

export interface Item {
  id: number;
  name: string;
  icon: string;
  type: number;
  level: number;
  price: number;
  text: string;
  slots: number[];
  models: string[];
  /** Characters 1-4 that can use it; empty means all. */
  bodies: number[];
  /** Classes that can use it; empty means all. */
  jobs: number[];
  /** Bonuses in tenths of a percent, by attribute. */
  coef: Record<string, number>;
  flat: Record<string, Range>;
  left: number;
  energy: Range;
  durability: Range;
  sockets: number;
  stack: number;
  trade: boolean;
  drop: boolean;
  pick: boolean;
  effect: number;
  script: string;
  /** Sentences about what it does when used; may hold links such as {item:12}. */
  does: string[];
  /** What comes out when it is opened: one entry, or one per class or character. */
  opens: Outcome[];
}

export interface Outcome {
  body?: number;
  job?: number;
  /** [item, count, chance 0-1] */
  items: [number, number, number][];
  takes: [number, number][];
  money: [number, number, number] | null;
  /** Chances were measured by trying it many times. */
  sampled: boolean;
  error: string;
}

export interface Being {
  id: number;
  name: string;
  icon: string;
  kind: number;
  level: number;
  exp: number;
  /** In the order of `ATTRS`. */
  attr: number[];
  skills: [number, number][];
  /** [item, chance 0-1] */
  drops: [number, number][];
  questDrops: [number, number][];
  size: [number, number, number];
  model: string;
}

export const ATTRS = [
  'MXHP', 'MXSP', 'MNATK', 'MXATK', 'PDEF', 'DEF', 'HIT', 'FLEE', 'CRT', 'HREC', 'SREC', 'ASPD', 'ADIS', 'CDIS', 'MSPD',
  'STR', 'AGI', 'DEX', 'CON', 'STA', 'LUK',
] as const;

export interface Npc {
  id: number;
  name: string;
  map: string;
  x: number;
  y: number;
  dir: number;
  being: number;
  area: number;
  script: string;
  pages: Page[];
  shop: Shop | null;
  trades: Trade[];
  /** Quests in the order the NPC checks them. */
  gives: number[];
  ends: number[];
}

export interface Page {
  talk: string;
  options: { text: string; page?: number; does?: string }[];
}

export interface Shop {
  /** [heading, [item, price]…]; goods carry stock, permit level and price range. */
  tabs: { name: string; goods: { id: number; price: number; stock?: number; level?: number; range?: number }[] }[];
  berth: string;
}

export interface Trade {
  name: string;
  takes: [number, number][];
  gives: [number, number, number][];
  money: number;
  job?: number;
  body?: number;
  notes: Rule[];
}

/** One condition or action: the script function and its values. */
export type Rule = [string, ...(string | number | number[])[]];

export interface Quest {
  id: number;
  name: string;
  /** 0 ordinary, 1 repeating with random goals, 2 found in the world (items, story). */
  kind: number;
  level: Range;
  jobs: number[];
  starts: { npcs: number[]; talk: string; rules: Rule[]; acts: Rule[] }[];
  goals: Goal[];
  help: string;
  ends: { npcs: number[]; talk: string; rules: Rule[]; acts: Rule[] }[];
  /** Pick one, or get all. */
  pick: boolean;
  prize: Rule[];
  cancel: boolean;
  repeat: boolean;
  /** Items collected or monsters killed for a repeating quest, by level bracket. */
  rounds: Round[];
  deliverTo: number[];
}

export type Goal = { kind: 'item' | 'kill' | 'send' | 'convoy' | 'explore' | 'text'; id: number; count: number; text: string };
export interface Round {
  level: number;
  to: number;
  goals: Goal[];
  /** Full experience and gold of one task; how much of it is paid grows with the tasks done in a row. */
  exp: number;
  money: number;
  /** One bonus after so many tasks: [item, chance 0-1]. */
  bonus: { after: number; items: [number, number][] }[];
}

export interface Skill {
  id: number;
  name: string;
  icon: string;
  kind: number;
  /** [class, highest level] */
  jobs: [number, number][];
  level: number;
  needs: [number, number][];
  points: number;
  weapons: number[];
  distance: number;
  state: number;
  sp: number[];
  cooldown: number[];
  energy: number[];
  endure: number[];
  text: string;
  effect: string;
  cost: string;
  books: number[];
  /** The level that its book names; the server does not check it. */
  bookLevel: number;
}

export interface State {
  id: number;
  name: string;
  icon: string;
  text: string;
  /** One flag per restriction, in the order of `CAN`. */
  can: number[];
  /** What puts it on somebody. */
  skills: number[];
  items: number[];
}

export interface GameMap {
  id: string;
  name: string;
  /** On when the server's settings start it. */
  on: boolean;
  /** Size in map units, and the number of zoom levels of the picture. */
  width: number;
  height: number;
  picture: { size: number; levels: number; tiles: string[]; left: number; top: number } | null;
  /** [area id, x, y, tiles] */
  areas: [number, number, number, number][];
  /** [being, x, y, seconds until it comes back] */
  spawns: [number, number, number, number][];
  /** Regions that the spawn table fills: beings with [id, count, seconds]. */
  zones: { name: string; x1: number; y1: number; x2: number; y2: number; beings: [number, number, number][]; area: number }[];
  portals: { x: number; y: number; to: string; tx: number; ty: number; name: string }[];
  /** Gathering spots that hand over a fixed item. */
  finds: { name: string; being: number; x: number; y: number; item: number; count: number; seconds: number }[];
  berths: { name: string; x: number; y: number; berth: string }[];
  weather: { kind: number; x: number; y: number; w: number; h: number }[];
  points: { name: string; x: number; y: number }[];
  gate: Gate | null;
  rules: string[];
}

export interface Gate {
  from: string;
  /** The entrance appears at one of these places. */
  at: [number, number][];
  hours: number[];
  /** Opens every … and stays open for …, as written in the script (days/hours/minutes). */
  every: string;
  open: string;
  close: string;
  levels: Range | null;
  item: number;
  notes: string[];
}

export interface Recipe {
  kind: 'manufacturing' | 'crafting' | 'cooking' | 'upgrade' | 'marriage' | 'sealed';
  makes: number;
  level: number;
  /** Blueprint grade 1-8, 0 when it is not on a blueprint any more. */
  grade: number;
  /** Share of this recipe among the blueprints of its kind and grade. */
  chance: number;
  /** [item, lowest count, highest count] */
  needs: [number, number, number][];
  money: number;
  active: boolean;
}

export interface MallPack {
  id: number;
  title: string;
  text: string;
  tab: string;
  price: number;
  on: boolean;
  stock: number;
  items: [number, number][];
}

export interface Ship {
  id: number;
  name: string;
  being: number;
  deed: number;
  level: number;
  jobs: number[];
  hull: number;
  engines: number[];
  heads: number[];
  guns: number[];
  extras: number[];
  cargo: number;
}

export interface ShipPart {
  id: number;
  name: string;
  price: number;
  /** In the order of `SHIP_ATTRS`. */
  attr: number[];
}
export const SHIP_ATTRS = [
  'Durability', 'Repair', 'Defense', 'Physical resistance', 'Lowest attack', 'Highest attack', 'Range', 'Reload time', 'Splash area',
  'Cargo', 'Fuel', 'Fuel use', 'Shell speed', 'Speed',
] as const;

export interface Hair {
  id: number;
  name: string;
  colour: string;
  item: number;
  bodies: number[];
  needs: [number, number][];
  money: number;
}

export interface Gem {
  item: number;
  effect: number;
  attr: string;
  level: number;
  equip: number[];
}

export interface Systems {
  exp: number[];
  deathExp: number[];
  lifeExp: number[];
  shipLevels: { exp: number; money: number }[];
  mentor: [number, number, number][];
  forge: number[];
  combine: number[];
  combineRefining: number[];
  strengthen: number[];
  strengthenCost: number;
  socketCost: number;
  socketLimit: number;
  shipRates: Record<string, number>;
  fairyFruit: [number, string, number][];
  fairyFood: [number, number][];
  fairyEggs: [number, number][];
  fairyLevels: { normal: number; highest: number };
  analyze: { catalyst: number; level: number; items: number[] }[];
  blueprints: { item: number; grades: [number, number][] }[];
  maxLevel: number;
  guild: { items: [number, number][]; money: number; fame: number };
  classes: { id: number; name: string; from: number; bodies: number[] }[];
  shipLimit: number;
}

export interface Report {
  counts: Record<string, number>;
  notes: { title: string; text: string; list: string[] }[];
}

/** `3d/data.js`: what the 3D viewer needs to put figures together. The parts are in the simulator's own shapes. */
export interface Models {
  /** Creatures that are dressed like players: character 1-4 and the items they wear. */
  /** Ships and towers: the item models that they are made of. */
  solids: Record<number, string[]>;
  looks: Record<number, { who: number; parts: number[] }>;
  /** Maps that can be walked through. */
  lands: string[];
  /** Creatures that float above the place where they are, in map units. */
  lifts: Record<number, number>;
  data: {
    items: Pick<import('../../simulator/src/data.ts').Item, 'id' | 'name' | 'type' | 'slots' | 'models' | 'bodies' | 'effect'>[];
    beings: import('../../simulator/src/data.ts').Monster[];
    effects: import('../../simulator/src/data.ts').EffectInfo[];
    poses: Record<number, number[]>;
    defaults: number[][];
    characters: { id: number; model: number }[];
  };
  manifest: { character: string[]; item: string[]; skeletons: string[] };
}

/** What stands on maps, by the number in the client's `sceneobjinfo.txt`. */
export interface Scenery {
  objects: Record<number, {
    /** Files below `mdl/scene/`. */
    parts: string[];
    /** Lit by the sun of the area; by the light of the area; by the colour of the ground that it stands on. */
    sun: boolean;
    area: boolean;
    tint: boolean;
    lamp: boolean;
    /** Never moves, although the file has a movement. */
    still: boolean;
  }>;
  /** Light of the named areas. */
  areas: Record<number, { ambient: [number, number, number]; sun: [number, number, number]; from: [number, number, number] }>;
}

/** A map cut into square pieces; pieces that are not listed are empty sea. */
export interface Land {
  width: number;
  height: number;
  /** Tiles along each side of a piece. */
  piece: number;
  pieces: string[];
  /** Effects with each angle (in hundredths, radians) in which they stand here. */
  effects: [number, number][];
  /** How bright the ground is painted, 0-1. */
  light: number;
}
