/** A walk through a map: the ground with everything on it, and everybody who is at home there. */
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { GameData, Manifest, Monster } from '../../../simulator/src/data.ts';
import { loadJson, textureQuality } from '../../../simulator/src/viewer/assets.ts';
import { Character, Creature, type Look } from '../../../simulator/src/viewer/character.ts';
import { EffectPlayer, type Running } from '../../../simulator/src/viewer/effects.ts';
import { Part } from '../../../simulator/src/viewer/figure.ts';
import { dice } from '../dice.ts';
import type { Models, Scenery } from '../types.ts';
import { Ground, type Piece, type Sky } from './ground.ts';
import { Objects } from './scenery.ts';

/** Somebody or something with a name on the map. */
export interface Sight {
  /** Number of the mark in the page's list. */
  mark: number;
  kind: 'npc' | 'monster' | 'gather' | 'portal' | 'berth' | 'find';
  name: string;
  x: number;
  y: number;
  /** 0 for a mere sign. */
  being: number;
  /** Degrees, or null when nobody has fixed it. */
  dir: number | null;
  colour: string;
  /** Appears anywhere in this box. */
  box?: [number, number, number, number];
  area?: number;
}
export interface WalkOptions {
  map: string;
  x: number;
  y: number;
  labels: HTMLElement;
  sights: Sight[];
  reach: number;
  onPick: (mark: number | null) => void;
  /** The place that is looked at, and the number of its area. */
  onMove: (x: number, y: number, area: number) => void;
  onLoading: (busy: boolean) => void;
}
export interface Source {
  data: GameData;
  manifest: Manifest;
  models: Models;
  lookOf: (id: number) => Look | null;
  being: (id: number) => Monster | undefined;
}

interface Person {
  sight: Sight;
  object: THREE.Object3D;
  height: number;
  update: (dt: number) => void;
  dispose: () => void;
}
/** At most so many figures and names at a time, and how far away. */
const CROWD = 70;
const FIGURES_FAR = 110;
const NAMES = 60;
const NAME_FAR: Record<Sight['kind'], number> = { npc: 130, monster: 60, gather: 40, portal: 500, berth: 400, find: 90 };
const EFFECTS = 60;
const EFFECT_FAR = 90;
const DAY = new THREE.Color(0.6, 0.75, 0.86);
const NIGHT = new THREE.Color(0.045, 0.05, 0.075);

/** A sight, how far it is from the place that is looked at, and where it stands. */
interface Near { i: number; far: number; at: [number, number, number] }

