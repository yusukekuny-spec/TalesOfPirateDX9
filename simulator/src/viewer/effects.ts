import * as THREE from 'three';
import type { EffectInfo, GameData, MagicSingle } from '../data.ts';
import type { EffectBundle } from '../effect-meta.ts';
import { loadClamped, loadEffect, loadTexture } from './assets.ts';
import { BatchSet } from './batch.ts';
import { directionAngles, type FrameContext, Keyframes, rotationXZ } from './keyframes.ts';
import { ParticleSystem, Ribbon, TICK } from './particles.ts';
import { loadShape, type Shape } from './shapes.ts';

/** Gives an attachment point's matrix in game axes, false when it does not exist. */
export type PointSource = (id: number, out: THREE.Matrix4) => boolean;

async function prepare(bundle: EffectBundle): Promise<Map<string, Shape>> {
  const names = new Set<string>();
  for (const eff of Object.values(bundle.effs)) for (const p of eff.parts) names.add(p.model);
  for (const s of bundle.par?.systems ?? []) if (!bundle.effs[s.model]) names.add(s.model.toLowerCase());
  const shapes = new Map<string, Shape>();
  await Promise.all(
    [...names].map(async (n) => {
      const shape = await loadShape(n);
      if (shape) shapes.set(n, shape);
    }),
  );
  return shapes;
}

/** Seconds after which an effect that was started once is ended: a few files hold emitters without an end. */
const LONGEST = 10;

/** A running particle file: port of `CMPPartCtrl`. */
class Controller {
  private left = Infinity;
  readonly systems: ParticleSystem[];
  readonly ribbons: Ribbon[];

  constructor(bundle: EffectBundle, shapes: Map<string, Shape>, spawn: (file: string, at: THREE.Vector3) => void, size = 1) {
    this.systems = (bundle.par?.systems ?? []).map((s) => new ParticleSystem(s, bundle, shapes, spawn, size));
    this.ribbons = (bundle.par?.strips ?? []).map((s) => new Ribbon(s));
  }

  play(loop: boolean) {
    this.left = loop ? Infinity : LONGEST;
    for (const s of this.systems) s.play(loop);
    for (const r of this.ribbons) r.play(loop);
  }

  get playing() {
    return this.systems.length ? this.systems.some((s) => s.playing) : this.ribbons.some((r) => r.playing);
  }

  stop() {
    for (const s of this.systems) s.stop();
    for (const r of this.ribbons) r.playing = false;
  }

  moveTo(p: THREE.Vector3) {
    for (const s of this.systems) s.moveTo(p);
  }

  bind(m: THREE.Matrix4) {
    for (const s of this.systems) s.bind(m);
  }

  face(d: THREE.Vector3) {
    for (const s of this.systems) s.face(d);
  }

  setScale(v: THREE.Vector3) {
    for (const s of this.systems) s.scale.copy(v);
  }

  setAlpha(a: number) {
    for (const s of this.systems) s.alpha = a;
  }

  update(dt: number, points: PointSource | null) {
    this.left -= dt;
    if (this.left <= 0) this.stop();
    for (const s of this.systems) s.update(dt);
    if (points) for (const r of this.ribbons) r.update(dt, points);
  }

  draw(ctx: FrameContext) {
    for (const s of this.systems) s.draw(ctx);
    for (const r of this.ribbons) r.draw(ctx.batches);
  }
}

export interface Running {
  /** False once the effect has ended. */
  alive: boolean;
  tick(dt: number): void;
  draw(ctx: FrameContext): void;
  stop(): void;
}

export interface AttachOptions {
  /** Attachment point on the owner; -1 puts the effect at the owner's feet. */
  point?: number;
  points: PointSource;
  /** Whose place and direction count; the middle of the scene when left out. */
  owner?: THREE.Object3D;
  /** Stay where the point was at the start. */
  still?: boolean;
  /** Overrides the table's "plays once". */
  loop?: boolean;
  scale?: THREE.Vector3;
  /** Factor for area effects that grow with the skill's range. */
  size?: number;
  /** Opacity of the whole effect. */
  alpha?: number;
}

