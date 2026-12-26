import { readFileSync } from 'node:fs';
import { type Lab, parseLab } from '../src/formats/lab.ts';
import { type Lgo, parseLgo } from '../src/formats/lgo.ts';
import type { ModelMaterial, ModelMeta, SkeletonMeta } from '../src/model-meta.ts';
import { pack, type PackArray } from '../src/pack.ts';
import type { TextureFolder, TextureStore } from './textures.ts';

export interface ConvertedModel {
  bytes: Uint8Array;
  problems: string[];
  /** True when the main surface has its picture. */
  textured: boolean;
}

const isIdentity = (m: Float32Array) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-5);
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * Bone weights as the client's vertex shaders use them: the weight of the last influence is not
 * read from the file but is whatever is missing to one.
 */
function packWeights(lgo: Lgo): { index: Uint8Array; weight: Uint8Array } {
  const count = lgo.positions.length / 3;
  const index = new Uint8Array(count * 4);
  const weight = new Uint8Array(count * 4);
  const n = Math.min(4, Math.max(1, lgo.influences));
  for (let v = 0; v < count; v++) {
    let used = 0;
    const w = [0, 0, 0, 0];
    for (let k = 0; k < n; k++) {
      w[k] = k === n - 1 ? Math.max(0, 1 - used) : lgo.skinWeight![v * 4 + k];
      used += w[k];
    }
    let rest = 255;
    let largest = 0;
    for (let k = 0; k < n; k++) {
      const q = Math.round((w[k] / used) * 255);
      weight[v * 4 + k] = q;
      rest -= q;
      if (w[k] > w[largest]) largest = k;
      index[v * 4 + k] = weight[v * 4 + k] ? (lgo.bones[lgo.skinIndex![v * 4 + k]] ?? 0) : 0;
    }
    weight[v * 4 + largest] += rest;
  }
  return { index, weight };
}

function packNormals(n: Float32Array): Int8Array {
  const out = new Int8Array((n.length / 3) * 4);
  for (let i = 0, o = 0; i < n.length; i += 3, o += 4) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round((n[i + k] / l) * 127);
  }
  return out;
}

export async function convertModel(path: string, folder: TextureFolder, textures: TextureStore): Promise<ConvertedModel> {
  const raw = readFileSync(path);
  if (!raw.length) throw new Error('the file is empty');
  const lgo = parseLgo(raw);
  if (!lgo.indices.length) throw new Error('the model has no surfaces');
  const problems: string[] = [];
  let textured = true;

  const materials = await Promise.all(
    lgo.materials.map(async (m, i): Promise<ModelMaterial> => {
      const needsAlpha = m.alphaTest || m.alphaBlend || m.transp !== 0;
      const use = await textures.request(folder, m.texture, needsAlpha, m.colorKey);
      if (use.problem) {
        problems.push(use.problem);
        if (i === 0) textured = false;
      }
      return {
        texture: use.file,
        opacity: round(m.opacity),
        transp: m.transp,
        alphaTest: m.alphaTest,
        alphaBlend: m.alphaBlend,
        srcBlend: m.srcBlend,
        destBlend: m.destBlend,
        cull: m.cull,
        unlit: m.unlit,
        diffuse: m.diffuse.map(round) as ModelMaterial['diffuse'],
        emissive: m.emissive.map(round) as ModelMaterial['emissive'],
      };
    }),
  );

  const texAnims = await Promise.all(
    lgo.texAnims
      .filter((a) => a.stage === 0)
      .map(async (a) => ({
        subset: a.subset,
        textures: (await Promise.all(a.textures.map((t) => textures.request(folder, t, true)))).map((t) => t.file),
      })),
  );
  const uvAnims = lgo.uvAnims.filter((a) => a.stage === 0);

  const vertices = lgo.positions.length / 3;
  const arrays: Record<string, PackArray> = {
    position: lgo.positions,
    index: vertices > 65535 ? lgo.indices : Uint16Array.from(lgo.indices),
  };
  if (lgo.normals) arrays.normal = packNormals(lgo.normals);
  if (lgo.uvs[0]) arrays.uv = lgo.uvs[0];
  if (lgo.colors) {
    const c = new Uint8Array(vertices * 4);
    lgo.colors.forEach((v, i) => c.set([(v >>> 16) & 255, (v >>> 8) & 255, v & 255, v >>> 24], i * 4));
    if (c.some((v) => v !== 255)) arrays.color = c;
  }
  const skinned = lgo.skinIndex !== null && folder === 'character';
  if (skinned) {
    const { index, weight } = packWeights(lgo);
    arrays.skinIndex = index;
    arrays.skinWeight = weight;
  }
  if (lgo.matrixAnim) arrays.matrixAnim = lgo.matrixAnim.matrices;
  uvAnims.forEach((a, i) => (arrays[`uvAnim${i}`] = a.matrices));

  const meta: ModelMeta = {
    matrix: isIdentity(lgo.matrix) ? null : [...lgo.matrix].map(round),
    subsets: (lgo.subsets.length ? lgo.subsets : [{ start: 0, primitives: lgo.indices.length / 3 }]).map((s) => ({
      start: s.start,
      count: s.primitives * 3,
    })),
    materials,
    dummies: lgo.dummies.map((d) => ({ id: d.id, matrix: [...d.matrix].map(round) })),
    skinned,
    matrixFrames: lgo.matrixAnim?.frames ?? 0,
    uvAnims: uvAnims.map((a) => ({ subset: a.subset, frames: a.frames })),
    texAnims,
    opacityAnims: lgo.opacityAnims.map((a) => ({ subset: a.subset, keys: a.keys.map((k) => [k.key, round(k.value)]) })),
  };
  return { bytes: pack(meta, arrays), problems, textured };
}

