/** The 3D viewer, a script of its own that the page adds when a preview is wanted. Figures are the simulator's. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GameData, Item, Manifest } from '../../../simulator/src/data.ts';
import { ItemType, Slot, type SlotId } from '../../../simulator/src/engine/slots.ts';
import { Character, Creature, type Look } from '../../../simulator/src/viewer/character.ts';
import { Part } from '../../../simulator/src/viewer/figure.ts';
import { EffectPlayer } from '../../../simulator/src/viewer/effects.ts';
import type { Models } from '../types.ts';
import { textureQuality } from '../../../simulator/src/viewer/assets.ts';
import { stretchBones } from './bones.ts';
import { take } from './files.ts';
import { Walk, type WalkOptions } from './walk.ts';

stretchBones();
let models: Models;
let data: GameData;
let manifest: Manifest;
const sets = { character: new Set<string>(), item: new Set<string>() };
const itemById = new Map<number, Models['data']['items'][number]>();
const beingById = new Map<number, Models['data']['beings'][number]>();
let effectIds = new Set<number>();
let ready: Promise<void> | null = null;

function prepare(): Promise<void> {
  ready ??= take('data').then((bytes) => {
    models = JSON.parse(new TextDecoder().decode(bytes));
    data = { ...models.data, magicSingles: [], magicGroups: [], lit: [], monsters: [] } as unknown as GameData;
    manifest = { icons: [], effects: [], untextured: { character: {}, item: {} }, models: { ...models.manifest, effect: [] }, skeletons: models.manifest.skeletons };
    for (const m of models.manifest.character) sets.character.add(m);
    for (const m of models.manifest.item) sets.item.add(m);
    for (const i of models.data.items) itemById.set(i.id, i);
    for (const b of models.data.beings) beingById.set(b.id, b);
    effectIds = new Set(models.data.effects.map((e) => e.id));
  });
  return ready;
}

/** The slot in which the preview wears an item, or null when it cannot be seen on a character. */
function slotOf(i: Models['data']['items'][number]): SlotId | null {
  if ([ItemType.Bow, ItemType.Shield].includes(i.type as never) || i.slots[0] === Slot.SwordLeftApp) return Slot.Left;
  if (i.type <= 19 || i.type === ItemType.Coral || i.slots.some((s) => s >= 26)) return Slot.Right;
  const s = i.slots[0] ?? -1;
  if (s >= 0 && s <= 4) return s as SlotId;
  if (s >= 19 && s <= 23) return (s - 19) as SlotId;
  return s === Slot.Wing || s === Slot.Cloak || s === Slot.Glow ? s : null;
}
/** Characters 1-4 on whom an item can be seen. */
function wearers(id: number): number[] {
  const i = itemById.get(id);
  if (!i) return [];
  const slot = slotOf(i);
  if (slot === null && i.type !== ItemType.Hair) return [];
  return [1, 2, 3, 4].filter((who) => {
    if (i.bodies.length && !i.bodies.includes(who)) return false;
    if (slot === Slot.Wing || slot === Slot.Glow) return !!i.effect && effectIds.has(i.effect[0]);
    if (slot === Slot.Cloak) return !!i.effect && effectIds.has(i.effect[0] + who - 1);
    const m = i.models[who - 1];
    return m !== '' && (slot === Slot.Left || slot === Slot.Right ? sets.item : sets.character).has(m);
  });
}

/** What somebody wears who is dressed like a player, or null for everybody else. */
function lookOf(id: number): Look | null {
  const look = models.looks[id];
  if (!look) return null;
  const worn: Look['worn'] = {};
  let hair = data.defaults[look.who - 1][0];
  for (const part of look.parts) {
    const i = part > 0 ? itemById.get(part) : undefined;
    if (!i) continue;
    if (i.type === ItemType.Hair) hair = i.id;
    else {
      let slot = slotOf(i);
      if (slot === Slot.Right && worn[Slot.Right]) slot = Slot.Left;
      if (slot !== null) worn[slot] = { item: i as unknown as Item, glow: null, level: 0 };
    }
  }
  return { character: look.who, hair, worn, armed: true };
}

