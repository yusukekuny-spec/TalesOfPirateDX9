/** Rules that the server keeps in C++ (Character.cpp, CharacterCmd.cpp): who may use what. */
import type { GameData, Item, Skill, SkillNeed } from '../data.ts';
import { type Build, STAT_KEYS } from './build.ts';
import { ItemType, Slot, SLOT_NAMES, type SlotId } from './slots.ts';

export const MAX_LEVEL = 80;
export const STAT_MIN = 5;
export const STAT_MAX = 100;
export const FIRST_CLASS_LEVEL = 9;
export const SECOND_CLASS_LEVEL = 40;

/** Classes by character. Newbie is open to all. */
const WHO: Record<number, number[]> = {
  0: [1, 2, 3, 4], 1: [1, 2, 3], 2: [1, 3], 4: [1, 3, 4], 5: [3, 4],
  8: [2], 9: [1, 3], 12: [1, 3], 13: [3, 4], 14: [3, 4], 16: [1, 3, 4],
};
/** The server's Goddess offers only the first rebirth; the other two are switched off. */
export const MAX_REBIRTH = 1;
/** The Voyager quest refuses Phyllis: only the rebirth can make her one. */
export const needsRebirth = (character: number, job: number) => character === 3 && job === 16;
/** Class that has to come before. */
export const PARENT: Record<number, number> = { 8: 1, 9: 1, 12: 2, 13: 5, 14: 5, 16: 4 };
export const CLASSES = Object.keys(WHO).map(Number);
export const isSecondClass = (job: number) => job in PARENT;

export const classLevel = (job: number) => (job === 0 ? 1 : isSecondClass(job) ? SECOND_CLASS_LEVEL : FIRST_CLASS_LEVEL);
export const mayBecome = (character: number, job: number) => WHO[job]?.includes(character) ?? false;

/** Stat points up to a level: 4 at creation plus `BsAttrUpgrade` for every level gained. */
export function statPoints(level: number): number {
  let n = 4;
  for (let l = 2; l <= level; l++) n += (l % 10 === 0 ? 5 : 1) + (l >= 60 ? 1 : 0);
  return n;
}

export function skillPoints(level: number): number {
  let n = 0;
  for (let l = 2; l <= level; l++) if (l > 9) n += l >= 65 && l % 5 === 0 ? 2 : 1;
  return n;
}

export const usedStats = (b: Build) => STAT_KEYS.reduce((n, k) => n + b.stats[k] - STAT_MIN, 0);

/** Skills that rebirth gives for free, by class; the second number is `Rebirth Mystic Power`. */
export const REBIRTH_SKILL: Record<number, number> = { 8: 455, 9: 453, 12: 456, 13: 458, 14: 457, 16: 454 };
export const MYSTIC_POWER = 459;
/** Rebirth experience after each rebirth; attack and defence formulas read it. */
export const REBIRTH_EXP = [0, 9000, 10000, 12000];

export const usedSkillPoints = (b: Build, skills: Map<number, Skill>) =>
  Object.entries(b.skills).reduce((n, [id, lv]) => n + lv * (skills.get(Number(id))?.points ?? 0), 0);

/** `CItemRecord::IsAllowEquip`, `CanEquipItem`: why an item can not be worn, or null. */
export function wearProblem(b: Pick<Build, 'character' | 'job' | 'level'>, item: Item, data: GameData): string | null {
  if (item.bodies.length && !item.bodies.includes(b.character)) {
    const names = item.bodies.filter((c) => c <= 4).map((c) => ['Lance', 'Carsise', 'Phyllis', 'Ami'][c - 1]);
    return names.length ? `Only for ${names.join(', ')}` : 'Not for characters';
  }
  if (item.jobs.length && !item.jobs.includes(b.job)) {
    const names = item.jobs.map((j) => data.classNames[j]).filter(Boolean);
    return names.length ? `Only for ${names.join(', ')}` : 'For a class that this server does not have';
  }
  if (b.level < item.level) return `Needs level ${item.level}`;
  return null;
}

/** Slots emptied when an item goes into a slot, following `Cmd_UseEquipItem`. */
export function displaced(b: Build, item: Item, slot: SlotId, items: Map<number, Item>): SlotId[] {
  const out = new Set<number>(item.uses.filter((s) => s !== slot));
  // A two-handed weapon also fills the hand that it is not in.
  for (const [s, gear] of Object.entries(b.gear)) {
    const other = items.get(gear!.id);
    if (Number(s) !== slot && other && (other.uses.includes(slot) || other.uses.some((u) => item.uses.includes(u)))) out.add(Number(s));
  }
  return [...out].filter((s) => b.gear[s as SlotId]) as SlotId[];
}

