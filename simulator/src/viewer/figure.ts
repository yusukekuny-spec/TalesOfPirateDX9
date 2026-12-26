import * as THREE from 'three';
import { loadModel, type ModelAsset, type SkeletonAsset } from './assets.ts';
import { type GameMaterial, makeMaterial } from './materials.ts';

/** The game plays its animations at 30 frames per second. */
export const FPS = 30;
const FADE = 0.12;

/** A model with its materials, and the texture and matrix animations that some models carry. */
export class Part {
  readonly object: THREE.Mesh;
  readonly asset: ModelAsset;
  readonly materials: GameMaterial[];
  private readonly base = new THREE.Matrix4();
  private readonly moved = new THREE.Matrix4();

  private constructor(asset: ModelAsset, materials: GameMaterial[], skeleton: THREE.Skeleton | null) {
    this.asset = asset;
    this.materials = materials;
    if (asset.meta.skinned && skeleton) {
      const mesh = new THREE.SkinnedMesh(asset.geometry, materials);
      mesh.bind(skeleton, new THREE.Matrix4());
      this.object = mesh;
    } else {
      this.object = new THREE.Mesh(asset.geometry, materials);
    }
    // Skinned meshes leave their rest position, so the stored bounds are of no use.
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.object.name = asset.name;
    if (asset.meta.matrix && !asset.meta.skinned) this.base.fromArray(asset.meta.matrix);
    this.object.matrix.copy(this.base);
  }

  static async load(path: string, skeleton: THREE.Skeleton | null): Promise<Part> {
    const asset = await loadModel(path);
    const coloured = asset.geometry.hasAttribute('color');
    const count = Math.max(asset.meta.subsets.length, 1);
    const sources = asset.meta.materials;
    const materials = await Promise.all(
      Array.from({ length: count }, (_, i) => makeMaterial(sources[Math.min(i, sources.length - 1)], coloured)),
    );
    for (const anim of asset.meta.uvAnims) {
      const m = materials[anim.subset];
      if (m?.map) {
        // Animated texture coordinates need a texture of their own.
        m.map = m.map.clone();
        m.map.matrixAutoUpdate = false;
      }
    }
    return new Part(asset, materials, skeleton);
  }

  /** A picture of this model could not be loaded. */
  get incomplete(): boolean {
    return this.materials.some((m) => m.userData.incomplete);
  }

  /** The object's local matrix, including its own animation. */
  get local(): THREE.Matrix4 {
    return this.asset.matrixAnim ? this.moved : this.base;
  }

  /** Place a hand-held or attached model: `attach` replaces the parent transform. */
  place(attach: THREE.Matrix4 | null) {
    if (attach) this.object.matrix.multiplyMatrices(attach, this.local);
    else this.object.matrix.copy(this.local);
  }

  update(time: number) {
    const { meta, matrixAnim, uvAnims } = this.asset;
    const frame = Math.floor(time * FPS);
    if (matrixAnim) {
      const at = (frame % meta.matrixFrames) * 12;
      const v = matrixAnim;
      this.moved.set(
        v[at], v[at + 3], v[at + 6], v[at + 9],
        v[at + 1], v[at + 4], v[at + 7], v[at + 10],
        v[at + 2], v[at + 5], v[at + 8], v[at + 11],
        0, 0, 0, 1,
      );
    }
    meta.uvAnims.forEach((a, i) => {
      const map = this.materials[a.subset]?.map;
      if (!map) return;
      const at = (frame % a.frames) * 16;
      const v = uvAnims[i];
      // Row-vector 2D transform: u' = u*m11 + v*m21 + m31.
      map.matrix.set(v[at], v[at + 4], v[at + 8], v[at + 1], v[at + 5], v[at + 9], 0, 0, 1);
    });
    for (const a of meta.opacityAnims) {
      const m = this.materials[a.subset];
      const last = a.keys[a.keys.length - 1];
      if (!m || !last) continue;
      const t = last[0] ? frame % last[0] : 0;
      const next = a.keys.findIndex((k) => k[0] >= t);
      const b = a.keys[Math.max(next, 0)];
      const p = a.keys[Math.max(next - 1, 0)];
      const f = b[0] === p[0] ? 0 : (t - p[0]) / (b[0] - p[0]);
      m.opacity = p[1] + (b[1] - p[1]) * f;
    }
  }

  dispose() {
    this.object.removeFromParent();
    for (const m of this.materials) m.dispose();
  }
}

interface Playing {
  first: number;
  last: number;
  keys: number[];
  time: number;
  loop: boolean;
  speed: number;
  fired: number;
}

export interface PlayOptions {
  loop?: boolean;
  speed?: number;
  /** Called at each key frame with its number (0 = first). */
  onKey?: (index: number) => void;
  onEnd?: () => void;
}

/** Skeleton with its animations: bones, attachment points, cross-fading. */
export class Rig {
  readonly asset: SkeletonAsset;
  readonly root = new THREE.Group();
  readonly bones: THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  private playing: Playing | null = null;
  private options: PlayOptions = {};
  private fade = 0;
  private readonly fromQ: THREE.Quaternion[];
  private readonly fromP: THREE.Vector3[];
  private readonly fromM: THREE.Matrix4[];
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly pa = new THREE.Vector3();
  private readonly pb = new THREE.Vector3();

