import * as THREE from 'three';
import { type ParStrip, type ParSystem, PartType, type Vec3 } from '../formats/effect.ts';
import type { EffectBundle } from '../effect-meta.ts';
import type { BatchSet, Rgba } from './batch.ts';
import { directionAngles, type FrameContext, Keyframes, rotationXZ, yawPitchRoll } from './keyframes.ts';
import type { Shape } from './shapes.ts';

/** The particle code moves by whole frames, so it runs at the client's 60 frames per second. */
export const TICK = 1 / 60;

const rand = (n: number) => (n >= 1 ? Math.floor(Math.random() * Math.floor(n)) : 0);
/** The engine's `Randf(max)`: a whole random part plus a random fraction. */
const randf = (v: number) => {
  if (v === 0) return 0;
  if (v === 1) return Math.random();
  if (Math.abs(v) < 1) return Math.random() * Math.abs(v);
  return Math.sign(v) * rand(Math.abs(v)) + Math.random();
};
const between = (a: number, b: number) => (a === b ? b : a + randf(b - a));
const flip = () => (Math.random() < 0.5 ? 1 : -1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const TWO_PI = Math.PI * 2;

class Particle {
  readonly pos = new THREE.Vector3();
  /** Meaning depends on the system: direction, speed, centre or start. */
  readonly old = new THREE.Vector3();
  readonly accel = new THREE.Vector3();
  readonly angle = new THREE.Vector3();
  readonly color: [number, number, number, number] = [0, 0, 0, 0];
  live = false;
  life = 0;
  time = 0;
  frame = 0;
  frameTime = 0;
  size = 0;
  spin = 0;
  bone: THREE.Matrix4 | null = null;
}

/** Walks the path that some systems follow (`CEffPath`). */
class Path {
  readonly current = new THREE.Vector3();
  ended = false;
  private index = 0;
  private distance = 0;
  private readonly points: THREE.Vector3[];
  private readonly velocity: number;

  constructor(points: Vec3[], velocity: number) {
    this.points = points.map((p) => new THREE.Vector3(...p));
    this.velocity = velocity;
    this.reset();
  }

  reset() {
    this.index = 0;
    this.distance = 0;
    if (this.points[0]) this.current.copy(this.points[0]);
  }

  move(dt: number) {
    const n = this.points.length;
    if (n < 2) return;
    this.ended = false;
    this.distance += this.velocity * dt;
    for (let guard = 0; guard < n * 2; guard++) {
      const length = this.points[this.index].distanceTo(this.points[this.index + 1]);
      if (this.distance < length || length === 0) break;
      this.distance -= length;
      if (++this.index >= n - 1) {
        this.index = 0;
        this.ended = true;
      }
    }
    const a = this.points[this.index];
    const b = this.points[this.index + 1];
    const length = a.distanceTo(b);
    this.current.lerpVectors(a, b, length > 0 ? this.distance / length : 0);
  }

  /** From the end point of the last leg to the current place. */
  heading(out: THREE.Vector3) {
    return out.copy(this.current).sub(this.points[Math.max(this.index - 1, 0)]);
  }

  get end() {
    return this.points[this.points.length - 1];
  }
}

export type Spawn = (file: string, at: THREE.Vector3) => void;

/** One particle system: port of `CMPPartSys` (MPParticleSys.cpp). */
export class ParticleSystem {
  playing = false;
  private readonly def: ParSystem;
  private readonly eff: Keyframes | null;
  private readonly shape: Shape | null;
  private readonly sizes: number[];
  private readonly range: THREE.Vector3;
  private readonly offset: THREE.Vector3;
  private readonly dir: THREE.Vector3;
  private readonly accel: THREE.Vector3;
  private readonly pos = new THREE.Vector3();
  private readonly saved = new THREE.Vector3();
  private readonly facing: [number, number] = [0, 0];
  private readonly particles: Particle[];
  private readonly path: Path | null;
  private bone: THREE.Matrix4 | null = null;
  private readonly boneMatrix = new THREE.Matrix4();
  private clock = 0;
  private playClock = 0;
  private playTime: number;
  private stopped = true;
  private loop = true;
  private deaths = 0;
  private created = false;
  private readonly spawn: Spawn;
  readonly scale = new THREE.Vector3(1, 1, 1);
  /** Replaces the opacity of every colour key (`CMPPartSys::SetAlpha`). */
  alpha: number | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();

  constructor(def: ParSystem, bundle: EffectBundle, shapes: Map<string, Shape>, spawn: Spawn, size = 1) {
    this.def = def;
    this.spawn = spawn;
    const eff = bundle.effs[def.model.toLowerCase()];
    this.eff = eff ? new Keyframes(eff, shapes) : null;
    this.shape = eff ? null : (shapes.get(def.model.toLowerCase()) ?? null);
    this.sizes = def.sizes.map((s) => s * size);
    this.range = new THREE.Vector3(...def.range).multiplyScalar(size);
    this.offset = new THREE.Vector3(...def.offset);
    this.dir = new THREE.Vector3(...def.dir);
    this.accel = new THREE.Vector3(...def.accel);
    this.playTime = def.playTime;
    this.path = def.path ? new Path(def.path.points, def.path.velocity) : null;
    const single = def.type === PartType.Model || def.type === PartType.Strip || def.type === PartType.Arrow || def.type === PartType.Shade;
    const count = single ? 1 : Math.max(1, Math.floor(def.count * size));
    this.particles = Array.from({ length: count }, () => new Particle());
    if (def.modelDir) this.dir.set(0, 0, 0);
  }

  private get burst() {
    const t = this.def.type;
    return t === PartType.Blast || t === PartType.Blast2 || t === PartType.Blast3;
  }

  play(loop: boolean) {
    const { type, delay } = this.def;
    this.playing = true;
    this.stopped = false;
    this.loop = loop;
    if (loop) this.playTime = 0;
    this.playClock = 0;
    this.clock = type === PartType.Ripple ? this.def.step : 0;
    this.deaths = 0;
    this.created = false;
    for (const p of this.particles) p.live = false;
    const once = type === PartType.Model || type === PartType.Strip || type === PartType.Arrow;
    this.eff?.play(once ? loop : true);
    if (this.burst) {
      if (delay <= 0) this.create();
    } else if (once || type === PartType.Shade) this.revive(this.particles[0]);
    else if (type === PartType.Round || type === PartType.Range) this.create();
    if (type === PartType.Range2) this.particles[0].life = 0;
  }

  stop() {
    switch (this.def.type) {
      case PartType.Snow:
      case PartType.Fire:
        if (this.stopped) return;
        this.deaths = this.particles.filter((p) => !p.live).length;
        this.stopped = true;
        if (this.deaths >= this.particles.length) this.playing = false;
        break;
      case PartType.Shrink:
        this.deaths = this.particles.filter((p) => !p.live).length;
        this.stopped = true;
        if (this.deaths >= this.particles.length) this.playing = false;
        break;
      default:
        this.playing = false;
    }
  }

  moveTo(p: THREE.Vector3) {
    this.pos.copy(p).addScaledVector(this.range, -0.5).add(this.offset);
    this.saved.copy(this.pos);
  }

  /** Follow an attachment point; which systems take its rotation is decided as in `BindingBone`. */
  bind(m: THREE.Matrix4) {
    const { type, billboard, modelDir } = this.def;
    const model = this.shape !== null;
    const turns = model
      ? this.shape!.texture !== undefined || type === PartType.Ripple
      : (type === PartType.Model || type === PartType.Strip) && !modelDir;
    if (billboard || !turns) {
      this.moveTo(this.v.setFromMatrixPosition(m));
      return;
    }
    this.bone = this.boneMatrix.copy(m);
    if (!model) {
      const e = this.bone.elements;
      e[12] += this.offset.x;
      e[13] += this.offset.y;
      e[14] += this.offset.z;
    }
  }

  /** Direction the owner faces; only systems marked for it care. */
  face(d: THREE.Vector3) {
    if (!this.def.modelDir) return;
    const { type } = this.def;
    if (type === PartType.Fire) this.dir.copy(d);
    if (this.eff && (type === PartType.Fire || type === PartType.Model || type === PartType.Strip)) {
      [this.facing[0], this.facing[1]] = directionAngles(d);
    }
  }

  private inRange(out: THREE.Vector3) {
    if (this.def.modelRange && this.def.points.length) return out.set(...this.def.points[rand(this.def.points.length)]).add(this.pos);
    return out.set(randf(this.range.x), randf(this.range.y), randf(this.range.z)).add(this.pos);
  }

  private revive(p: Particle, random = false) {
    const { life, random: spread } = this.def;
    p.live = true;
    p.life = random ? between(life / Math.max(1, spread), life) : life;
    // On the ground every colour key lasts the whole life (`_CreateShade`).
    p.frameTime = this.def.type === PartType.Shade ? p.life : p.life / this.sizes.length;
    p.time = 0;
    p.frame = 0;
  }

  /** Start all particles at once. */
  private create() {
    const { type, velocity } = this.def;
    const n = this.particles.length;
    this.created = true;
    this.deaths = 0;
    this.particles.forEach((p, i) => {
      const angle = (TWO_PI / n) * i;
      if (type === PartType.Blast) {
        p.old.set(randf(velocity) * this.dir.x * flip(), -randf(velocity) * this.dir.y * flip(), randf(velocity) * this.dir.z);
        p.accel.copy(this.accel);
        this.inRange(p.pos);
        this.revive(p, true);
      } else if (type === PartType.Blast3) {
        p.old.set(1, 1, -1).applyMatrix4(this.t.makeRotationZ(angle)).add(this.dir);
        p.pos.copy(this.pos);
        this.revive(p);
      } else if (type === PartType.Blast2) {
        p.old.set(0, 1, 0);
        p.pos.copy(this.pos);
        this.revive(p);
      } else if (type === PartType.Round) {
        p.old.set(0, this.range.y, 0).applyMatrix4(this.t.makeRotationZ(angle));
        this.revive(p);
      } else {
        p.old.set(randf(this.range.x), randf(this.range.y), randf(this.range.z));
        this.revive(p);
        p.color.fill(1);
      }
    });
  }

  /** Emit one particle when enough time has passed. The clock runs once per idle particle, as in the client. */
  private emit(p: Particle, dt: number) {
    const { type, velocity, step, random } = this.def;
    this.clock += dt;
    if (this.clock < step) return;
    this.clock = 0;
    if (type === PartType.Snow) {
      const low = velocity / Math.max(1, random);
      const speed = () => (random === 1 ? velocity : between(low, velocity));
      p.old.set(speed() * this.dir.x * flip(), speed() * this.dir.y * flip(), speed() * this.dir.z);
      if (p.old.z === 0) return;
      p.accel.copy(this.accel);
      this.inRange(p.pos);
      this.revive(p, true);
    } else if (type === PartType.Fire) {
      p.old.copy(this.dir).normalize();
      if (this.bone) this.pos.setFromMatrixPosition(this.bone);
      this.inRange(p.pos);
      this.revive(p, true);
      if (this.def.modelDir && this.eff) {
        // The client keeps the two facing angles where it later reads the direction.
        p.old.x = this.facing[0];
        p.old.y = this.facing[1];
      }
    } else if (type === PartType.Ripple) {
      this.inRange(p.pos);
      p.bone = this.bone ? this.bone.clone() : null;
      this.revive(p, true);
    } else if (type === PartType.Wind) {
      this.inRange(p.pos);
      p.old.copy(p.pos);
      p.accel.set(0, 0, 0);
      p.spin = 0;
      this.revive(p);
    } else if (type === PartType.Shrink) {
      p.old.copy(this.pos).addScaledVector(this.range, 0.5);
      this.inRange(p.pos);
      p.accel.copy(p.old).sub(p.pos).normalize();
      if (this.eff) [p.angle.x, p.angle.y] = directionAngles(p.accel);
      this.revive(p, true);
    } else if (type === PartType.Range2) {
      p.old.copy(this.dir).normalize();
      p.pos.set(randf(this.range.x), randf(this.range.y), this.range.z).add(this.pos);
      this.revive(p);
      p.color.fill(1);
      if (this.eff) rotationXZ(this.eff.rotation, ...directionAngles(p.old));
    }
  }

  /** Move to the current key; returns the interpolation, or -1 when the particle has died. */
  private advance(p: Particle, dt: number, wrap = false): number {
    const n = this.sizes.length;
    p.time += dt;
    if (p.time >= p.frameTime) {
      p.time = 0;
      if (++p.frame >= n) {
        p.live = false;
        return -1;
      }
    }
    const a = p.frame;
    const b = a === n - 1 ? (wrap ? 0 : a) : a + 1;
    const t = p.frameTime > 0 ? p.time / p.frameTime : 0;
    p.size = lerp(this.sizes[a], this.sizes[b], t);
    const { colors, angles } = this.def;
    for (let k = 0; k < 4; k++) p.color[k] = lerp(colors[a][k], colors[b][k], t);
    if (this.alpha !== null) p.color[3] = this.alpha;
    if (this.def.type !== PartType.Shrink) {
      p.angle.set(lerp(angles[a][0], angles[b][0], t), lerp(angles[a][1], angles[b][1], t), lerp(angles[a][2], angles[b][2], t));
    }
    return t;
  }

  update(dt: number) {
    if (!this.playing) return;
    const { delay, type, velocity } = this.def;
    const waiting = delay > 0 && this.playClock < delay;
    if (this.playTime > 0 && this.playClock >= this.playTime) {
      this.stop();
      if (!this.playing) return;
    }
    if (delay > 0 || this.playTime > 0) this.playClock += dt;
    if (waiting) return;
    if (this.burst && !this.created) this.create();
    if (this.path) {
      this.path.move(dt);
      this.pos.copy(this.saved).add(this.path.current);
    }
    this.eff?.update(dt);

    const first = this.particles[0];
    switch (type) {
      case PartType.Model:
      case PartType.Arrow:
      case PartType.Strip:
      case PartType.Shade:
        first.pos.copy(this.pos);
        if (type === PartType.Model || type === PartType.Arrow) first.pos.addScaledVector(this.range, 0.5);
        if (type === PartType.Strip) {
          first.size = this.sizes[0];
          first.angle.set(...this.def.angles[0]);
          first.color.splice(0, 4, ...this.def.colors[0]);
          if (this.alpha !== null) first.color[3] = this.alpha;
        } else if (this.advance(first, dt) < 0) {
          if (type === PartType.Shade) this.playing = false;
          else this.revive(first);
          return;
        }
        if (type !== PartType.Shade && this.eff && !this.eff.playing) this.playing = false;
        return;
      case PartType.Round: {
        this.clock = (this.clock + velocity * dt) % TWO_PI;
        this.t.makeRotationZ(this.clock);
        for (const p of this.particles) {
          if (this.advance(p, dt, true) < 0) this.revive(p);
          p.pos.copy(p.old).applyMatrix4(this.t).add(this.pos).addScaledVector(this.range, 0.5);
        }
        return;
      }
      case PartType.Range:
        this.moveRange();
        return;
      case PartType.Range2:
        first.life += dt;
        if (first.life > this.def.life) this.stopped = true;
        break;
      case PartType.Fire:
        if (!this.stopped && this.def.hitEffect && (this.path?.ended ?? this.pos.z <= 0.1)) {
          this.v.copy(this.pos).setZ(0.1);
          this.stop();
          this.spawn(this.def.hitEffect, this.v);
          if (!this.playing) return;
        }
        break;
    }

    for (const p of this.particles) {
      if (!p.live) {
        if (!this.burst && !this.stopped) this.emit(p, dt);
        continue;
      }
      if (type === PartType.Range2) {
        p.pos.addScaledVector(p.old, velocity * dt);
        p.size = this.sizes[0];
        if (p.pos.z < 0 || p.pos.z > 50) {
          p.live = false;
          if (this.def.hitEffect) this.spawn(this.def.hitEffect, this.v.copy(p.pos).setZ(0));
        }
        continue;
      }
      if (this.advance(p, dt) < 0) {
        this.died();
        if (!this.playing) return;
        continue;
      }
      switch (type) {
        case PartType.Snow:
          p.pos.addScaledVector(p.old, dt).addScaledVector(p.accel, dt * flip());
          break;
        case PartType.Fire:
          p.pos.addScaledVector(p.old, velocity * dt).addScaledVector(this.accel, dt * flip());
          break;
        case PartType.Blast:
          p.pos.addScaledVector(p.old, dt);
          p.old.addScaledVector(p.accel, dt);
          break;
        case PartType.Blast2:
        case PartType.Blast3:
          p.pos.addScaledVector(p.old, velocity * dt);
          p.old.addScaledVector(this.accel, dt);
          break;
        case PartType.Wind:
          p.accel.y += this.dir.y * dt;
          p.accel.z += this.dir.z * dt;
          p.spin = (p.spin + velocity * dt) % TWO_PI;
          p.pos.copy(p.accel).applyMatrix4(this.t.makeRotationZ(p.spin)).add(p.old);
          break;
        case PartType.Shrink:
          p.pos.addScaledVector(p.accel, velocity * dt);
          if (p.pos.distanceToSquared(p.old) < 0.25) {
            p.live = false;
            this.died();
          }
          break;
      }
    }
    if (type === PartType.Range2 && this.stopped && !this.particles.some((p) => p.live)) this.playing = false;
  }

  /** A particle has come to its end: count, start over, or finish. */
  private died() {
    if (this.burst) {
      if (++this.deaths < this.particles.length) return;
      if (this.loop) this.create();
      else this.playing = false;
    } else if (this.stopped && ++this.deaths >= this.particles.length) this.playing = false;
  }

  private moveRange() {
    if (this.eff && this.path) {
      if (this.def.life > 1 && this.path.ended) {
        if (++this.deaths >= Math.floor(this.def.life)) {
          this.playing = false;
          return;
        }
        const deaths = this.deaths;
        this.create();
        this.deaths = deaths;
        this.path.reset();
        return;
      }
      this.path.heading(this.v).normalize();
      rotationXZ(this.eff.rotation, ...directionAngles(this.v));
    }
    for (const p of this.particles) {
      p.pos.copy(p.old).add(this.pos);
      p.size = this.sizes[0];
    }
  }

  draw(ctx: FrameContext) {
    if (!this.playing || (this.def.delay > 0 && this.playClock < this.def.delay)) return;
    const { type, billboard, modelDir } = this.def;
    if (type === PartType.Shade) {
      const p = this.particles[0];
      this.m.makeScale(this.sizes[0], this.sizes[0], 1).setPosition(p.pos.x, p.pos.y, 0.02);
      const shape = SHADE;
      if (this.def.texture) ctx.batches.get(this.def.texture, this.def.srcBlend, this.def.destBlend, true, false).add(shape, shape.uvs, this.m, p.color);
      return;
    }
    const eff = this.eff;
    if (!eff) {
      const texture = this.def.texture || this.shape?.texture;
      if (!this.shape || !texture) return;
      const batch = ctx.batches.get(texture, this.def.srcBlend, this.def.destBlend, true, this.shape.texture !== undefined);
      for (const p of this.particles) {
        if (!p.live) continue;
        this.m.makeScale(p.size, p.size, p.size).setPosition(p.pos);
        if (type === PartType.Ripple && p.bone) this.m.copy(p.bone).scale(this.v.setScalar(p.size));
        else if (billboard) this.m.multiply(ctx.billboard);
        else if (type !== PartType.Ripple && type !== PartType.Wind) {
          this.m.multiply(yawPitchRoll(this.t, p.angle.x, p.angle.y, p.angle.z));
          if (this.bone && (type === PartType.Model || type === PartType.Strip)) this.m.premultiply(this.bone);
        }
        if (this.shape.matrixAt) this.m.multiply(this.shape.matrixAt(this.playClock));
        batch.add(this.shape, this.shape.uvs, this.m, p.color as Rgba);
      }
      return;
    }
    for (const p of this.particles) {
      if (!p.live) continue;
      eff.scale.copy(this.scale).multiplyScalar(p.size);
      if (type === PartType.Arrow || type === PartType.Shrink) {
        eff.bind(null);
        eff.position.copy(p.pos);
        if (type === PartType.Shrink) rotationXZ(eff.rotation, p.angle.x, p.angle.y);
      } else if (this.bone) {
        eff.position.set(0, 0, 0);
        const identity = type === PartType.Snow || type === PartType.Blast || type === PartType.Blast2 || type === PartType.Round;
        eff.bind(identity ? IDENTITY : this.bone);
      } else if (billboard) {
        eff.position.set(0, 0, 0);
        eff.bind(this.m.copy(ctx.billboard).setPosition(p.pos));
      } else {
        eff.bind(null);
        eff.position.copy(p.pos);
        if (modelDir) eff.rotation.identity();
        eff.turn(p.angle.x, p.angle.y, p.angle.z);
        if (modelDir) {
          const [x, z] = type === PartType.Model || type === PartType.Strip ? this.facing : [p.old.x, p.old.y];
          eff.rotation.premultiply(rotationXZ(this.t, x, z));
        }
      }
      if (p.color[3] < 1) eff.setAlpha(p.color[3]);
      eff.draw(ctx);
    }
  }
}

const IDENTITY = new THREE.Matrix4();
const SHADE: Shape = {
  positions: Float32Array.from([-0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0]),
  uvs: Float32Array.from([0, 1, 0, 0, 1, 0, 1, 1]),
  indices: [0, 1, 2, 0, 2, 3],
};

/** Ribbon between two moving attachment points (`CMPStrip`). */
export class Ribbon {
  private readonly def: ParStrip;
  private readonly track: { a: THREE.Vector3; b: THREE.Vector3; age: number }[] = [];
  private clock = 0;
  private samples = 0;
  private loop = false;
  playing = false;

  constructor(def: ParStrip) {
    this.def = def;
  }

  play(loop: boolean) {
    this.loop = loop;
    this.track.length = 0;
    this.samples = 0;
    this.clock = 0;
    this.playing = true;
  }

  update(dt: number, point: (id: number, out: THREE.Matrix4) => boolean) {
    if (!this.playing) return;
    for (const t of this.track) t.age += dt;
    while (this.track.length && this.track[0].age > this.def.life) this.track.shift();
    this.clock += dt;
    if (this.track.length && this.clock <= this.def.step) return;
    this.clock = 0;
    // A trail that does not repeat is over when its vertices, two for each sample, are used up.
    if (!this.loop && this.samples * 2 >= this.def.maxLength) {
      this.playing = false;
      return;
    }
    const m1 = new THREE.Matrix4();
    const m2 = new THREE.Matrix4();
    if (!point(this.def.dummies[0], m1) || !point(this.def.dummies[1], m2)) return;
    this.track.push({ a: new THREE.Vector3().setFromMatrixPosition(m1), b: new THREE.Vector3().setFromMatrixPosition(m2), age: 0 });
    this.samples++;
  }

  draw(batches: BatchSet) {
    if (!this.playing || this.track.length < 2 || !this.def.texture) return;
    const batch = batches.get(this.def.texture, this.def.srcBlend, this.def.destBlend, true, false);
    const [r, g, b] = this.def.color;
    for (let i = 1; i < this.track.length; i++) {
      const p = this.track[i - 1];
      const q = this.track[i];
      const positions = Float32Array.from([...p.a.toArray(), ...p.b.toArray(), ...q.b.toArray(), ...q.a.toArray()]);
      // The client counts the picture on by one with every segment and does not repeat it: the first shows it, the rest its edge.
      const uvs = i === 1 && this.samples === this.track.length ? RIBBON_UV : RIBBON_EDGE;
      const shape: Shape = { positions, uvs, indices: SHADE.indices };
      // One alpha per segment: the client fades each sample point, segments are short enough.
      const alpha = Math.max(0, 1 - (p.age + q.age) / 2 / Math.max(this.def.life, 1e-3));
      batch.add(shape, uvs, IDENTITY, [r, g, b, alpha]);
    }
  }
}
const RIBBON_UV = Float32Array.from([0, 1, 0, 0, 1, 0, 1, 1]);
const RIBBON_EDGE = Float32Array.from([1, 1, 1, 0, 1, 0, 1, 1]);
