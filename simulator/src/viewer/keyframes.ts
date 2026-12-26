import * as THREE from 'three';
import { type Eff, EffType, type EffPart, type Vec3, type Vec4 } from '../formats/effect.ts';
import type { BatchSet, Rgba } from './batch.ts';
import { isTube, type Shape, tube } from './shapes.ts';

const euler = new THREE.Euler();

/** D3DXMatrixRotationYawPitchRoll(yaw = y, pitch = x, roll = z). */
export const yawPitchRoll = (out: THREE.Matrix4, x: number, y: number, z: number) =>
  out.makeRotationFromEuler(euler.set(x, y, z, 'YXZ'));

const rx = new THREE.Matrix4();
/** The engine's `RotatingXZ`: about X first, then about Z. */
export const rotationXZ = (out: THREE.Matrix4, x: number, z: number) => out.makeRotationZ(z).multiply(rx.makeRotationX(x));

/** The engine's `GetDirRotation`: angles that turn +Y into a direction. */
export function directionAngles(d: THREE.Vector3): [number, number] {
  const x = d.z === 0 ? 0 : Math.asin(THREE.MathUtils.clamp(d.z / d.length(), -1, 1));
  if (d.x === 0 && d.y === 0) return [x, 0];
  const z = Math.acos(THREE.MathUtils.clamp(d.y / Math.hypot(d.x, d.y), -1, 1));
  return [x, d.x >= 0 ? -z : z];
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec3, b: Vec3, t: number, out: THREE.Vector3) => out.set(mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t));

export interface FrameContext {
  /** Turns the XY plane towards the viewer, in game axes. */
  billboard: THREE.Matrix4;
  batches: BatchSet;
}

interface PartState {
  part: EffPart;
  shape: Shape | null;
  playing: boolean;
  frame: number;
  time: number;
  size: THREE.Vector3;
  angle: THREE.Vector3;
  position: THREE.Vector3;
  color: Vec4;
  uv: ArrayLike<number>;
  uvIndex: number;
  uvTime: number;
  spin: number;
}

/** One running `.eff`: port of `CMPModelEff` + `CEffectCortrol` (MPModelEff.cpp). */
export class Keyframes {
  readonly rotation = new THREE.Matrix4();
  readonly scale = new THREE.Vector3(1, 1, 1);
  readonly position = new THREE.Vector3();
  readonly angles = new THREE.Vector3();
  playing = false;
  loop = true;
  private readonly eff: Eff;
  private readonly states: PartState[];
  private bone: THREE.Matrix4 | null = null;
  private spin = 0;
  private clock = 0;
  /** Time since the last picture. The client turns spinning parts once per copy it draws. */
  private dt = 0;
  private drawn = false;
  private readonly axis: THREE.Vector3;
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly outer = new THREE.Matrix4();

  constructor(eff: Eff, shapes: Map<string, Shape>) {
    this.eff = eff;
    this.axis = new THREE.Vector3(...eff.rotationAxis);
    this.states = eff.parts.map((part) => ({
      part,
      shape: isTube(part.model) ? tube(part.cylinder, part.model === 'cone') : (shapes.get(part.model) ?? null),
      playing: false,
      frame: 0,
      time: 0,
      size: new THREE.Vector3(...(part.sizes[0] ?? [1, 1, 1])),
      // Pictures that face the viewer ignore their angle keys.
      angle: part.billboard ? new THREE.Vector3() : new THREE.Vector3(...(part.angles[0] ?? [0, 0, 0])),
      position: new THREE.Vector3(...(part.positions[0] ?? [0, 0, 0])),
      color: [...(part.colors[0] ?? [1, 1, 1, 1])],
      uv: [],
      uvIndex: 0,
      uvTime: 0,
      spin: 0,
    }));
  }

  play(loop: boolean) {
    this.playing = true;
    this.loop = loop;
    for (const s of this.states) this.restart(s, true);
  }

  private restart(s: PartState, playing: boolean) {
    s.playing = playing;
    s.time = s.uvTime = 0;
    s.frame = s.uvIndex = 0;
  }

  /** Follow a bone completely, or null for a free position. */
  bind(bone: THREE.Matrix4 | null) {
    this.bone = bone;
  }

  setAlpha(a: number) {
    for (const s of this.states) s.color[3] = a;
  }

  turn(x: number, y: number, z: number) {
    // The engine leaves the last rotation in place when an angle is exactly zero.
    if (x) this.angles.x = x;
    if (y) this.angles.y = y;
    if (z) this.angles.z = z;
    if (x || y || z) yawPitchRoll(this.rotation, this.angles.x, this.angles.y, this.angles.z);
  }

