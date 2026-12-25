/** Runs the server's own scripts and hands back the quests, shops, dialogue and spawns that they set up. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LuaFactory } from 'wasmoon';
import { FileIndex, REPO, SERVER } from '../../simulator/convert/paths.ts';
import host from './world.lua';

// Scripts mix Chinese comments with English text. One byte stays one character on the way through Lua.
const ORDER = [
  'initial', 'MisSdk/NpcSdk', 'MisSdk/MissionSdk', 'MisSdk/ScriptSdk', 'MisScript/ScriptDefine', 'MisScript/NpcDefine',
  'MisScript/TemplateSDK', 'birth/birth_conf', 'ai/ai', 'calculate/skilleffect',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `MisScript/MissionScript0${n}`),
  'MisScript/SendMission', 'MisScript/EudemonScript', 'MisScript/CharBornScript',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `MisScript/NpcScript0${n}`),
];

/** Names of the functions that the C++ server offers to its scripts. */
function serverApi(): string[] {
  const dir = join(REPO, 'sources/Server/GameServer/src');
  const names = new Set<string>();
  for (const f of readdirSync(dir)) {
    if (!/\.(cpp|h)$/.test(f)) continue;
    for (const [, name] of readFileSync(join(dir, f), 'latin1').matchAll(/\bREGFN\(\s*(\w+)/g)) names.add(name);
  }
  return [...names];
}

export type World = { get: <T>(expression: string) => T; read: (path: string) => string; call: (code: string) => void; errors: () => string[] };

export async function loadWorld(maps: string[], npcScripts: string[]): Promise<World> {
  const files = new FileIndex(SERVER, true);
  const lua = await new LuaFactory().createEngine({ openStandardLibs: true, injectObjects: false });
  const run = (code: string) => lua.doStringSync(code);
  lua.global.set('WIKI_API', serverApi().join(' '));
  const read = (path: string) => {
    const file = files.find(path) ?? (path.startsWith('../addons/') ? new FileIndex(join(SERVER, '../Addons')).find(path.slice(10)) : undefined);
    return file && existsSync(file) ? readFileSync(file, 'latin1') : '';
  };
  lua.global.set('WIKI_READ', read);
  run(host);
  for (const name of ORDER) run(`dofile('script/${name}.lua')`);
  run(`WIKI.world('${maps.join(' ')}')`);
  for (const s of npcScripts) run(`WIKI.npc('${s}')`);
  const get = <T>(expression: string) => JSON.parse(run(`return WIKI.json(${expression})`) as string) as T;
  return { get, read, call: run, errors: () => get<string[]>('WIKI.errors') };
}
