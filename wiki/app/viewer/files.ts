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
/** Stands in for `fetch` in the simulator's viewer, whose files are named game/<folder>/<name>.bin or .json. */
export const fetchGame = async (url: string) => new Response(await take(url.replace(/^game\//, '').replace(/\.(bin|json)$/, '')));
