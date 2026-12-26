import { BONUS, type Bonus, type GameData, type Item, type Monster, type Skill, type State } from '../data.ts';
import { type Build, CHARACTERS, type Gear, type SocketGem } from './build.ts';
import { type Glow, glowOf } from './glow.ts';
import { type LuaRun, toLua } from './lua.ts';
import { MYSTIC_POWER, REBIRTH_EXP, REBIRTH_SKILL, skillLevel, weaponProblem } from './rules.ts';
import { Slot, type SlotId } from './slots.ts';

export type StatName =
  | 'STR' | 'AGI' | 'DEX' | 'CON' | 'STA' | 'LUK' | 'MXHP' | 'MXSP' | 'MNATK' | 'MXATK' | 'DEF' | 'PDEF' | 'HIT' | 'FLEE'
  | 'CRT' | 'MF' | 'HREC' | 'SREC' | 'ASPD' | 'ADIS' | 'MSPD' | 'COL';
export type Stats = Record<StatName, number>;

export interface Sheet {
  stats: Stats;
  /** Worn items that give nothing because they need a look item over them. */
  idle: SlotId[];
}

export interface GemInfo {
  /** Number in the server's list, used in the forge value. */
  no: number;
  item: Item;
  max: number;
  effect: number;
  attr: Bonus;
  /** Item types it can be put in. */
  equip: number[];
}

export interface RollInfo {
  bonus: Bonus;
  min: number;
  max: number;
  /** Best quality from monsters and quests; more only comes from special boxes and exchanges. */
  usual: number;
  /** Rolled on every drop; the others share the places that are left. */
  always: boolean;
}

export interface SkillNumbers {
  sp: number;
  /** Seconds. */
  cooldown: number | null;
  energy: number;
  durability: number;
  range: number[] | null;
}

export interface DamageResult {
  count: number;
  /** Shares of all tries, 0-1. */
  miss: number;
  crit: number;
  average: number;
  /** Normal hits. */
  normal: { min: number; max: number; average: number } | null;
  critical: { min: number; max: number; average: number } | null;
  /** Healing done to the target per use. */
  healed: number;
  /** Chance that one use kills a full-health target. */
  kill: number;
  states: { state: State; level: number; time: number; own: boolean; pulses: number; hurt: number; healed: number; ground: boolean; chance: number }[];
  /** Milliseconds between two uses. */
  interval: number;
}

const COEF = 1; // ITEMATTR_COE_STR
const VAL = 26; // ITEMATTR_VAL_STR
/** At most this many bonuses are stored on one item (`defITEM_INSTANCE_ATTR_NUM`). */
export const MAX_ROLLS = 5;

/** `Creat_Item` in FightAble.cpp: whole numbers between the table's lowest and highest value. */
export const rolled = (item: Item, bonus: Bonus, pct: number): number => {
  const [min, max] = item.flat[bonus] ?? [0, 0];
  return Math.trunc(min + Math.trunc(((max - min) * pct) / 100));
};

/** Forge value as the server stores it: sockets, then gem number and level three times. */
export function forgeValue(gear: Gear): number {
  let v = gear.sockets * 1e9;
  gear.gems.forEach((g, i) => (v += (g.gem * 10 + g.level) * 10 ** (6 - i * 3)));
  return v;
}

export const CLOAK_ITEM = 9604;
const APPAREL_DURABILITY = 25000;

const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

/** All calculations. The numbers come from the server's own scripts, run by `LuaRun`. */
export class Engine {
  readonly items: Map<number, Item>;
  readonly skills: Map<number, Skill>;
  readonly states: Map<number, State>;
  readonly gems: GemInfo[];
  readonly forgeable: Set<number>;
  readonly data: GameData;
  private readonly run: LuaRun;
  /** The scripts only look at the type and whether the level is above 10. */
  private readonly rollCache = new Map<string, { id: number; min: number; max: number; usual: number; always: boolean }[]>();

  constructor(data: GameData, run: LuaRun) {
    this.data = data;
    this.run = run;
    this.items = new Map(data.items.map((i) => [i.id, i]));
    this.skills = new Map(data.skills.map((s) => [s.id, s]));
    this.states = new Map(data.states.map((s) => [s.id, s]));
    run(`SIM.states = ${toLua(Object.fromEntries(data.states.map((s) => [s.id, { add: s.add, remove: s.remove, interval: s.interval }])))}`);
    run(`SIM.loadClient('client-hints')`);
    const gems = this.ask<{ no: number; id: number; max: number; effect: number; attr: Bonus; equip: number[] }[]>('SIM.gems()');
    this.gems = gems.flatMap(({ id, ...g }) => {
      const item = this.items.get(id);
      return item && g.attr ? [{ ...g, item }] : [];
    });
    this.limits = this.readLimits();
    this.forgeable = new Set(this.ask<number[]>('SIM.forgeable()'));
  }

