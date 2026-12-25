import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bareTexture, type Eff, parseEff, parsePar } from '../src/formats/effect.ts';
import type { EffectBundle } from '../src/effect-meta.ts';
import { CLIENT, FileIndex } from './paths.ts';
import type { TextureStore } from './textures.ts';

const effects = new FileIndex(join(CLIENT, 'effect'), true);
const BUILT_IN = new Set(['', '0', 'rect', 'rectz', 'rectplane', 'triangle', 'triangleplane', 'cone', 'cylinder']);

/** `.eff` files that several particle files share are parsed once. */
const parsed = new Map<string, Promise<Eff | string>>();

export const effectExists = (file: string) => effects.find(file) !== undefined;

export async function convertEffect(
  file: string,
  textures: TextureStore,
  models: Set<string>,
): Promise<{ bundle: EffectBundle; problems: string[] }> {
  const problems: string[] = [];
  const texture = async (name: string) => {
    const bare = bareTexture(name);
    if (!bare || bare === '0') return '';
    const use = await textures.request('effect', `${bare}.tga`, true);
    if (use.problem) problems.push(use.problem);
    return use.file;
  };
  const model = (name: string) => {
    const lower = name.toLowerCase();
    if (!BUILT_IN.has(lower) && !lower.endsWith('.eff')) models.add(lower.replace(/\.lgo$/, ''));
    return lower.replace(/\.lgo$/, '');
  };

  const loadEff = async (name: string): Promise<Eff | string> => {
    const path = effects.find(name);
    if (!path) return `effect ${name} is not in the client`;
    let eff: Eff;
    try {
      eff = parseEff(readFileSync(path));
    } catch (e) {
      return `effect ${name} cannot be read (${(e as Error).message})`;
    }
    for (const part of eff.parts) {
      part.texture = await texture(part.texture);
      part.frameTextures = await Promise.all(part.frameTextures.map(texture));
      part.model = model(part.model);
    }
    return eff;
  };

  const bundle: EffectBundle = { par: null, effs: {} };
  const addEff = async (name: string) => {
    const key = name.toLowerCase();
    if (bundle.effs[key]) return;
    let job = parsed.get(key);
    if (!job) parsed.set(key, (job = loadEff(key)));
    const eff = await job;
    if (typeof eff === 'string') problems.push(eff);
    else {
      bundle.effs[key] = eff;
      for (const part of eff.parts) model(part.model);
    }
  };

  if (file.endsWith('.eff')) {
    await addEff(file);
    return { bundle, problems };
  }
  const path = effects.find(file);
  if (!path) throw new Error('is not in the client');
  const par = parsePar(readFileSync(path));
  for (const system of par.systems) {
    system.texture = await texture(system.texture);
    if (system.model.toLowerCase().endsWith('.eff')) await addEff(system.model);
    system.model = model(system.model);
  }
  for (const strip of par.strips) strip.texture = await texture(strip.texture);
  bundle.par = par;
  return { bundle, problems };
}
