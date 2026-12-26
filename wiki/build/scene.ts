/** The objects that stand on maps, the pictures of the ground and the ground itself, for the walk through a map in 3D. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { convertModel } from '../../simulator/convert/models.ts';
import { decodePicture } from '../../simulator/convert/images.ts';
import { CLIENT, FileIndex, OUT } from '../../simulator/convert/paths.ts';
import type { TextureFolder, TextureStore } from '../../simulator/convert/textures.ts';
import { pack } from '../../simulator/src/pack.ts';
import type { GameMap, Land, Scenery } from '../app/types.ts';
import { int, table } from './tables.ts';

/** Tiles along each side of a piece of land. */
export const PIECE = 64;
const SECTION = 8;
/** Bottom of the sea where the map holds nothing (`UNDERWATER_HEIGHT`, `UNDERWATER_TEXNO`). */
const DEEP = -20;
const DEEP_TEXTURE = 22;
/** Trees that the client keeps still, because their movement is broken (`CSceneObj::_Create`). */
const STILL = new Set([184, 188, 183, 175, 83, 187, 126, 269, 215, 461, 448]);
const rgb = (s: string) => s.split(',').map((v) => int(v) & 255) as [number, number, number];

/** Files of the client that hold several models: the parts as files of their own. */
function split(path: string, name: string): string[] {
  const b = readFileSync(path);
  if (b.length < 8) return [];
  const version = b.readUInt32LE(0);
  const out: string[] = [];
  mkdirSync(join(OUT, 'lmo'), { recursive: true });
  for (let i = 0; i < b.readUInt32LE(4); i++) {
    const [type, at, size] = [0, 4, 8].map((k) => b.readUInt32LE(8 + i * 12 + k));
    if (type !== 1) continue;
    const file = join(OUT, 'lmo', `${name}.${i}.lgo`);
    writeFileSync(file, Buffer.concat([b.subarray(0, 4), b.subarray(at + (version === 0 ? 4 : 0), at + size)]));
    out.push(file);
  }
  return out;
}

export interface SceneFiles {
  hand: (path: string, content: Uint8Array | string) => void;
  /** The same, made smaller first. */
  squeeze: (path: string, content: Uint8Array) => void;
  textures: TextureStore;
  /** Turns the effects of the scene table into files and says which ones could be. */
  effects: (ids: Set<number>) => Promise<Set<number>>;
  each: <T>(list: Iterable<T>, run: (value: T) => Promise<void>) => Promise<void>;
  log: (s: string) => void;
}

interface Tile { layers: number[]; colour: number; height: number; island: number; steps: Uint8Array }

/** One `.map` file: ground, heights, colours. */
class Ground {
  readonly width: number;
  readonly height: number;
  private readonly b: Buffer;
  private readonly across: number;
  constructor(path: string) {
    this.b = readFileSync(path);
    this.width = this.b.readInt32LE(4);
    this.height = this.b.readInt32LE(8);
    if (this.b.readInt32LE(0) !== 780627 || this.b.readInt32LE(12) !== SECTION || this.b.readInt32LE(16) !== SECTION) throw new Error(`${path}: unknown kind of map`);
    this.across = this.width / SECTION;
  }
  /** Where a tile is stored, 0 where the map is empty. */
  private at(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const section = this.b.readUInt32LE(20 + 4 * (Math.floor(y / SECTION) * this.across + Math.floor(x / SECTION)));
    return section ? section + ((y % SECTION) * SECTION + (x % SECTION)) * 15 : 0;
  }
  tile(x: number, y: number): Tile | null {
    const p = this.at(x, y);
    if (!p) return null;
    const info = this.b.readUInt32LE(p);
    const layers = [this.b[p + 4], 15];
    for (const shift of [22, 12, 2]) {
      const [texture, alpha] = [(info >>> (shift + 4)) & 63, (info >>> shift) & 15];
      if (!texture) break;
      if (alpha) layers.push(texture, alpha);
    }
    return { layers, colour: this.b.readUInt16LE(p + 5), height: this.b.readInt8(p + 7), island: this.b[p + 10], steps: this.b.subarray(p + 11, p + 15) };
  }
  up(x: number, y: number): number {
    const p = this.at(x, y);
    return p ? this.b.readInt8(p + 7) : DEEP;
  }
  /** Where somebody stands, also on bridges and steps (`GetGridHeight`). */
  standAt(x: number, y: number): number {
    const v = this.tile(Math.floor(x), Math.floor(y))?.steps[(Math.floor(y * 2) & 1) * 2 + (Math.floor(x * 2) & 1)] ?? 0;
    return ((v & 63) * (v & 64 ? -1 : 1)) / 20;
  }
  /** Height in map units at any place, on the two triangles of a tile as the client cuts it. */
  heightAt(x: number, y: number): number {
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - ix, y - iy];
    const [a, b, c, d] = [this.up(ix, iy), this.up(ix + 1, iy), this.up(ix, iy + 1), this.up(ix + 1, iy + 1)];
    return (u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d)) / 10;
  }
}

