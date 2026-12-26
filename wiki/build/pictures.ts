/** Pictures for the page: icons, the maps as zoomable tiles, the world map and the music. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { decodePicture, encodePicture, type Picture } from '../../simulator/convert/images.ts';
import { CLIENT, FileIndex } from '../../simulator/convert/paths.ts';
import type { Game, GameMap } from '../app/types.ts';

/** One picture of the client's minimap covers this many map units. */
const UNITS = 40;
const TILE = 512;

export function copyIcons(game: Game, site: string): number {
  const icons = new FileIndex(join(CLIENT, 'texture/icon'));
  mkdirSync(join(site, 'icon'), { recursive: true });
  let n = 0;
  for (const name of new Set([...game.items, ...game.skills, ...game.states].map((x) => x.icon))) {
    const path = name && icons.find(`${name}.png`);
    if (!path) continue;
    copyFileSync(path, join(site, 'icon', `${name}.png`));
    n++;
  }
  return n;
}

export function copyMusic(game: Game, site: string) {
  const files = new FileIndex(join(CLIENT, 'music'));
  mkdirSync(join(site, 'music'), { recursive: true });
  game.music = game.music.filter((m) => {
    const path = files.find(m.file);
    if (path) copyFileSync(path, join(site, 'music', m.file));
    return path !== undefined;
  });
}

/** The parts of a minimap by column and row: one `.pk` archive, or loose files. */
function minimapParts(folder: string): Map<string, Uint8Array> {
  const parts = new Map<string, Uint8Array>();
  const add = (name: string, bytes: Uint8Array) => {
    const m = name.match(/sm_(\d+)_(\d+)/i);
    if (m) parts.set(`${+m[1]},${+m[2]}`, bytes);
  };
  const files = readdirSync(folder);
  const pack = files.find((f) => /\.pk$/i.test(f));
  if (!pack) {
    for (const f of files) if (/\.bmp$/i.test(f)) add(f, readFileSync(join(folder, f)));
    return parts;
  }
  const b = readFileSync(join(folder, pack));
  let p = 1 + b[0];
  const count = b.readUInt32LE(p);
  p += 8;
  for (let i = 0; i < count; i++) {
    const n = b[p];
    const at = b.readUInt32LE(p + 1 + n);
    add(b.toString('latin1', p + 1, p + 1 + n), b.subarray(at, at + b.readUInt32LE(p + 5 + n)));
    p += 9 + n;
  }
  return parts;
}

/** Cuts a map into tiles of 512 pixels, at full size and at every halving down to a single tile. */
export async function tileMap(map: GameMap, site: string): Promise<void> {
  const folders = join(CLIENT, 'texture/minimap');
  const folder = readdirSync(folders).find((f) => f.toLowerCase() === map.id);
  if (!folder) return;
  const parts = minimapParts(join(folders, folder));
  if (!parts.size) return;
  const at = [...parts.keys()].map((k) => k.split(',').map(Number));
  const [left, top] = [Math.min(...at.map((a) => a[0])), Math.min(...at.map((a) => a[1]))];
  const [cols, rows] = [Math.max(...at.map((a) => a[0])) - left + 1, Math.max(...at.map((a) => a[1])) - top + 1];
  let size = 0;
  let full: Uint8Array | null = null;
  for (const [key, bytes] of parts) {
    const pic = await decodePicture(bytes, '.bmp');
    if (!full) {
      size = pic.width;
      full = new Uint8Array(cols * size * rows * size * 4);
    }
    if (pic.width !== size) throw new Error(`${map.id}: parts of ${pic.width} and ${size} pixels`);
    const [x, y] = key.split(',').map(Number);
    for (let line = 0; line < size; line++) {
      full.set(pic.data.subarray(line * size * 4, (line + 1) * size * 4), (((y - top) * size + line) * cols * size + (x - left) * size) * 4);
    }
  }
  const raw = { width: cols * size, height: rows * size, channels: 4 as const };
  const tiles: string[] = [];
  let level = 0;
  for (let w = raw.width, h = raw.height; ; w = Math.ceil(w / 2), h = Math.ceil(h / 2), level++) {
    const picture = level === 0 ? Buffer.from(full!.buffer) : await sharp(Buffer.from(full!.buffer), { raw }).resize(w, h, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer();
    mkdirSync(join(site, 'map', map.id), { recursive: true });
    const jobs: Promise<unknown>[] = [];
    for (let ty = 0; ty * TILE < h; ty++) {
      for (let tx = 0; tx * TILE < w; tx++) {
        const box = { left: tx * TILE, top: ty * TILE, width: Math.min(TILE, w - tx * TILE), height: Math.min(TILE, h - ty * TILE) };
        const name = `${level}_${tx}_${ty}`;
        tiles.push(name);
        jobs.push(sharp(picture, { raw: { width: w, height: h, channels: 4 } }).extract(box).webp({ quality: 88, effort: 3 }).toFile(join(site, 'map', map.id, `${name}.webp`)));
      }
    }
    await Promise.all(jobs);
    if (w <= TILE && h <= TILE) break;
  }
  map.picture = { size: size / UNITS, levels: level + 1, tiles, left: left * UNITS, top: top * UNITS };
}

/** `texture/bigmap`: the painted world map in parts named row and column. */
export async function worldMap(site: string): Promise<void> {
  const folder = join(CLIENT, 'texture/bigmap');
  const names = readdirSync(folder).filter((f) => /^\d\d\.bmp$/i.test(f));
  if (!names.length) return;
  const layers = await Promise.all(names.map(async (f) => {
    const pic = await decodePicture(readFileSync(join(folder, f)), '.bmp');
    return { input: Buffer.from(pic.data), raw: { width: pic.width, height: pic.height, channels: 4 as const }, left: (+f[1] - 1) * pic.width, top: +f[0] * pic.height };
  }));
  const width = Math.max(...layers.map((l) => l.left + l.raw.width));
  const height = Math.max(...layers.map((l) => l.top + l.raw.height));
  await sharp({ create: { width, height, channels: 3, background: '#0f1b24' } }).composite(layers).webp({ quality: 90 }).toFile(join(site, 'world.webp'));
}

/** Any picture of the client as a web file. */
export async function convertArt(path: string, target: string, change: (p: Picture) => Picture = (p) => p): Promise<void> {
  if (!existsSync(path)) return;
  const pic = change(await decodePicture(readFileSync(path), path.slice(path.lastIndexOf('.')).toLowerCase()));
  writeFileSync(target, await encodePicture(pic, true));
}
