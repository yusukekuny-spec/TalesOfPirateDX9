/** Reads the game's tables into the shapes that the wiki uses. Column numbers follow the headers of the files. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BONUS } from '../../simulator/src/data.ts';
import { CLIENT, FileIndex, readTable, SERVER } from '../../simulator/convert/paths.ts';
import { readable } from './text.ts';
import { ATTRS, type Being, type Hair, type Item, type Range, type Ship, type ShipPart, type Skill, type State } from '../app/types.ts';

const server = new FileIndex(SERVER, true);
const client = new FileIndex(join(CLIENT, 'scripts'), true);

export function table(name: string): string[][] {
  const path = server.find(name);
  if (!path) throw new Error(`${name} is not in ${SERVER}`);
  return readTable(path);
}
export const hasTable = (name: string) => server.find(name) !== undefined;
export const clientTable = (name: string) => readTable(client.find(`table/${name}`)!);
export const clientText = (name: string) => new TextDecoder('windows-1252').decode(readFileSync(client.find(name)!));

/** Leading number, otherwise 0, as the game reads its tables. */
export const int = (s: string | undefined) => Number.parseInt(s ?? '', 10) || 0;
const ints = (s: string | undefined) => (s ?? '').split(',').map(int);
const some = (s: string | undefined) => ints(s).filter((v) => v > 0);
/** Lists use -2 as filler and -1 for "all". */
const allowed = (s: string | undefined) => {
  const list = ints(s).filter((v) => v !== -2);
  return list.includes(-1) ? [] : [...new Set(list)];
};
const range = (s: string | undefined): Range => {
  const v = ints(s);
  return [v[0], v[1] ?? v[0]];
};
export const clean = (s: string | undefined) => (!s || s === '0' ? '' : readable(s).replaceAll('_', ' ').replace(/\s+/g, ' ').trim());
/** Pairs written as "id,count"; id 0 is an empty place. */
const pairs = (cells: string[]) => cells.map(range).filter(([id, n]) => id > 0 && n > 0);

export function readItems(): Item[] {
  return table('iteminfo.txt').filter((r) => r.length >= 94 && int(r[0]) > 0).map((r) => {
    const coef: Item['coef'] = {};
    const flat: Item['flat'] = {};
    BONUS.forEach((name, i) => {
      if (name !== 'PDEF' && int(r[31 + i])) coef[name] = int(r[31 + i]);
      const f = range(r[52 + i]);
      if (f[0] || f[1]) flat[name] = f;
    });
    const model = (s: string) => (!s || s === '0' ? '' : s.toLowerCase().replace(/\.lgo$/, ''));
    const energy = range(r[75]);
    return {
      id: int(r[0]), name: clean(r[1]), icon: r[2].toLowerCase(), type: int(r[10]), level: int(r[24]), price: int(r[22]), text: clean(r[93]),
      slots: ints(r[28]).filter((s) => s >= 0), models: r.slice(4, 8).map(model), bodies: allowed(r[23]), jobs: allowed(r[25]), coef, flat,
      left: int(r[74]), energy, durability: range(r[76]), sockets: int(r[77]), stack: int(r[20]), trade: r[16] === '1', pick: r[17] === '1',
      drop: r[18] === '1', effect: Math.max(0, ints(r[90])[0]), script: r[86] && r[86] !== '0' ? r[86] : '', does: [], opens: [],
    };
  });
}

/** The server hands the first fifteen drops to `Check_Baoliao`: chance 100 / value, and values below 100 never drop. */
function drops(ids: string, values: string): [number, number][] {
  const v = ints(values);
  return ints(ids).slice(0, 15).flatMap((id, i): [number, number][] => (id > 0 && v[i] >= 100 ? [[id, 100 / v[i]]] : []));
}

