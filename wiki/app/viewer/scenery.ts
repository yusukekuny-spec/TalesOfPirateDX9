/** Houses, trees and everything else that stands on a map: every kind is drawn once for all its copies. */
import * as THREE from 'three';
import type { ModelMaterial } from '../../../simulator/src/model-meta.ts';
import { loadModel, loadTexture, type ModelAsset } from '../../../simulator/src/viewer/assets.ts';
import { applyTransparency, setBlend } from '../../../simulator/src/viewer/materials.ts';
import type { Scenery } from '../types.ts';
import { FOG, type Piece, type Sky } from './ground.ts';

const FPS = 30;
const RECORD = 7;
/** Light where the map names no area (`rsa_sceneobj`, `_scnobj_lgt`). */
const PLAIN = { ambient: [160, 160, 160], sun: [255, 255, 255], from: [-1, -1, -0.5] };

const VERTEX = /* glsl */ `
  attribute vec4 base;
  attribute vec3 sun;
  attribute vec3 way;
  uniform mat3 slide;
  uniform vec2 centre;
  varying vec2 at;
  varying vec4 light;
  varying float far;
  void main() {
    vec4 own = vec4(1.0);
    #ifdef PAINTED
    own = color;
    #endif
    vec3 n = normalize(mat3(instanceMatrix) * normal);
    // Without light the client shows the colours of the model as they are.
    light = vec4(base.a > 0.5 ? min(base.rgb + max(dot(n, -way), 0.0) * sun * own.rgb, 1.0) : own.rgb, own.a);
    #ifdef UNLIT
    light.rgb = own.rgb;
    #endif
    at = (slide * vec3(uv, 1.0)).xy;
    vec4 stands = modelMatrix * instanceMatrix * vec4(position, 1.0);
    far = distance(stands.xy, centre);
    gl_Position = projectionMatrix * viewMatrix * stands;
  }`;
const FRAGMENT = /* glsl */ `
  uniform sampler2D map;
  uniform float opacity;
  varying vec2 at;
  varying vec4 light;
  varying float far;
  ${FOG}
  void main() {
    #ifdef PICTURE
    vec4 c = texture2D(map, at);
    #else
    vec4 c = vec4(0.6, 0.58, 0.54, 1.0);
    #endif
    c *= light;
    c.a *= opacity;
    #ifdef HOLES
    if (c.a < 0.506) discard;
    #endif
    #ifdef GLOW
    c.rgb *= 1.0 - smoothstep(haze.x, haze.y, far);
    #else
    c.rgb = fogged(c.rgb, far);
    #endif
    gl_FragColor = c;
  }`;

interface Copy {
  place: THREE.Matrix4;
  x: number;
  y: number;
  z: number;
  light: number[];
}
interface Part {
  asset: ModelAsset;
  materials: THREE.ShaderMaterial[];
  mesh: THREE.InstancedMesh;
  local: THREE.Matrix4;
  frame: number;
}
interface Kind {
  parts: Part[];
  /** Middle and half size of the whole thing, for leaving out what is not in sight. */
  middle: THREE.Vector3;
  radius: number;
  still: boolean;
  moves: boolean;
  copies: Map<string, Copy[]>;
  drawn: Copy[];
}

async function material(src: ModelMaterial, painted: boolean, sky: Sky): Promise<THREE.ShaderMaterial> {
  const map = src.texture ? await loadTexture(src.texture).catch(() => null) : null;
  const m = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, vertexColors: painted,
    uniforms: { ...sky, map: { value: map }, opacity: { value: src.opacity }, slide: { value: new THREE.Matrix3() } },
    side: src.cull === 1 ? THREE.DoubleSide : src.cull === 2 ? THREE.BackSide : THREE.FrontSide,
  });
  m.defines = { ...(map && { PICTURE: '' }), ...(painted && { PAINTED: '' }), ...(src.unlit && { UNLIT: '' }), ...(src.alphaTest && { HOLES: '' }) };
  applyTransparency(m, src.transp, src.opacity);
  if (src.alphaBlend && !src.transp) setBlend(m, src.srcBlend || 5, src.destBlend || 6);
  // What adds light to the picture fades away in the haze instead of taking its colour.
  if (m.transparent && (m.blendDst === THREE.OneFactor || m.blendDst === THREE.OneMinusSrcColorFactor)) m.defines.GLOW = '';
  return m;
}

export class Objects {
  readonly group = new THREE.Group();
  private readonly scenery: Scenery;
  private readonly sky: Sky;
  private readonly kinds = new Map<number, Promise<Kind | null>>();
  private readonly ready = new Set<Kind>();
  private readonly here = new Map<string, Piece>();
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private stopped = false;
  private waiting = 0;
  /** Something new is there to be drawn. */
  stale = true;