  private ask<T>(expression: string): T {
    return JSON.parse(this.run(`return ${expression}`)) as T;
  }

  // --- Building what the scripts work on ------------------------------------------------------

  private record(item: Item) {
    const attr: Record<number, number> = {};
    BONUS.forEach((b, i) => {
      if (item.coef[b]) attr[COEF + i] = item.coef[b];
      if (item.flat[b]?.[0]) attr[VAL + i] = item.flat[b][0];
    });
    return {
      id: item.id, type: item.type, level: item.level, name: item.name, attr, lhand: item.leftHand, forge: item.forge, holes: item.sockets,
      endure: item.durability[1], energy: item.energy[1],
    };
  }

  private gearSpec(gear: Gear, slot: number) {
    const item = this.items.get(gear.id)!;
    const inst: [number, number][] = [];
    const places = this.places(item);
    for (const [b, pct] of Object.entries(gear.roll) as [Bonus, number][]) {
      if (item.flat[b] && inst.length < places) inst.push([VAL + BONUS.indexOf(b), rolled(item, b, pct)]);
    }
    if (item.id === CLOAK_ITEM) {
      // Made with 1 % of each range, then one more point per level (`Creat_Item`, `Cloak_Upgrade`).
      inst.length = 0;
      for (const b of ['STR', 'AGI', 'DEX', 'CON', 'STA'] as const) inst.push([VAL + BONUS.indexOf(b), rolled(item, b, 1) + gear.level - 1]);
    }
    return { slot, rec: this.record(item), inst, forge: forgeValue(gear), level: gear.level };
  }

  private playerSpec(b: Build, withGear = true) {
    const table = this.data.characters[b.character - 1];
    const known: Record<number, number> = { ...b.skills };
    if (b.rebirth > 0) {
      known[MYSTIC_POWER] = b.rebirth;
      if (REBIRTH_SKILL[b.job]) known[REBIRTH_SKILL[b.job]] = b.rebirth;
    }
    const skills = Object.entries(known).flatMap(([id, lv]) => {
      const s = this.skills.get(Number(id));
      if (!s || lv < 1) return [];
      return [{ id: s.id, lv, active: s.fn.active, passive: s.kind === 'passive', usable: weaponProblem(b, s, this.items, this.data) === null }];
    });
    const items = Object.entries(b.gear).flatMap(([slot, gear]) => (gear && this.items.has(gear.id) ? [this.gearSpec(gear, Number(slot))] : []));
    return {
      cha: {
        player: true, type: b.character, name: CHARACTERS[b.character - 1], attr: table.attr,
        set: {
          LV: b.level, JOB: b.job, CSAILEXP: REBIRTH_EXP[b.rebirth] ?? 0,
          BSTR: b.stats.STR, BAGI: b.stats.AGI, BDEX: b.stats.DEX, BCON: b.stats.CON, BSTA: b.stats.STA,
        },
      },
      items: withGear ? items : [],
      skills,
      states: this.buffStates(b),
    };
  }

  private monsterSpec(m: Monster) {
    return { cha: { player: false, type: m.id, name: m.name, attr: m.attr } };
  }

  /** States that the running supporting skills put on the caster. */
  private buffStates(b: Build): { id: number; lv: number; time: number }[] {
    const out = new Map<number, { id: number; lv: number; time: number }>();
    for (const id of b.buffs) {
      const lv = skillLevel(b, id);
      const skill = this.skills.get(id);
      if (!skill || !lv || weaponProblem(b, skill, this.items, this.data)) continue;
      for (const s of this.ownStates(b, skill, lv)) out.set(s.id, s);
    }
    return [...out.values()];
  }

  private readonly stateCache = new Map<string, { id: number; lv: number; time: number }[]>();

  private ownStates(b: Build, skill: Skill, lv: number) {
    // Some skills last longer with more spirit.
    const key = `${skill.id}/${lv}/${b.stats.STA}/${b.level}/${b.job}`;
    let found = this.stateCache.get(key);
    if (!found) {
      const spec = this.playerSpec({ ...b, buffs: [] }, false);
      const r = this.ask<{ states?: { id: number; lv: number; time: number; own: boolean }[]; missing?: string }>(
        `SIM.damage(${toLua({ atker: spec, effect: skill.fn.effect, lv, count: 40, self: true })})`,
      );
      found = (r.states ?? []).map(({ id, lv: l, time }) => ({ id, lv: l, time }));
      this.stateCache.set(key, found);
    }
    return found;
  }

