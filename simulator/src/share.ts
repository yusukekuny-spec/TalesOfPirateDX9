import { BONUS } from './data.ts';
import { type Build, type Gear, newBuild, STAT_KEYS } from './engine/build.ts';
import type { SlotId } from './engine/slots.ts';

/** Builds as short text for links. Lists instead of names keep it small; the first number is the version. */
type Packed = [
  version: 1, name: string, character: number, job: number, level: number, rebirth: number, stats: number[], hair: number,
  gear: [slot: number, id: number, level: number, sockets: number, gems: number[], roll: number[]][], skills: number[], buffs: number[],
];

function pack(b: Build): Packed {
  return [
    1, b.name, b.character, b.job, b.level, b.rebirth, STAT_KEYS.map((k) => b.stats[k]), b.hair,
    Object.entries(b.gear).map(([slot, g]) => [
      Number(slot), g!.id, g!.level, g!.sockets, g!.gems.flatMap((x) => [x.gem, x.level]),
      Object.entries(g!.roll).flatMap(([k, v]) => [BONUS.indexOf(k as (typeof BONUS)[number]), v!]),
    ]),
    Object.entries(b.skills).flatMap(([id, lv]) => [Number(id), lv]), b.buffs,
  ];
}

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
function pairs(v: unknown): [number, number][] {
  const l = list(v);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < l.length; i += 2) out.push([num(l[i]), num(l[i + 1])]);
  return out;
}

/** Links come from other people: every value is checked for its kind here and against the game's rules later. */
function unpack(data: unknown): Build | null {
  const p = list(data);
  if (p[0] !== 1) return null;
  const character = num(p[2], 1);
  if (![1, 2, 3, 4].includes(character)) return null;
  const b = newBuild(character);
  b.name = typeof p[1] === 'string' && p[1].trim() ? p[1].slice(0, 60) : b.name;
  b.job = num(p[3]);
  b.level = num(p[4], 1);
  b.rebirth = num(p[5]);
  STAT_KEYS.forEach((k, i) => (b.stats[k] = num(list(p[6])[i], 5)));
  b.hair = num(p[7], b.hair);
  for (const entry of list(p[8])) {
    const [slot, id, level, sockets, gems, roll] = list(entry);
    const g: Gear = { id: num(id), level: num(level), sockets: num(sockets), gems: pairs(gems).map(([gem, lv]) => ({ gem, level: lv })), roll: {} };
    for (const [i, pct] of pairs(roll)) if (BONUS[i]) g.roll[BONUS[i]] = pct;
    b.gear[num(slot) as SlotId] = g;
  }
  for (const [id, lv] of pairs(p[9])) b.skills[id] = lv;
  b.buffs = list(p[10]).map((v) => num(v)).filter((v) => v > 0);
  return b;
}

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function encodeBuild(b: Build): Promise<string> {
  const bytes = await through(new TextEncoder().encode(JSON.stringify(pack(b))), new CompressionStream('deflate-raw'));
  let text = '';
  for (const x of bytes) text += String.fromCharCode(x);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Null when the text is not a build. */
export async function decodeBuild(code: string): Promise<Build | null> {
  if (code.length > 8000) return null;
  try {
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = await through(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
    return unpack(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}
