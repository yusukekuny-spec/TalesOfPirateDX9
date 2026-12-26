import * as THREE from 'three';
import { expect, it } from 'vitest';
import { gripMatrix } from '../src/viewer/grip.ts';

const point = (scale: number) =>
  new THREE.Matrix4()
    .makeRotationZ(0.7)
    .multiply(new THREE.Matrix4().makeRotationX(-0.4))
    .scale(new THREE.Vector3(scale, scale, scale))
    .setPosition(0.3, -0.2, 1.1);

it('puts an unscaled grip point exactly in the hand', () => {
  const m = point(1);
  const got = gripMatrix(m.toArray()).toArray();
  m.clone().invert().toArray().forEach((v, i) => expect(got[i]).toBeCloseTo(v, 10));
});

it('resizes the item by the scale of its grip point, as the client does', () => {
  const grip = gripMatrix(point(0.32).toArray());
  const held = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(grip);
  expect(held(0.3, -0.2, 1.1).length()).toBeCloseTo(0, 10);
  expect(held(1.3, -0.2, 1.1).length()).toBeCloseTo(0.32, 10);
});

it('leaves an item without a grip point where the hand is', () => {
  expect(gripMatrix(null).equals(new THREE.Matrix4())).toBe(true);
});
