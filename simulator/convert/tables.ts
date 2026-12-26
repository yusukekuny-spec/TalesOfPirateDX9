import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BONUS, type Bonus, type EffectInfo, type GameData, type Hair, type Item, type ItemRefine, type LitTexture,
  type MagicGroup, type MagicSingle, type Monster, type RefineEffect, type Skill, type CoralNeed, SkillNeed, type State, type Stone,
} from '../src/data.ts';
import { readOutfits } from './outfits.ts';
import { CLIENT, FileIndex, readTable, SERVER } from './paths.ts';

const serverTables = new FileIndex(SERVER);
const clientTables = new FileIndex(join(CLIENT, 'scripts/table'));

function table(index: FileIndex, name: string): string[][] {
  const path = index.find(name);
  if (!path) throw new Error(`table ${name} not found in ${index.root}`);
  return readTable(path);
}
const server = (name: string) => table(serverTables, name);
const client = (name: string) => table(clientTables, name);

/** Same leniency as the game's `Str2Int`/atoi: leading number, otherwise 0. */
export const int = (s: string | undefined) => Number.parseInt(s ?? '', 10) || 0;
export const float = (s: string | undefined) => Number.parseFloat(s ?? '') || 0;
const ints = (s: string | undefined) => (s ?? '').split(',').map(int);
/** Id lists use -2 as filler and -1 for "all". */
const idList = (s: string | undefined) => ints(s).filter((v) => v !== -2);
const allowed = (s: string | undefined) => {
  const list = idList(s);
  return list.includes(-1) ? [] : [...new Set(list)];
};
const pair = (s: string | undefined): [number, number] => {
  const v = ints(s);
  return [v[0], v[1] ?? v[0]];
};
const clean = (s: string | undefined) => (s === undefined || s === '0' ? '' : s.replaceAll('_', ' ').trim());

/** Item types of ship parts, pets and mounts, which the first version leaves out. */
const EXCLUDED = new Map<number, string>([
  [51, 'ship part'], [52, 'ship part'], [53, 'ship part'], [54, 'ship part'], [55, 'ship part'], [56, 'ship part'],
  [59, 'pet'], [90, 'mount'],
]);
const GEMS = new Set([49, 50]);
const HAIR = 28;
const NEWBIE_STRIKE = 475;
const REBIRTH_SKILL = 459;

export type ItemClass = 'equipment' | 'gem' | 'hair' | 'ship part' | 'pet' | 'mount' | 'other';

export function classifyItem(row: string[]): ItemClass {
  const type = int(row[10]);
  if (EXCLUDED.has(type)) return EXCLUDED.get(type) as ItemClass;
  if (GEMS.has(type)) return 'gem';
  if (type === HAIR) return 'hair';
  const slots = idList(row[28]).filter((s) => s >= 0);
  if (type === 20) return 'equipment';
  if (slots.some((s) => s > 0 && s < 34 && s !== 16 && s !== 18 && s !== 24)) return 'equipment';
  return 'other';
}

function readItem(r: string[]): Item {
  const coef: Item['coef'] = {};
  const flat: Item['flat'] = {};
  BONUS.forEach((name: Bonus, i) => {
    if (name !== 'PDEF' && int(r[31 + i])) coef[name] = int(r[31 + i]);
    const f = pair(r[52 + i]);
    if (f[0] || f[1]) flat[name] = f;
  });
  const model = (s: string) => (!s || s === '0' ? '' : s.toLowerCase().replace(/\.lgo$/, ''));
  const effect = ints(r[90]);
  return {
    id: int(r[0]),
    name: r[1].replaceAll('_', ' ').trim(),
    icon: r[2].toLowerCase(),
    type: int(r[10]),
    slots: idList(r[28]).filter((s) => s >= 0),
    uses: idList(r[29]).filter((s) => s >= 0),
    models: [model(r[4]), model(r[5]), model(r[6]), model(r[7])],
    bodies: allowed(r[23]),
    jobs: allowed(r[25]),
    level: int(r[24]),
    coef,
    flat,
    leftHand: int(r[74]),
    energy: pair(r[75]),
    durability: pair(r[76]),
    sockets: int(r[77]),
    forge: int(r[13]),
    instanced: r[21] === '1',
    price: int(r[22]),
    set: int(r[12]),
    effect: effect[0] > 0 ? [effect[0], effect[1] ?? 0] : null,
    text: clean(r[93]),
  };
}

