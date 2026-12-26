import * as THREE from 'three';
import type { GameData, Item, LitTexture, Manifest, Monster } from '../data.ts';
import type { Glow } from '../engine/glow.ts';
import { backPoint, ItemType, Slot, type SlotId, stanceOf, weaponLookSlot } from '../engine/slots.ts';
import { loadSkeleton, loadTexture, ownTexture } from './assets.ts';
import type { EffectPlayer, PointSource, Running } from './effects.ts';
import { FPS, Part, type PlayOptions, Rig } from './figure.ts';
import { gripMatrix } from './grip.ts';
import { applyTransparency, setBlend } from './materials.ts';

export interface WornItem {
  item: Item;
  glow: Glow | null;
  /** Upgrade level of the item; colours the light of a cloak. */
  level: number;
}

/** Everything that decides how a character looks. */
export interface Look {
  /** 1 Lance, 2 Carsise, 3 Phyllis, 4 Ami. */
  character: number;
  /** Item id of the hair. */
  hair: number;
  worn: Partial<Record<SlotId, WornItem>>;
  /** Weapons in hand and guarded stance, or weapons on the back. */
  armed: boolean;
}

type Hand = 'left' | 'right';
const POINT = { left: 6, right: 9 } as const;
const AMMO: readonly number[] = [ItemType.Arrow, ItemType.Bullet];

interface HeldItem {
  key: string;
  part: Part;
  worn: WornItem;
  hand: Hand;
  /** Puts the item's own grip point in the hand. */
  grip: THREE.Matrix4;
  matrix: THREE.Matrix4;
  light: { lit: LitTexture; map: THREE.Texture | null } | null;
  running: Running[];
}

const itemPoint = (part: Part, id: number) => part.asset.meta.dummies.find((d) => d.id === id)?.matrix ?? null;

/** Common parts of players and monsters: a skeleton, skinned parts, attached effects. */
export abstract class Figure {
  readonly object = new THREE.Group();
  protected rig: Rig | null = null;
  protected time = 0;
  protected readonly effects: EffectPlayer;

  constructor(effects: EffectPlayer) {
    this.effects = effects;
  }

  /** Attachment points in the scene. */
  readonly points: PointSource = (id, out) => {
    if (!this.rig?.dummy(id, out)) return false;
    this.object.updateMatrix();
    out.premultiply(this.object.matrix);
    return true;
  };

  pointPosition(id: number, out: THREE.Vector3): boolean {
    const m = new THREE.Matrix4();
    if (id < 0 || !this.points(id, m)) return false;
    out.setFromMatrixPosition(m);
    return true;
  }

  get height(): number {
    const p = new THREE.Vector3();
    return this.pointPosition(1, p) ? Math.max(p.z, 0.5) : 1.8;
  }

  abstract update(dt: number): void;
  abstract dispose(): void;
}

/** A player character with clothes, weapons, wings and glow. */
export class Character extends Figure {
  private readonly data: GameData;
  private readonly items: Map<number, Item>;
  private readonly models: { character: Set<string>; item: Set<string> };
  private look: Look | null = null;
  private stance = 0;
  private who = 0;
  private readonly parts = new Map<number, { model: string; part: Part }>();
  private readonly held = new Map<Hand, HeldItem>();
  private readonly aura = new Map<string, Running>();
  private busy = false;
  private job: Promise<void> = Promise.resolve();
  private revision = 0;
  /** Things in the current look that have no picture in the client. */
  missing: string[] = [];
  /** A file of the current look could not be loaded, as when the connection broke. */
  broken = false;

  constructor(data: GameData, manifest: Manifest, effects: EffectPlayer) {
    super(effects);
    this.data = data;
    this.items = new Map(data.items.map((i) => [i.id, i]));
    this.models = { character: new Set(manifest.models.character), item: new Set(manifest.models.item) };
  }

  /** Shows a new look; calls are handled one after another and only the latest is drawn. */
  setLook(look: Look): Promise<void> {
    const mine = ++this.revision;
    this.job = this.job.then(() => (mine === this.revision ? this.apply(look, mine) : undefined)).catch((e) => {
      this.broken = true;
      console.error(e);
    });
    return this.job;
  }

