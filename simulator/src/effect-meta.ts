import type { Eff, Par } from './formats/effect.ts';

/** One particle file with every `.eff` that it uses; textures are paths below `tex/`. */
export interface EffectBundle {
  par: Par | null;
  effs: Record<string, Eff>;
}
