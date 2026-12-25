import { Reader } from './reader.ts';

/** Parsers for `.eff` (keyframed effect meshes) and `.par` (particle controllers). */

export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];

/** EFFECT_TYPE in I_Effect.h. */
export const EffType = { None: 0, FrameTex: 1, ModelUV: 2, ModelTexture: 3, Model: 4 } as const;

export interface EffCylinder {
  segments: number;
  height: number;
  top: number;
  bottom: number;
}

export interface EffPart {
  name: string;
  type: number;
  srcBlend: number;
  destBlend: number;
  length: number;
  times: number[];
  sizes: Vec3[];
  angles: Vec3[];
  positions: Vec3[];
  colors: Vec4[];
  /** UV animation: one UV list per key. */
  uvTime: number;
  uvKeys: number[][];
  /** Flip-book animation: one UV list per picture. */
  texTime: number;
  texture: string;
  texKeys: number[][];
  model: string;
  billboard: boolean;
  shader: number;
  cylinder: EffCylinder;
  /** Texture sequence. */
  frameTime: number;
  frameTextures: string[];
  /** Per-key cylinder shapes when the shape itself is animated. */
  cylinderKeys: EffCylinder[] | null;
  rotates: boolean;
  rotation: Vec4;
  alpha: boolean;
  rotateBoard: boolean;
}

export interface Eff {
  version: number;
  technique: number;
  path: string;
  sound: string;
  rotating: boolean;
  rotationAxis: Vec3;
  rotationSpeed: number;
  parts: EffPart[];
}

const vec3 = (r: Reader): Vec3 => [r.f32(), r.f32(), r.f32()];
const vec4 = (r: Reader): Vec4 => [r.f32(), r.f32(), r.f32(), r.f32()];
const times = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
const limit = (n: number, max: number, what: string) => {
  if (n < 0 || n > max) throw new Error(`implausible ${what}: ${n}`);
  return n;
};
/** The client drops a .dds/.tga ending and resolves the bare name. */
export const bareTexture = (name: string) => name.toLowerCase().replace(/\.(dds|tga|bmp|png|jpg)$/, '');

export function parseEff(bytes: Uint8Array): Eff {
  const r = new Reader(bytes);
  const version = r.i32();
  limit(version, 7, 'effect version');
  const technique = r.i32();
  const usePath = r.bool();
  const path = r.str(32);
  const useSound = r.bool();
  const sound = r.str(32);
  const rotating = r.bool();
  const rotationAxis = vec3(r);
  const rotationSpeed = r.f32();
  const count = limit(r.i32(), 256, 'effect part count');
  return {
    version,
    technique,
    path: usePath ? path : '',
    sound: useSound ? sound : '',
    rotating,
    rotationAxis,
    rotationSpeed,
    parts: times(count, () => readPart(r, version)),
  };
}

function readPart(r: Reader, version: number): EffPart {
  const name = r.str(32);
  const type = r.i32();
  const srcBlend = r.i32();
  const destBlend = r.i32();
  const length = r.f32();
  const keys = limit(r.u16(), 1000, 'key count');
  const p: EffPart = {
    name,
    type,
    srcBlend,
    destBlend,
    length,
    times: times(keys, () => r.f32()),
    sizes: times(keys, () => vec3(r)),
    angles: times(keys, () => vec3(r)),
    positions: times(keys, () => vec3(r)),
    colors: times(keys, () => vec4(r)),
    uvTime: 0,
    uvKeys: [],
    texTime: 0,
    texture: '',
    texKeys: [],
    model: '',
    billboard: false,
    shader: 0,
    cylinder: { segments: 0, height: 0, top: 0, bottom: 0 },
    frameTime: 0,
    frameTextures: [],
    cylinderKeys: null,
    rotates: false,
    rotation: [0, 0, 0, 0],
    alpha: true,
    rotateBoard: true,
  };
  const vertices = limit(r.u16(), 4096, 'vertex count');
  const uvCount = limit(r.u16(), 1000, 'uv key count');
  p.uvTime = r.f32();
  p.uvKeys = times(uvCount, () => Array.from(r.f32s(vertices * 2)));
  const texCount = limit(r.u16(), 1000, 'texture key count');
  p.texTime = r.f32();
  p.texture = bareTexture(r.str(32));
  p.texKeys = times(texCount, () => Array.from(r.f32s(vertices * 2)));
  p.model = r.str(32);
  p.billboard = r.bool();
  p.shader = r.i32();
  const cylinder = (): EffCylinder => ({
    // Uninitialised memory unless the model is a cylinder, so no plausibility check here.
    segments: r.i32(),
    height: r.f32(),
    top: r.f32(),
    bottom: r.f32(),
  });
  if (version > 1) p.cylinder = cylinder();
  if (version > 2) {
    const n = limit(r.u16(), 1000, 'frame count');
    r.skip(4);
    p.frameTextures = times(n, () => bareTexture(r.str(32)));
    p.frameTime = r.f32();
  }
  if (version > 3 && r.i32() > 0) p.cylinderKeys = times(keys, cylinder);
  if (version > 4) {
    p.rotates = r.bool();
    p.rotation = vec4(r);
  }
  if (version > 5) p.alpha = r.bool();
  if (version > 6) p.rotateBoard = r.bool();
  return p;
}