const FORWARD = new THREE.Vector3(0, 1, 0);

/** An effect that stays with its owner. */
class Attached implements Running {
  alive = true;
  private readonly ctrl: Controller;
  private readonly o: AttachOptions;
  private readonly m = new THREE.Matrix4();
  private readonly origin = new THREE.Vector3();
  private readonly facing = new THREE.Vector3();

  constructor(ctrl: Controller, loop: boolean, o: AttachOptions) {
    this.ctrl = ctrl;
    this.o = o;
    if (o.scale) ctrl.setScale(o.scale);
    if (o.alpha !== undefined) ctrl.setAlpha(o.alpha);
    // Bursts are thrown out at once, so the place has to be known before.
    this.follow();
    ctrl.play(loop);
    this.follow();
  }

  private follow() {
    const { point = -1, points, owner } = this.o;
    this.facing.copy(FORWARD);
    this.origin.set(0, 0, 0);
    if (owner) {
      this.facing.applyQuaternion(owner.quaternion);
      this.origin.copy(owner.position);
    }
    this.ctrl.face(this.facing);
    if (point >= 0 && points(point, this.m)) this.ctrl.bind(this.m);
    else this.ctrl.moveTo(this.origin);
  }

  tick(dt: number) {
    if (!this.o.still) this.follow();
    this.ctrl.update(dt, this.o.points);
    if (!this.ctrl.playing) this.alive = false;
  }

  draw(ctx: FrameContext) {
    this.ctrl.draw(ctx);
  }

  stop() {
    this.ctrl.stop();
    this.alive = false;
  }
}

/** An effect at a fixed place. */
class Placed implements Running {
  alive = true;
  private readonly ctrl: Controller;

  constructor(ctrl: Controller, at: THREE.Vector3, loop = false, direction = FORWARD) {
    this.ctrl = ctrl;
    ctrl.face(direction);
    ctrl.moveTo(at);
    ctrl.play(loop);
  }

  tick(dt: number) {
    this.ctrl.update(dt, null);
    if (!this.ctrl.playing) this.alive = false;
  }

  draw(ctx: FrameContext) {
    this.ctrl.draw(ctx);
  }

  stop() {
    this.alive = false;
  }
}

const near = (a: THREE.Vector3, b: THREE.Vector3, r: number) => a.distanceToSquared(b) <= r * r;

interface FlightParts {
  models: Keyframes[];
  trails: Controller[];
  result: Controller | null;
}

/** A missile: port of `CMagicCtrl` (MPEffectCtrl.cpp) with the flight rules of EffectObj.cpp. */
class Flight implements Running {
  alive = true;
  private readonly parts: FlightParts;
  private readonly motion: number;
  private velocity: number;
  private wait: number;
  private readonly from: THREE.Vector3;
  private readonly target: THREE.Vector3;
  private readonly pos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly length: number;
  private travelled = 0;
  private landed = false;
  private onLand: (() => void) | null;
  private readonly arc: { centre: THREE.Vector3; radius: number };
  private shades = 1;
  private shadeClock = 0;
  private readonly v = new THREE.Vector3();

  /** `speed` in metres per second comes from the skill and replaces the one in the missile table (`SetVel`). */
  constructor(def: MagicSingle, parts: FlightParts, from: THREE.Vector3, target: THREE.Vector3, wait: number, distance: number, speed: number, onLand: () => void) {
    this.parts = parts;
    this.motion = def.motion;
    this.velocity = speed > 0 ? speed : def.velocity;
    this.wait = wait;
    this.onLand = onLand;
    this.from = from.clone();
    this.target = target.clone();
    if (def.motion === 5) this.target.z = from.z;
    this.pos.copy(from);
    this.dir.copy(this.target).sub(from);
    this.length = distance > 0 ? distance : this.dir.length();
    this.dir.normalize();
    const reach = from.distanceTo(target);
    const centre = from.clone().addScaledVector(this.dir, reach / 2);
    centre.z -= reach / 2;
    this.arc = { centre, radius: centre.distanceTo(from) };
    this.aim();
    for (const m of parts.models) {
      if (def.motion === 3) m.scale.setScalar(3);
      m.play(def.motion !== 5);
    }
    for (const t of parts.trails) t.play(true);
  }

