/** Lets bones grow and shrink: the simulator only turns and moves them (see `build/skeleton.ts`). */
import type { Sizes } from '../../build/skeleton.ts';
import { Rig } from '../../../simulator/src/viewer/figure.ts';

interface Posing { pose: (this: Rig, a: number, b: number, t: number) => void }

export function stretchBones() {
  const rig = Rig.prototype as unknown as Posing;
  const pose = rig.pose;
  rig.pose = function (a, b, t) {
    pose.call(this, a, b, t);
    for (const { bone, frames } of (this.asset.meta as unknown as { sizes?: Sizes[] }).sizes ?? []) {
      const moves = frames.length > 3;
      const [i, j] = moves ? [a * 3, b * 3] : [0, 0];
      const mix = (k: number) => frames[i + k] + (frames[j + k] - frames[i + k]) * t;
      this.bones[bone].scale.set(mix(0), mix(1), mix(2));
    }
  };
}