  /** Can this skill be switched on to change the sheet? */
  isBuff(b: Build, skill: Skill): boolean {
    if (skill.kind !== 'active' || skill.helpful !== 1 || !skill.fn.effect || skill.srcType !== 1) return false;
    return this.ownStates(b, skill, Math.max(1, skillLevel(b, skill.id))).length > 0;
  }

  buffInfo(b: Build, skill: Skill): { state: State; level: number; time: number }[] {
    return this.ownStates(b, skill, Math.max(1, skillLevel(b, skill.id))).flatMap((s) => {
      const state = this.states.get(s.id);
      return state ? [{ state, level: s.lv, time: s.time }] : [];
    });
  }

  // --- Answers --------------------------------------------------------------------------------

  sheet(b: Build): Sheet {
    const r = this.ask<Sheet>(`SIM.sheet(${toLua(this.playerSpec(b))})`);
    return r;
  }

  /** What the server's script can put on an item, whether or not the item has a range for it. */
  private drawn(item: Item) {
    const key = `${item.type}/${item.level > 10}`;
    let list = this.rollCache.get(key);
    if (!list) {
      list = this.ask<{ id: number; min: number; max: number; usual: number; always: boolean }[]>(`SIM.rolls(${toLua(this.record(item))}, 60)`);
      this.rollCache.set(key, list);
    }
    return list;
  }

  /** Bonuses that this item can be found with. */
  rolls(item: Item): RollInfo[] {
    if (!item.instanced || item.id === CLOAK_ITEM) return [];
    return this.drawn(item).flatMap(({ id, min, max, usual, always }) => {
      const bonus = BONUS[id - VAL];
      const range = bonus && item.flat[bonus];
      return range && range[0] !== range[1] ? [{ bonus, min, max, usual, always }] : [];
    });
  }

  /** Bonuses of `rolls` that fit on one item. Those that never vary, and come with every drop, use up places too. */
  places(item: Item): number {
    if (!item.instanced || item.id === CLOAK_ITEM) return MAX_ROLLS;
    const varies = new Set(this.rolls(item).map((r) => VAL + BONUS.indexOf(r.bonus)));
    return Math.max(0, MAX_ROLLS - this.drawn(item).filter((d) => d.always && !varies.has(d.id)).length);
  }

  /** A fresh item: the bonuses that every drop has as good as monsters drop them, the optional ones left out. */
  newGear(item: Item): Gear {
    const roll: Gear['roll'] = {};
    for (const r of this.rolls(item)) if (r.always) roll[r.bonus] = r.usual;
    return { id: item.id, roll, sockets: 0, gems: [], level: item.id === CLOAK_ITEM ? 1 : 0 };
  }

  /** Brings the enhancements of an item back to what the server allows. */
  tidyGear(gear: Gear): Gear {
    const item = this.items.get(gear.id)!;
    const roll: Gear['roll'] = {};
    // Bonuses that every drop has come first, so that they never fall to the limit.
    const rolls = [...this.rolls(item)].sort((a, b) => Number(b.always) - Number(a.always));
    let free = this.places(item);
    for (const r of rolls) {
      const pct = gear.roll[r.bonus] ?? (r.always ? r.usual : undefined);
      if (pct === undefined || free-- <= 0) continue;
      roll[r.bonus] = Math.round(within(pct, r.min, r.max));
    }
    const { sockets: most, upgrade, cloak } = this.limits;
    const fit = this.gemsFor(item);
    const sockets = fit.length ? Math.round(within(gear.sockets, 0, most)) : 0;
    const gems: SocketGem[] = [];
    for (const g of gear.gems) {
      const info = fit.find((f) => f.no === g.gem);
      if (info && gems.length < sockets && !gems.some((x) => x.gem === g.gem)) gems.push({ gem: g.gem, level: Math.round(within(g.level, 1, info.max)) });
    }
    const level = item.id === CLOAK_ITEM ? within(gear.level, 1, cloak) : this.canForge(item) ? within(gear.level, 0, upgrade) : 0;
    return { id: gear.id, roll, sockets, gems, level: Math.round(level) };
  }

  /** The scripts refuse sockets, gems and upgrades on "apparel": everything with a maximum durability of 25000. */
  canForge = (item: Item) => this.forgeable.has(item.type) && item.durability[0] !== APPAREL_DURABILITY;
  /** `CheckStoneType` */
  gemsFor = (item: Item) => (this.canForge(item) ? this.gems.filter((g) => g.equip.includes(item.type)) : []);

  /** Gold for one try at raising or placing a gem (`getforge_money_main`). */
  gemCost = (gear: Gear) => (1 + gear.gems.reduce((n, g) => n + g.level, 0)) * 100000;