/** `g_IsUseSkill`: are the right weapons, body armour and coral worn? Returns what is missing. */
export function weaponProblem(b: Build, skill: Skill, items: Map<number, Item>, data: GameData): string | null {
  const worn = (slot: SlotId) => {
    const id = b.gear[slot]?.id;
    return id === undefined ? undefined : items.get(id);
  };
  const fits = (needs: SkillNeed[], item: Item | undefined) =>
    needs.length > 0 && needs.some((n) => (n.kind === 1 ? n.value === -1 || n.value === (item?.type ?? 0) : n.value === (item?.id ?? 0)));
  const say = (needs: SkillNeed[], where: string) => {
    const names = needs.map((n) => (n.value === 0 ? 'nothing' : n.kind === 1 ? typeName(n.value, data) : (items.get(n.value)?.name ?? `item ${n.value}`)));
    return `Needs ${names.join(' or ')} ${where}`;
  };
  if (!fits(skill.left, worn(Slot.Left))) return say(skill.left, 'in the left hand');
  if (!fits(skill.right, worn(Slot.Right))) return say(skill.right, 'in the right hand');
  if (!fits(skill.body, worn(Slot.Body))) return say(skill.body, 'on the body');
  if (skill.coral.length) {
    const ok = skill.coral.some((n) => {
      const item = worn(n.slot as SlotId);
      return item && (n.kind === 1 ? item.type === n.value : item.id === n.value);
    });
    if (!ok) return `Needs a ${CORAL[skill.coral[0].slot] ?? 'coral'} (${SLOT_NAMES[skill.coral[0].slot]} slot)`;
  }
  return null;
}

const CORAL: Record<number, string> = { 5: 'Wind Coral', 6: 'Strike Coral', 7: 'Thunder Coral', 8: 'Fog Coral' };

/** Highest level a class can bring a skill to; 0 when the class can not learn it. */
export const skillCap = (skill: Skill, job: number) => skill.jobs.find((j) => j.job === -1 || j.job === job)?.max ?? 0;

/** `CanLearnSkill`: why the skill can not reach a level, or null. */
export function learnProblem(b: Build, skill: Skill, level: number, skills: Map<number, Skill>, data: GameData): string | null {
  if (UNAVAILABLE[skill.id]) return UNAVAILABLE[skill.id];
  if (skill.id === MYSTIC_POWER || Object.values(REBIRTH_SKILL).includes(skill.id)) return 'Comes with rebirth';
  if (skill.book === null) return 'No skill book teaches this on the server';
  const cap = skillCap(skill, b.job);
  if (!cap) return `Not for ${data.classNames[b.job]}`;
  if (level > cap) return `Highest level is ${cap}`;
  if (b.level < skill.level) return `Needs level ${skill.level}`;
  for (const n of skill.needs) {
    if ((b.skills[n.id] ?? 0) < n.level) return `Needs ${skills.get(n.id)?.name ?? `skill ${n.id}`} level ${n.level}`;
  }
  return null;
}

/** Skills whose scripts do not exist on the server. */
export const UNAVAILABLE: Record<number, string> = {
  88: 'Broken on the server: its script does not exist',
};

const OWN_TYPE_NAMES: Record<number, string> = {
  [ItemType.Tattoo]: 'Tattoo', 17: 'Repair Hammer', 28: 'Hair', [ItemType.Hat]: 'Hat', [ItemType.Coral]: 'Coral', 31: 'Special item', 41: 'Special item',
  [ItemType.Wing]: 'Wings or aura', [ItemType.Gem]: 'Gem', [ItemType.RefiningGem]: 'Refining Gem', 71: 'Card', 75: 'Thread',
  81: 'Bracelet', 82: 'Belt', 83: 'Handguard', [ItemType.Cloak]: 'Cloak', 0: 'Special item',
};
export const typeName = (type: number, data: GameData) => OWN_TYPE_NAMES[type] ?? data.itemTypes[type] ?? 'Special item';

