/** The ground and the sea of a map, drawn the way the client does it (MPMap.cpp), and what is known about every tile. */
import * as THREE from 'three';
import { unpack } from '../../../simulator/src/pack.ts';
import type { Land } from '../types.ts';
import { take, takeSmall } from './files.ts';

/** Tiles along each side of a piece. */
const N = 64;
/** The sea is drawn in squares of four tiles. */
const SEA = 4;

export interface Piece {
  key: string;
  /** Upper left corner on the map. */
  x: number;
  y: number;
  heights: Int8Array;
  areas: Uint8Array;
  steps: Uint8Array;
  /** Object, x, y, z, angle, colour of the ground, area: again and again. */
  objects: Float32Array;
  /** Effect, x, y, z, angle: again and again. */
  fx: number[];
  mesh: THREE.Group;
}

const VERTEX = /* glsl */ `
  precision highp usampler2D;
  uniform usampler2D points;
  varying vec2 at;
  varying vec3 paint;
  uniform vec2 centre;
  varying float far;
  #ifdef WATER
  varying float cover;
  #endif
  void main() {
    uvec4 p = texelFetch(points, ivec2(position.xy + 0.5), 0);
    float up = (float(p.r) - 128.0) * 0.1;
    at = position.xy;
    paint = vec3(p.gba) / 255.0;
    #ifdef WATER
    cover = up > -0.5 ? 0.0 : 0.81;
    up = 0.0;
    #endif
    vec4 stands = modelMatrix * vec4(position.xy, up, 1.0);
    far = distance(stands.xy, centre);
    gl_Position = projectionMatrix * viewMatrix * stands;
  }`;
export const FOG = /* glsl */ `
  uniform vec3 sky;
  uniform vec2 haze;
  vec3 fogged(vec3 c, float d) { return mix(c, sky, smoothstep(haze.x, haze.y, d)); }`;
const GROUND = /* glsl */ `
  precision highp usampler2D;
  precision highp sampler2DArray;
  uniform usampler2D layers;
  uniform sampler2DArray ground;
  uniform sampler2D edges;
  varying vec2 at;
  varying vec3 paint;
  varying float far;
  ${FOG}
  void main() {
    ivec2 tile = clamp(ivec2(floor(at)), 0, ${N - 1});
    uvec4 a = texelFetch(layers, ivec2(tile.x * 2, tile.y), 0);
    uvec4 b = texelFetch(layers, ivec2(tile.x * 2 + 1, tile.y), 0);
    vec2 uv = at * 0.25;
    vec2 dx = dFdx(uv);
    vec2 dy = dFdy(uv);
    vec3 c = textureGrad(ground, vec3(uv, float(a.x)), dx, dy).rgb;
    vec2 inside = clamp(at - vec2(tile), 0.04, 0.96);
    uvec2 more[3] = uvec2[3](a.zw, b.xy, b.zw);
    for (int i = 0; i < 3; i++) {
      if (more[i].y == 0u) break;
      uint cell = more[i].y - 1u;
      float part = texture2D(edges, (vec2(float(cell % 4u), float(cell / 4u)) + inside) * 0.25).r;
      c = mix(c, textureGrad(ground, vec3(uv, float(more[i].x)), dx, dy).rgb, part);
    }
    gl_FragColor = vec4(fogged(c * paint, far), 1.0);
  }`;
