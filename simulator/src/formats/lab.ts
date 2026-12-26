import { Reader } from './reader.ts';

/** Parser for `.lab` skeleton + animation files (`lwAnimDataBone::Load` in lwExpObj.cpp). */

export interface Lab {
  version: number;
  frames: number;
  bones: { name: string; id: number; parent: number }[];
  /** Inverse bind matrix per bone, D3D row-vector layout. */
  invBind: Float32Array[];
  dummies: { id: number; parentBone: number; matrix: Float32Array }[];
  /** Local rotation per bone and frame as x,y,z,w (row-vector convention). */
  rotation: Float32Array[];
  /** Local translation: `frames` entries, or a single one when the bone never moves. */
  position: Float32Array[];
  /**
   * Bones that are stretched, slanted or mirrored in some frame, which a rotation cannot tell: the
   * three rows of their matrix per frame. Null for all others.
   */
  shape: (Float32Array | null)[];
}

const NO_PARENT = 0xffffffff;

export function parseLab(bytes: Uint8Array): Lab {
  const r = new Reader(bytes);
  let version = r.u32();
  if (version === 0) version = r.u32();
  const boneCount = r.u32();
  const frames = r.u32();
  const dummyCount = r.u32();
  const keyType = r.u32();
  if (boneCount > 1024 || dummyCount > 256) throw new Error('implausible skeleton header');
  const bones: Lab['bones'] = [];
  for (let i = 0; i < boneCount; i++) bones.push({ name: r.str(64), id: r.u32(), parent: r.i32() });
  const invBind = bones.map(() => r.f32s(16));
  const dummies: Lab['dummies'] = [];
  for (let i = 0; i < dummyCount; i++) dummies.push({ id: r.u32(), parentBone: r.u32(), matrix: r.f32s(16) });
  const rotation: Float32Array[] = [];
  const position: Float32Array[] = [];
  const shape: Lab['shape'] = [];
  for (let b = 0; b < boneCount; b++) {
    const root = bones[b].parent >>> 0 === NO_PARENT;
    if (keyType === 3) {
      position.push(r.f32s(3 * (version >= 0x1003 || root ? frames : 1)));
      rotation.push(r.f32s(4 * frames));
      shape.push(null);
    } else if (keyType === 1 || keyType === 2) {
      const cols = keyType === 1 ? 3 : 4;
      const pos = new Float32Array(frames * 3);
      const rot = new Float32Array(frames * 4);
      const rows = new Float32Array(frames * 9);
      for (let f = 0; f < frames; f++) {
        const m = r.f32s(4 * cols);
        pos.set([m[3 * cols], m[3 * cols + 1], m[3 * cols + 2]], f * 3);
        rot.set(quatFromRows(m, cols), f * 4);
        for (let k = 0; k < 3; k++) rows.set(m.subarray(k * cols, k * cols + 3), f * 9 + k * 3);
      }
      position.push(pos);
      rotation.push(rot);
      shape.push(onlyTurns(rows) ? null : rows);
    } else throw new Error(`unknown key type ${keyType}`);
  }
  return { version, frames, bones, invBind, dummies, rotation, position, shape };
}

/** True when all matrices are rotations: rows of length one at right angles, not mirrored. */
function onlyTurns(rows: Float32Array): boolean {
  for (let i = 0; i < rows.length; i += 9) {
    const [a, b, c, d, e, f, g, h, k] = rows.subarray(i, i + 9);
    const off = [a * a + b * b + c * c - 1, d * d + e * e + f * f - 1, g * g + h * h + k * k - 1, a * d + b * e + c * f, a * g + b * h + c * k, d * g + e * h + f * k];
    if (off.some((v) => !(Math.abs(v) < 2e-3))) return false;
    if (a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g) < 0) return false;
  }
  return true;
}

/** Quaternion of a row-vector rotation matrix, which is the transpose of the column-vector one. */
function quatFromRows(m: Float32Array, c: number): [number, number, number, number] {
  const m00 = m[0], m01 = m[1], m02 = m[2];
  const m10 = m[c], m11 = m[c + 1], m12 = m[c + 2];
  const m20 = m[2 * c], m21 = m[2 * c + 1], m22 = m[2 * c + 2];
  const t = m00 + m11 + m22;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(m12 - m21) / s, (m20 - m02) / s, (m01 - m10) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [s / 4, (m01 + m10) / s, (m20 + m02) / s, (m12 - m21) / s];
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m20 - m02) / s];
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m20 + m02) / s, (m12 + m21) / s, s / 4, (m01 - m10) / s];
}
