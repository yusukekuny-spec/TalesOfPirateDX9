/** Stands in for the simulator's file of this name: same functions, but the files come out of scripts. */
import * as THREE from 'three';
import type { EffectBundle } from '../../../simulator/src/effect-meta.ts';
import type { ModelMeta, SkeletonMeta } from '../../../simulator/src/model-meta.ts';
import { unpack } from '../../../simulator/src/pack.ts';
import { take } from './files.ts';

/** Remembers promises, and forgets them when they fail so that a later try can succeed. */
function memo<T>(load: (key: string) => Promise<T>) {
  const cache = new Map<string, Promise<T>>();
  return (key: string): Promise<T> => {
    let p = cache.get(key);
    if (!p) {
      p = load(key);
      cache.set(key, p);
      p.catch(() => cache.delete(key));
    }
    return p;
  };
}

export interface ModelAsset {
  name: string;
  meta: ModelMeta;
  geometry: THREE.BufferGeometry;
  matrixAnim: Float32Array | null;
  uvAnims: Float32Array[];
}

export const loadModel = memo(async (path: string): Promise<ModelAsset> => {
  const file = unpack<ModelMeta>((await take(`mdl/${path}`)).buffer);
  const { meta } = file;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(file.get('position'), 3));
  if (file.has('normal')) {
    const packed = new THREE.InterleavedBuffer(file.get<Int8Array>('normal'), 4);
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(packed, 3, 0, true));
  }
  if (file.has('uv')) g.setAttribute('uv', new THREE.BufferAttribute(file.get('uv'), 2));
  if (file.has('color')) g.setAttribute('color', new THREE.BufferAttribute(file.get('color'), 4, true));
  if (meta.skinned) {
    g.setAttribute('skinIndex', new THREE.BufferAttribute(file.get('skinIndex'), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(file.get('skinWeight'), 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(file.get<Uint16Array>('index'), 1));
  if (!g.hasAttribute('normal')) g.computeVertexNormals();
  meta.subsets.forEach((s, i) => g.addGroup(s.start, s.count, i));
  return {
    name: path,
    meta,
    geometry: g,
    matrixAnim: file.has('matrixAnim') ? file.get('matrixAnim') : null,
    uvAnims: meta.uvAnims.map((_, i) => file.get<Float32Array>(`uvAnim${i}`)),
  };
});

export interface SkeletonAsset {
  meta: SkeletonMeta;
  rotation: Int16Array;
  position: Int16Array;
  /** Where each bone's positions start in `position`. */
  positionAt: number[];
  invBind: THREE.Matrix4[];
  dummies: Map<number, { bone: number; matrix: THREE.Matrix4 }>;
}

export const loadSkeleton = memo(async (name: string): Promise<SkeletonAsset> => {
  const file = unpack<SkeletonMeta>((await take(`anim/${name}`)).buffer);
  const { meta } = file;
  const inv = file.get<Float32Array>('invBind');
  const positionAt: number[] = [];
  let at = 0;
  for (const moves of meta.moving) {
    positionAt.push(at);
    at += 3 * (moves ? meta.frames : 1);
  }
  return {
    meta,
    rotation: file.get('rotation'),
    position: file.get('position'),
    positionAt,
    // The game keeps row-vector matrices; the same sixteen numbers read as columns are ours.
    invBind: meta.bones.map((_, i) => new THREE.Matrix4().fromArray(inv, i * 16)),
    dummies: new Map(meta.dummies.map((d) => [d.id, { bone: d.bone, matrix: new THREE.Matrix4().fromArray(d.matrix) }])),
  };
});

const bitmaps = memo(async (file: string) => {
  const blob = new Blob([await take(`tex/${file}`)], { type: 'image/webp' });
  return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
});

/** Highest anisotropy that the graphics card offers; set by the viewer. */
export const textureQuality = { anisotropy: 1 };

function makeTexture(image: ImageBitmap): THREE.Texture {
  const t = new THREE.Texture(image);
  t.flipY = false;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = textureQuality.anisotropy;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Shared texture; do not change its offset or matrix, take `ownTexture` for that. */
export const loadTexture = memo(async (file: string) => makeTexture(await bitmaps(file)));

export const ownTexture = async (file: string) => makeTexture(await bitmaps(file));

export const loadEffect = memo(async (file: string) => JSON.parse(new TextDecoder().decode(await take(`fx/${file}`))) as EffectBundle);
