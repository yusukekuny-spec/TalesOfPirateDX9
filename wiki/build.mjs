// Builds the wiki into `site/`:  node build.mjs [data|models|page]   (everything without a choice)
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
/** start.sh compares these files with the sources to see what is out of date. */
const stamp = (name, done) => (done ? writeFileSync(join(here, `site/.${name}`), new Date().toISOString()) : rmSync(join(here, `site/.${name}`), { force: true }));
if (only && !['data', 'models', 'page'].includes(only)) {
  console.error('Usage: node build.mjs [data|models|page]');
  process.exit(1);
}
const modules = [join(here, 'node_modules')];
const start = Date.now();
const log = (text) => console.log(`${String(((Date.now() - start) / 1000).toFixed(0)).padStart(4)} s  ${text}`);

/** The simulator's viewer takes its models from scripts here instead of a server, and everybody uses the same copy of three. */
const shared = {
  name: 'shared',
  setup(b) {
    b.onLoad({ filter: /simulator[\\/]src[\\/]viewer[\\/]assets\.ts$/ }, ({ path }) => ({
      contents: `import { fetchGame as fetch } from ${JSON.stringify(join(here, 'app/viewer/files.ts'))};\n${readFileSync(path, 'utf8')}`, loader: 'ts',
    }));
    b.onResolve({ filter: /^three$/ }, () => ({ path: join(here, 'node_modules/three/build/three.module.js') }));
  },
};

if (!only || only === 'page') {
  log('Building the page');
  stamp('page', false);
  mkdirSync(join(here, 'site'), { recursive: true });
  await build({
    absWorkingDir: here, entryPoints: ['app/main.tsx'], outfile: 'site/page.js', bundle: true, minify: true, format: 'iife', target: 'es2022', jsx: 'automatic', jsxImportSource: 'preact', nodePaths: modules, logLevel: 'warning',
  });
  await build({
    absWorkingDir: here, entryPoints: ['app/viewer/main.ts'], outfile: 'site/viewer.js', bundle: true, minify: true, format: 'iife', target: 'es2022', nodePaths: modules, logLevel: 'warning', plugins: [shared], define: { 'import.meta.env.BASE_URL': '""' },
  });
  await build({ absWorkingDir: here, entryPoints: ['app/page.css'], outfile: 'site/page.css', minify: true, logLevel: 'warning' });
  copyFileSync(join(here, 'app/index.html'), join(here, 'site/index.html'));
  stamp('page', true);
}
if (only !== 'page') {
  stamp('data', false);
  await build({
    absWorkingDir: here, entryPoints: ['build/main.ts'], outfile: '.build/main.mjs', bundle: true, platform: 'node', format: 'esm', external: ['sharp', 'wasmoon'], loader: { '.lua': 'text' }, nodePaths: modules, logLevel: 'warning',
  });
  const { buildAll, buildOnlyModels } = await import(pathToFileURL(join(here, '.build/main.mjs')).href);
  await (only === 'models' ? buildOnlyModels : buildAll)(log, !only);
  if (!only) stamp('data', true);
}
log('Done');
