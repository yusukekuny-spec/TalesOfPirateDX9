import * as THREE from 'three';
import type { EffCylinder } from '../formats/effect.ts';
import { loadModel } from './assets.ts';
import { FPS } from './figure.ts';

/** Raw geometry that effects copy into their batches, in the game's own axes. */
export interface Shape {
  positions: Float32Array;
  uvs: Float32Array;
  indices: ArrayLike<number>;
  /** Picture that belongs to a model file; used when the effect names none. */
  texture?: string;
  /** Faces to draw when the effect is blended; both when left out. */
  side?: THREE.Side;
  matrixAt?: (time: number) => THREE.Matrix4;
}

const QUAD = [0, 1, 2, 0, 2, 3];
const quad = (positions: number[]): Shape => ({
  positions: Float32Array.from(positions),
  uvs: Float32Array.from([0, 1, 0, 0, 1, 0, 1, 1]),
  indices: QUAD,
});
const triangle = (positions: number[]): Shape => ({
  positions: Float32Array.from(positions),
  uvs: Float32Array.from([0, 1, 0.5, 0, 1, 1]),
  indices: [0, 1, 2],
});

/** The engine's built-in meshes (`CEffectModel::Create...` in I_Effect.cpp). */
const BUILT_IN: Record<string, Shape> = {
  rect: quad([-0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 1, 0.5, 0, 0]),
  rectz: quad([0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0]),
  rectplane: quad([-0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0]),
  triangle: triangle([-0.5, 0, 0, 0, 0, 0.5, 0.5, 0, 0]),
  triangleplane: triangle([-0.5, 0.5, 0, 0, -0.5, 0, 0.5, 0.5, 0]),
};

export const isTube = (name: string) => name === 'cylinder' || name === 'cone';

/** Ring of top and bottom points, drawn as one strip; a cone is a tube with a closed top. */
export function tube(c: EffCylinder, cone = false): Shape {
  const n = Math.max(3, Math.min(c.segments, 256));
  const positions = new Float32Array((n + 1) * 6);
  const uvs = new Float32Array((n + 1) * 4);
  const indices: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i * 2 * Math.PI) / n;
    const top = cone ? 0 : c.top;
    positions.set([top * Math.sin(a), top * Math.cos(a), c.height, c.bottom * Math.sin(a), c.bottom * Math.cos(a), 0], i * 6);
    const u = 1 - i / n;
    uvs.set([u, 0, u, cone ? 1.5 : 1], i * 4);
    if (i < n) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  return { positions, uvs, indices };
}

export async function loadShape(name: string): Promise<Shape | null> {
  const known = BUILT_IN[name];
  if (known) return known;
  if (!name || name === '0' || isTube(name)) return null;
  const asset = await loadModel(`effect/${name}`).catch(() => null);
  if (!asset) return null;
  const g = asset.geometry;
  const uv = g.getAttribute('uv');
  const rest = asset.meta.matrix ? new THREE.Matrix4().fromArray(asset.meta.matrix) : null;
  const shape: Shape = {
    positions: g.getAttribute('position').array as Float32Array,
    uvs: uv ? (uv.array as Float32Array) : new Float32Array(g.getAttribute('position').count * 2),
    indices: g.index!.array,
    texture: asset.meta.materials[0]?.texture ?? '',
    side: asset.meta.materials[0]?.cull === 1 ? THREE.DoubleSide : THREE.FrontSide,
  };
  const frames = asset.meta.matrixFrames;
  if (asset.matrixAnim && frames) {
    const v = asset.matrixAnim;
    const m = new THREE.Matrix4();
    shape.matrixAt = (time) => {
      const i = (Math.floor(time * FPS) % frames) * 12;
      return m.set(v[i], v[i + 3], v[i + 6], v[i + 9], v[i + 1], v[i + 4], v[i + 7], v[i + 10], v[i + 2], v[i + 5], v[i + 8], v[i + 11], 0, 0, 0, 1);
    };
  } else if (rest) shape.matrixAt = () => rest;
  return shape;
}
