/**
 * Converts the client's and server's data for the simulator page.
 * Reads `../Client` and `../server`, writes `public/game/`, and `coverage/` when called with `--coverage`. Game files are never changed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { GameData, Manifest } from '../src/data.ts';
import { convertEffect, effectExists } from './effects.ts';
import { type ItemResult, totals, writeCoverage } from './coverage.ts';
import { convertModel, convertSkeleton } from './models.ts';
import { CLIENT, FileIndex, OUT, SERVER } from './paths.ts';
import { classifyItem, int, readTables } from './tables.ts';
import { TextureStore } from './textures.ts';

const VERSION = '6';
const started = Date.now();
const log = (text: string) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${text}`);

async function each<T>(list: Iterable<T>, limit: number, run: (value: T) => Promise<void>) {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next);
    }),
  );
}

async function save(path: string, data: Uint8Array | string) {
  const target = join(OUT, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

/** `CharacterAction.tx`: frame ranges per character type. */
function readActions(): Map<number, Record<number, number[]>> {
  const path = new FileIndex(join(CLIENT, 'scripts/txt')).find('CharacterAction.tx')!;
  const out = new Map<number, Record<number, number[]>>();
  let current: Record<number, number[]> = {};
  for (const line of readFileSync(path, 'latin1').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('//')) continue;
    const numbers = line.trim().split(/[\s,;]+/).map(int);
    if (/^\d/.test(line)) out.set(numbers[0], (current = {}));
    else if (numbers.length >= 3) current[numbers[0]] = numbers.slice(1);
  }
  return out;
}

