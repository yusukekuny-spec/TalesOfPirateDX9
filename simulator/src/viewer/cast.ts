import * as THREE from 'three';
import type { Skill, State } from '../data.ts';
import type { Running } from './effects.ts';
import type { Stage } from './stage.ts';

/** Key frame numbers of the skill table; every real key frame counts as 0 (`ActionFrame`). */
const BEGIN = -1;
const END = -2;
const Shape = { Stick: 1, Fan: 2, Square: 3, Circle: 4 } as const;
/** How long a state stays visible on the target after a hit, in seconds. */
const STATE_SHOWN = 4;
/** Longest wait for the files of a skill, in milliseconds. */
const PATIENCE = 1500;

export interface CastInfo {
  /** Area as the script gives it: shape, then sizes in centimetres. */
  range: number[] | null;
  /** States put on the target, and one left on the ground. */
  states: { state: State; own: boolean; ground: boolean }[];
  /** Milliseconds between two normal attacks. */
  interval: number;
  onHit?: () => void;
  onEnd?: () => void;
}

/** Plays a skill on the character: port of `CWaitAttackState` (STAttack.cpp) and `CHitRepresent` (EffDelay.cpp). */
export class Caster {
  private readonly stage: Stage;
  private count = 0;
  private readonly auras = new Map<number, Running>();
  private wanted = new Set<number>();
  private readonly fading: { run: Running; left: number }[] = [];

  constructor(stage: Stage) {
    this.stage = stage;
    stage.onTick((dt) => {
      for (let i = this.fading.length - 1; i >= 0; i--) {
        const f = this.fading[i];
        f.left -= dt;
        if (f.left > 0) continue;
        f.run.stop();
        this.fading.splice(i, 1);
      }
    });
  }

  /** One of the skill's poses that this character can do; a few have none, then a normal attack stands in. */
  private pose(skill: Skill): number | null {
    const can = (p: number) => this.stage.character.canPose(p);
    const able = skill.poses.filter(can);
    return able.length ? able[this.count % able.length] : ([7, 8, 9].find(can) ?? null);
  }

  /** Load what the skill shows; waits no longer than `PATIENCE`, a late effect then joins in when it is there. */
  async prepare(skill: Skill, info: CastInfo): Promise<void> {
    const ids = [
      ...skill.actionEffects, ...skill.itemEffects.map(([id]) => id), skill.skyEffect, skill.targetEffect, skill.groundEffect,
      ...info.states.flatMap((s) => [s.state.effect, s.ground ? s.state.areaEffect : 0]),
    ];
    const loaded = Promise.all(ids.map((id) => this.stage.effects.preload(id)));
    await Promise.race([loaded, new Promise((r) => setTimeout(r, PATIENCE))]);
  }

  play(skill: Skill, info: CastInfo): boolean {
    const { character } = this.stage;
    const pose = this.pose(skill);
    if (pose === null) return false;
    this.count++;
    this.frame(skill, info, BEGIN);
    let struck = false;
    return character.play(pose, {
      loop: false,
      speed: this.speed(skill, pose, info.interval),
      onKey: () => {
        struck = true;
        this.frame(skill, info, 0);
      },
      onEnd: () => {
        // A few movements have no key frame; the effect then comes at their end.
        if (!struck) this.frame(skill, info, 0);
        this.frame(skill, info, END);
        info.onEnd?.();
      },
    });
  }

  /**
   * Normal attacks are stretched to fill the time until the next one (`_UseSkill`, `CharacterModel::PlayPose`); all others
   * run at their own speed. Unless the poses are drawn at random, their lengths are evened out first.
   */
  private speed(skill: Skill, pose: number, interval: number): number {
    if (skill.playCount !== 1 || interval <= 0) return 1;
    const length = (p: number) => this.stage.character.poseLength(p);
    const poses = skill.poses.filter((p) => length(p) > 0);
    const average = poses.reduce((n, p) => n + length(p), 0) / (poses.length || 1);
    const seconds = skill.playType === 1 || !average ? length(pose) : average;
    return seconds > 0 ? seconds / (interval / 1000) : 1;
  }

  private get hasTarget() {
    return this.stage.target.object.visible;
  }

  /** Ground position that the skill is aimed at. */
  private aim(skill: Skill): THREE.Vector3 {
    const self = skill.helpful === 1 || skill.distance === 0;
    return self ? new THREE.Vector3() : this.stage.target.object.position.clone();
  }