const WATER = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray water;
  uniform float frame;
  varying vec2 at;
  varying float far;
  varying float cover;
  ${FOG}
  void main() {
    vec2 uv = at / ${SEA}.0;
    vec3 c = mix(texture(water, vec3(uv, floor(frame))).rgb, texture(water, vec3(uv, mod(floor(frame) + 1.0, float(textureSize(water, 0).z)))).rgb, fract(frame));
    gl_FragColor = vec4(fogged(c * vec3(0.55, 0.55, 0.863), far), cover);
  }`;

/** A square grid with a point every `step` tiles. */
function grid(step: number): THREE.BufferGeometry {
  const side = N / step + 1;
  const position = new Float32Array(side * side * 3);
  const index = new Uint16Array((side - 1) ** 2 * 6);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) position.set([x * step, y * step, 0], (y * side + x) * 3);
  let i = 0;
  // Both triangles as the client cuts a tile: upper left, and lower right.
  for (let y = 0; y + 1 < side; y++) for (let x = 0; x + 1 < side; x++) {
    const a = y * side + x;
    index.set([a, a + 1, a + side, a + side + 1, a + side, a + 1], i);
    i += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(N / 2, N / 2, 0), N * 0.8);
  return g;
}

/** A tall picture that holds many of the same size below each other. */
async function stack(path: string, anisotropy: number): Promise<THREE.DataArrayTexture> {
  const picture = await createImageBitmap(new Blob([await take(path)]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const size = picture.width;
  const count = picture.height / size;
  const data = new Uint8Array(size * size * count * 4);
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < count; i++) {
    g.drawImage(picture, 0, -i * size);
    data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
  }
  const t = new THREE.DataArrayTexture(data, size, size, count);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

/** Numbers of 8 bits that a shader reads as they are. */
function numbers(data: Uint8Array, width: number, height: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, width, height, THREE.RGBAIntegerFormat, THREE.UnsignedByteType);
  t.internalFormat = 'RGBA8UI';
  t.needsUpdate = true;
  return t;
}

/** Colour of the haze, where it begins and hides everything, counted from the place that is looked at, and that place. */
export interface Sky { sky: { value: THREE.Color }; haze: { value: THREE.Vector2 }; centre: { value: THREE.Vector2 } }

export class Ground {
  readonly group = new THREE.Group();
  readonly pieces = new Map<string, Piece>();
  readonly land: Land;
  private readonly name: string;
  private readonly there: Set<string>;
  private readonly busy = new Set<string>();
  private readonly fine = grid(1);
  private readonly coarse = grid(SEA);
  private readonly shared: Record<string, THREE.IUniform>;
  private empty: Piece | null = null;
  private stopped = false;

  private constructor(name: string, land: Land, shared: Record<string, THREE.IUniform>) {
    this.name = name;
    this.land = land;
    this.there = new Set(land.pieces);
    this.shared = shared;
  }

  static async open(name: string, sky: Sky, anisotropy: number): Promise<Ground> {
    const [index, ground, water, edges] = await Promise.all([
      take(`land/${name}/index`), stack('land/ground', anisotropy), stack('land/water', anisotropy),
      take('land/edges').then((b) => createImageBitmap(new Blob([b]), { colorSpaceConversion: 'none' })),
    ]);
    const edge = new THREE.Texture(edges);
    edge.flipY = false;
    edge.minFilter = THREE.LinearFilter;
    edge.generateMipmaps = false;
    edge.needsUpdate = true;
    return new Ground(name, JSON.parse(new TextDecoder().decode(index)), { ground: { value: ground }, water: { value: water }, edges: { value: edge }, frame: { value: 0 }, ...sky });
  }

  private build(key: string, x: number, y: number, heights: Int8Array, colours: Uint16Array, layers: Uint8Array, rest: Pick<Piece, 'areas' | 'steps' | 'objects' | 'fx'>): Piece {
    const points = new Uint8Array(heights.length * 4);
    let deep = false;
    for (let i = 0; i < heights.length; i++) {
      const c = colours[i];
      // Colours are kept with blue in the upper bits.
      points.set([heights[i] + 128, (c & 0x1f) * 8.226, ((c >> 5) & 0x3f) * 4.048, (c >> 11) * 8.226], i * 4);
      if (heights[i] < 0) deep = true;
    }
    const uniforms = { ...this.shared, points: { value: numbers(points, N + 1, N + 1) }, layers: { value: numbers(layers, N * 2, N) } };
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(this.fine, new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: GROUND, side: THREE.DoubleSide })));
    if (deep) {
      const sea = new THREE.Mesh(this.coarse, new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: WATER, defines: { WATER: '' }, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
      sea.renderOrder = 1;
      mesh.add(sea);
    }
    mesh.position.set(x, y, 0);
    return { key, x, y, heights, mesh, ...rest };
  }

  /** Open sea, for the places where the map holds nothing. */
  private sea(key: string, x: number, y: number): Piece {
    const side = N + 1;
    this.empty ??= this.build('', 0, 0, new Int8Array(side * side).fill(-20), new Uint16Array(side * side).fill(0xffff), new Uint8Array(N * N * 8).map((_, i) => (i % 8 === 0 ? 22 : i % 8 === 1 ? 15 : 0)), {
      areas: new Uint8Array(N * N), steps: new Uint8Array(N * N * 4), objects: new Float32Array(), fx: [],
    });
    const mesh = this.empty.mesh.clone();
    mesh.position.set(x, y, 0);
    return { ...this.empty, key, x, y, mesh };
  }

  /** Brings in what lies around a place and takes away what is far. Tells whether something has changed. */
  around(x: number, y: number, reach: number, changed: (p: Piece, here: boolean) => void) {
    const wanted: { key: string; px: number; py: number; far: number }[] = [];
    for (let py = Math.floor((y - reach) / N); py * N < y + reach; py++) {
      for (let px = Math.floor((x - reach) / N); px * N < x + reach; px++) {
        const far = Math.hypot(Math.max(0, px * N - x, x - px * N - N), Math.max(0, py * N - y, y - py * N - N));
        if (far < reach) wanted.push({ key: `${px}_${py}`, px, py, far });
      }
    }
    for (const [key, p] of this.pieces) {
      const far = Math.hypot(Math.max(0, p.x - x, x - p.x - N), Math.max(0, p.y - y, y - p.y - N));
      if (far < reach + N / 2) continue;
      this.pieces.delete(key);
      p.mesh.removeFromParent();
      if (this.there.has(key)) this.free(p);
      changed(p, false);
    }
    wanted.sort((a, b) => a.far - b.far);
    for (const { key, px, py } of wanted) {
      if (this.pieces.has(key) || this.busy.has(key)) continue;
      const put = (p: Piece) => {
        this.pieces.set(key, p);
        this.group.add(p.mesh);
        changed(p, true);
      };
      if (!this.there.has(key)) { put(this.sea(key, px * N, py * N)); continue; }
      if (this.busy.size >= 6) break;
      this.busy.add(key);
      takeSmall(`land/${this.name}/${key}`).then((bytes) => {
        if (this.stopped) return;
        const f = unpack<{ fx: number[] }>(bytes.buffer);
        put(this.build(key, px * N, py * N, f.get('heights'), f.get('colours'), f.get('layers'), { areas: f.get('areas'), steps: f.get('steps'), objects: f.get('objects'), fx: f.meta.fx }));
      }).catch(() => { this.there.delete(key); }).finally(() => this.busy.delete(key));
    }
  }
  get loading() { return this.busy.size > 0; }

  private piece(x: number, y: number) { return this.pieces.get(`${Math.floor(x / N)}_${Math.floor(y / N)}`); }

  /** Height of the ground, never below the sea; null where nothing is loaded yet. */
  heightAt(x: number, y: number): number | null {
    const p = this.piece(x, y);
    if (!p) return null;
    const [ix, iy] = [Math.floor(x) - p.x, Math.floor(y) - p.y];
    const [u, v] = [x - Math.floor(x), y - Math.floor(y)];
    const h = (dx: number, dy: number) => p.heights[(iy + dy) * (N + 1) + ix + dx];
    const [a, b, c, d] = [h(0, 0), h(1, 0), h(0, 1), h(1, 1)];
    return Math.max(0, (u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d)) / 10);
  }
  private step(x: number, y: number): number {
    const p = this.piece(x, y);
    return p ? p.steps[Math.floor((y - p.y) * 2) * N * 2 + Math.floor((x - p.x) * 2)] : 0;
  }
  /** Height of somebody who stands there, also on a bridge. */
  standAt(x: number, y: number): number | null {
    if (!this.piece(x, y)) return null;
    const v = this.step(x, y);
    return ((v & 63) * (v & 64 ? -1 : 1)) / 20;
  }
  blocked(x: number, y: number): boolean { return (this.step(x, y) & 128) !== 0; }
  areaAt(x: number, y: number): number {
    const p = this.piece(x, y);
    return p ? p.areas[(Math.floor(y) - p.y) * N + Math.floor(x) - p.x] : 0;
  }
  /** The first place where a ray meets the ground or the sea. Everything in map axes. */
  hit(from: THREE.Vector3, way: THREE.Vector3, far: number): THREE.Vector3 | null {
    const p = new THREE.Vector3();
    for (let d = 0; d < far; d += 0.4 + d * 0.002) {
      p.copy(from).addScaledVector(way, d);
      const h = this.heightAt(p.x, p.y);
      if (h !== null && p.z <= h) return p;
    }
    return null;
  }

  tick(time: number) {
    const water = this.shared.water.value as THREE.DataArrayTexture;
    this.shared.frame.value = (time * 30) % water.image.depth;
  }
  private free(p: Piece) {
    for (const m of p.mesh.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]) {
      (m.material.uniforms.points.value as THREE.Texture).dispose();
      (m.material.uniforms.layers.value as THREE.Texture).dispose();
      m.material.dispose();
    }
  }
  dispose() {
    this.stopped = true;
    for (const p of this.pieces.values()) if (this.there.has(p.key)) this.free(p);
    if (this.empty) this.free(this.empty);
    for (const k of ['ground', 'water', 'edges']) (this.shared[k].value as THREE.Texture).dispose();
    this.fine.dispose();
    this.coarse.dispose();
  }
}