  /** Chance of raising a gem in a socket to `level`. `fruit` is the level of the forging fruit's blessing. */
  forgeChance = (level: number, fruit = 0) => this.ask<number>(`SIM.rate('Forging_Success_Rate', ${level}, ${fruit})`);
  /** Chance of making one gem of the next level out of two of this one. */
  combineChance = (level: number, refining: boolean) => this.ask<number>(`SIM.rate('Combine_Success_Rate', ${level}, ${refining ? 50 : 49}, 0)`);
  /** Chance of raising an item from this upgrade level to the next. */
  upgradeChance = (level: number) => this.ask<number>(`SIM.rate('ApparelUpg_Success_Rate', nil, ${level})`);
  cloakChance = (level: number) => Number(this.run(`return tostring(Server.Cloak.Rate[${level}] or 0)`));
  readonly limits: { sockets: number; socketCost: number; upgrade: number; upgradeCost: number; cloak: number };
  private readLimits = () =>
    this.ask<Engine['limits']>(
      'SIM.encode({ sockets = Server.Socket.Limit, socketCost = Server.Socket.Cost, upgrade = Server.Equipment.Upgrade.Limit, upgradeCost = Server.Equipment.Upgrade.Cost, cloak = Server.Cloak.Level })',
    );

  /** Light and effects of the gems, following the client. Under a look item, that item decides (`SetForgeEffect`). */
  glow(gear: Gear, shownAs = gear.id): Glow | null {
    if (!gear.gems.length) return null;
    const types = [0, 1, 2].map((i) => {
      const g: SocketGem | undefined = gear.gems[i];
      return g ? (this.data.stones.find((s) => s.id === g.gem)?.type ?? -1) : -1;
    });
    const kind = this.ask<number>(`SIM.glow(${types.join(', ')})`);
    return glowOf(this.data, shownAs, kind, gear.gems.reduce((n, g) => n + g.level, 0));
  }

  /** Numbers of a skill at a level: cost, cooldown, area. */
  numbers(skill: Skill, level: number): SkillNumbers {
    const ask = (fn: string) =>
      fn ? this.ask<{ value: number | false; range: number[] | false } | null>(`SIM.number(${toLua(fn)}, ${level})`) : null;
    const value = (fn: string) => {
      const v = ask(fn)?.value;
      return typeof v === 'number' ? v : 0;
    };
    const cooldown = value(skill.fn.cooldown);
    return {
      sp: value(skill.fn.sp), cooldown: cooldown > 0 ? cooldown / 1000 : null, energy: value(skill.fn.energy), durability: value(skill.fn.endure),
      range: ask(skill.fn.range)?.range || null,
    };
  }

  /** The basic attack of the weapons in hand. */
  basicAttack(b: Build): Skill | null {
    // The server keeps the last one that fits.
    return this.data.skills.filter((s) => s.kind === 'inborn' && weaponProblem(b, s, this.items, this.data) === null).pop() ?? null;
  }

  /** What one use of a skill does: to the monster, or to the caster for helpful skills. */
  damage(b: Build, monster: Monster, skill: Skill, level: number, count = 2000): DamageResult | null {
    interface Raw {
      missing?: string; count: number; miss: number; crit: number; sum: number; normals: number; normalSum: number; critSum: number;
      normalMin?: number; normalMax?: number; critMin?: number; critMax?: number; over: number; healed: number;
      states: { id: number; lv: number; time: number; own: boolean; pulses?: number; hurt?: number; healed?: number; ground?: boolean; chance?: number }[];
    }
    const atker = this.playerSpec(b);
    const r = this.ask<Raw>(
      `SIM.damage(${toLua({ atker, defer: this.monsterSpec(monster), effect: skill.fn.effect, area: skill.fn.area || undefined, lv: level, count, self: skill.helpful === 1 })})`,
    );
    if (r.missing) return null;
    const cooldown = this.numbers(skill, level).cooldown;
    const part = (n: number, sum: number, min?: number, max?: number) =>
      min === undefined || max === undefined ? null : { min, max, average: n ? sum / n : (min + max) / 2 };
    return {
      count: r.count, miss: r.miss / r.count, crit: r.crit / r.count, average: r.sum / r.count,
      normal: part(r.normals, r.normalSum, r.normalMin, r.normalMax), critical: part(r.crit, r.critSum, r.critMin, r.critMax),
      healed: r.healed / r.count, kill: r.over / r.count,
      states: r.states.flatMap((s) => {
        const state = this.states.get(s.id);
        return state ? [{ state, level: s.lv, time: s.time, own: s.own, pulses: s.pulses ?? 0, hurt: s.hurt ?? 0, healed: s.healed ?? 0, ground: s.ground ?? false, chance: s.chance ?? 0 }] : [];
      }),
      interval: cooldown === null ? this.sheet(b).stats.ASPD : cooldown * 1000,
    };
  }
}

export const isCloak = (item: Item) => item.id === CLOAK_ITEM || item.slots.includes(Slot.Cloak);
