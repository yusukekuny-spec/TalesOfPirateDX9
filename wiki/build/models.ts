/**
 * 3D files of creatures and equipment, converted with the simulator's code. A page opened from a
 * file may not fetch, and may not draw such pictures in 3D, so every file becomes a small script
 * that hands its content over as text; the page adds the scripts it needs.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { convertEffect, effectExists } from '../../simulator/convert/effects.ts';
import { convertModel } from '../../simulator/convert/models.ts';
import { CLIENT, FileIndex, OUT } from '../../simulator/convert/paths.ts';
import { readTables } from '../../simulator/convert/tables.ts';
import { TextureStore } from '../../simulator/convert/textures.ts';
import type { Monster } from '../../simulator/src/data.ts';
import type { Game, Models } from '../app/types.ts';
import { buildScenes } from './scene.ts';
import { buildSkeleton } from './skeleton.ts';
import { int, table } from './tables.ts';

async function each<T>(list: Iterable<T>, run: (value: T) => Promise<void>) {
  const queue = [...list];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next); }));
}
const name4 = (n: number) => String(n).padStart(4, '0');

/** `CharacterAction.tx`: frame ranges per character. */
function readActions(): Map<number, Record<number, number[]>> {
  const out = new Map<number, Record<number, number[]>>();
  let current: Record<number, number[]> = {};
  for (const line of readFileSync(new FileIndex(join(CLIENT, 'scripts/txt')).find('CharacterAction.tx')!, 'latin1').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('//')) continue;
    const numbers = line.trim().split(/[\s,;]+/).map(int);
    if (/^\d/.test(line)) out.set(numbers[0], (current = {}));
    else if (numbers.length >= 3) current[numbers[0]] = numbers.slice(1);
  }
  return out;
}

/** Poses worth showing: standing, ready, walking, running, three attacks, dying. */
const POSES = [1, 4, 5, 6, 7, 8, 9, 17];