  private aim() {
    const [x, z] = directionAngles(this.dir);
    for (const m of this.parts.models) rotationXZ(m.rotation, x, z);
  }

  private land() {
    if (this.landed) return;
    this.landed = true;
    this.onLand?.();
    this.onLand = null;
    const { result } = this.parts;
    if (result) {
      result.moveTo(this.pos);
      result.face(this.dir);
      result.play(false);
    } else this.alive = false;
  }

  stop() {
    this.alive = false;
  }

  tick(dt: number) {
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    if (this.landed) {
      this.parts.result?.update(dt, null);
      if (!this.parts.result?.playing) this.alive = false;
      return;
    }
    for (const m of this.parts.models) m.update(dt);
    for (const t of this.parts.trails) {
      t.moveTo(this.pos);
      t.update(dt, null);
    }
    this.fly(dt);
  }

  private fly(dt: number) {
    let step = this.velocity * dt;
    switch (this.motion) {
      case 2: {
        // Trace: the target of the simulator stands still, so the homing part has nothing to correct.
        step = Math.min(step, 1.5);
        if (this.length < 1 || step >= this.pos.distanceTo(this.target)) this.pos.copy(this.target);
        else this.pos.addScaledVector(this.dir, step);
        if (near(this.pos, this.target, 1)) this.land();
        return;
      }
      case 3:
        this.shadeClock += dt;
        if (this.shadeClock > 0.6) {
          this.shadeClock = 0;
          this.shades++;
        }
        this.pos.addScaledVector(this.dir, step);
        if (near(this.pos, this.target, 0.5) || this.pos.z < 0) {
          this.pos.copy(this.target);
          this.land();
        }
        this.travelled += step;
        if (this.travelled > this.length + 1) this.land();
        return;
      case 4: {
        this.travelled += step;
        this.v.copy(this.from).addScaledVector(this.dir, this.travelled).sub(this.arc.centre).normalize();
        this.pos.copy(this.arc.centre).addScaledVector(this.v, this.arc.radius);
        if (near(this.pos, this.target, 0.5) || this.travelled > this.length + 1) this.land();
        return;
      }
      case 5:
        if (!this.parts.models.some((m) => m.playing)) this.land();
        return;
      default:
        this.travelled += step;
        if (this.travelled > this.length) {
          if (this.motion !== 6) this.pos.copy(this.target);
          this.land();
          return;
        }
        this.pos.addScaledVector(this.dir, step);
        if (this.motion === 0 && this.pos.z < 0) this.land();
    }
  }

  draw(ctx: FrameContext) {
    if (this.wait > 0) return;
    if (this.landed) {
      this.parts.result?.draw(ctx);
      return;
    }
    for (const m of this.parts.models) {
      m.position.copy(this.pos);
      m.draw(ctx);
    }
    if (this.motion === 3) this.drawShades(ctx);
    for (const t of this.parts.trails) t.draw(ctx);
  }

  /** Fading copies behind the missile. */
  private drawShades(ctx: FrameContext) {
    this.v.copy(this.pos);
    for (let n = 1; n <= this.shades; n++) {
      this.v.addScaledVector(this.dir, -0.5);
      for (const m of this.parts.models) {
        m.setAlpha(1 - n / this.shades);
        m.position.copy(this.v);
        m.draw(ctx);
      }
    }
    for (const m of this.parts.models) m.setAlpha(1);
  }
}

