// Builds the wiki into `site/`:  node build.mjs [data|page]   (both without a choice)
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
if (only && !['data', 'page'].includes(only)) {
  console.error('Usage: node build.mjs [data|page]');
  process.exit(1);
}
const modules = [join(here, 'node_modules')];
const start = Date.now();
const log = (text) => console.log(`${String(((Date.now() - start) / 1000).toFixed(0)).padStart(4)} s  ${text}`);

if (only !== 'data') {
  log('Building the page');
  mkdirSync(join(here, 'site'), { recursive: true });
  await build({
    absWorkingDir: here, entryPoints: ['app/main.tsx'], outfile: 'site/page.js', bundle: true, minify: true, format: 'iife', target: 'es2022', jsx: 'automatic', jsxImportSource: 'preact', nodePaths: modules, logLevel: 'warning',
  });
  await build({ absWorkingDir: here, entryPoints: ['app/page.css'], outfile: 'site/page.css', minify: true, logLevel: 'warning' });
  copyFileSync(join(here, 'app/index.html'), join(here, 'site/index.html'));
}
if (only !== 'page') {
  await build({
    absWorkingDir: here, entryPoints: ['build/main.ts'], outfile: '.build/main.mjs', bundle: true, platform: 'node', format: 'esm', external: ['sharp', 'wasmoon'], loader: { '.lua': 'text' }, nodePaths: modules, logLevel: 'warning',
  });
  const { buildAll } = await import(pathToFileURL(join(here, '.build/main.mjs')).href);
  await buildAll(log);
}
writeFileSync(join(here, 'site/.built'), new Date().toISOString());
log('Done');