  constructor(scenery: Scenery, sky: Sky) {
    this.scenery = scenery;
    this.sky = sky;
  }
  get loading() { return this.waiting > 0; }

  private async kind(id: number): Promise<Kind | null> {
    const def = this.scenery.objects[id];
    if (!def) return null;
    const parts: Part[] = [];
    const box = new THREE.Box3();
    for (const got of await Promise.allSettled(def.parts.map(async (name): Promise<Part> => {
      const asset = await loadModel(`scene/${name}`);
      const { meta, geometry } = asset;
      const painted = geometry.hasAttribute('color');
      const materials = await Promise.all(Array.from({ length: Math.max(1, meta.subsets.length) }, (_, i) => material(meta.materials[Math.min(i, meta.materials.length - 1)], painted, this.sky)));
      const local = new THREE.Matrix4();
      if (meta.matrix) local.fromArray(meta.matrix);
      return { asset, materials, mesh: new THREE.InstancedMesh(geometry, materials, 0), local, frame: -1 };
    }))) if (got.status === 'fulfilled') parts.push(got.value);
    if (this.stopped || !parts.length) return null;
    const kind: Kind = { parts, middle: new THREE.Vector3(), radius: 0, still: def.still, moves: !def.still && parts.some((p) => p.asset.matrixAnim), copies: new Map(), drawn: [] };
    for (const p of parts) {
      this.pose(p, 0);
      p.asset.geometry.computeBoundingBox();
      box.union(p.asset.geometry.boundingBox!.clone().applyMatrix4(p.local));
      this.group.add(p.mesh);
      p.mesh.frustumCulled = false;
      // First what covers, then the sea, then what shines through.
      p.mesh.renderOrder = p.materials.every((m) => m.transparent && !m.depthWrite) ? 2 : 0;
    }
    box.getCenter(kind.middle);
    kind.radius = box.getSize(new THREE.Vector3()).length() / 2 + (kind.moves ? 3 : 0.2);
    this.ready.add(kind);
    return kind;
  }