function readNeeds(s: string): SkillNeed[] {
  return s
    .split(';')
    .map((part) => part.split(',').map(int))
    .filter((v) => v[0] !== 0 || (v[1] ?? 0) !== 0)
    .map(([kind, value]) => ({ kind, value: value ?? -1 }));
}

/** Corals: "slot,kind,value"; -1 stands for no coral. */
function readCoral(s: string): CoralNeed[] {
  return s
    .split(';')
    .map((part) => part.split(',').map(int))
    .filter((v) => v.length === 3 && v[0] > 0)
    .map(([slot, kind, value]) => ({ slot, kind, value }));
}

const fnName = (s: string | undefined) => (!s || s === '0' ? '' : s);
const positive = (s: string | undefined) => ints(s).filter((v) => v > 0);

function readSkill(r: string[]): Skill {
  return {
    id: int(r[0]),
    name: r[1],
    icon: (r[67] ?? '').toLowerCase().replace(/\.(png|tga|bmp)$/, ''),
    kind: (['inborn', 'active', 'passive'] as const)[int(r[9])] ?? 'active',
    fightType: int(r[2]),
    helpful: int(r[10]),
    jobs: r[3]
      .split(';')
      .map((p) => p.split(',').map(int))
      .filter((v) => v.length > 1 && v[1] > 0)
      .map(([job, max]) => ({ job, max })),
    level: int(r[11]),
    needs: r[12]
      .split(';')
      .map((p) => p.split(',').map(int))
      .filter((v) => v[0] > 0)
      .map(([id, level]) => ({ id, level: level ?? 1 })),
    points: int(r[13]),
    left: readNeeds(r[4]),
    right: readNeeds(r[5]),
    body: readNeeds(r[6]),
    coral: readCoral(r[7]),
    phase: int(r[8]),
    srcType: int(r[14]),
    tarType: int(r[15]),
    distance: int(r[16]),
    target: int(r[17]),
    applyType: int(r[18]),
    angle: int(r[19]),
    radius: int(r[20]),
    shape: int(r[21]),
    fn: {
      area: fnName(r[23]), sp: fnName(r[24]), endure: fnName(r[25]), energy: fnName(r[26]), range: fnName(r[27]),
      use: fnName(r[28]), effect: fnName(r[29]), active: fnName(r[30]), inactive: fnName(r[31]), cooldown: fnName(r[44]),
    },
    state: int(r[32]),
    harm: int(r[45]),
    playType: int(r[46]),
    poses: positive(r[47]),
    keyFrame: int(r[48]),
    actionDummies: ints(r[50]),
    actionEffects: ints(r[51]),
    actionEffectTypes: ints(r[52]),
    itemDummy: int(r[53]),
    itemEffects: [r[54], r[55]].map((s) => pair(s)).filter((v) => v[0] > 0),
    skyKeyFrame: int(r[56]),
    skyActionDummy: int(r[57]),
    skyItemDummy: int(r[58]),
    skyEffect: int(r[59]),
    skySpeed: int(r[60]),
    targetDummy: int(r[62]),
    targetEffect: int(r[63]),
    effectTime: int(r[64]),
    groundEffect: int(r[65]),
    splashEffect: int(r[40]),
    splash: int(r[38]),
    playCount: int(r[68]),
    text: clean(r[70]),
    effectText: clean(r[71]),
    costText: clean(r[72]),
    book: null,
  };
}

