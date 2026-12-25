import type { GameData, RefineEffect } from '../data.ts';

/** What the client shows on a forged item. */
export interface Glow {
  effect: RefineEffect;
  /** 0-3; picks the variant of light and effect. */
  tier: number;
  opacity: number;
  /** Effect size per character. */
  scale: number[];
}

const ALPHA = [80, 140, 200, 255];

/** `SItemForge::GetAlpha` (UIItemCommand.cpp). */
export function glowOpacity(totalLevel: number): number {
  if (totalLevel <= 1) return ALPHA[0] / 255;
  if (totalLevel >= 13) return 1;
  const n = totalLevel - 1;
  const step = Math.trunc(n / 4);
  return (ALPHA[step] + ((n % 4) / 4) * (ALPHA[step + 1] - ALPHA[step])) / 255;
}

/** `SItemForge::Refresh`: `kind` is the answer of the client script `Item_Stoneeffect`. */
export function glowOf(data: GameData, itemId: number, kind: number, totalLevel: number): Glow | null {
  const refine = data.refine[itemId];
  if (kind < 1 || kind > 14 || !refine || totalLevel < 1) return null;
  const effect = data.refineEffects[refine.values[kind - 1]];
  if (!effect) return null;
  return { effect, tier: Math.min(3, Math.trunc((totalLevel - 1) / 4)), opacity: glowOpacity(totalLevel), scale: refine.scale };
}
