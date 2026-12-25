import { render } from 'preact';
import wasm from 'wasmoon/dist/glue.wasm?url';
import type { GameData, Manifest } from './data.ts';
import { Engine } from './engine/engine.ts';
import { startLua } from './engine/lua.ts';
import { App } from './ui/app.tsx';
import { setIcons } from './ui/common.tsx';
import { Store } from './ui/store.ts';
import './ui/styles.css';
import { loadJson } from './viewer/assets.ts';

const root = document.getElementById('app')!;

async function start() {
  const [data, manifest, scripts] = await Promise.all([
    loadJson<GameData>('data.json'), loadJson<Manifest>('manifest.json'), loadJson<Record<string, string>>('scripts.json'),
  ]);
  setIcons(manifest.icons);
  const store = new Store(new Engine(data, await startLua(scripts, wasm)));
  await store.open();
  root.textContent = '';
  render(<App store={store} manifest={manifest} />, root);
  if (import.meta.env.DEV) Object.assign(window, { store });
}

start().catch((e: unknown) => {
  console.error(e);
  root.innerHTML = '<p class="loading">The simulator could not start. Were the game files converted? Run <code>./start.sh</code> in the simulator folder.</p>';
});