  /** Model for one of the five body parts, walking from look slot to worn item to the default. */
  private partModel(look: Look, slot: 0 | 1 | 2 | 3 | 4): { model: string; hat: boolean } {
    const i = look.character - 1;
    const usable = (id: Item | undefined) => {
      const m = id?.models[i];
      return m && this.models.character.has(m) ? m : null;
    };
    for (const worn of [look.worn[(slot + 19) as SlotId], look.worn[slot]]) {
      if (!worn) continue;
      const m = usable(worn.item);
      if (m) return { model: m, hat: true };
      this.missing.push(worn.item.name);
    }
    if (slot === 0) {
      const hair = usable(this.items.get(look.hair));
      if (hair) return { model: hair, hat: false };
    }
    return { model: usable(this.items.get(this.data.defaults[i][slot])) ?? '', hat: false };
  }

  /** The weapon as shown: its look item when one fits. */
  private weapon(look: Look, hand: Hand): { worn: WornItem; model: string } | null {
    const real = look.worn[hand === 'left' ? Slot.Left : Slot.Right];
    if (!real) return null;
    const slot = weaponLookSlot(real.item.type, hand);
    const cover = slot === null ? undefined : look.worn[slot];
    for (const worn of [cover, real]) {
      if (!worn) continue;
      const model = worn.item.models[look.character - 1];
      if (model && this.models.item.has(model)) return { worn, model };
      if (!AMMO.includes(worn.item.type)) this.missing.push(worn.item.name);
    }
    return null;
  }

  private async apply(look: Look, revision: number) {
    this.missing = [];
    this.broken = false;
    if (look.character !== this.who) {
      const asset = await loadSkeleton(String(this.data.characters[look.character - 1].model).padStart(4, '0'));
      this.strip();
      this.rig = new Rig(asset);
      this.object.add(this.rig.root);
      this.who = look.character;
    }
    const rig = this.rig!;
    const wantParts = ([0, 1, 2, 3, 4] as const).map((slot) => ({ slot, ...this.partModel(look, slot) }));
    const wantHands = (['left', 'right'] as const).map((hand) => ({ hand, weapon: this.weapon(look, hand) }));

    // Load everything first, then swap, so that nothing flickers.
    const freshParts = await Promise.all(
      wantParts.map(async ({ slot, model }) => {
        if (this.parts.get(slot)?.model === model) return null;
        return { slot, model, part: model ? await Part.load(`character/${model}`, rig.skeleton).catch(() => null) : null };
      }),
    );
    const freshHands = await Promise.all(
      wantHands.map(async ({ hand, weapon }) => {
        const key = weapon ? this.weaponKey(weapon.model, weapon.worn) : '';
        if ((this.held.get(hand)?.key ?? '') === key) return null;
        return { hand, held: weapon && (await this.loadWeapon(key, weapon.model, weapon.worn, hand)) };
      }),
    );
    if (revision !== this.revision && look.character === this.who) {
      // A newer look is waiting; dropping this one saves work but its parts must be freed.
      for (const f of freshParts) f?.part?.dispose();
      for (const f of freshHands) f?.held?.part.dispose();
      return;
    }
    this.broken = freshParts.some((f) => f?.model && (!f.part || f.part.incomplete)) || freshHands.some((f, i) => wantHands[i].weapon && f && (!f.held || f.held.part.incomplete));
    for (const f of freshParts) {
      if (!f) continue;
      this.parts.get(f.slot)?.part.dispose();
      this.parts.delete(f.slot);
      if (!f.part) continue;
      // Without its picture a part is loaded again next time.
      this.parts.set(f.slot, { model: f.part.incomplete ? '' : f.model, part: f.part });
      this.object.add(f.part.object);
    }
    for (const f of freshHands) {
      if (!f) continue;
      this.dropWeapon(f.hand);
      if (!f.held) continue;
      if (f.held.part.incomplete) f.held.key = '';
      this.held.set(f.hand, f.held);
      this.object.add(f.held.part.object);
      await this.startWeaponEffects(f.held, look.character);
    }
    const before = this.look;
    this.look = look;
    const type = (slot: SlotId) => look.worn[slot]?.item.type ?? 0;
    const stance = stanceOf(type(Slot.Left), type(Slot.Right));
    const changed = stance !== this.stance || before?.armed !== look.armed || before?.character !== look.character;
    this.stance = stance;
    if (changed && !this.busy) this.idle();
    this.placeWeapons();
    await this.dress(look);
  }

