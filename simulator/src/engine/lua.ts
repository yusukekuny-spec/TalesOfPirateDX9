import { LuaFactory } from 'wasmoon';
import host from './host.lua?raw';

/** Runs Lua code and hands back the string that it returns. */
export type LuaRun = (code: string) => string;

/** A JavaScript value as Lua source. */
export function toLua(v: unknown): string {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return `"${v.replace(/[\\"\n\r\0]/g, (c) => `\\${String(c.charCodeAt(0)).padStart(3, '0')}`)}"`;
  if (Array.isArray(v)) return `{${v.map(toLua).join(',')}}`;
  return `{${Object.entries(v)
    .filter(([, x]) => x !== undefined)
    .map(([k, x]) => `[${/^-?\d+$/.test(k) ? k : toLua(k)}]=${toLua(x)}`)
    .join(',')}}`;
}

/** Order in which the game server reads its scripts; `skilleffect` pulls in all the others. */
export const START = `
for _, name in ipairs({ 'SystemSDK', 'initial', 'SkillStateType', 'skilleffect' }) do
  dofile('/' .. name .. '.lua')
end
Init_attr()`;

export { host };

/** Starts Lua in the page. `wasm` is the address of the interpreter file. */
export async function startLua(files: Record<string, string>, wasm?: string): Promise<LuaRun> {
  const lua = await new LuaFactory(wasm).createEngine({ openStandardLibs: true, injectObjects: false });
  const run: LuaRun = (code) => {
    const out: unknown = lua.doStringSync(code);
    return typeof out === 'string' ? out : '';
  };
  run(host);
  for (const [name, text] of Object.entries(files)) {
    lua.global.set('SIM_TEXT', text);
    run(`SIM.files[${toLua(name)}] = SIM_TEXT`);
  }
  run('SIM_TEXT = nil');
  run(START);
  return run;
}
