import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { convertSkeleton } from '../convert/models.ts';
import { CLIENT } from '../convert/paths.ts';
import { readSkeleton } from '../src/viewer/assets.ts';
import { Rig } from '../src/viewer/figure.ts';

/** Bones of one frame in model space, multiplied up from the file's own matrices as the client does. */
function fromFile(b: Buffer, frame: number): THREE.Matrix4[] {
  const at = b.readUInt32LE(0) === 0 ? 4 : 0;
  const [bones, frames, dummies, kind] = [4, 8, 12, 16].map((k) => b.readUInt32LE(at + k));
  const wide = kind === 1 ? 3 : 4;
  const keys = at + 20 + bones * 136 + dummies * 72;
  const out: THREE.Matrix4[] = [];
  for (let i = 0; i < bones; i++) {
    const v = (row: number, k: number) => b.readFloatLE(keys + (((i * frames + frame) * 4 + row) * wide + k) * 4);
    const m = new THREE.Matrix4().set(v(0, 0), v(1, 0), v(2, 0), v(3, 0), v(0, 1), v(1, 1), v(2, 1), v(3, 1), v(0, 2), v(1, 2), v(2, 2), v(3, 2), 0, 0, 0, 1);
    const parent = b.readInt32LE(at + 20 + i * 72 + 68);
    out.push(parent < 0 ? m : out[parent].clone().multiply(m));
  }
  return out;
}

it('moves every skeleton that is kept as matrices exactly as its file says', { timeout: 60_000 }, () => {
  const folder = join(CLIENT, 'animation');
  let checked = 0;
  let worst = { name: '', off: 0 };
  for (const name of readdirSync(folder).filter((n) => n.endsWith('.lab'))) {
    const b = readFileSync(join(folder, name));
    const at = b.length > 24 && b.readUInt32LE(0) === 0 ? 4 : 0;
    if (b.length < 28 || b.readUInt32LE(at + 16) === 3) continue;
    const last = b.readUInt32LE(at + 8) - 1;
    const bytes = convertSkeleton(join(folder, name), { 1: [0, last] });
    const rig = new Rig(readSkeleton(bytes.slice().buffer));
    rig.play(1, { loop: false });
    for (const part of [0, 0.25, 0.5, 0.75, 1]) {
      const frame = Math.round(last * part);
      rig.seek(last ? frame / last : 0);
      rig.root.updateMatrixWorld(true);
      fromFile(b, frame).forEach((m, i) => {
        // Compared to the size of the numbers themselves, because some models are large.
        const size = Math.max(1, ...m.elements.map(Math.abs));
        const off = Math.max(...m.elements.map((v, k) => Math.abs(v - rig.bones[i].matrixWorld.elements[k]))) / size;
        if (!(off <= worst.off)) worst = { name: `${name} bone ${i} frame ${frame}`, off };
      });
    }
    checked++;
  }
  expect(checked).toBeGreaterThan(300);
  expect(worst.off, worst.name).toBeLessThan(0.01);
});
