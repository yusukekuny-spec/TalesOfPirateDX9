import * as THREE from 'three';
import type { ModelMaterial } from '../model-meta.ts';
import { loadTexture } from './assets.ts';

/** D3DBLEND values as they stand in the game files. */
const D3D_BLEND: Record<number, THREE.BlendingDstFactor> = {
  1: THREE.ZeroFactor,
  2: THREE.OneFactor,
  3: THREE.SrcColorFactor,
  4: THREE.OneMinusSrcColorFactor,
  5: THREE.SrcAlphaFactor,
  6: THREE.OneMinusSrcAlphaFactor,
  7: THREE.DstAlphaFactor,
  8: THREE.OneMinusDstAlphaFactor,
  9: THREE.DstColorFactor,
  10: THREE.OneMinusDstColorFactor,
};

export function setBlend(m: THREE.Material, src: number, dest: number) {
  m.transparent = true;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = (D3D_BLEND[src] ?? THREE.OneFactor) as THREE.BlendingSrcFactor;
  m.blendDst = D3D_BLEND[dest] ?? THREE.ZeroFactor;
  // The page behind the canvas must not shine through: keep the frame opaque.
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
}

/** Blend factors of the client's transparency presets (`lwMtlTexAgent::SetTransparency...`). */
const PRESET: Record<number, [number, number]> = { 1: [2, 2], 2: [3, 2], 3: [3, 4], 4: [5, 7], 5: [1, 4] };

export function applyTransparency(m: THREE.Material, preset: number, opacity: number) {
  const pair = PRESET[preset];
  if (pair) setBlend(m, opacity < 1 && preset === 1 ? 5 : pair[0], pair[1]);
  else if (opacity < 1) setBlend(m, 5, 6);
  if (pair || opacity < 1) m.depthWrite = false;
  m.opacity = opacity;
}

export type GameMaterial = THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;

/** Grey used where the picture is missing or scrambled. */
const NEUTRAL = 0x9a948a;

export async function makeMaterial(src: ModelMaterial, vertexColors = false): Promise<GameMaterial> {
  const map = src.texture ? await loadTexture(src.texture).catch(() => null) : null;
  const m: GameMaterial = src.unlit
    ? new THREE.MeshBasicMaterial({ map, vertexColors })
    : new THREE.MeshLambertMaterial({ map, vertexColors });
  if (!map) m.color.setHex(NEUTRAL);
  m.side = src.cull === 1 ? THREE.DoubleSide : src.cull === 2 ? THREE.BackSide : THREE.FrontSide;
  if (src.alphaTest) m.alphaTest = 129 / 255;
  applyTransparency(m, src.transp, src.opacity);
  if (src.alphaBlend && !src.transp) setBlend(m, src.srcBlend || 5, src.destBlend || 6);
  return m;
}