/** Pack a skeleton with only the frames that the given actions play. */
export function convertSkeleton(path: string, actions: Record<number, number[]>): Uint8Array {
  const lab: Lab = parseLab(readFileSync(path));
  const kept = new Map<number, number>();
  const table: Record<number, number[]> = {};
  const sorted = Object.entries(actions)
    .map(([id, a]) => ({ id: Number(id), a }))
    .filter(({ a }) => a[0] < lab.frames)
    .sort((x, y) => x.a[0] - y.a[0]);
  for (const { a } of sorted) for (let f = a[0]; f <= Math.min(a[1], lab.frames - 1); f++) if (!kept.has(f)) kept.set(f, kept.size);
  if (!kept.size) kept.set(0, 0);
  // Runs stay in one piece: frames are taken in ascending order and overlapping actions share them.
  const order = [...kept.keys()].sort((x, y) => x - y);
  order.forEach((f, i) => kept.set(f, i));
  for (const { id, a } of sorted) {
    const last = Math.min(a[1], lab.frames - 1);
    table[id] = [kept.get(a[0])!, kept.get(last)!, ...a.slice(2).map((k) => kept.get(Math.min(Math.max(k, a[0]), last))!)];
  }

  const bones = lab.bones.length;
  const frames = order.length;
  const rotation = new Int16Array(frames * bones * 4);
  order.forEach((f, i) => {
    for (let b = 0; b < bones; b++) {
      for (let k = 0; k < 4; k++) rotation[(i * bones + b) * 4 + k] = Math.round(lab.rotation[b][f * 4 + k] * 32767);
    }
  });

  const moving = lab.position.map((p) => {
    if (p.length === 3) return false;
    return order.some((f) => [0, 1, 2].some((k) => Math.abs(p[f * 3 + k] - p[order[0] * 3 + k]) > 1e-6));
  });
  const position: number[] = [];
  lab.position.forEach((p, b) => {
    const at = p.length === 3 ? [0] : moving[b] ? order : [order[0]];
    for (const f of at) for (let k = 0; k < 3; k++) position.push(p[f * 3 + k]);
  });

  const shaped = lab.shape.flatMap((s, b) => (s ? [b] : []));
  const shape = new Float32Array(shaped.length * frames * 9);
  shaped.forEach((b, n) => order.forEach((f, i) => shape.set(lab.shape[b]!.subarray(f * 9, f * 9 + 9), (n * frames + i) * 9)));

  const meta: SkeletonMeta = {
    bones: lab.bones.map((b) => ({ name: b.name, parent: b.parent >= 0 && b.parent < bones ? b.parent : -1 })),
    dummies: lab.dummies.map((d) => ({ id: d.id, bone: d.parentBone < bones ? d.parentBone : -1, matrix: [...d.matrix].map(round) })),
    frames,
    moving,
    shaped,
    actions: table,
  };
  const invBind = new Float32Array(bones * 16);
  lab.invBind.forEach((m, i) => invBind.set(m, i * 16));
  return pack(meta, { rotation, position: Float32Array.from(position), invBind, ...(shaped.length ? { shape } : {}) });
}