  piece(p: Piece, here: boolean) {
    if (!here) {
      this.here.delete(p.key);
      for (const k of this.ready) if (k.copies.delete(p.key)) this.stale = true;
      return;
    }
    if (!p.objects.length) return;
    this.here.set(p.key, p);
    const byId = new Map<number, Copy[]>();
    for (let i = 0; i < p.objects.length; i += RECORD) {
      const [id, x, y, z, yaw, tint, area] = p.objects.subarray(i, i + RECORD);
      const def = this.scenery.objects[id];
      if (!def) continue;
      const list = byId.get(id) ?? [];
      byId.set(id, list);
      const light = this.scenery.areas[area] ?? PLAIN;
      let ambient: number[] = light.ambient;
      if (def.tint) {
        const own = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255];
        ambient = def.area ? own.map((v, k) => (v * light.ambient[k]) / 255) : own;
      }
      const way = new THREE.Vector3(...(light.from as [number, number, number])).normalize();
      const lit = def.sun || def.tint || def.lamp;
      list.push({
        place: new THREE.Matrix4().makeRotationZ(THREE.MathUtils.degToRad(yaw) - Math.PI).setPosition(x, y, z), x, y, z,
        light: [ambient[0] / 255, ambient[1] / 255, ambient[2] / 255, lit ? 1 : 0, ...(def.sun ? light.sun.map((v) => v / 255) : [0, 0, 0]), way.x, way.y, way.z],
      });
    }
    for (const [id, list] of byId) {
      let job = this.kinds.get(id);
      if (!job) {
        this.waiting++;
        job = this.kind(id).catch(() => null).finally(() => { this.waiting--; });
        this.kinds.set(id, job);
      }
      void job.then((k) => {
        // The piece may be gone by the time its models are there.
        if (!k || this.here.get(p.key) !== p) return;
        k.copies.set(p.key, list);
        this.stale = true;
      });
    }
  }

  /** Where a part is within its object at a moment. */
  private pose(p: Part, frame: number) {
    const v = p.asset.matrixAnim;
    if (!v) return;
    const at = (frame % p.asset.meta.matrixFrames) * 12;
    p.local.set(v[at], v[at + 3], v[at + 6], v[at + 9], v[at + 1], v[at + 4], v[at + 7], v[at + 10], v[at + 2], v[at + 5], v[at + 8], v[at + 11], 0, 0, 0, 1);
  }

  private slide(p: Part, frame: number) {
    p.asset.meta.uvAnims.forEach((a, i) => {
      const at = (frame % a.frames) * 16;
      const v = p.asset.uvAnims[i];
      p.materials[a.subset]?.uniforms.slide.value.set(v[at], v[at + 4], v[at + 8], v[at + 1], v[at + 5], v[at + 9], 0, 0, 1);
    });
    for (const a of p.asset.meta.opacityAnims) {
      const m = p.materials[a.subset];
      const last = a.keys[a.keys.length - 1];
      if (!m || !last) continue;
      const t = last[0] ? frame % last[0] : 0;
      const next = Math.max(0, a.keys.findIndex((k) => k[0] >= t));
      const [b, c] = [a.keys[next], a.keys[Math.max(next - 1, 0)]];
      m.uniforms.opacity.value = c[1] + (b[1] - c[1]) * (b[0] === c[0] ? 0 : (t - c[0]) / (b[0] - c[0]));
    }
  }

  /** `sight` is the camera's view in map axes, `moved` whether it has changed, `away` how far the camera is from the place that it looks at. */
  draw(sight: THREE.Matrix4, eye: THREE.Vector3, moved: boolean, time: number, away: number) {
    const frame = Math.floor(time * FPS);
    const anew = moved || this.stale;
    this.stale = false;
    if (anew) this.frustum.setFromProjectionMatrix(sight);
    for (const k of this.ready) {
      if (anew) {
        k.drawn.length = 0;
        // Grass and pebbles disappear earlier than houses.
        const far = (away + 60 + k.radius * 40) ** 2;
        for (const list of k.copies.values()) for (const c of list) {
          const [dx, dy, dz] = [c.x - eye.x, c.y - eye.y, c.z - eye.z];
          if (dx * dx + dy * dy + dz * dz > far) continue;
          this.ball.center.copy(k.middle).applyMatrix4(c.place);
          this.ball.radius = k.radius;
          if (this.frustum.intersectsSphere(this.ball)) k.drawn.push(c);
        }
      }
      for (const p of k.parts) {
        const n = k.drawn.length;
        p.mesh.visible = n > 0;
        if (!n) continue;
        if (!k.still && p.frame !== frame) {
          p.frame = frame;
          this.pose(p, frame);
          this.slide(p, frame);
        }
        const moves = !k.still && !!p.asset.matrixAnim;
        if (!anew && !moves) continue;
        this.room(p, n);
        const at = p.mesh.instanceMatrix;
        for (let i = 0; i < n; i++) this.m.multiplyMatrices(k.drawn[i].place, p.local).toArray(at.array, i * 16);
        at.clearUpdateRanges();
        at.addUpdateRange(0, n * 16);
        at.needsUpdate = true;
        if (!anew) continue;
        const g = p.mesh.geometry;
        const light = (g.getAttribute('base') as THREE.InterleavedBufferAttribute).data as THREE.InstancedInterleavedBuffer;
        for (let i = 0; i < n; i++) light.array.set(k.drawn[i].light, i * 10);
        light.clearUpdateRanges();
        light.addUpdateRange(0, n * 10);
        light.needsUpdate = true;
      }
    }
  }

  /** Makes room for a number of copies. */
  private room(p: Part, n: number) {
    const mesh = p.mesh;
    if (mesh.instanceMatrix.count < n) {
      const size = Math.ceil(n * 1.5) + 8;
      mesh.dispose();
      mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(size * 16), 16).setUsage(THREE.DynamicDrawUsage);
      const g = new THREE.BufferGeometry();
      g.index = p.asset.geometry.index;
      for (const [name, a] of Object.entries(p.asset.geometry.attributes)) g.setAttribute(name, a);
      for (const s of p.asset.geometry.groups) g.addGroup(s.start, s.count, s.materialIndex);
      const light = new THREE.InstancedInterleavedBuffer(new Float32Array(size * 10), 10).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('base', new THREE.InterleavedBufferAttribute(light, 4, 0));
      g.setAttribute('sun', new THREE.InterleavedBufferAttribute(light, 3, 4));
      g.setAttribute('way', new THREE.InterleavedBufferAttribute(light, 3, 7));
      mesh.geometry = g;
    }
    mesh.count = n;
  }

  get count() {
    let n = 0;
    for (const k of this.ready) n += k.drawn.length;
    return n;
  }
  dispose() {
    this.stopped = true;
    for (const k of this.ready) for (const p of k.parts) {
      p.mesh.dispose();
      for (const m of p.materials) m.dispose();
    }
  }
}