export async function buildModels(game: Game, site: string, log: (s: string) => void): Promise<void> {
  const target = join(site, '3d');
  rmSync(target, { recursive: true, force: true });
  rmSync(OUT, { recursive: true, force: true });
  let bytes = 0;
  const hand = (path: string, content: Uint8Array | string) => {
    const file = join(target, `${path}.js`);
    mkdirSync(dirname(file), { recursive: true });
    const text = `wikiFile(${JSON.stringify(path)},"${Buffer.from(content as Uint8Array).toString('base64')}")`;
    bytes += text.length;
    writeFileSync(file, text);
  };
  const files = { character: new FileIndex(join(CLIENT, 'model/character')), item: new FileIndex(join(CLIENT, 'model/item')), effect: new FileIndex(join(CLIENT, 'model/effect')) };
  type Folder = keyof typeof files;
  const wanted: Record<Folder, Set<string>> = { character: new Set(), item: new Set(), effect: new Set() };
  const done: Record<Folder, Set<string>> = { character: new Set(), item: new Set(), effect: new Set() };
  const textures = new TextureStore();
  const convert = (folder: Folder) => each(wanted[folder], async (name) => {
    const path = files[folder].find(`${name}.lgo`);
    if (!path) return;
    try {
      hand(`mdl/${folder}/${name}`, (await convertModel(path, folder, textures)).bytes);
      done[folder].add(name);
    } catch {
      // Damaged files of the client: the page then says that there is no model.
    }
  });

  const { itemRows: _, ...tables } = readTables();
  const known = new Set(game.items.map((i) => i.id));
  const items = tables.items.filter((i) => known.has(i.id) && i.type !== 49 && i.type !== 50 && (i.effect || i.models.some(Boolean)));
  const HAND = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17, 18, 19]);
  for (const i of items) for (const m of i.models) if (m) wanted[HAND.has(i.type) || i.slots.some((s) => s === 6 || s === 9 || s >= 26) ? 'item' : 'character'].add(m);

  // Figures with a skeleton of their own, and figures that wear items like players.
  const looks: Models['looks'] = {};
  const lifts: Models['lifts'] = {};
  const beings: Monster[] = [];
  for (const r of table('characterinfo.txt').filter((x) => x.length > 90)) {
    const id = int(r[0]);
    const parts = r.slice(8, 16).map(int);
    if (int(r[27])) lifts[id] = int(r[27]) / 100;
    const scale = (r[r.length - 2] ?? '').split(',').map(Number.parseFloat);
    const being = {
      id, name: '', icon: '', modelType: int(r[3]), ctrl: 0, model: int(r[5]), suit: int(r[6]), parts, action: int(r[20]), level: 0, attr: {},
      scale: (scale.length === 3 && scale.every((v) => v > 0) ? scale : [1, 1, 1]) as [number, number, number],
    };
    if (being.modelType === 4 && parts.slice(0, 5).some((p) => p > 0)) beings.push(being);
    if (being.modelType === 1) {
      const who = tables.characters.find((c) => c.model === being.model)?.id;
      if (who) looks[id] = { who, parts };
    }
  }
  // Ships and cannon towers are put together from loose parts that stand still.
  const solids: Models['solids'] = {};
  const loose = (id: number) => (table('iteminfo.txt').find((r) => int(r[0]) === id)?.[3] ?? '').trim();
  for (const r of table('characterinfo.txt').filter((x) => x.length > 90 && int(x[3]) === 3)) solids[int(r[0])] = r.slice(8, 11).map((p) => loose(int(p)));
  const hulls = new Map(table('shipiteminfo.txt').map((r) => [int(r[0]), r[2].trim()]));
  for (const ship of game.ships) if (hulls.get(ship.hull)) solids[ship.being] = [hulls.get(ship.hull)!];
  for (const [id, names] of Object.entries(solids)) {
    solids[+id] = names.filter((n) => files.character.find(`${n}.lgo`));
    if (!solids[+id].length) delete solids[+id];
    else for (const n of names) wanted.character.add(n);
  }
  const partNames = (b: Monster) => b.parts.slice(0, 5).flatMap((p, i) => (p ? [String(b.model * 1_000_000 + b.suit * 10_000 + i).padStart(10, '0')] : []));
  for (const b of beings) for (const p of partNames(b)) wanted.character.add(p);
  log(`3D: ${wanted.character.size + wanted.item.size} models`);
  await convert('character');
  await convert('item');

  // Skeletons keep only the movements that are shown.
  const actions = readActions();
  const skeletonFiles = new FileIndex(join(CLIENT, 'animation'));
  const skeletons = new Set<string>();
  const skeleton = (model: number, list: Record<number, number[]>) => {
    const path = skeletonFiles.find(`${name4(model)}.lab`);
    if (!path || skeletons.has(name4(model))) return;
    try {
      hand(`anim/${name4(model)}`, buildSkeleton(path, list));
      skeletons.add(name4(model));
    } catch {
      // As above.
    }
  };
  // Every pose a person strikes with some weapon in hand.
  const personal = new Set(POSES.flatMap((p) => tables.poses[p] ?? []));
  for (const c of tables.characters) skeleton(c.model, Object.fromEntries(Object.entries(actions.get(c.id) ?? {}).filter(([k]) => personal.has(+k))));
  const byModel = new Map<number, Record<number, number[]>>();
  for (const b of beings) {
    const list = byModel.get(b.model) ?? {};
    const own = actions.get(b.id) ?? actions.get(b.action) ?? {};
    for (const p of POSES) if (own[p] && own[p][1] > own[p][0]) list[p] ??= own[p];
    byModel.set(b.model, list);
  }
  for (const [model, list] of byModel) skeleton(model, list);

  // Effects that belong to things: wings, cloaks (one per character), auras, glowing weapons, fairies.
  const ids = new Set(Array.from({ length: 12 }, (_, i) => 4100 + i));
  for (const i of items) if (i.effect) for (let k = 0; k < (i.slots.includes(15) ? 4 : 1); k++) ids.add(i.effect[0] + k);
  for (const i of game.items) if (i.type === 59 && i.effect) ids.add(i.effect);
  const ready = new Set<string>();
  const convertEffects = async (wantedIds: Set<number>) => {
    const own = tables.effects.filter((e) => wantedIds.has(e.id));
    await each(new Set(own.map((e) => e.file)), async (file) => {
      if (ready.has(file) || !/\.(par|eff)$/.test(file) || !effectExists(file)) return;
      try {
        const { bundle } = await convertEffect(file, textures, wanted.effect);
        hand(`fx/${file}`, JSON.stringify(bundle));
        ready.add(file);
      } catch {
        // As above.
      }
    });
    return new Set(own.filter((e) => ready.has(e.file)).map((e) => e.id));
  };
  await convertEffects(ids);
  log('3D: maps');
  const lands = await buildScenes(game.maps, {
    hand, squeeze: (path, content) => hand(path, deflateRawSync(content, { level: 9 })), textures, each, log,
    effects: (list) => { for (const id of list) ids.add(id); return convertEffects(list); },
  });
  const effects = tables.effects.filter((e) => ids.has(e.id));
  await convert('effect');
  for (const file of textures.written) if (existsSync(join(OUT, 'tex', file))) hand(`tex/${file}`, readFileSync(join(OUT, 'tex', file)));
  rmSync(OUT, { recursive: true, force: true });

  const has = (i: (typeof items)[number]) => i.models.some((m) => done.character.has(m) || done.item.has(m)) || effects.some((e) => i.effect && e.id >= i.effect[0] && e.id < i.effect[0] + 4 && ready.has(e.file));
  const models: Models = {
    looks, solids, lands, lifts,
    data: {
      items: items.filter(has).map((i) => ({ id: i.id, name: i.name, type: i.type, slots: i.slots, models: i.models, bodies: i.bodies, effect: i.effect })),
      beings: beings.filter((b) => skeletons.has(name4(b.model)) && partNames(b).some((p) => done.character.has(p))),
      effects: effects.filter((e) => ready.has(e.file)), poses: tables.poses, defaults: tables.defaults, characters: tables.characters.map((c) => ({ id: c.id, model: c.model })),
    },
    manifest: { character: [...done.character], item: [...done.item], skeletons: [...skeletons] },
  };
  hand('data', JSON.stringify(models));
  log(`3D: ${models.data.beings.length} creatures, ${models.data.items.length} items, ${ready.size} effects, ${textures.written.size} textures, ${Math.round(bytes / 1e6)} MB`);
}