/** PARTTICLE_* in MPParticleSys.h. */
export const PartType = {
  Snow: 1,
  Fire: 2,
  Blast: 3,
  Ripple: 4,
  Model: 5,
  Strip: 6,
  Wind: 7,
  Arrow: 8,
  Round: 9,
  Blast2: 10,
  Blast3: 11,
  Shrink: 12,
  Shade: 13,
  Range: 14,
  Range2: 15,
  Dummy: 16,
  LineSingle: 17,
  LineRound: 18,
} as const;

export interface ParSystem {
  type: number;
  name: string;
  count: number;
  texture: string;
  model: string;
  range: Vec3;
  sizes: number[];
  angles: Vec3[];
  colors: Vec4[];
  billboard: boolean;
  srcBlend: number;
  destBlend: number;
  minFilter: number;
  magFilter: number;
  life: number;
  velocity: number;
  dir: Vec3;
  accel: Vec3;
  step: number;
  modelRange: boolean;
  offset: Vec3;
  delay: number;
  playTime: number;
  path: { velocity: number; points: Vec3[] } | null;
  shade: boolean;
  hitEffect: string;
  points: Vec3[];
  random: number;
  modelDir: boolean;
  /** Each particle runs its own copy of the effect. */
  individual: boolean;
}

export interface ParStrip {
  maxLength: number;
  dummies: [number, number];
  color: Vec4;
  life: number;
  step: number;
  texture: string;
  srcBlend: number;
  destBlend: number;
}

export interface ParModel {
  id: number;
  velocity: number;
  playType: number;
  pose: number;
  srcBlend: number;
  destBlend: number;
  color: Vec4;
}

export interface Par {
  version: number;
  name: string;
  length: number;
  systems: ParSystem[];
  strips: ParStrip[];
  models: ParModel[];
}

export function parsePar(bytes: Uint8Array): Par {
  const r = new Reader(bytes);
  const version = r.u32();
  if (version < 2 || version > 15) throw new Error(`unknown particle version ${version}`);
  const name = r.str(32);
  const count = limit(r.i32(), 256, 'particle system count');
  const length = version >= 3 ? r.f32() : 0;
  const systems = times(count, () => {
    const s = readSystem(r, version);
    if (version < 6) s.playTime = length;
    return s;
  });
  const strips =
    version >= 7
      ? times(
          limit(r.i32(), 64, 'strip count'),
          (): ParStrip => ({
            maxLength: r.i32(),
            dummies: [r.i32(), r.i32()],
            color: vec4(r),
            life: r.f32(),
            step: r.f32(),
            texture: bareTexture(r.str(32)),
            srcBlend: r.i32(),
            destBlend: r.i32(),
          }),
        )
      : [];
  const models =
    version >= 8
      ? times(
          limit(r.i32(), 64, 'model count'),
          (): ParModel => ({
            id: r.i32(),
            velocity: r.f32(),
            playType: r.i32(),
            pose: r.i32(),
            srcBlend: r.i32(),
            destBlend: r.i32(),
            color: vec4(r),
          }),
        )
      : [];
  return { version, name, length, systems, strips, models };
}

function readSystem(r: Reader, version: number): ParSystem {
  const type = r.i32();
  const name = r.str(32);
  const count = limit(r.i32(), 5000, 'particle count');
  const texture = bareTexture(r.str(32));
  const model = r.str(32);
  const range = vec3(r);
  const keys = limit(r.u16(), 1000, 'key count');
  const s: ParSystem = {
    type,
    name,
    count,
    texture,
    model,
    range,
    sizes: times(keys, () => r.f32()),
    angles: times(keys, () => vec3(r)),
    colors: times(keys, () => vec4(r)),
    billboard: r.bool(),
    srcBlend: r.i32(),
    destBlend: r.i32(),
    minFilter: r.i32(),
    magFilter: r.i32(),
    life: r.f32(),
    velocity: r.f32(),
    dir: vec3(r),
    accel: vec3(r),
    step: r.f32(),
    modelRange: false,
    offset: [0, 0, 0],
    delay: 0,
    playTime: 0,
    path: null,
    shade: false,
    hitEffect: '',
    points: [],
    random: type === PartType.Snow || type === PartType.Fire || type === PartType.Dummy ? 4 : 2,
    modelDir: false,
    individual: false,
  };
  if (version > 3) {
    s.modelRange = r.bool();
    r.skip(32);
  }
  if (version > 4) s.offset = vec3(r);
  if (version > 5) {
    s.delay = r.f32();
    s.playTime = r.f32();
  }
  if (version > 8 && r.bool()) {
    const n = limit(r.i32(), 200, 'path length');
    const velocity = r.f32();
    s.path = { velocity, points: times(n, () => vec3(r)) };
    r.skip(Math.max(0, n - 1) * 24); // directions and distances, derived from the points
  }
  if (version > 9) s.shade = r.bool();
  if (version > 10) s.hitEffect = r.str(32);
  if (version > 11 && s.modelRange) s.points = times(r.u16(), () => vec3(r));
  if (version > 12) s.random = r.i32();
  if (version > 13) s.modelDir = r.bool();
  if (version > 14) s.individual = r.bool();
  return s;
}