  private weaponKey(model: string, w: WornItem) {
    const g = w.glow;
    return `${model}|${w.item.id}|${g ? `${JSON.stringify(g.effect)}${g.tier}${g.opacity}` : ''}`;
  }

  private async loadWeapon(key: string, model: string, worn: WornItem, hand: Hand): Promise<HeldItem | null> {
    const part = await Part.load(`item/${model}`, null).catch(() => null);
    if (!part) return null;
    const grip = gripMatrix(itemPoint(part, 0));
    const held: HeldItem = { key, part, worn, hand, grip, matrix: new THREE.Matrix4(), light: null, running: [] };
    const overlay = part.materials[1];
    if (overlay) {
      const lit = worn.glow?.effect.light ? this.data.lit[worn.glow.effect.light]?.[worn.glow.tier] : undefined;
      overlay.visible = lit !== undefined;
      if (lit) {
        const map = lit.anim ? await ownTexture(lit.file).catch(() => null) : await loadTexture(lit.file).catch(() => null);
        if (map) {
          map.matrixAutoUpdate = false;
          overlay.map = map;
          overlay.color.setHex(0xffffff);
        } else overlay.visible = false;
        applyTransparency(overlay, lit.blend, lit.opacity);
        // The client changes the blend factors only where the model names some; others keep the usual mix.
        const { materials } = part.asset.meta;
        if (!materials[Math.min(1, materials.length - 1)].srcBlend) setBlend(overlay, 5, 6);
        overlay.needsUpdate = true;
        held.light = { lit, map: lit.anim ? map : null };
      }
    }
    return held;
  }

  private weaponPoints(held: HeldItem): PointSource {
    return (id, out) => {
      const m = itemPoint(held.part, id);
      if (!m) return false;
      this.object.updateMatrix();
      out.fromArray(m).premultiply(held.part.local).premultiply(held.matrix).premultiply(this.object.matrix);
      return true;
    };
  }

  private async startWeaponEffects(held: HeldItem, character: number) {
    const points = this.weaponPoints(held);
    const add = (r: Running | null) => {
      if (!r) return;
      // The weapon may be gone by the time its effect has been loaded.
      if (this.held.get(held.hand) === held) held.running.push(r);
      else r.stop();
    };
    if (held.worn.item.effect) {
      const [id, point] = held.worn.item.effect;
      if (id > 0) add(await this.effects.attach(id, { point, points, loop: true }));
    }
    const glow = held.worn.glow;
    if (!glow) return;
    const s = glow.scale[character - 1] || 1;
    for (const group of glow.effect.groups) {
      const base = group.effects[character - 1];
      if (!base) continue;
      add(await this.effects.attach(base * 10 + glow.tier, {
        point: group.dummy, points, loop: true, scale: new THREE.Vector3(s, s, s), alpha: glow.opacity,
      }));
    }
  }

  private dropWeapon(hand: Hand) {
    const held = this.held.get(hand);
    if (!held) return;
    for (const r of held.running) r.stop();
    held.light?.map?.dispose();
    held.part.dispose();
    this.held.delete(hand);
  }