/** Colours in `.map` files: blue in the upper bits (`LW_RGB565TODWORD`). */
const colourOf = (v: number): [number, number, number] => [(v & 0x1f) << 3, (v & 0x7e0) >> 3, (v & 0xf800) >> 8];

export async function buildScenes(maps: GameMap[], files: SceneFiles): Promise<string[]> {
  const { hand, squeeze, textures, each } = files;
  const folder = join(CLIENT, 'map');
  const index = new FileIndex(folder);
  const models = new FileIndex(join(CLIENT, 'model/scene'));
  const info = new Map(table('sceneobjinfo.txt').map((r) => [int(r[0]), r]));
  const areas = new Map(table('areaset.txt').map((r) => [int(r[0]), r]));

  await grounds(files);

  // Every object that is used: its parts, or nothing for sounds, light sources and lost files.
  const scenery: Scenery = { objects: {}, areas: {} };
  for (const [id, r] of areas) scenery.areas[id] = { ambient: rgb(r[4]), sun: rgb(r[5]), from: r[6].split(',').map(Number.parseFloat) as [number, number, number] };
  const known = new Map<number, string>();
  const parts = new Map<string, string[]>();
  for (const [id, r] of info) {
    const name = r[1].trim().toLowerCase().replace(/\.lmo$/, '');
    if (int(r[3]) === 0 && models.find(`${name}.lmo`)) known.set(id, name);
  }
  const lands = maps.map((m) => ({ m, path: index.find(`${m.id}.map`) })).filter((l) => l.path);
  const placed = new Set<number>();
  const shown = new Set<number>();
  const todo: { land: Land; id: string; write: (ok: Set<number>) => void }[] = [];

  for (const { m, path } of lands) {
    const ground = new Ground(path!);
    const land: Land = { width: ground.width, height: ground.height, piece: PIECE, pieces: [], effects: [], light: 0 };
    const objects = new Map<string, number[]>();
    const turned = new Map<string, [number, number]>();
    const effects = new Map<string, number[]>();
    const objPath = index.find(`${m.id}.obj`);
    if (objPath) {
      const b = readFileSync(objPath);
      const [cols, rows] = [b.readInt32LE(24), b.readInt32LE(28)];
      for (let s = 0; s < cols * rows; s++) {
        const [pos, count] = [b.readInt32LE(44 + s * 8), b.readInt32LE(48 + s * 8)];
        for (let k = 0; k < count; k++) {
          const p = pos + k * 20;
          const type = b.readUInt16LE(p);
          const id = type & 0x3fff;
          const x = (s % cols) * SECTION + b.readInt32LE(p + 4) / 100;
          const y = Math.floor(s / cols) * SECTION + b.readInt32LE(p + 8) / 100;
          // Things in the sea are placed from its surface (`CGameScene::GetTerrainHeight`), effects where somebody would stand.
          const z = (type >> 14 === 0 ? Math.max(0, ground.heightAt(x, y)) : ground.standAt(x, y)) + b.readInt16LE(p + 12) / 100;
          const key = `${Math.floor(x / PIECE)}_${Math.floor(y / PIECE)}`;
          const list = type >> 14 === 0 ? (known.has(id) ? objects : null) : effects;
          if (!list) continue;
          (type >> 14 === 0 ? placed : shown).add(id);
          const own = list.get(key) ?? [];
          if (!list.has(key)) list.set(key, own);
          own.push(id, x, y, z, b.readInt16LE(p + 14));
          if (list === effects) turned.set(`${id} ${own[own.length - 1]}`, [id, own[own.length - 1]]);
          else {
            const t = ground.tile(Math.floor(x), Math.floor(y));
            const c = t ? colourOf(t.colour) : [255, 255, 255];
            own.push((c[0] << 16) | (c[1] << 8) | c[2], t?.island ?? 0);
          }
        }
      }
    }
    todo.push({ land, id: m.id, write: (ok) => {
      let [light, tiles] = [0, 0];
      for (let py = 0; py * PIECE < ground.height; py++) {
        for (let px = 0; px * PIECE < ground.width; px++) {
          const key = `${px}_${py}`;
          const own = objects.get(key) ?? [];
          const fx = (effects.get(key) ?? []).filter((_, i, all) => ok.has(all[i - (i % 5)]));
          const side = PIECE + 1;
          const heights = new Int8Array(side * side);
          const colours = new Uint16Array(side * side).fill(0xffff);
          const layers = new Uint8Array(PIECE * PIECE * 8);
          const areas = new Uint8Array(PIECE * PIECE);
          // Four places per tile: how high somebody stands there in steps of 5 cm, 64 for below zero, 128 for no way through.
          const steps = new Uint8Array(PIECE * PIECE * 4);
          let filled = own.length > 0 || fx.length > 0;
          for (let y = 0; y < side; y++) {
            for (let x = 0; x < side; x++) {
              const t = ground.tile(px * PIECE + x, py * PIECE + y);
              if (t) {
                filled = true;
                light += Math.max(...colourOf(t.colour));
                tiles++;
                colours[y * side + x] = t.colour;
              }
              heights[y * side + x] = t?.height ?? DEEP;
              if (x === PIECE || y === PIECE) continue;
              const at = y * PIECE + x;
              layers.set(t?.layers ?? [DEEP_TEXTURE, 15], at * 8);
              areas[at] = t?.island ?? 0;
              if (t) for (let k = 0; k < 4; k++) steps[(y * 2 + (k >> 1)) * PIECE * 2 + x * 2 + (k & 1)] = t.steps[k];
            }
          }
          if (!filled) continue;
          land.pieces.push(key);
          squeeze(`land/${m.id}/${key}`, pack({ fx }, { heights, colours, layers, areas, steps, objects: Float32Array.from(own) }));
        }
      }
      land.light = Math.round(light / Math.max(1, tiles)) / 255;
      land.effects = [...turned.values()].filter(([id]) => ok.has(id));
      hand(`land/${m.id}/index`, JSON.stringify(land));
    } });
  }

  // Models, once each.
  const names = new Set([...placed].map((id) => known.get(id)!));
  let failed = 0;
  await each(names, async (name) => {
    const done: string[] = [];
    for (const file of split(models.find(`${name}.lmo`)!, name)) {
      const part = file.slice(file.lastIndexOf('/') + 1, -4);
      try {
        squeeze(`mdl/scene/${part}`, (await convertModel(file, 'scene' as TextureFolder, textures)).bytes);
        done.push(part);
      } catch {
        // Helper surfaces without a mesh, and damaged files of the client.
        failed++;
      }
    }
    parts.set(name, done);
  });
  for (const id of [...placed].sort((a, b) => a - b)) {
    const r = info.get(id)!;
    const own = parts.get(known.get(id)!)!;
    if (own.length) scenery.objects[id] = { parts: own, sun: int(r[7]) !== 0, area: int(r[11]) !== 0, tint: int(r[12]) !== 0, lamp: int(r[8]) !== 0, still: STILL.has(id) };
  }
  const ok = await files.effects(shown);
  for (const t of todo) t.write(ok);
  hand('scenery', JSON.stringify(scenery));
  files.log(`3D maps: ${todo.length} maps, ${todo.reduce((n, t) => n + t.land.pieces.length, 0)} pieces, ${names.size} objects (${failed} parts without a surface), ${ok.size} of ${shown.size} effects`);
  return todo.map((t) => t.id);
}