  update(dt: number) {
    if (!this.playing) return;
    if (this.drawn) this.dt = 0;
    this.drawn = false;
    this.dt += dt;
    this.clock += dt;
    for (const s of this.states) {
      if (!s.playing) continue;
      const p = s.part;
      const n = p.times.length;
      s.time += dt;
      if (s.time >= p.times[s.frame]) {
        s.frame++;
        if (s.frame >= n) {
          this.restart(s, false);
          if (!this.states.some((o) => o.playing)) {
            if (this.loop) this.play(true);
            else {
              this.playing = false;
              return;
            }
          }
          continue;
        }
        s.time = 0;
      }
      const next = s.frame === n - 1 ? 0 : s.frame + 1;
      const t = p.times[s.frame] > 0 ? s.time / p.times[s.frame] : 0;
      mix3(p.sizes[s.frame], p.sizes[next], t, s.size);
      if (!p.billboard) mix3(p.angles[s.frame], p.angles[next], t, s.angle);
      mix3(p.positions[s.frame], p.positions[next], t, s.position);
      for (let k = 0; k < 4; k++) s.color[k] = mix(p.colors[s.frame][k], p.colors[next][k], t);
      if (p.cylinderKeys?.length === n && isTube(p.model)) {
        const a = p.cylinderKeys[s.frame];
        const b = p.cylinderKeys[next];
        s.shape = tube({ segments: a.segments, height: mix(a.height, b.height, t), top: mix(a.top, b.top, t), bottom: mix(a.bottom, b.bottom, t) });
      }
      this.animateTexture(s, dt);
    }
  }

  private animateTexture(s: PartState, dt: number) {
    const p = s.part;
    const step = (count: number, each: number) => {
      s.uvTime += dt;
      if (s.uvTime >= each) {
        s.uvTime = 0;
        s.uvIndex = (s.uvIndex + 1) % count;
      }
    };
    if (p.type === EffType.ModelUV && p.uvKeys.length > 1) {
      step(p.uvKeys.length, p.uvTime);
      const a = p.uvKeys[s.uvIndex];
      const b = p.uvKeys[(s.uvIndex + 1) % p.uvKeys.length];
      const t = p.uvTime > 0 ? s.uvTime / p.uvTime : 0;
      s.uv = a.map((v, i) => mix(v, b[i] ?? v, t));
    } else if (p.type === EffType.ModelUV && p.uvKeys.length === 1) s.uv = p.uvKeys[0];
    else if (p.type === EffType.ModelTexture && p.texKeys.length) {
      if (p.texKeys.length > 1) step(p.texKeys.length, p.texTime);
      s.uv = p.texKeys[Math.min(s.uvIndex, p.texKeys.length - 1)];
    } else if (p.type === EffType.FrameTex && p.frameTextures.length > 1) step(p.frameTextures.length, p.frameTime);
  }

  draw(ctx: FrameContext) {
    if (!this.playing) return;
    // Scale, then own spin, then the direction, then the place.
    this.outer.makeTranslation(this.position.x, this.position.y, this.position.z).multiply(this.rotation);
    if (this.eff.rotating) {
      this.spin = (this.spin + this.eff.rotationSpeed * this.dt) % (Math.PI * 2);
      this.outer.multiply(this.t.makeRotationAxis(this.axis, this.spin));
    }
    this.outer.scale(this.scale);
    for (const s of this.states) {
      if (!s.playing || !s.shape) continue;
      const p = s.part;
      yawPitchRoll(this.m, s.angle.x, s.angle.y, s.angle.z);
      if (p.rotates) {
        s.spin = (s.spin + p.rotation[3] * this.dt) % (Math.PI * 2);
        this.m.premultiply(this.t.makeRotationAxis(new THREE.Vector3(p.rotation[0], p.rotation[1], p.rotation[2]).normalize(), s.spin));
      }
      this.m.scale(s.size).setPosition(s.position);
      this.m.premultiply(this.outer);
      const model = s.shape.texture !== undefined;
      if (p.billboard && !model) {
        const { elements: e } = this.m;
        const at = [e[12], e[13], e[14]];
        // Without this flag the engine drops rotation and size: the picture keeps its unit size.
        if (!p.rotateBoard) this.m.identity();
        this.m.setPosition(0, 0, 0).premultiply(ctx.billboard);
        if (this.bone) this.m.copyPosition(this.bone);
        else this.m.setPosition(at[0], at[1], at[2]);
      } else if (this.bone) this.m.premultiply(this.bone);
      if (s.shape.matrixAt) this.m.multiply(s.shape.matrixAt(this.clock));
      const texture = (p.type === EffType.FrameTex ? p.frameTextures[s.uvIndex] : p.texture) || s.shape.texture || '';
      if (!texture) continue;
      const uv = s.uv.length === s.shape.uvs.length && !model ? s.uv : s.shape.uvs;
      ctx.batches.get(texture, p.srcBlend, p.destBlend, p.alpha, model, p.alpha ? s.shape.side : undefined).add(s.shape, uv, this.m, s.color as Rgba);
    }
    this.drawn = true;
  }
}
