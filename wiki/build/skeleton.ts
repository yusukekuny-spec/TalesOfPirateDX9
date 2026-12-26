/**
 * Some skeletons of the client keep their movements as matrices, and stretch or shrink their bones with
 * them. The simulator reads turn and place from such a file but no size, which tears those creatures
 * apart. Here such a file is taken apart into turns, places and sizes: the first two go through the
 * simulator's converter, the sizes along with them for `app/viewer/bones.ts`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { convertSkeleton } from '../../simulator/convert/models.ts';
import { OUT } from '../../simulator/convert/paths.ts';
import type { SkeletonMeta } from '../../simulator/src/model-meta.ts';
import { pack, unpack } from '../../simulator/src/pack.ts';

type V = [number, number, number];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: V) => Math.hypot(...a);
const times = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];

/** Quaternion x y z w of three rows at right angles, as the client stores it. */
function turn([a, b, c]: [V, V, V]): number[] {
  const t = a[0] + b[1] + c[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4]; }
  if (a[0] > b[1] && a[0] > c[2]) { const s = Math.sqrt(1 + a[0] - b[1] - c[2]) * 2; return [s / 4, (a[1] + b[0]) / s, (c[0] + a[2]) / s, (b[2] - c[1]) / s]; }
  if (b[1] > c[2]) { const s = Math.sqrt(1 + b[1] - a[0] - c[2]) * 2; return [(a[1] + b[0]) / s, s / 4, (b[2] + c[1]) / s, (c[0] - a[2]) / s]; }
  const s = Math.sqrt(1 + c[2] - a[0] - b[1]) * 2;
  return [(c[0] + a[2]) / s, (b[2] + c[1]) / s, s / 4, (a[1] - b[0]) / s];
}

/** Turn and size of a matrix whose rows are the stretched axes; `before` helps where an axis has shrunk to nothing. */
function apart(rows: [V, V, V], before: [V, V, V]): { axes: [V, V, V]; size: V } {
  const size = rows.map(length) as V;
  if (dot(cross(rows[0], rows[1]), rows[2]) < 0) size[2] = -size[2];
  const own = rows.map((r, i) => (Math.abs(size[i]) > 1e-6 ? times(r, 1 / size[i]) : before[i])) as [V, V, V];
  // Right angles again, which rounding has bent.
  const x = times(own[0], 1 / length(own[0]));
  let z = cross(x, own[1]);
  z = length(z) > 1e-6 ? times(z, 1 / length(z)) : before[2];
  return { axes: [x, cross(z, x), z], size };
}

export interface Sizes { bone: number; frames: number[] }

/** Like the simulator's `convertSkeleton`, with the sizes of the bones where they are not always 1. */
export function buildSkeleton(path: string, actions: Record<number, number[]>): Uint8Array {
  const b = readFileSync(path);
  let at = b.length > 24 && b.readUInt32LE(0) === 0 ? 4 : 0;
  const [bones, frames, dummies, kind] = b.length > 24 ? [4, 8, 12, 16].map((k) => b.readUInt32LE(at + k)) : [0, 0, 0, 0];
  if (kind !== 1 && kind !== 2) return convertSkeleton(path, actions);
  const start = at + 20;
  const keys = start + bones * 72 + bones * 64 + dummies * 72;
  const wide = kind === 1 ? 3 : 4;
  const parts: Uint8Array[] = [];
  const sizes: Float32Array[] = [];
  for (let i = 0; i < bones; i++) {
    const place = new Float32Array(frames * 3);
    const spin = new Float32Array(frames * 4);
    const size = new Float32Array(frames * 3);
    let before: [V, V, V] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let f = 0; f < frames; f++) {
      const row = (r: number) => [0, 1, 2].map((k) => b.readFloatLE(keys + ((i * frames + f) * 4 + r) * wide * 4 + k * 4)) as V;
      const got = apart([row(0), row(1), row(2)], before);
      before = got.axes;
      place.set(row(3), f * 3);
      spin.set(turn(got.axes), f * 4);
      size.set(got.size, f * 3);
    }
    parts.push(new Uint8Array(place.buffer), new Uint8Array(spin.buffer));
    sizes.push(size);
  }
  const head = Buffer.alloc(20);
  [0x1005, bones, frames, dummies, 3].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  mkdirSync(join(OUT, 'lab'), { recursive: true });
  const target = join(OUT, 'lab', path.slice(path.lastIndexOf('/') + 1));
  writeFileSync(target, Buffer.concat([head, b.subarray(start, keys), ...parts]));
  const done = convertSkeleton(target, actions);

  // The converter keeps only the frames that some action plays, in their order.
  const kept = new Set<number>();
  for (const a of Object.values(actions)) if (a[0] < frames) for (let f = a[0]; f <= Math.min(a[1], frames - 1); f++) kept.add(f);
  if (!kept.size) kept.add(0);
  const order = [...kept].sort((x, y) => x - y);
  const file = unpack<SkeletonMeta>(done.buffer.slice(done.byteOffset, done.byteOffset + done.byteLength) as ArrayBuffer);
  if (file.meta.frames !== order.length) throw new Error(`${path}: ${file.meta.frames} frames, not ${order.length}`);
  const own: Sizes[] = [];
  sizes.forEach((s, bone) => {
    const list = order.flatMap((f) => [...s.subarray(f * 3, f * 3 + 3)].map((v) => Math.round(v * 1e4) / 1e4));
    if (list.every((v) => Math.abs(v - 1) < 2e-3)) return;
    own.push({ bone, frames: list.every((v, i) => v === list[i % 3]) ? list.slice(0, 3) : list });
  });
  if (!own.length) return done;
  return pack({ ...file.meta, sizes: own }, { rotation: file.get('rotation'), position: file.get('position'), invBind: file.get('invBind') });
}