/** Pictures of the ground, of the water and of the edges between two kinds of ground, each kind in one long picture. */
async function grounds({ hand }: SceneFiles) {
  const SIZE = 256;
  const stack = async (list: (string | undefined)[], size: number, quality: number) => {
    const rows = await Promise.all(list.map(async (path) => {
      if (!path) return Buffer.alloc(size * size * 3, 128);
      const pic = await decodePicture(readFileSync(path), path.slice(path.lastIndexOf('.')).toLowerCase());
      return sharp(Buffer.from(pic.data), { raw: { width: pic.width, height: pic.height, channels: 4 } }).removeAlpha().resize(size, size, { fit: 'fill' }).raw().toBuffer();
    }));
    return sharp(Buffer.concat(rows), { raw: { width: size, height: size * rows.length, channels: 3 } }).webp({ quality, smartSubsample: true }).toBuffer();
  };
  const terrain = new FileIndex(join(CLIENT, 'texture/terrain'));
  const list: (string | undefined)[] = [undefined];
  for (const r of table('terraininfo.txt')) list[int(r[0])] = terrain.find(r[1].trim().replace(/^.*[\\/]/, ''));
  hand('land/ground', await stack(Array.from(list), SIZE, 92));
  const water = new FileIndex(join(CLIENT, 'texture/terrain/water'));
  const frames = Array.from({ length: 30 }, (_, i) => water.find(`ocean_h.${String(i + 1).padStart(2, '0')}.bmp`)).filter(Boolean);
  hand('land/water', await stack(frames, 128, 90));
  const alpha = await decodePicture(readFileSync(new FileIndex(join(CLIENT, 'texture/terrain/alpha')).find('total.tga')!), '.tga');
  hand('land/edges', await sharp(Buffer.from(alpha.data), { raw: { width: alpha.width, height: alpha.height, channels: 4 } }).extractChannel(3).png().toBuffer());
}