/** Makes the box hold what an effect has drawn. */
function grow(box: THREE.Box3, g: THREE.BufferGeometry) {
  const at = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; g.index && i < Math.min(g.drawRange.count, g.index.count); i++) box.expandByPoint(v.fromBufferAttribute(at, g.index.getX(i)));
}

/** A creature whose movements can be chosen. */
class Beast extends Creature {
  movements(): number[] {
    return [1, 4, 5, 6, 7, 8, 9, 17].filter((p) => this.rig?.hasAction(p));
  }
  move(pose: number) {
    this.rig?.play(pose, { loop: pose !== 17 });
  }
}

export interface Shown { poses: number[] }
class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 400);
  private readonly controls: OrbitControls;
  private readonly scene = new THREE.Scene();
  private readonly world = new THREE.Group();
  private readonly effects: EffectPlayer;
  private readonly person: Character;
  private readonly beast: Beast;
  private readonly shadow: THREE.Mesh;
  private readonly billboard = new THREE.Matrix4();
  private readonly size: ResizeObserver;
  private readonly sight: IntersectionObserver;
  private solid: Part[] = [];
  private last = 0;
  private one = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    // The game mixes colours as they are stored, without conversion to linear light.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    THREE.ColorManagement.enabled = false;
    textureQuality.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.camera.up.set(0, 0, 1);
    // Game axes: Z up, left-handed.
    this.world.scale.x = -1;
    this.effects = new EffectPlayer(data);
    this.person = new Character(data, manifest, this.effects);
    this.beast = new Beast(manifest, this.effects);
    this.world.add(this.person.object, this.beast.object, this.effects.batches.group);
    this.scene.add(this.world, new THREE.AmbientLight(0xffffff, 1.9));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2);
    sun.position.set(-3, 6, 7);
    this.scene.add(sun);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 p; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.45 * (1.0 - smoothstep(0.1, 1.0, length(p)))); }',
    }));
    this.shadow.renderOrder = -1;
    this.scene.add(this.shadow);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.autoRotate = false;
    this.size = new ResizeObserver(() => this.resize());
    this.size.observe(canvas);
    this.sight = new IntersectionObserver(([e]) => this.run(e.isIntersecting));
    this.sight.observe(canvas);
  }

  private frame(box: THREE.Box3, near = 1, behind = false) {
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    const reach = Math.max(size.z, Math.hypot(size.x, size.y) * 0.8, 0.3) * near;
    this.controls.target.set(-middle.x, middle.y, middle.z);
    this.camera.position.set(-middle.x - reach * 0.75, middle.y + reach * (behind ? -2.3 : 2.3), middle.z + reach * 0.4);
    this.controls.minDistance = reach * 0.4;
    this.controls.maxDistance = reach * 6;
    this.shadow.scale.setScalar(Math.max(size.x, size.y) * 0.6);
    this.shadow.position.set(-middle.x, middle.y, 0);
    this.controls.update();
  }

  async being(id: number): Promise<Shown | null> {
    this.person.object.visible = false;
    const look = lookOf(id);
    if (look) return this.dressed(look);
    const solid = models.solids[id];
    if (solid) {
      const parts = await Promise.all(solid.map((n) => Part.load(`character/${n}`, null)));
      const box = new THREE.Box3();
      for (const p of parts) {
        p.place(null);
        p.object.geometry.computeBoundingBox();
        box.union(p.object.geometry.boundingBox!.clone().applyMatrix4(p.object.matrix));
      }
      this.solid = parts;
      this.world.add(...parts.map((p) => p.object));
      this.frame(box);
      return { poses: [] };
    }
    const b = beingById.get(id);
    if (!b || !(await this.beast.show(b))) return null;
    this.beast.update(0);
    this.beast.object.visible = true;
    this.frame(this.beast.bounds());
    return { poses: this.beast.movements() };
  }

  private async dressed(look: Look): Promise<Shown> {
    const wings = !!look.worn[Slot.Wing] || !!look.worn[Slot.Glow];
    const behind = !!look.worn[Slot.Wing] || !!look.worn[Slot.Cloak];
    await this.person.setLook(look);
    this.beast.object.visible = false;
    this.person.object.visible = true;
    this.one = true;
    this.person.update(0);
    this.frame(new THREE.Box3(new THREE.Vector3(-0.6, -0.3, 0), new THREE.Vector3(0.6, 0.3, Math.max(2, this.person.height + 0.1) + (wings ? 0.9 : 0))), 1, behind);
    return { poses: [1, 5, 6, 7, 8, 9].filter((p) => this.person.canPose(p)) };
  }

  async item(id: number, who: number): Promise<Shown | null> {
    const i = itemById.get(id);
    if (!i) return null;
    const slot = slotOf(i);
    const worn: Look['worn'] = {};
    if (slot !== null && i.type !== ItemType.Hair) worn[slot] = { item: i as unknown as Item, glow: null, level: 0 };
    return this.dressed({ character: who, hair: i.type === ItemType.Hair ? id : data.defaults[who - 1][0], worn, armed: slot === Slot.Left || slot === Slot.Right });
  }

  /** Something that is only an effect, such as a fairy. */
  async effect(id: number): Promise<Shown | null> {
    if (!(await this.effects.at(id, new THREE.Vector3(), undefined, true))) return null;
    this.person.object.visible = this.beast.object.visible = this.shadow.visible = false;
    // Fairies circle some way above the point that they belong to: watch one for a few seconds to see where.
    const box = new THREE.Box3();
    for (let i = 0; i < 40; i++) {
      this.effects.update(0.1);
      this.effects.draw(this.billboard);
      for (const o of this.effects.batches.group.children) grow(box, (o as THREE.Mesh).geometry);
    }
    if (box.isEmpty()) return null;
    this.frame(box, 0.7);
    return { poses: [] };
  }

  play(pose: number) {
    if (!this.one) this.beast.move(pose);
    else if (pose === 1) this.person.idle();
    else this.person.play(pose, {});
  }

  private resize() {
    const c = this.renderer.domElement;
    if (!c.clientWidth || !c.clientHeight) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(c.clientWidth, c.clientHeight, false);
    this.camera.aspect = c.clientWidth / c.clientHeight;
    this.camera.updateProjectionMatrix();
    this.draw();
  }
  private draw() {
    this.controls.update();
    this.camera.updateMatrixWorld();
    const e = this.camera.matrixWorld.elements;
    this.billboard.set(-e[0], -e[4], e[8], 0, e[1], e[5], -e[9], 0, e[2], e[6], -e[10], 0, 0, 0, 0, 1);
    this.effects.draw(this.billboard);
    this.renderer.render(this.scene, this.camera);
  }
  private run(on: boolean) {
    this.last = performance.now();
    this.renderer.setAnimationLoop(on ? (now) => {
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      if (this.person.object.visible) this.person.update(dt);
      if (this.beast.object.visible) this.beast.update(dt);
      this.effects.update(dt);
      this.draw();
    } : null);
  }
  dispose() {
    this.renderer.setAnimationLoop(null);
    this.size.disconnect();
    this.sight.disconnect();
    this.controls.dispose();
    this.person.dispose();
    this.beast.dispose();
    for (const p of this.solid) p.dispose();
    this.effects.clear();
    this.effects.batches.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

export interface Viewer {
  prepare: () => Promise<void>;
  wearers: (item: number) => number[];
  hasBeing: (id: number) => boolean;
  hasEffect: (id: number) => boolean;
  stage: (canvas: HTMLCanvasElement) => Stage;
  hasLand: (map: string) => boolean;
  walk: (canvas: HTMLCanvasElement, options: WalkOptions) => Promise<Walk>;
}
declare global {
  interface Window { WikiViewer?: Viewer }
}
window.WikiViewer = {
  prepare, wearers, hasBeing: (id) => beingById.has(id) || id in models.looks || id in models.solids, hasEffect: (id) => effectIds.has(id), stage: (canvas) => new Stage(canvas),
  hasLand: (map) => models.lands.includes(map), walk: (canvas, options) => Walk.open(canvas, options, { data, manifest, models, lookOf, being: (id) => beingById.get(id) }),
};