/** Attachment point in the effect table that means: put it there once, do not follow (`setFollowObj`). */
const PLACED_ONCE = -2;
/** Flying speed of effects that are not in the missile tables. */
const PLAIN_SPEED = 10;

/** Creates and runs all effects of the scene. */
export class EffectPlayer {
  readonly batches = new BatchSet();
  private readonly running = new Set<Running>();
  private readonly infos: Map<number, EffectInfo>;
  private readonly singles: Map<number, MagicSingle>;
  private readonly data: GameData;
  private rest = 0;
  private readonly ctx: FrameContext;

  constructor(data: GameData) {
    this.data = data;
    this.infos = new Map(data.effects.map((e) => [e.id, e]));
    this.singles = new Map(data.magicSingles.map((m) => [m.id, m]));
    this.ctx = { billboard: new THREE.Matrix4(), batches: this.batches };
  }

  get count() {
    return this.running.size;
  }

  has(id: number) {
    return this.infos.has(id) || id >= 1000;
  }

  private spawn = (file: string, at: THREE.Vector3) => {
    const place = at.clone();
    const name = file.toLowerCase();
    void this.controller(name.endsWith('.par') ? name : `${name}.par`).then((c) => c && this.running.add(new Placed(c, place)));
  };

  private async controller(file: string, size = 1): Promise<Controller | null> {
    const bundle = await loadEffect(file).catch(() => null);
    if (!bundle) return null;
    return new Controller(bundle, await prepare(bundle), this.spawn, size);
  }

  /** Load the files and pictures of an effect or missile, so that it starts at once when it is needed. */
  async preload(id: number): Promise<void> {
    if (id <= 0) return;
    if (id >= 2000) {
      const group = this.data.magicGroups.find((g) => g.id === id - 2000);
      await Promise.all((group?.types ?? []).map((t) => this.preload(t + 1000)));
      return;
    }
    const single = id >= 1000 ? this.singles.get(id - 1000) : undefined;
    const files = single ? [...single.models, ...single.particles.map((p) => p.file), single.result] : [this.infos.get(id)?.file ?? ''];
    await Promise.all(
      files.filter(Boolean).map(async (file) => {
        const bundle = await loadEffect(file).catch(() => null);
        if (!bundle) return;
        const textures = [
          ...(bundle.par?.systems ?? []).map((s) => s.texture),
          ...(bundle.par?.strips ?? []).map((s) => s.texture),
          ...Object.values(bundle.effs).flatMap((e) => e.parts.flatMap((p) => [p.texture, ...p.frameTextures])),
        ];
        await Promise.all([prepare(bundle), ...textures.filter(Boolean).flatMap((t) => [loadClamped(t), loadTexture(t)].map((p) => p.catch(() => null)))]);
      }),
    );
  }

  /** Does an effect repeat until it is taken away? Rule of `CMagicEff::Create`. */
  private loops(info: EffectInfo) {
    const once = (info.id >= 100 && info.id < 400) || (info.id >= 800 && info.id < 1000) || (info.id >= 564 && info.id < 600);
    return !(once && Math.trunc(info.playTime) === 1);
  }

  /** Attach an effect to a character, monster or item. Resolves to null when its file is missing. */
  async attach(id: number, o: AttachOptions): Promise<Running | null> {
    const info = this.infos.get(id);
    if (!info || !info.file.endsWith('.par')) return null;
    const size = o.size && info.baseSize > 0 ? o.size / info.baseSize : 1;
    const ctrl = await this.controller(info.file, size);
    if (!ctrl) return null;
    const run = new Attached(ctrl, o.loop ?? this.loops(info), { ...o, still: o.still ?? info.dummies[0] === PLACED_ONCE });
    this.running.add(run);
    return run;
  }

  /** Play an effect at a fixed place, once unless told otherwise. */
  async at(id: number, place: THREE.Vector3, size?: number, loop = false): Promise<Running | null> {
    const info = this.infos.get(id);
    if (!info || !info.file.endsWith('.par')) return null;
    const ctrl = await this.controller(info.file, size && info.baseSize > 0 ? size / info.baseSize : 1);
    if (!ctrl) return null;
    const run = new Placed(ctrl, place, loop);
    this.running.add(run);
    return run;
  }