/** Which skill each book teaches: `Server.Player.Skill` in the server's variable.lua. */
function readSkillBooks(itemRows: string[][]): Map<number, number> {
  const path = new FileIndex(join(SERVER, 'script/calculate')).find('variable.lua')!;
  const usable = new Set(itemRows.filter((r) => r[86] === 'AddPlayerSkill').map((r) => int(r[0])));
  const books = new Map<number, number>();
  for (const [, item, skill] of readFileSync(path, 'latin1').matchAll(/^Server\.Player\.Skill\[(\d+)\]\s*=\s*\{\s*Skill\s*=\s*(\d+)/gm)) {
    if (usable.has(int(item)) && !books.has(int(skill))) books.set(int(skill), int(item));
  }
  return books;
}

function readState(r: string[]): State {
  return {
    id: int(r[0]),
    name: r[1].replaceAll('_', ' '),
    interval: int(r[2]),
    add: fnName(r[4]),
    remove: fnName(r[5]),
    addType: int(r[6]),
    canMove: r[8] === '1',
    areaEffect: int(r[24]),
    effect: int(r[27]),
    dummy: int(r[28]),
    icon: ((r[32] ?? '').split(',')[0] || '').toLowerCase().replace(/^0$/, ''),
    text: clean(r[33]),
  };
}

const CHARACTER_ATTRS = [
  'LV', 'MXHP', 'HP', 'MXSP', 'SP', 'MNATK', 'MXATK', 'PDEF', 'DEF', 'HIT', 'FLEE', 'CRT', 'MF', 'HREC', 'SREC', 'ASPD',
  'ADIS', 'CDIS', 'MSPD', 'COL', 'STR', 'AGI', 'DEX', 'CON', 'STA', 'LUK', 'LHAND_ITEMV',
] as const;

function readCharacter(r: string[]): Monster {
  const attr: Record<string, number> = {};
  CHARACTER_ATTRS.forEach((name, i) => (attr[name] = int(r[60 + i])));
  const scale = (r[r.length - 2] ?? '').split(',').map(float);
  return {
    id: int(r[0]),
    name: r[1].replaceAll('_', ' '),
    icon: r[2].toLowerCase(),
    modelType: int(r[3]),
    ctrl: int(r[4]),
    model: int(r[5]),
    suit: int(r[6]),
    parts: r.slice(8, 16).map(int),
    action: int(r[20]),
    level: attr.LV,
    attr,
    scale: scale.length === 3 && scale.every((v) => v > 0) ? (scale as [number, number, number]) : [1, 1, 1],
  };
}

// The table cuts one name short (heallight.pa).
const effFile = (s: string) => s.trim().toLowerCase().replace(/\.pa$/, '.par');

/** `item.lit`: glow textures per light id and level (`lwItemLit` in the engine). */
function readLit(): LitTexture[][] {
  const path = new FileIndex(join(CLIENT, 'scripts/txt')).find('item.lit');
  if (!path) return [];
  const b = readFileSync(path);
  const text = (at: number, n: number) => b.toString('latin1', at, at + n).split('\0')[0];
  let p = 24;
  const count = b.readUInt32LE(p);
  p += 4;
  const out: LitTexture[][] = [];
  for (let i = 0; i < count; i++) {
    p += 4 + 64 + 128;
    const n = b.readUInt32LE(p);
    p += 4;
    const levels: LitTexture[] = [];
    for (let k = 0; k < n; k++) {
      levels.push({
        file: text(p + 4, 128).toLowerCase(),
        anim: b.readUInt32LE(p + 132),
        blend: b.readUInt32LE(p + 136),
        opacity: b.readFloatLE(p + 140),
      });
      p += 144;
    }
    out.push(levels);
  }
  return out;
}

export interface Tables extends GameData {
  itemRows: string[][];
}

const CLASS_NAMES: Record<number, string> = {
  0: 'Newbie', 1: 'Swordsman', 2: 'Hunter', 4: 'Explorer', 5: 'Herbalist',
  8: 'Champion', 9: 'Crusader', 12: 'Sharpshooter', 13: 'Cleric', 14: 'Seal Master', 16: 'Voyager',
};

export function readTables(): Tables {
  const itemRows = server('iteminfo.txt').filter((r) => r.length >= 94);
  const items = itemRows.filter((r) => ['equipment', 'gem', 'hair'].includes(classifyItem(r))).map(readItem);

  // Skills open to "all classes" belong to monsters, ships and quest items, except the basic weapon
  // attacks and the strike that a newbie starts with (quests take it away at the first class change).
  const classIds = Object.keys(CLASS_NAMES).map(Number);
  const skills = server('skillinfo.txt')
    .filter((r) => r.length > 60 && int(r[0]) >= 62)
    .map(readSkill)
    .filter((s) => s.kind !== 'inborn' && s.jobs.some((j) => classIds.includes(j.job)));

  const all0 = server('characterinfo.txt').filter((r) => int(r[0]) >= 1 && int(r[0]) <= 4);
  const skillRows = server('skillinfo.txt').filter((r) => r.length > 60);
  const innate = new Set(all0.flatMap((r) => ints(r[44])).filter((id) => id > 0));
  const basic = skillRows.filter((r) => innate.has(int(r[0]))).map((r): Skill => ({ ...readSkill(r), kind: 'inborn' }));
  const strike = skillRows.filter((r) => int(r[0]) === NEWBIE_STRIKE).map((r): Skill => ({ ...readSkill(r), jobs: [{ job: 0, max: 1 }] }));
  const mystic = skillRows.filter((r) => int(r[0]) === REBIRTH_SKILL).map(readSkill);
  skills.push(...basic, ...strike, ...mystic);
  const books = readSkillBooks(itemRows);
  for (const s of skills) s.book = books.get(s.id) ?? null;

  const all = server('characterinfo.txt').filter((r) => r.length > 88).map(readCharacter);

  const refine: Record<number, ItemRefine> = {};
  for (const r of client('itemrefineinfo.txt')) {
    refine[int(r[0])] = { values: r.slice(2, 16).map(int), scale: r.slice(16, 20).map(float) };
  }
  const refineEffects: Record<number, RefineEffect> = {};
  for (const r of client('itemrefineeffectinfo.txt')) {
    refineEffects[int(r[0])] = {
      light: int(r[2]),
      groups: [0, 1, 2, 3].map((i) => ({ effects: r.slice(3 + i * 5, 7 + i * 5).map(int), dummy: int(r[7 + i * 5]) })),
    };
  }

  const poses: Record<number, number[]> = {};
  const poseNames: Record<number, string> = {};
  for (const r of client('characterposeinfo.txt')) {
    if (r.length <= 8) continue;
    poses[int(r[0])] = r.slice(2, 9).map(int);
    poseNames[int(r[0])] = r[1];
  }

  return {
    itemRows,
    items,
    outfits: readOutfits(items),
    skills,
    states: server('skilleff.txt').filter((r) => r.length > 33).map(readState),
    // Ordinary monsters use their own skeleton files; type 5 is "fights the player".
    monsters: all.filter((c) => c.modelType === 4 && c.ctrl === 5 && c.attr.MXHP > 0),
    characters: all.filter((c) => c.id >= 1 && c.id <= 4),
    defaults: all.filter((c) => c.id >= 1 && c.id <= 4).map((c) => c.parts.slice(0, 5)),
    hairs: server('hairs.txt').filter((r) => r.length > 14).map(
      (r): Hair => ({
        id: int(r[0]),
        name: r[1],
        colour: r[2],
        characters: [1, 2, 3, 4].filter((i) => int(r[9 + i])),
        item: int(r[14]),
      }),
    ),
    effects: client('sceneffectinfo.txt').filter((r) => r.length > 11).map(
      (r): EffectInfo => ({
        id: int(r[0]),
        file: effFile(r[1]),
        effType: int(r[4]),
        objType: int(r[5]),
        dummies: ints(r[6]),
        dummy2: int(r[7]),
        height: int(r[8]),
        playTime: float(r[9]),
        baseSize: float(r[11]),
      }),
    ),
    magicSingles: client('magicsingleinfo.txt').map((r): MagicSingle => {
      const count = int(r[5]);
      const names = r[6].split(',');
      const dummies = ints(r[7]);
      return {
        id: int(r[0]),
        models: r[3].split(',').slice(0, int(r[2])).map(effFile),
        velocity: float(r[4]),
        particles: names.slice(0, count).map((n, i) => ({ file: `${effFile(n)}.par`, dummy: dummies[i] ?? -1 })),
        motion: int(r[8]),
        result: r[10] && r[10] !== '0' ? `${effFile(r[10])}.par` : '',
      };
    }),
    magicGroups: client('magicgroupinfo.txt').map(
      (r): MagicGroup => ({ id: int(r[0]), types: ints(r[3]).slice(0, int(r[2])), counts: ints(r[4]), emission: int(r[5]) }),
    ),
    refine,
    refineEffects,
    stones: client('stoneinfo.txt').map(
      (r): Stone => ({ id: int(r[0]), item: int(r[2]), equip: ints(r[3]), type: int(r[4]), hint: fnName(r[5]) }),
    ),
    lit: readLit(),
    poses,
    poseNames,
    itemTypes: Object.fromEntries(server('itemtype.txt').map((r) => [int(r[0]), r[1] ?? ''])),
    classNames: CLASS_NAMES,
  };
}