  private frame(skill: Skill, info: CastInfo, key: number) {
    const { character, effects } = this.stage;
    if (skill.id === 83 && key === 0) this.stage.shake();

    if (skill.keyFrame === key) {
      skill.actionEffects.forEach((id, i) => {
        if (id <= 0) return;
        const wide = skill.distance === 0 && skill.actionEffectTypes[i] === 1 && info.range?.[0] === Shape.Circle;
        void effects.attach(id, { point: skill.actionDummies[i] ?? -1, points: character.points, owner: character.object, loop: false, size: wide ? info.range![1] / 100 : undefined });
      });
    }
    const weapon = character.weaponInUse;
    for (const [id, at] of skill.itemEffects) {
      if (id > 0 && at === key && weapon && skill.itemDummy >= 0) void effects.attach(id, { point: skill.itemDummy, points: weapon, loop: false });
    }

    if (skill.skyEffect > 0 && skill.skyKeyFrame === key) {
      const from = new THREE.Vector3();
      const m = new THREE.Matrix4();
      if (skill.skyActionDummy >= 0) character.pointPosition(skill.skyActionDummy, from);
      else if (skill.skyItemDummy >= 0 && weapon?.(skill.skyItemDummy, m)) from.setFromMatrixPosition(m);
      else from.copy(character.object.position);
      const to = this.aim(skill);
      if (this.hasTarget && skill.helpful !== 1) this.stage.target.pointPosition(skill.targetDummy, to);
      else to.z += 1;
      const shape = info.range?.[0];
      let fan: { angle: number; distance: number } | undefined;
      if (info.range && (shape === Shape.Fan || shape === Shape.Stick)) {
        // Lines and fans fly on behind the target.
        const dir = to.clone().sub(from).setZ(0).normalize();
        to.addScaledVector(dir, 5);
        fan = { angle: shape === Shape.Fan ? info.range[2] : 0, distance: info.range[1] / 100 };
      }
      void effects.fly(skill.skyEffect, from, to, { speed: skill.skySpeed, fan, onLand: () => skill.harm === 2 && this.hit(skill, info) });
    } else if (skill.harm === 2 && key === 0 && skill.skyEffect <= 0) this.hit(skill, info);
    if (skill.harm === 1 && skill.effectTime === key) this.hit(skill, info);
  }

  private hit(skill: Skill, info: CastInfo) {
    const { character, target, effects } = this.stage;
    const at = this.aim(skill);
    if (skill.groundEffect > 0) void effects.at(skill.groundEffect, at);
    const who = skill.helpful === 1 ? character : this.hasTarget ? target : null;
    if (who && skill.targetEffect > 0) void effects.attach(skill.targetEffect, { point: skill.targetDummy, points: who.points, owner: who.object, loop: false });
    for (const s of info.states) {
      if (s.ground && s.state.areaEffect > 0) this.show(effects.at(s.state.areaEffect, at, undefined, true));
      const on = s.own ? character : this.hasTarget ? target : null;
      // Lasting states of the character are shown by `setAuras`.
      if (on && s.state.effect > 0 && !this.auras.has(s.state.id)) {
        this.show(effects.attach(s.state.effect, { point: s.state.dummy, points: on.points, owner: on.object, loop: true }));
      }
    }
    info.onHit?.();
  }

  private show(effect: Promise<Running | null>) {
    void effect.then((run) => run && this.fading.push({ run, left: STATE_SHOWN }));
  }

  /** Effects of the states that are running on the character. */
  setAuras(states: State[]) {
    this.wanted = new Set(states.filter((s) => s.effect > 0).map((s) => s.id));
    for (const [id, run] of this.auras) {
      if (this.wanted.has(id)) continue;
      run.stop();
      this.auras.delete(id);
    }
    for (const s of states) {
      if (!this.wanted.has(s.id) || this.auras.has(s.id)) continue;
      void this.stage.effects.attach(s.effect, { point: s.dummy, points: this.stage.character.points, owner: this.stage.character.object, loop: true }).then((run) => {
        if (!run) return;
        if (this.wanted.has(s.id) && !this.auras.has(s.id)) this.auras.set(s.id, run);
        else run.stop();
      });
    }
  }
}