  /** Send a missile (or several); `onLand` runs once, at the first impact. */
  async fly(id: number, from: THREE.Vector3, target: THREE.Vector3, options: { speed: number; fan?: { angle: number; distance: number }; onLand: () => void }) {
    let told = false;
    const land = () => {
      if (!told) options.onLand();
      told = true;
    };
    const start = from.clone();
    const end = target.clone();
    const flights = await this.flights(id, start, end, options, land);
    if (!flights.length) land();
    for (const f of flights) this.running.add(f);
  }

  private async flights(
    id: number, from: THREE.Vector3, target: THREE.Vector3,
    options: { speed: number; fan?: { angle: number; distance: number } }, land: () => void,
  ): Promise<Running[]> {
    if (id >= 2000) {
      const group = this.data.magicGroups.find((g) => g.id === id - 2000);
      if (!group) return [];
      const types = group.types.flatMap((t, i) => Array.from({ length: group.counts[i] ?? 1 }, () => t));
      const aims = types.map(() => target);
      if (group.emission === 0 && types.length > 1) {
        const angle = options.fan ? THREE.MathUtils.degToRad(options.fan.angle) : 0.75;
        const flat = target.clone().setZ(from.z).sub(from);
        const reach = flat.length();
        flat.normalize();
        types.forEach((_, i) => {
          const turn = -angle / 2 + (angle / (types.length - 1)) * i;
          aims[i] = flat.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), turn).multiplyScalar(reach).add(from);
        });
      }
      const all = await Promise.all(
        types.map((t, i) => this.single(t, from, aims[i], group.emission === 1 ? i * 0.2 : 0, options.fan?.distance ?? 0, options.speed / 100, land)),
      );
      return all.filter((f) => f !== null);
    }
    if (id >= 1000) {
      const f = await this.single(id - 1000, from, target, 0, options.fan?.distance ?? 0, options.speed / 100, land);
      return f ? [f] : [];
    }
    // An ordinary effect used as a missile is moved along the line.
    const info = this.infos.get(id);
    const ctrl = info && (await this.controller(info.file));
    if (!ctrl) return [];
    const def: MagicSingle = { id, models: [], particles: [], velocity: PLAIN_SPEED, motion: 1, result: '' };
    return [new Flight(def, { models: [], trails: [ctrl], result: null }, from, target, 0, 0, options.speed / 100, land)];
  }

  private async single(id: number, from: THREE.Vector3, target: THREE.Vector3, wait: number, distance: number, speed: number, land: () => void) {
    const def = this.singles.get(id);
    if (!def) return null;
    const models: Keyframes[] = [];
    for (const file of def.models) {
      const bundle = await loadEffect(file).catch(() => null);
      const eff = bundle?.effs[file];
      if (bundle && eff) models.push(new Keyframes(eff, await prepare(bundle)));
    }
    const trails = (await Promise.all(def.particles.map((p) => this.controller(p.file)))).filter((c) => c !== null);
    const result = def.result ? await this.controller(def.result) : null;
    return new Flight(def, { models, trails, result }, from, target, wait, distance, speed, land);
  }

  update(dt: number) {
    this.rest = Math.min(this.rest + dt, TICK * 8);
    while (this.rest >= TICK) {
      this.rest -= TICK;
      for (const r of this.running) {
        r.tick(TICK);
        if (!r.alive) this.running.delete(r);
      }
    }
  }

  /** `billboard` turns the XY plane to the viewer, in game axes. */
  draw(billboard: THREE.Matrix4) {
    this.ctx.billboard.copy(billboard);
    this.batches.begin();
    for (const r of this.running) r.draw(this.ctx);
    this.batches.end();
  }

  clear() {
    for (const r of this.running) r.stop();
    this.running.clear();
  }
}