  /** Wings, cloaks, back items and auras are effects bound to the body. */
  private async dress(look: Look) {
    const want = new Map<string, { id: number; point: number; scale?: THREE.Vector3 }>();
    for (const slot of [Slot.Wing, Slot.Cloak, Slot.Glow] as const) {
      const worn = look.worn[slot];
      const effect = worn?.item.effect;
      if (!worn || !effect || effect[0] <= 0) continue;
      if (slot === Slot.Cloak) {
        const flat = look.character === 1 ? new THREE.Vector3(1, 0.4, 1) : undefined;
        const id = effect[0] + look.character - 1;
        if (this.effects.has(id)) want.set(`cloak${id}`, { id, point: effect[1], scale: flat });
        else this.missing.push(worn.item.name);
        if (worn.level > 0) {
          const tier = worn.level <= 4 ? 0 : worn.level <= 9 ? 1 : 2;
          const glow = 4100 + (look.character - 1) * 3 + tier;
          want.set(`light${glow}`, { id: glow, point: 1 });
        }
      } else want.set(`${slot}:${effect[0]}`, { id: effect[0], point: effect[1] });
    }
    for (const [key, run] of this.aura) {
      if (!want.has(key)) {
        run.stop();
        this.aura.delete(key);
      }
    }
    for (const [key, w] of want) {
      if (this.aura.has(key)) continue;
      const run = await this.effects.attach(w.id, { point: w.point, points: this.points, owner: this.object, loop: true, scale: w.scale });
      if (run) this.aura.set(key, run);
      else if (!key.startsWith('light')) this.missing.push(this.aurasName(look, w.id));
    }
  }

  private aurasName(look: Look, effect: number) {
    const all = Object.values(look.worn).map((w) => w!.item);
    return all.find((i) => i.effect?.[0] === effect || i.effect?.[0] === effect - look.character + 1)?.name ?? `effect ${effect}`;
  }

  /** Real action number of a pose with the weapons in hand. */
  action(pose: number): number {
    return this.data.poses[pose]?.[this.stance] ?? 0;
  }

  canPose(pose: number): boolean {
    return this.rig?.hasAction(this.action(pose)) ?? false;
  }

  idle() {
    this.busy = false;
    const pose = this.look?.armed && this.canPose(4) ? 4 : 1;
    this.rig?.play(this.action(pose));
  }

  /** Play a pose, then return to waiting. Resolves false when the character has no such movement. */
  play(pose: number, options: PlayOptions = {}): boolean {
    const rig = this.rig;
    if (!rig || !this.canPose(pose)) return false;
    this.busy = true;
    rig.play(this.action(pose), {
      ...options,
      onEnd: () => {
        options.onEnd?.();
        this.idle();
      },
    });
    return true;
  }

  poseLength(pose: number) {
    return this.rig?.duration(this.action(pose)) ?? 0;
  }

  /** Freeze the running movement at a moment (0-1), for still pictures. */
  seek(part: number) {
    this.rig?.seek(part);
    this.refresh();
  }

  /** Attachment points of the weapon in use, right hand first (`GetAttackItem`). */
  get weaponInUse(): PointSource | null {
    const held = this.held.get('right') ?? this.held.get('left');
    return held ? this.weaponPoints(held) : null;
  }

  private placeWeapons() {
    const rig = this.rig;
    if (!rig) return;
    for (const held of this.held.values()) {
      const back = this.look?.armed ? -1 : backPoint(held.worn.item.type, held.hand);
      const grip = held.grip;
      if (back >= 0 && rig.dummy(back, held.matrix)) {
        const m = itemPoint(held.part, 3);
        held.matrix.multiply(m ? gripMatrix(m) : grip);
      } else if (rig.dummy(POINT[held.hand], held.matrix)) held.matrix.multiply(grip);
      held.part.place(held.matrix);
    }
  }

  private refresh() {
    for (const { part } of this.parts.values()) {
      part.update(this.time);
      part.place(null);
    }
    for (const held of this.held.values()) {
      held.part.update(this.time);
      if (held.light?.map) animateLight(held.light.map, held.light.lit.anim, this.time);
    }
    this.placeWeapons();
  }

  update(dt: number) {
    this.time += dt;
    this.rig?.update(dt);
    this.refresh();
  }

  private strip() {
    for (const { part } of this.parts.values()) part.dispose();
    this.parts.clear();
    this.dropWeapon('left');
    this.dropWeapon('right');
    for (const r of this.aura.values()) r.stop();
    this.aura.clear();
    this.rig?.root.removeFromParent();
    this.rig?.skeleton.dispose();
    this.rig = null;
    this.busy = false;
  }