export function readBeings(): Being[] {
  // The attribute columns start with the level (60); the order of the rest is the server's own.
  const at: Record<string, number> = {
    MXHP: 61, MXSP: 63, MNATK: 65, MXATK: 66, PDEF: 67, DEF: 68, HIT: 69, FLEE: 70, CRT: 71, HREC: 73, SREC: 74, ASPD: 75, ADIS: 76,
    CDIS: 77, MSPD: 78, STR: 80, AGI: 81, DEX: 82, CON: 83, STA: 84, LUK: 85,
  };
  return table('characterinfo.txt').filter((r) => r.length > 90).map((r) => {
    const rate = ints(r[45]);
    const parts = r.slice(8, 13).map(int);
    return {
      id: int(r[0]), name: clean(r[1]), icon: r[2].toLowerCase(), kind: int(r[4]), level: int(r[60]), exp: int(r[90]),
      attr: ATTRS.map((a) => int(r[at[a]])),
      skills: ints(r[44]).map((id, i): [number, number] => [id, rate[i] ?? 0]).filter(([id]) => id > 0),
      drops: drops(r[46], r[47]), questDrops: drops(r[51], r[52]),
      size: [29, 30, 31].map((i) => Number.parseFloat(r[i]) || 0) as Being['size'],
      model: int(r[3]) === 4 && parts.some((p) => p > 0) ? `${int(r[5])}.${int(r[6])}` : '',
    };
  });
}

export function readSkills(): Skill[] {
  return table('skillinfo.txt').filter((r) => r.length > 60).map((r) => ({
    id: int(r[0]), name: clean(r[1]), icon: (r[67] ?? '').toLowerCase().replace(/\.(png|tga|bmp)$/, ''), kind: int(r[9]),
    jobs: r[3].split(';').map((p) => ints(p)).filter((v) => v.length > 1 && v[1] > 0).map(([job, max]): Range => [job, max]),
    level: int(r[11]), needs: r[12].split(';').map((p) => ints(p)).filter((v) => v[0] > 0).map(([id, lv]): Range => [id, lv ?? 1]),
    points: int(r[13]),
    weapons: [...new Set([r[4], r[5]].flatMap((s) => s.split(';').map((p) => ints(p))).filter((v) => v[0] === 1 && v[1] > 0).map((v) => v[1]))],
    distance: int(r[16]), state: int(r[32]), sp: [], cooldown: [], energy: [], endure: [],
    text: clean(r[70]), effect: clean(r[71]), cost: clean(r[72]), books: [], bookLevel: 0,
  }));
}
/** Script functions that give a skill's costs per level: SP, cooldown, energy, durability. */
export const skillScripts = () =>
  table('skillinfo.txt').filter((r) => r.length > 60).map((r) => [int(r[0]), r[24], r[44], r[26], r[25]] as const);

/** The functions that a skill runs when it starts, ends or touches somebody. */
export const skillEffects = () => table('skillinfo.txt').filter((r) => r.length > 60).map((r) => [int(r[0]), r.slice(22, 32).filter((f) => /^[A-Za-z]\w*$/.test(f))] as const);

export function readStates(): State[] {
  return table('skilleff.txt').filter((r) => r.length > 33).map((r) => ({
    id: int(r[0]), name: clean(r[1]), icon: (ints(r[32]).length && r[32].split(',')[0].toLowerCase().replace(/^0$/, '')) || '', text: clean(r[33]),
    can: r.slice(8, 20).map(int), skills: [], items: [],
  }));
}

export function readShips(): { ships: Ship[]; parts: ShipPart[] } {
  return {
    ships: table('shipinfo.txt').map((r) => ({
      id: int(r[0]), name: clean(r[1]), deed: int(r[2]), being: int(r[3]), hull: int(r[5]), engines: some(r[6]), heads: some(r[7]),
      guns: some(r[8]), extras: [...new Set(some(r[9]))], level: int(r[10]), jobs: allowed(r[11]), cargo: int(r[21]),
    })),
    parts: table('shipiteminfo.txt').map((r) => ({ id: int(r[0]), name: clean(r[1]), price: int(r[7]), attr: r.slice(8, 22).map(int) })),
  };
}

export function readHairs(): Hair[] {
  return table('hairs.txt').filter((r) => r.length > 14).map((r) => ({
    id: int(r[0]), name: clean(r[1]), colour: r[2], item: int(r[14]), bodies: [1, 2, 3, 4].filter((i) => int(r[9 + i])),
    needs: pairs(r.slice(3, 7)), money: int(r[7]),
  }));
}
