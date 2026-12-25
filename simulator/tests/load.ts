import { existsSync, readFileSync } from 'node:fs';
import type { GameData, Manifest } from '../src/data.ts';
import { Engine } from '../src/engine/engine.ts';
import { type LuaRun, startLua } from '../src/engine/lua.ts';

const dir = new URL('../public/game/', import.meta.url);

export function readGame<T>(name: string): T {
  const file = new URL(name, dir);
  if (!existsSync(file)) throw new Error('Convert the assets first: npm run convert');
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

export const gameData = () => readGame<GameData>('data.json');
export const gameManifest = () => readGame<Manifest>('manifest.json');

/** The engine as the page starts it. `wrap` can look at every call into Lua. */
export async function loadEngine(wrap: (run: LuaRun) => LuaRun = (r) => r): Promise<Engine> {
  return new Engine(gameData(), wrap(await startLua(readGame('scripts.json'))));
}