/** Brings a build back inside the rules after a change; returns what was taken away. */
export function repair(b: Build, items: Map<number, Item>, skills: Map<number, Skill>, data: GameData): string[] {
  const gone: string[] = [];
  const className = (job: number) => data.classNames[job] ?? 'that this server does not have';
  b.level = Math.min(MAX_LEVEL, Math.max(1, Math.trunc(b.level) || 1));
  if (!mayBecome(b.character, b.job)) {
    gone.push(`Class ${className(b.job)}`);
    const parent = PARENT[b.job];
    b.job = parent !== undefined && mayBecome(b.character, parent) ? parent : 0;
  }
  while (b.level < classLevel(b.job)) {
    gone.push(`Class ${className(b.job)} (needs level ${classLevel(b.job)})`);
    b.job = PARENT[b.job] ?? 0;
  }
  const rebirth = Math.max(0, Math.trunc(b.rebirth) || 0);
  b.rebirth = isSecondClass(b.job) ? Math.max(Math.min(MAX_REBIRTH, rebirth), needsRebirth(b.character, b.job) ? 1 : 0) : 0;
  if (rebirth > b.rebirth) gone.push(b.rebirth ? `Rebirth ${rebirth} (the server offers only the first)` : 'Rebirth');

  for (const k of STAT_KEYS) b.stats[k] = Math.min(STAT_MAX, Math.max(STAT_MIN, Math.trunc(b.stats[k]) || STAT_MIN));
  let over = usedStats(b) - statPoints(b.level);
  if (over > 0) gone.push(`${over} stat points`);
  while (over > 0) {
    const k = STAT_KEYS.reduce((m, x) => (b.stats[x] > b.stats[m] ? x : m));
    b.stats[k]--;
    over--;
  }

  const hair = items.get(b.hair);
  if (b.hair !== data.defaults[b.character - 1][0] && !data.hairs.some((h) => h.item === b.hair && h.characters.includes(b.character))) {
    if (hair && data.hairs.some((h) => h.item === b.hair)) gone.push(`${hair.name} (hair of another character)`);
    b.hair = data.defaults[b.character - 1][0];
  }

  for (const [s, gear] of Object.entries(b.gear)) {
    const slot = Number(s) as SlotId;
    const item = items.get(gear!.id);
    const why = !item || !item.slots.includes(slot) ? 'does not go there' : wearProblem(b, item, data);
    if (why) {
      gone.push(item ? `${item.name} (${why})` : `Item ${gear!.id}`);
      delete b.gear[slot];
    }
  }
  // Two items may ask for the same hand. The right hand comes first, as it holds the weapon.
  for (const slot of [Slot.Right, ...(Object.keys(b.gear).map(Number) as SlotId[])]) {
    const item = b.gear[slot] && items.get(b.gear[slot].id);
    if (!item) continue;
    for (const s of displaced(b, item, slot, items)) {
      gone.push(`${items.get(b.gear[s]!.id)!.name} (${item.name} takes its place)`);
      delete b.gear[s];
    }
  }

  // Taking one skill away can break another that builds on it.
  for (let again = true; again; ) {
    again = false;
    for (const [id, level] of Object.entries(b.skills)) {
      const skill = skills.get(Number(id));
      const why = skill ? learnProblem(b, skill, 1, skills, data) : 'unknown';
      if (why || !skill || level < 1) {
        if (skill && why) gone.push(`${skill.name} (${why})`);
        delete b.skills[Number(id)];
        again = true;
      } else b.skills[Number(id)] = Math.min(Math.trunc(level), skillCap(skill, b.job));
    }
  }
  let extra = usedSkillPoints(b, skills) - skillPoints(b.level);
  if (extra > 0) gone.push(`${extra} skill points`);
  while (extra > 0) {
    // Lower the skill that nothing else depends on.
    const free = Object.keys(b.skills)
      .map(Number)
      .filter((id) => (skills.get(id)?.points ?? 0) > 0)
      .filter((id) => !Object.keys(b.skills).some((o) => skills.get(Number(o))?.needs.some((n) => n.id === id && n.level >= b.skills[id])));
    const id = free.pop();
    if (id === undefined) break;
    if (--b.skills[id] < 1) delete b.skills[id];
    extra--;
  }
  b.buffs = [...new Set(b.buffs)].filter((id) => skillLevel(b, id) > 0);
  return gone;
}

/** Level of a skill, counting what rebirth gives. */
export function skillLevel(b: Build, id: number): number {
  if (b.rebirth > 0 && (id === MYSTIC_POWER || id === REBIRTH_SKILL[b.job])) return b.rebirth;
  return b.skills[id] ?? 0;
}
