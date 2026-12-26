import type { EffectBundle } from '../../../simulator/src/effect-meta.ts';

/** Takes files out of scripts: the only way for a page that was opened from a file. */
type Taker = { done: (bytes: Uint8Array<ArrayBuffer>) => void; fail: (e: Error) => void };
const waiting = new Map<string, Taker>();

declare global {
  interface Window { wikiFile: (path: string, text: string) => void }
}
function decode(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
window.wikiFile = (path, text) => {
  waiting.get(path)?.done(decode(text));
  waiting.delete(path);
};
export function take(path: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((done, fail) => {
    const script = document.createElement('script');
    waiting.set(path, { done, fail });
    script.src = `3d/${path.split('/').map(encodeURIComponent).join('/')}.js`;
    script.onload = () => {
      script.remove();
      if (waiting.delete(path)) fail(new Error(`${path}: empty`));
    };
    script.onerror = () => {
      script.remove();
      waiting.delete(path);
      fail(new Error(`${path}: not found`));
    };
    document.head.append(script);
  });
}
/** A file that was made smaller. */
export async function takeSmall(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const packed = new Blob([await take(path)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}
/** Effects on maps are turned: `<hundredths>~<file>` is the effect with that angle written into it (`CMPPartSys::setYaw`). */
async function turned(name: string): Promise<string> {
  const [, yaw, file] = name.match(/^fx\/(-?\d+)~(.*)$/)!;
  const bundle = JSON.parse(new TextDecoder().decode(await take(`fx/${file}`))) as EffectBundle;
  for (const s of bundle.par?.systems ?? []) for (const a of s.angles) a[2] = Number(yaw) / 100;
  return JSON.stringify(bundle);
}
/** Stands in for `fetch` in the simulator's viewer, whose files are named game/<folder>/<name>.bin or .json. */
export const fetchGame = async (url: string) => {
  const name = url.replace(/^game\//, '').replace(/\.(bin|json)$/, '');
  return new Response(name.startsWith('mdl/scene/') ? await takeSmall(name) : /^fx\/-?\d+~/.test(name) ? await turned(name) : await take(name));
};