export class Walk {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.5, 2000);
  private readonly controls: MapControls;
  private readonly scene = new THREE.Scene();
  private readonly world = new THREE.Group();
  private readonly ground: Ground;
  private readonly objects: Objects;
  private readonly effects: EffectPlayer;
  private readonly turned = new Map<string, number>();
  private readonly o: WalkOptions;
  private readonly from: Source;
  private readonly sky: Sky;
  private readonly people = new Map<number, Person>();
  private readonly coming = new Set<number>();
  private readonly lost = new Set<number>();
  /** Numbers of the sights by the square of the map that they are in. */
  private readonly squares = new Map<string, number[]>();
  private readonly settled = new Map<number, [number, number, number] | null>();
  private readonly beams = new THREE.Group();
  private readonly names = new Map<number, HTMLButtonElement>();
  private readonly playing = new Map<string, { run: Running | null; gone: boolean }>();
  private readonly keys = new Set<string>();
  private readonly size: ResizeObserver;
  private readonly inSight: IntersectionObserver;
  private readonly last = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly flip = new THREE.Matrix4().makeScale(-1, 1, 1);
  private readonly eye = new THREE.Vector3();
  private readonly billboard = new THREE.Matrix4();
  private readonly hidden = new Set<string>();
  private nameable: Near[] = [];
  private time = 0;
  private clock = 0;
  private slow = 0;
  private flying: { x: number; y: number } | null = null;
  private wasLoading = false;
  private told = '';
  private down: { x: number; y: number } | null = null;
  private disposed = false;

  static async open(canvas: HTMLCanvasElement, o: WalkOptions, from: Source): Promise<Walk> {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    THREE.ColorManagement.enabled = false;
    textureQuality.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const sky: Sky = { sky: { value: new THREE.Color() }, haze: { value: new THREE.Vector2(1, 2) }, centre: { value: new THREE.Vector2() } };
    try {
      const [ground, scenery] = await Promise.all([Ground.open(o.map, sky, textureQuality.anisotropy), loadJson<Scenery>('scenery.json')]);
      return new Walk(renderer, o, from, ground, scenery, sky);
    } catch (e) {
      renderer.dispose();
      renderer.forceContextLoss();
      throw e;
    }
  }

  private constructor(renderer: THREE.WebGLRenderer, o: WalkOptions, from: Source, ground: Ground, scenery: Scenery, sky: Sky) {
    this.renderer = renderer;
    this.o = o;
    this.from = from;
    this.ground = ground;
    this.sky = sky;
    // Painted dark, a place lies in the dark.
    sky.sky.value.lerpColors(NIGHT, DAY, THREE.MathUtils.smoothstep(ground.land.light, 0.62, 0.76));
    this.scene.background = sky.sky.value;
    this.objects = new Objects(scenery, sky);
    const effects = [...from.data.effects];
    ground.land.effects.forEach(([id, yaw], i) => {
      const e = from.data.effects.find((x) => x.id === id);
      if (!e) return;
      this.turned.set(`${id} ${yaw}`, 1_000_000 + i);
      effects.push({ ...e, id: 1_000_000 + i, file: `${yaw}~${e.file}` });
    });
    this.effects = new EffectPlayer({ ...from.data, effects });
    // Game axes: Z up, left-handed.
    this.world.scale.x = -1;
    this.world.add(ground.group, this.objects.group, this.effects.batches.group, this.beams);
    this.scene.add(this.world, new THREE.AmbientLight(0xffffff, 1.9));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2);
    sun.position.set(-3, 6, 7);
    this.scene.add(sun);
    this.camera.up.set(0, 0, 1);

    const canvas = renderer.domElement;
    this.controls = new MapControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 420;
    this.controls.maxPolarAngle = 1.5;
    this.controls.zoomToCursor = false;
    canvas.addEventListener('pointerdown', this.press);
    canvas.addEventListener('pointerup', this.release);
    canvas.addEventListener('dblclick', this.jump);
    canvas.addEventListener('keydown', this.key);
    canvas.addEventListener('keyup', this.key);
    canvas.addEventListener('blur', this.rest);

    this.setSights(o.sights);
    this.reach = o.reach;
    this.look(o.x, o.y);
    this.size = new ResizeObserver(() => this.resize());
    this.size.observe(canvas);
    this.inSight = new IntersectionObserver(([e]) => this.run(e.isIntersecting));
    this.inSight.observe(canvas);
    this.resize();
  }

  /** How far one can see. */
  set reach(v: number) {
    this.o.reach = v;
    // The haze hides where the loaded land ends.
    this.sky.haze.value.set(v * 0.6, v * 0.95);
    this.camera.far = v * 1.3 + 500;
    this.camera.updateProjectionMatrix();
    this.last.identity();
  }

  /** Goes to a place, seen as in the game: from above and behind. */
  look(x: number, y: number, distance = 34) {
    this.controls.target.set(-x, y, this.ground.heightAt(x, y) ?? 0);
    const a = 0.9;
    this.camera.position.set(-x, y + distance * Math.cos(a), this.controls.target.z + distance * Math.sin(a));
    this.controls.update();
    this.flying = null;
  }
  get place(): [number, number] { return [-this.controls.target.x, this.controls.target.y]; }
  /** Kinds of names and figures that are left out. */
  hide(kinds: string[]) {
    this.hidden.clear();
    for (const k of kinds) this.hidden.add(k);
    this.slow = 0;
  }
  zoom(by: number) {
    const away = this.camera.position.clone().sub(this.controls.target);
    away.setLength(THREE.MathUtils.clamp(away.length() * by, this.controls.minDistance, this.controls.maxDistance));
    this.camera.position.copy(this.controls.target).add(away);
  }
  turn(by: number) {
    const away = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(this.camera.up, by);
    this.camera.position.copy(this.controls.target).add(away);
  }

  private setSights(list: Sight[]) {
    list.forEach((s, i) => {
      const key = `${Math.floor(s.x / 64)}_${Math.floor(s.y / 64)}`;
      const own = this.squares.get(key);
      if (own) own.push(i);
      else this.squares.set(key, [i]);
    });
  }

  /** Where a sight really stands: creatures of an area are dealt out to places where one can stand. */
  private settle(i: number): [number, number, number] | null {
    const old = this.settled.get(i);
    if (old !== undefined) return old;
    const s = this.o.sights[i];
    let [x, y] = [s.x, s.y];
    if (s.box) {
      const roll = dice(i + 1);
      let good = false;
      for (let n = 0; n < 12 && !good; n++) {
        if (n) {
          // Stays near its first place, so that it is in the square where it is looked for.
          x = THREE.MathUtils.clamp(s.x + (roll() - 0.5) * 24, s.box[0], s.box[2]);
          y = THREE.MathUtils.clamp(s.y + (roll() - 0.5) * 24, s.box[1], s.box[3]);
        }
        if (this.ground.heightAt(x, y) === null) return null;
        good = !this.ground.blocked(x, y) && (!s.area || this.ground.areaAt(x, y) === s.area);
      }
      if (!good) { this.settled.set(i, null); return null; }
    }
    const stand = this.ground.standAt(x, y);
    if (stand === null) return null;
    const at: [number, number, number] = [x, y, stand];
    this.settled.set(i, at);
    return at;
  }

  private near(x: number, y: number, far: number): Near[] {
    const out: Near[] = [];
    for (let py = Math.floor((y - far) / 64); py * 64 <= y + far; py++) for (let px = Math.floor((x - far) / 64); px * 64 <= x + far; px++) {
      for (const i of this.squares.get(`${px}_${py}`) ?? []) {
        const s = this.o.sights[i];
        if (this.hidden.has(s.kind) || Math.abs(s.x - x) > far + 24 || Math.abs(s.y - y) > far + 24) continue;
        const at = this.settle(i);
        if (!at) continue;
        const d = Math.hypot(at[0] - x, at[1] - y);
        if (d < far) out.push({ i, far: d, at });
      }
    }
    return out.sort((a, b) => a.far - b.far);
  }

  private async person(i: number): Promise<Person | null> {
    const s = this.o.sights[i];
    const { data, manifest, models } = this.from;
    const look = this.from.lookOf(s.being);
    if (look) {
      const c = new Character(data, manifest, this.effects);
      await c.setLook({ ...look, armed: false });
      c.update(0);
      return { sight: s, object: c.object, height: c.height + 0.5, update: (dt) => c.update(dt), dispose: () => c.dispose() };
    }
    const solid = models.solids[s.being];
    if (solid) {
      const parts = await Promise.all(solid.map((n) => Part.load(`character/${n}`, null)));
      const g = new THREE.Group();
      let up = 1;
      for (const p of parts) {
        p.place(null);
        g.add(p.object);
        p.object.geometry.computeBoundingBox();
        up = Math.max(up, p.object.geometry.boundingBox!.max.z);
      }
      return { sight: s, object: g, height: up + 0.5, update: () => {}, dispose: () => { for (const p of parts) p.dispose(); g.removeFromParent(); } };
    }
    const b = this.from.being(s.being);
    if (!b) return null;
    const c = new Creature(manifest, this.effects);
    if (!(await c.show(b))) return null;
    c.update(Math.random() * 3);
    const height = c.bounds().max.z + 0.4;
    return { sight: s, object: c.object, height, update: (dt) => c.update(dt), dispose: () => c.dispose() };
  }

  /** Fetches who is near and sends off who is far; a few times a second is enough. */
  private meet() {
    const [x, y] = this.place;
    const far = Math.min(FIGURES_FAR, this.o.reach * 0.7);
    const list = this.near(x, y, far).filter((n) => this.o.sights[n.i].being && !this.lost.has(n.i)).slice(0, CROWD);
    const wanted = new Set(list.map((n) => n.i));
    for (const [i, p] of this.people) if (!wanted.has(i)) { p.dispose(); this.people.delete(i); }
    for (const { i, at } of list) {
      if (this.people.has(i) || this.coming.has(i)) continue;
      if (this.coming.size >= 6) break;
      this.coming.add(i);
      this.person(i).then((p) => {
        if (!p) { this.lost.add(i); return; }
        if (this.disposed) { p.dispose(); return; }
        const s = p.sight;
        p.object.position.set(at[0], at[1], at[2] + (this.from.models.lifts[s.being] ?? 0));
        p.object.rotation.z = THREE.MathUtils.degToRad(s.dir ?? dice(i + 7)() * 360) - Math.PI;
        this.people.set(i, p);
        this.world.add(p.object);
      }).catch(() => this.lost.add(i)).finally(() => this.coming.delete(i));
    }
    this.nameable = this.near(x, y, Math.min(this.o.reach, 500)).filter((n) => n.far < NAME_FAR[this.o.sights[n.i].kind]);
    this.signs(x, y);
    this.glow(x, y);
  }

  /** Light beams at portals and other places without a figure. */
  private signs(x: number, y: number) {
    this.beams.clear();
    for (const { i, at } of this.near(x, y, this.o.reach)) {
      const s = this.o.sights[i];
      if (s.kind !== 'portal' && s.kind !== 'berth') continue;
      const m = new THREE.Mesh(BEAM, beamOf(s.colour));
      m.position.set(at[0], at[1], Math.max(0, at[2]));
      m.renderOrder = 3;
      this.beams.add(m);
    }
  }

  /** Runs the effects of the map that are close. */
  private glow(x: number, y: number) {
    const list: { key: string; id: number; at: THREE.Vector3; far: number }[] = [];
    for (const p of this.ground.pieces.values()) {
      if (Math.abs(p.x + 32 - x) > EFFECT_FAR + 32 || Math.abs(p.y + 32 - y) > EFFECT_FAR + 32) continue;
      for (let k = 0; k < p.fx.length; k += 5) {
        const far = Math.hypot(p.fx[k + 1] - x, p.fx[k + 2] - y);
        const id = this.turned.get(`${p.fx[k]} ${p.fx[k + 4]}`);
        if (far < EFFECT_FAR && id) list.push({ key: `${p.key} ${k}`, id, at: new THREE.Vector3(p.fx[k + 1], p.fx[k + 2], p.fx[k + 3]), far });
      }
    }
    list.sort((a, b) => a.far - b.far).splice(EFFECTS);
    const wanted = new Set(list.map((e) => e.key));
    for (const [key, e] of this.playing) if (!wanted.has(key)) { e.gone = true; e.run?.stop(); this.playing.delete(key); }
    for (const e of list) {
      if (this.playing.has(e.key)) continue;
      const own = { run: null as Running | null, gone: false };
      this.playing.set(e.key, own);
      void this.effects.at(e.id, e.at, undefined, true).then((run) => { own.run = run; if (own.gone) run?.stop(); }, () => {});
    }
  }

  /** Puts the names where their owners are on the screen; the closest ones first, each only where it has room. */
  private write() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    const used = new Set<number>();
    const taken: [number, number, number, number][] = [];
    const v = new THREE.Vector3();
    const away = this.camera.position.distanceTo(this.controls.target);
    for (const n of this.nameable) {
      const s = this.o.sights[n.i];
      if (away > NAME_FAR[s.kind] * 1.6 || used.size >= NAMES) continue;
      const p = this.people.get(n.i);
      if (s.being && !p && !this.lost.has(n.i)) continue;
      v.set(-n.at[0], n.at[1], n.at[2] + (p ? p.height + (this.from.models.lifts[s.being] ?? 0) : s.kind === 'portal' || s.kind === 'berth' ? 5 : 1.5)).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      const [left, top] = [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
      const half = s.name.length * 3.6 + 6;
      const box: [number, number, number, number] = [left - half, top - 20, left + half, top];
      if (taken.some((t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1])) continue;
      taken.push(box);
      used.add(n.i);
      let b = this.names.get(n.i);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.tabIndex = -1;
        b.textContent = s.name;
        b.style.color = s.colour;
        b.addEventListener('click', () => this.o.onPick(s.mark));
        this.names.set(n.i, b);
        this.o.labels.append(b);
      }
      b.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -100%)`;
    }
    for (const [i, b] of this.names) if (!used.has(i)) { b.remove(); this.names.delete(i); }
  }

  private ray(e: { offsetX: number; offsetY: number }) {
    const c = this.renderer.domElement;
    const r = new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2((e.offsetX / c.clientWidth) * 2 - 1, 1 - (e.offsetY / c.clientHeight) * 2), this.camera);
    const [from, way] = [r.ray.origin.clone(), r.ray.direction.clone()];
    from.x *= -1;
    way.x *= -1;
    return { from, way };
  }
  private readonly press = (e: PointerEvent) => { this.down = { x: e.offsetX, y: e.offsetY }; this.flying = null; this.renderer.domElement.focus({ preventScroll: true }); };
  private readonly release = (e: PointerEvent) => {
    if (!this.down || Math.hypot(e.offsetX - this.down.x, e.offsetY - this.down.y) > 5 || e.button) return;
    const { from, way } = this.ray(e);
    const line = new THREE.Ray(from, way);
    let best: number | null = null;
    let far = Infinity;
    const at = new THREE.Vector3();
    for (const p of this.people.values()) {
      const half = Math.max(0.6, p.height * 0.45);
      at.copy(p.object.position);
      at.z += half;
      if (line.distanceToPoint(at) > half) continue;
      const d = at.distanceTo(from);
      if (d < far) { far = d; best = p.sight.mark; }
    }
    // Not through hills.
    const hill = this.ground.hit(from, way, far === Infinity ? 0 : far);
    this.o.onPick(hill && hill.distanceTo(from) < far - 3 ? null : best);
  };
  private readonly jump = (e: MouseEvent) => {
    const { from, way } = this.ray(e);
    const p = this.ground.hit(from, way, this.o.reach);
    if (p) this.flying = { x: p.x, y: p.y };
  };
  private readonly key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !KEYS.has(e.code)) return;
    e.preventDefault();
    if (e.type === 'keyup') this.keys.delete(e.code);
    else { this.keys.add(e.code); this.flying = null; }
  };
  private readonly rest = () => this.keys.clear();

  private steer(dt: number) {
    const k = (...names: string[]) => (names.some((n) => this.keys.has(n)) ? 1 : 0);
    const turn = k('KeyE') - k('KeyQ');
    if (turn) this.turn(turn * dt * 1.6);
    const near = k('KeyR', 'Equal', 'NumpadAdd') - k('KeyF', 'Minus', 'NumpadSubtract');
    if (near) this.zoom(Math.exp(-near * dt * 1.4));
    const t = this.controls.target;
    const away = this.camera.position.clone().sub(t);
    const move = new THREE.Vector3();
    const [ahead, aside] = [k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')];
    if (ahead || aside) {
      const front = away.clone().setZ(0).normalize().negate();
      move.copy(front).multiplyScalar(ahead).add(new THREE.Vector3(front.y, -front.x, 0).multiplyScalar(aside)).normalize();
      move.multiplyScalar(dt * (6 + away.length() * 0.9) * (k('ShiftLeft', 'ShiftRight') ? 3 : 1));
    } else if (this.flying) {
      move.set(-this.flying.x - t.x, this.flying.y - t.y, 0);
      if (move.length() < 0.05) this.flying = null;
      else move.multiplyScalar(1 - Math.exp(-dt * 7));
    }
    const { width, height } = this.ground.land;
    const x = THREE.MathUtils.clamp(-(t.x + move.x), 0, width - 0.01);
    const y = THREE.MathUtils.clamp(t.y + move.y, 0, height - 0.01);
    const up = this.ground.heightAt(x, y);
    // The view rises and sinks with the land.
    const next = new THREE.Vector3(-x, y, up === null ? t.z : t.z + (Math.max(up, this.ground.standAt(x, y) ?? 0) - t.z) * (1 - Math.exp(-dt * 6)));
    move.copy(next).sub(t);
    t.copy(next);
    this.camera.position.add(move);
    this.controls.update();
    // Never under the ground.
    const floor = this.ground.heightAt(-this.camera.position.x, this.camera.position.y);
    if (floor !== null && this.camera.position.z < floor + 0.8) {
      this.camera.position.z = floor + 0.8;
      this.camera.lookAt(t);
    }
  }

  private resize() {
    const c = this.renderer.domElement;
    if (!c.clientWidth || !c.clientHeight) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(c.clientWidth, c.clientHeight, false);
    this.camera.aspect = c.clientWidth / c.clientHeight;
    this.camera.updateProjectionMatrix();
    this.last.identity();
  }

  private frame(dt: number) {
    this.time += dt;
    this.steer(dt);
    const [x, y] = this.place;
    this.ground.around(x, y, this.o.reach, (p: Piece, here: boolean) => this.objects.piece(p, here));
    this.ground.tick(this.time);
    this.slow -= dt;
    if (this.slow <= 0) {
      this.slow = 0.3;
      this.meet();
      const loading = this.loading;
      if (loading !== this.wasLoading) this.o.onLoading((this.wasLoading = loading));
      const area = this.ground.areaAt(x, y);
      const told = `${Math.floor(x)} ${Math.floor(y)} ${area}`;
      if (told !== this.told) { this.told = told; this.o.onMove(x, y, area); }
    }
    for (const p of this.people.values()) p.update(dt);
    this.effects.update(dt);
    this.camera.updateMatrixWorld();
    this.now.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).multiply(this.flip);
    const moved = !this.now.equals(this.last);
    this.last.copy(this.now);
    this.eye.copy(this.camera.position);
    const away = this.eye.distanceTo(this.controls.target);
    this.sky.centre.value.set(this.controls.target.x, this.controls.target.y);
    this.eye.x *= -1;
    this.objects.draw(this.now, this.eye, moved, this.time, away);
    const e = this.camera.matrixWorld.elements;
    this.billboard.set(-e[0], -e[4], e[8], 0, e[1], e[5], -e[9], 0, e[2], e[6], -e[10], 0, 0, 0, 0, 1);
    this.effects.draw(this.billboard);
    this.renderer.render(this.scene, this.camera);
    this.write();
  }
  get loading() { return this.ground.loading || this.objects.loading || this.coming.size > 0; }

  private run(on: boolean) {
    this.clock = performance.now();
    this.renderer.setAnimationLoop(on ? (now) => {
      const dt = Math.min(0.1, Math.max(0, (now - this.clock) / 1000));
      this.clock = now;
      this.frame(dt);
    } : null);
  }

  /** What is on the screen, for the checks. */
  get numbers() {
    return { pieces: this.ground.pieces.size, objects: this.objects.count, people: this.people.size, effects: this.effects.count, names: this.names.size, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, lost: this.lost.size };
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.size.disconnect();
    this.inSight.disconnect();
    this.controls.dispose();
    const c = this.renderer.domElement;
    c.removeEventListener('pointerdown', this.press);
    c.removeEventListener('pointerup', this.release);
    c.removeEventListener('dblclick', this.jump);
    c.removeEventListener('keydown', this.key);
    c.removeEventListener('keyup', this.key);
    c.removeEventListener('blur', this.rest);
    for (const b of this.names.values()) b.remove();
    for (const p of this.people.values()) p.dispose();
    this.objects.dispose();
    this.ground.dispose();
    this.effects.clear();
    this.effects.batches.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'ShiftLeft', 'ShiftRight']);

/** A light that rises from the ground and fades. */
const BEAM = new THREE.CylinderGeometry(0.9, 0.9, 9, 20, 1, true).rotateX(Math.PI / 2).translate(0, 0, 4.5);
const beams = new Map<string, THREE.ShaderMaterial>();
function beamOf(colour: string): THREE.ShaderMaterial {
  let m = beams.get(colour);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { colour: { value: new THREE.Color(colour) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying float up; void main() { up = position.z / 9.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 colour; varying float up; void main() { gl_FragColor = vec4(colour, 0.55 * (1.0 - up) * (1.0 - up)); }',
    });
    beams.set(colour, m);
  }
  return m;
}