  constructor(asset: SkeletonAsset) {
    this.asset = asset;
    this.bones = asset.meta.bones.map((b) => {
      const bone = new THREE.Bone();
      bone.name = b.name;
      return bone;
    });
    asset.meta.bones.forEach((b, i) => (b.parent < 0 ? this.root : this.bones[b.parent]).add(this.bones[i]));
    this.skeleton = new THREE.Skeleton(this.bones, asset.invBind);
    this.fromQ = this.bones.map(() => new THREE.Quaternion());
    this.fromP = this.bones.map(() => new THREE.Vector3());
    this.fromM = asset.meta.shaped.map(() => new THREE.Matrix4());
    for (const i of asset.meta.shaped) this.bones[i].matrixAutoUpdate = false;
    this.pose(0, 0, 0);
  }

  hasAction(id: number): boolean {
    const a = this.asset.meta.actions[id];
    return a !== undefined && a[1] > a[0];
  }

  /** Length of an action in seconds at normal speed. */
  duration(id: number): number {
    const a = this.asset.meta.actions[id];
    return a ? (a[1] - a[0]) / FPS : 0;
  }

  play(id: number, options: PlayOptions = {}): boolean {
    const a = this.asset.meta.actions[id];
    if (!a) return false;
    this.bones.forEach((b, i) => {
      this.fromQ[i].copy(b.quaternion);
      this.fromP[i].copy(b.position);
    });
    this.asset.meta.shaped.forEach((bone, i) => this.fromM[i].copy(this.bones[bone].matrix));
    this.fade = this.playing ? FADE : 0;
    this.playing = {
      first: a[0], last: a[1], keys: a.slice(2), time: 0, loop: options.loop ?? true, speed: options.speed ?? 1, fired: 0,
    };
    this.options = options;
    return true;
  }

  /** Freeze at a point of the current action (0-1); used for stills and tests. */
  seek(part: number) {
    const p = this.playing;
    if (!p) return;
    p.time = ((p.last - p.first) / FPS) * part;
    this.fade = 0;
    this.sample(p);
  }

  update(dt: number) {
    const p = this.playing;
    if (!p) return;
    p.time += dt * p.speed;
    this.fade = Math.max(0, this.fade - dt);
    const length = (p.last - p.first) / FPS;
    const options = this.options;
    const passed = p.first + Math.min(p.time, length) * FPS;
    while (p.fired < p.keys.length && passed >= p.keys[p.fired]) {
      const key = p.fired++;
      options.onKey?.(key);
      if (this.playing !== p) return;
    }
    if (p.time >= length) {
      if (p.loop && length > 0) {
        p.time %= length;
        p.fired = 0;
      } else {
        p.time = length;
        this.sample(p);
        this.playing = null;
        this.options = {};
        options.onEnd?.();
        return;
      }
    }
    this.sample(p);
  }

  private sample(p: Playing) {
    const f = p.first + p.time * FPS;
    const a = Math.min(Math.floor(f), p.last);
    this.pose(a, Math.min(a + 1, p.last), f - a);
    if (this.fade > 0) {
      const keep = this.fade / FADE;
      this.bones.forEach((b, i) => {
        b.quaternion.slerp(this.fromQ[i], keep);
        b.position.lerp(this.fromP[i], keep);
      });
      this.asset.meta.shaped.forEach((bone, i) => {
        const m = this.bones[bone].matrix.elements;
        this.fromM[i].elements.forEach((v, k) => (m[k] += (v - m[k]) * keep));
      });
    }
  }

  private pose(a: number, b: number, t: number) {
    const { rotation, position, positionAt, meta } = this.asset;
    const n = this.bones.length;
    for (let i = 0; i < n; i++) {
      this.readQ(rotation, (a * n + i) * 4, this.qa);
      const at = positionAt[i];
      this.pa.fromArray(position, at + (meta.moving[i] ? a * 3 : 0));
      if (t > 0) {
        this.qa.slerp(this.readQ(rotation, (b * n + i) * 4, this.qb), t);
        if (meta.moving[i]) this.pa.lerp(this.pb.fromArray(position, at + b * 3), t);
      }
      this.bones[i].quaternion.copy(this.qa);
      this.bones[i].position.copy(this.pa);
    }
    // Stretched, slanted or mirrored bones take the matrix of the file as it is.
    const { shape } = this.asset;
    if (!shape) return;
    meta.shaped.forEach((bone, i) => {
      const from = (i * meta.frames + a) * 9;
      const to = (i * meta.frames + b) * 9;
      const v = (k: number) => shape[from + k] + (shape[to + k] - shape[from + k]) * t;
      const { matrix, position: p } = this.bones[bone];
      matrix.set(v(0), v(3), v(6), p.x, v(1), v(4), v(7), p.y, v(2), v(5), v(8), p.z, 0, 0, 0, 1);
      this.bones[bone].matrixWorldNeedsUpdate = true;
    });
  }

  private readQ(from: Int16Array, at: number, q: THREE.Quaternion) {
    return q.set(from[at], from[at + 1], from[at + 2], from[at + 3]).normalize();
  }

  /**
   * Attachment point in the rig's own space: the point is stored relative to the model in its rest
   * position, so it goes through the bone's inverse rest matrix like a skinned vertex.
   */
  dummy(id: number, out: THREE.Matrix4): boolean {
    const d = this.asset.dummies.get(id);
    if (!d || d.bone < 0) return false;
    this.root.updateWorldMatrix(true, true);
    out
      .copy(this.root.matrixWorld)
      .invert()
      .multiply(this.bones[d.bone].matrixWorld)
      .multiply(this.asset.invBind[d.bone])
      .multiply(d.matrix);
    return true;
  }
}