  dispose() {
    this.strip();
    this.object.removeFromParent();
  }
}

/** Movement of the light over a forged weapon (`ItemLitAnim.cpp`), as a texture matrix. */
function animateLight(map: THREE.Texture, anim: number, time: number) {
  const length = anim <= 2 ? 120 : anim === 8 ? 720 : 360;
  const t = ((time * FPS) % length) / (length - 1);
  const u = anim === 2 || (anim >= 4 && anim <= 7) ? t : 0;
  const v = anim === 2 || anim === 3 || (anim >= 5 && anim <= 7) ? t : 0;
  const turn = anim === 1 || anim === 6 || anim === 8 ? t : anim === 7 ? -t : 0;
  const c = Math.cos(turn * Math.PI * 2);
  const s = Math.sin(turn * Math.PI * 2);
  // Row vectors in Direct3D: u' = u cos - v sin, v' = u sin + v cos.
  map.matrix.set(c, -s, u, s, c, v, 0, 0, 1);
}

/** The target of the damage test. */
export class Creature extends Figure {
  private parts: Part[] = [];
  private monster: Monster | null = null;
  private revision = 0;
  private readonly known: Set<string>;
  private readonly bones: Set<string>;

  constructor(manifest: Manifest, effects: EffectPlayer) {
    super(effects);
    this.known = new Set(manifest.models.character);
    this.bones = new Set(manifest.skeletons);
  }

  async show(monster: Monster | null): Promise<boolean> {
    const mine = ++this.revision;
    if (!monster) {
      this.clear();
      return true;
    }
    const names = monster.parts
      .slice(0, 5)
      .flatMap((p, i) => (p ? [String(monster.model * 1_000_000 + monster.suit * 10_000 + i).padStart(10, '0')] : []))
      .filter((n) => this.known.has(n));
    const bones = String(monster.model).padStart(4, '0');
    if (!names.length || !this.bones.has(bones)) {
      this.clear();
      return false;
    }
    const rig = new Rig(await loadSkeleton(bones));
    const parts = (await Promise.all(names.map((n) => Part.load(`character/${n}`, rig.skeleton).catch(() => null)))).filter((p) => p !== null);
    if (mine !== this.revision) {
      for (const p of parts) p.dispose();
      return false;
    }
    this.clear();
    this.rig = rig;
    this.parts = parts;
    this.monster = monster;
    this.object.scale.fromArray(monster.scale);
    this.object.add(rig.root, ...parts.map((p) => p.object));
    this.idle();
    return true;
  }

  get shown() {
    return this.monster;
  }

  idle() {
    const rig = this.rig;
    if (!rig) return;
    const pose = [4, 1, 5].find((p) => rig.hasAction(p));
    if (pose !== undefined) rig.play(pose);
  }

  die() {
    const rig = this.rig;
    if (rig?.hasAction(17)) rig.play(17, { loop: false });
  }

  /** Bounds of the model in the scene, taken from its rest position. */
  bounds(): THREE.Box3 {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    // Not `updateWorldMatrix`, which leaves skinned meshes behind, so that the scale would count twice.
    this.object.updateMatrixWorld(true);
    for (const p of this.parts) {
      const mesh = p.object as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        const at = mesh.geometry.getAttribute('position');
        for (let i = 0; i < at.count; i += 7) {
          mesh.getVertexPosition(i, v);
          box.expandByPoint(v.applyMatrix4(this.object.matrix));
        }
      } else box.expandByObject(mesh);
    }
    return box;
  }

  update(dt: number) {
    this.time += dt;
    this.rig?.update(dt);
    for (const p of this.parts) {
      p.update(this.time);
      p.place(null);
    }
  }

  private clear() {
    for (const p of this.parts) p.dispose();
    this.parts = [];
    this.rig?.root.removeFromParent();
    this.rig?.skeleton.dispose();
    this.rig = null;
    this.monster = null;
  }

  dispose() {
    this.clear();
    this.object.removeFromParent();
  }
}
