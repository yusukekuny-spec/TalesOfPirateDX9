import * as THREE from 'three';
import { loadClamped, loadTexture } from './assets.ts';
import { setBlend } from './materials.ts';
import type { Shape } from './shapes.ts';

/** Colour as red, green, blue, alpha (0-1). */
export type Rgba = readonly [number, number, number, number];

/** What the pictures of a batch have in common. */
export interface Look {
  texture: string;
  src: number;
  dest: number;
  blended: boolean;
  /** Repeat the picture outside its edges; the client does so on model files only (`eff.fx`, `CMPModelEff::RenderVS`). */
  repeat: boolean;
  side: THREE.Side;
}

/** Collects transformed copies of effect geometry and draws them in one call. */
export class Batch {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private position = new Float32Array(0);
  private uv = new Float32Array(0);
  private color = new Float32Array(0);
  private index = new Uint32Array(0);
  private vertices = 0;
  private count = 0;

  constructor({ texture, src, dest, blended, repeat, side }: Look) {
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side, transparent: true });
    if (blended) {
      setBlend(material, src, dest);
      material.depthWrite = false;
    } else material.transparent = false;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = blended ? 10 : 0;
    this.mesh.userData.ready = false;
    (repeat ? loadTexture : loadClamped)(texture).then(
      (map) => {
        material.map = map;
        material.needsUpdate = true;
        this.mesh.userData.ready = true;
      },
      () => {},
    );
  }

  begin() {
    this.vertices = 0;
    this.count = 0;
  }

  private reserve(vertices: number, indices: number) {
    if (vertices * 3 > this.position.length) {
      const n = Math.max(vertices, Math.ceil((this.position.length / 3) * 1.6), 64);
      const grow = (old: Float32Array, size: number) => {
        const a = new Float32Array(n * size);
        a.set(old);
        return a;
      };
      this.position = grow(this.position, 3);
      this.uv = grow(this.uv, 2);
      this.color = grow(this.color, 4);
      const g = this.mesh.geometry;
      g.dispose();
      const attribute = (a: Float32Array, size: number) => new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', attribute(this.position, 3));
      g.setAttribute('uv', attribute(this.uv, 2));
      g.setAttribute('color', attribute(this.color, 4));
    }
    if (indices > this.index.length) {
      const a = new Uint32Array(Math.max(indices, Math.ceil(this.index.length * 1.6), 96));
      a.set(this.index);
      this.index = a;
      this.mesh.geometry.setIndex(new THREE.BufferAttribute(a, 1).setUsage(THREE.DynamicDrawUsage));
    }
  }

  add(shape: Shape, uvs: ArrayLike<number>, m: THREE.Matrix4, c: Rgba) {
    const n = shape.positions.length / 3;
    this.reserve(this.vertices + n, this.count + shape.indices.length);
    const e = m.elements;
    const p = shape.positions;
    for (let i = 0, o = this.vertices; i < n; i++, o++) {
      const x = p[i * 3];
      const y = p[i * 3 + 1];
      const z = p[i * 3 + 2];
      this.position[o * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      this.position[o * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      this.position[o * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      this.uv[o * 2] = uvs[i * 2] ?? 0;
      this.uv[o * 2 + 1] = uvs[i * 2 + 1] ?? 0;
      this.color.set(c, o * 4);
    }
    for (let i = 0; i < shape.indices.length; i++) this.index[this.count + i] = shape.indices[i] + this.vertices;
    this.vertices += n;
    this.count += shape.indices.length;
  }

  end() {
    const g = this.mesh.geometry;
    this.mesh.visible = this.count > 0 && this.mesh.userData.ready;
    if (!this.count) return;
    for (const name of ['position', 'uv', 'color']) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.vertices * a.itemSize);
      a.needsUpdate = true;
    }
    g.index!.clearUpdateRanges();
    g.index!.addUpdateRange(0, this.count);
    g.index!.needsUpdate = true;
    g.setDrawRange(0, this.count);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Finds or makes the batch for a picture and blend mode. */
export class BatchSet {
  readonly group = new THREE.Group();
  private readonly batches = new Map<string, Batch>();

  get(texture: string, src: number, dest: number, blended: boolean, repeat: boolean, side: THREE.Side = THREE.DoubleSide): Batch {
    const key = `${texture}|${src}|${dest}|${blended}|${repeat}|${side}`;
    let b = this.batches.get(key);
    if (!b) {
      this.batches.set(key, (b = new Batch({ texture, src, dest, blended, repeat, side })));
      this.group.add(b.mesh);
    }
    return b;
  }

  begin() {
    for (const b of this.batches.values()) b.begin();
  }

  end() {
    for (const b of this.batches.values()) b.end();
  }

  dispose() {
    for (const b of this.batches.values()) b.dispose();
    this.group.removeFromParent();
  }
}