async function main() {
  const force = process.argv.includes('--force');
  const stampFile = join(OUT, 'version');
  if (force || !existsSync(stampFile) || readFileSync(stampFile, 'utf8') !== VERSION) await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const tables = readTables();
  const { itemRows, ...data } = tables;
  log(`tables: ${data.items.length} items, ${data.skills.length} skills, ${data.monsters.length} monsters`);

  const textures = new TextureStore();
  const actions = readActions();
  const skeletonFiles = new FileIndex(join(CLIENT, 'animation'));
  const modelFiles = {
    character: new FileIndex(join(CLIENT, 'model/character')),
    item: new FileIndex(join(CLIENT, 'model/item')),
    effect: new FileIndex(join(CLIENT, 'model/effect')),
  };
  type Folder = keyof typeof modelFiles;
  const manifest: Manifest = {
    icons: [], models: { character: [], item: [], effect: [] }, untextured: { character: {}, item: {} }, effects: [], skeletons: [],
  };

  // --- Models -------------------------------------------------------------------------------
  const HAND_TYPES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17, 18, 19]);
  const folderOf = (item: (typeof data.items)[number]): Folder =>
    HAND_TYPES.has(item.type) || item.slots.some((s) => s === 6 || s === 9 || s >= 26) ? 'item' : 'character';
  const wanted = { character: new Set<string>(), item: new Set<string>(), effect: new Set<string>() };
  for (const item of data.items) {
    if (item.type === 49 || item.type === 50) continue;
    for (const m of item.models) if (m) wanted[folderOf(item)].add(m);
  }
  const monsterParts = (m: (typeof data.monsters)[number]) =>
    m.parts.slice(0, 5).flatMap((p, i) => (p ? [String(m.model * 1_000_000 + m.suit * 10_000 + i).padStart(10, '0')] : []));
  for (const m of data.monsters) for (const p of monsterParts(m)) wanted.character.add(p);

  const failures = { character: new Map<string, string>(), item: new Map<string, string>(), effect: new Map<string, string>() };
  const convertModels = async (folder: Folder) => {
    await each(wanted[folder], 8, async (name) => {
      const path = modelFiles[folder].find(`${name}.lgo`);
      if (!path) {
        failures[folder].set(name, 'the model file is not in the client');
        return;
      }
      try {
        const model = await convertModel(path, folder, textures);
        await save(`mdl/${folder}/${name}.bin`, model.bytes);
        manifest.models[folder].push(name);
        if (!model.textured && folder !== 'effect') manifest.untextured[folder][name] = model.problems[0];
      } catch (e) {
        failures[folder].set(name, `the model file is damaged (${(e as Error).message})`);
      }
    });
    log(`${folder} models: ${manifest.models[folder].length} converted, ${failures[folder].size} not`);
  };
  await convertModels('character');
  await convertModels('item');

  // --- Skeletons ----------------------------------------------------------------------------
  for (const c of data.characters) {
    const name = String(c.model).padStart(4, '0');
    await save(`anim/${name}.bin`, convertSkeleton(skeletonFiles.find(`${name}.lab`)!, actions.get(c.id) ?? {}));
    manifest.skeletons.push(name);
  }
  const MONSTER_POSES = [1, 4, 5, 6, 7, 8, 9, 17];
  const bySkeleton = new Map<number, Record<number, number[]>>();
  for (const m of data.monsters) {
    const list = bySkeleton.get(m.model) ?? {};
    const own = actions.get(m.id) ?? actions.get(m.action) ?? {};
    for (const p of MONSTER_POSES) if (own[p] && own[p][1] > own[p][0]) list[p] ??= own[p];
    bySkeleton.set(m.model, list);
  }
  for (const [id, list] of bySkeleton) {
    const name = String(id).padStart(4, '0');
    const path = skeletonFiles.find(`${name}.lab`);
    if (!path || manifest.skeletons.includes(name)) continue;
    try {
      await save(`anim/${name}.bin`, convertSkeleton(path, list));
      manifest.skeletons.push(name);
    } catch (e) {
      log(`skeleton ${name}: ${(e as Error).message}`);
    }
  }
  log(`${manifest.skeletons.length} skeletons`);

  // --- Effects ------------------------------------------------------------------------------
  const effectFiles = new Set<string>();
  for (const e of data.effects) effectFiles.add(e.file);
  for (const s of data.magicSingles) for (const f of [...s.models, ...s.particles.map((p) => p.file), s.result]) if (f) effectFiles.add(f);
  const effectProblems = new Map<string, string[]>();
  await each(effectFiles, 8, async (file) => {
    if (!/\.(par|eff)$/.test(file)) return;
    if (!effectExists(file)) {
      effectProblems.set(file, ['the file is not in the client']);
      return;
    }
    try {
      const { bundle, problems } = await convertEffect(file, textures, wanted.effect);
      await save(`fx/${file}.json`, JSON.stringify(bundle));
      manifest.effects.push(file);
      if (problems.length) effectProblems.set(file, [...new Set(problems)]);
    } catch (e) {
      effectProblems.set(file, [(e as Error).message]);
    }
  });
  log(`${manifest.effects.length} of ${effectFiles.size} effects`);
  await convertModels('effect');
  for (const levels of data.lit) {
    for (const lit of levels) {
      const use = await textures.request('lit', lit.file, true);
      const fallback = use.file ? use : await textures.request('item', lit.file, true);
      if (fallback.problem) log(`glow ${fallback.problem}`);
      lit.file = fallback.file;
    }
  }

  // --- Icons --------------------------------------------------------------------------------
  const icons = new FileIndex(join(CLIENT, 'texture/icon'));
  const names = new Set([...data.items, ...data.skills, ...data.states, ...data.monsters].map((x) => x.icon).filter(Boolean));
  await mkdir(join(OUT, 'icon'), { recursive: true });
  for (const name of names) {
    const path = icons.find(`${name}.png`);
    if (!path) continue;
    await cp(path, join(OUT, 'icon', `${name}.png`));
    manifest.icons.push(name);
  }
  log(`${manifest.icons.length} of ${names.size} icons`);

  // --- Scripts: copied byte for byte, the page runs them as they are ------------------------
  const scripts: Record<string, string> = {};
  const calculate = new FileIndex(join(SERVER, 'script/calculate'));
  for (const name of calculate.names()) {
    const path = calculate.find(name)!;
    if (name.endsWith('.lua')) scripts[basename(path, '.lua')] = readFileSync(path, 'latin1');
  }
  for (const name of ['initial', 'hook', 'datafile', 'serialize', 'MisSdk/SystemSDK']) {
    scripts[basename(name)] = readFileSync(join(SERVER, `script/${name}.lua`), 'latin1');
  }
  scripts['client-hints'] = readFileSync(new FileIndex(join(CLIENT, 'scripts/lua/table')).find('scripts.lua')!, 'latin1');
  await save('scripts.json', JSON.stringify(scripts));

  // --- Coverage -----------------------------------------------------------------------------
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const results = itemRows.map((row): ItemResult => {
    const id = int(row[0]);
    const kind = classifyItem(row);
    const item = byId.get(id);
    const base = { id, name: row[1], kind, type: data.itemTypes[int(row[10])] ?? '', icon: manifest.icons.includes(row[2].toLowerCase()) };
    if (!item) return { ...base, status: 'left out', notes: [kind === 'other' ? 'not equipment, not a gem' : `${kind}: outside the first version`] };
    if (kind === 'gem') return { ...base, status: 'converted', notes: [] };
    const notes: string[] = [];
    let good = 0;
    let models = 0;
    const folder = folderOf(item) as 'character' | 'item';
    const HERO = ['Lance', 'Carsise', 'Phyllis', 'Ami'];
    item.models.forEach((m, i) => {
      if (!m || (item.bodies.length && !item.bodies.includes(i + 1))) return;
      models++;
      const why = failures[folder].get(m) ?? manifest.untextured[folder][m];
      if (why) notes.push(`${HERO[i]}: ${why}`);
      if (!failures[folder].has(m)) good++;
    });
    if (item.effect) {
      const files = new Set(data.effects.filter((e) => e.id === item.effect![0]).map((e) => e.file));
      models++;
      if (!files.size) notes.push(`effect ${item.effect[0]} is not in the effect table`);
      else {
        const bad = [...files].filter((f) => !manifest.effects.includes(f));
        if (bad.length) notes.push(`effect ${bad[0]} ${effectProblems.get(bad[0])?.[0] ?? 'is missing'}`);
        else good++;
        for (const f of files) if (!bad.includes(f)) for (const p of effectProblems.get(f) ?? []) notes.push(p);
      }
    }
    const visible = item.slots.some((s) => [0, 1, 2, 3, 4, 6, 9, 14, 15, 17].includes(s) || s >= 19) || kind === 'hair' || item.type === 20;
    if (!visible || !models) return { ...base, status: visible ? 'no preview' : 'converted', notes: visible ? ['the table names no model'] : ['not visible on the character in the game'] };
    return { ...base, status: good === 0 ? 'no preview' : notes.length ? 'partly' : 'converted', notes: [...new Set(notes)] };
  });
  // Kept in the repository, so it is only written on request: a changed game table must not get in the way of an update.
  if (process.argv.includes('--coverage')) await writeCoverage(results, { manifest, failures, effectProblems, data: data as GameData, monsterParts });
  log(totals(results));

  for (const list of [manifest.icons, manifest.effects, manifest.skeletons, ...Object.values(manifest.models)]) list.sort();
  await save('data.json', JSON.stringify(data satisfies GameData));
  await save('manifest.json', JSON.stringify(manifest));
  await writeFile(stampFile, VERSION);

  // Drop converted textures that nothing refers to any more.
  for (const folder of readdirSync(join(OUT, 'tex'))) {
    for (const f of readdirSync(join(OUT, 'tex', folder))) if (!textures.written.has(`${folder}/${f}`)) await rm(join(OUT, 'tex', folder, f));
  }
  log('done');
}

await main();
