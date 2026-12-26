import * as THREE from 'three';

/**
 * Places an item so that one of its points sits where it is linked
 * (`lwMatrix44InverseNoScaleFactor`). The client turns the point's axes around
 * without dividing by their length, so a point with a scale of its own resizes
 * the item by that scale. A true inverse would resize it the other way.
 */
export function gripMatrix(point: number[] | null | undefined): THREE.Matrix4 {
  const grip = new THREE.Matrix4();
  if (!point) return grip;
  const [x, y, z] = [point[12]!, point[13]!, point[14]!];
  grip.fromArray(point).setPosition(0, 0, 0).transpose();
  return grip.multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z));
}
