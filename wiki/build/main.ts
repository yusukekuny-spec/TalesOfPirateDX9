/** Builds the wiki in steps: `data` (tables, scripts, icons), `maps`, `music`, `page`. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Game } from '../app/types.ts';
import { buildGame } from './data.ts';
import { buildModels } from './models.ts';
import { copyIcons, copyMusic, tileMap, worldMap } from './pictures.ts';

/** This file runs bundled from `wiki/.build`. */
export const WIKI = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(WIKI, 'site');

export async function buildAll(log: (s: string) => void, models = true) {
  mkdirSync(join(SITE, 'data'), { recursive: true });
  const { game } = await buildGame(log);
  log('Copying the icons');
  copyIcons(game, SITE);
  copyMusic(game, SITE);
  log('Cutting the maps');
  await worldMap(SITE);
  for (const m of game.maps) await tileMap(m, SITE);
  writeData(game);
  if (models) await buildModels(game, SITE, log);
}
/** The 3D files alone, from the data that is there. */
export async function buildOnlyModels(log: (s: string) => void) {
  const text = readFileSync(join(SITE, 'data/game.js'), 'utf8');
  await buildModels(JSON.parse(JSON.parse(text.slice(text.indexOf('=') + 1, -1))), SITE, log);
}
function writeData(game: Game) {
  // The page reads it as text and parses it, which is much faster than running it as a program.
  writeFileSync(join(SITE, 'data/game.js'), `window.GAME_DATA=${JSON.stringify(JSON.stringify(game)).replace(/\u2028|\u2029/g, ' ')};`);
}
