import { batch, computed, effect, signal } from '@preact/signals';
import type { Item, Monster, Outfit, Skill, State } from '../data.ts';
import { type Build, cloneBuild, newBuild, STAT_KEYS } from '../engine/build.ts';
import type { Engine, Sheet, StatName } from '../engine/engine.ts';
import { displaced, learnProblem, repair, skillCap, skillLevel, skillPoints, statPoints, usedSkillPoints, usedStats, wearProblem } from '../engine/rules.ts';
import { LOOK_SLOTS, OUTFIT_SLOTS, type SlotId } from '../engine/slots.ts';
import { decodeBuild, encodeBuild } from '../share.ts';

export type Tab = 'character' | 'equipment' | 'fashion' | 'skills' | 'damage' | 'builds';

export interface Saved {
  id: string;
  build: Build;
  /** Small picture of the character. */
  picture: string;
  time: number;
}

const KEY = { current: 'top-simulator.current', saved: 'top-simulator.saved' };

/** Everything the page shows hangs on these signals. */
export class Store {
  readonly engine: Engine;
  readonly build = signal<Build>(newBuild(1));
  readonly tab = signal<Tab>('character');
  readonly slot = signal<SlotId>(9);
  /** Slot open in the fashion tab; null shows the outfits. */
  readonly look = signal<SlotId | null>(null);
  readonly armed = signal(true);
  /** Off shows the equipment under the fashion. The build itself stays as it is. */
  readonly fashion = signal(true);
  readonly notice = signal<{ text: string; bad: boolean } | null>(null);
  readonly saved = signal<Saved[]>([]);
  readonly compared = signal<[string, string] | null>(null);
  readonly monster = signal<Monster | null>(null);
  readonly missing = signal<string[]>([]);
  /** Another sheet to hold against the current one while something is being considered. */
  readonly preview = signal<Sheet | null>(null);
  private readonly past = signal<Build[]>([]);
  private readonly future = signal<Build[]>([]);
  private noticeTimer = 0;

  readonly sheet = computed(() => this.engine.sheet(this.build.value));
  readonly buffStates = computed<State[]>(() => {
    const b = this.build.value;
    return b.buffs.flatMap((id) => {
      const s = this.engine.skills.get(id);
      return s ? this.engine.buffInfo(b, s).map((x) => x.state) : [];
    });
  });
  readonly statsLeft = computed(() => statPoints(this.build.value.level) - usedStats(this.build.value));
  readonly skillsLeft = computed(() => skillPoints(this.build.value.level) - usedSkillPoints(this.build.value, this.engine.skills));
  readonly canUndo = computed(() => this.past.value.length > 0);
  readonly canRedo = computed(() => this.future.value.length > 0);

  constructor(engine: Engine) {
    this.engine = engine;
    this.saved.value = this.readSaved();
  }

  // --- Changing the build ---------------------------------------------------------------------

  /** Apply a change, bring the build back inside the rules, and tell what that took away. */
  change(run: (b: Build) => void, asked: string[] = []) {
    const next = cloneBuild(this.build.peek());
    run(next);
    const gone = this.legal(next).filter((g) => !asked.includes(g));
    batch(() => {
      this.past.value = [...this.past.peek().slice(-99), this.build.peek()];
      this.future.value = [];
      this.build.value = next;
      this.preview.value = null;
      if (gone.length) this.say(`Removed: ${gone.slice(0, 4).join(', ')}${gone.length > 4 ? ` and ${gone.length - 4} more` : ''}`);
    });
  }

  legal(b: Build): string[] {
    const gone = repair(b, this.engine.items, this.engine.skills, this.engine.data);
    for (const [slot, gear] of Object.entries(b.gear)) b.gear[Number(slot) as SlotId] = this.engine.tidyGear(gear!);
    return gone;
  }

  replace(b: Build) {
    this.change((x) => {
      for (const k of Object.keys(x)) delete (x as unknown as Record<string, unknown>)[k];
      Object.assign(x, cloneBuild(b));
    });
  }

  undo() {
    const past = this.past.peek();
    if (!past.length) return;
    batch(() => {
      this.future.value = [this.build.peek(), ...this.future.peek()];
      this.build.value = past[past.length - 1];
      this.past.value = past.slice(0, -1);
      this.preview.value = null;
    });
  }

  redo() {
    const [next, ...rest] = this.future.peek();
    if (!next) return;
    batch(() => {
      this.past.value = [...this.past.peek(), this.build.peek()];
      this.build.value = next;
      this.future.value = rest;
      this.preview.value = null;
    });
  }

  say(text: string, bad = false) {
    this.notice.value = { text, bad };
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (this.notice.value = null), 7000);
  }

  setStat(key: (typeof STAT_KEYS)[number], value: number) {
    const b = this.build.peek();
    const most = b.stats[key] + this.statsLeft.peek();
    this.change((x) => (x.stats[key] = Math.min(Math.max(value, 5), most, 100)));
  }

  wear(slot: SlotId, item: Item) {
    this.change((b) => {
      for (const s of displaced(b, item, slot, this.engine.items)) delete b.gear[s];
      b.gear[slot] = this.engine.newGear(item);
    });
  }

  /** The pieces of an outfit that this character can wear, with their slots. */
  pieces(outfit: Outfit): { slot: SlotId; item: Item }[] {
    const b = this.build.value;
    return outfit.items.flatMap((id) => {
      const item = this.engine.items.get(id);
      const slot = item && OUTFIT_SLOTS.find((s) => item.slots.includes(s));
      return item && slot !== undefined && wearProblem(b, item, this.engine.data) === null ? [{ slot, item }] : [];
    });
  }

  /** Put on a whole outfit. Pieces of an earlier one go, so that no hat is left over. */
  wearOutfit(outfit: Outfit) {
    const pieces = this.pieces(outfit);
    this.fashion.value = true;
    this.change((b) => {
      for (const s of OUTFIT_SLOTS) delete b.gear[s];
      for (const { slot, item } of pieces) b.gear[slot] = this.engine.newGear(item);
    });
  }

  takeOff(slots: SlotId[] = LOOK_SLOTS) {
    this.change((b) => slots.forEach((s) => delete b.gear[s]));
  }

  /** The build as it would be with an item on. */
  trying(slot: SlotId, item: Item | null): Build {
    const b = cloneBuild(this.build.peek());
    if (item) {
      for (const s of displaced(b, item, slot, this.engine.items)) delete b.gear[s];
      b.gear[slot] = this.engine.newGear(item);
    } else delete b.gear[slot];
    this.legal(b);
    return b;
  }

  /** Skills and levels that have to be learned to bring a skill to a level, prerequisites first. */
  private path(b: Build, skill: Skill, level: number, out: Map<number, number>) {
    for (const n of skill.needs) {
      const s = this.engine.skills.get(n.id);
      if (s && Math.max(b.skills[n.id] ?? 0, out.get(n.id) ?? 0) < n.level) this.path(b, s, n.level, out);
    }
    out.set(skill.id, Math.max(level, out.get(skill.id) ?? 0));
  }

  /** What learning would do: the extra points, or the reason why it can not be done. */
  learning(skill: Skill, level: number): { points: number; steps: Map<number, number>; problem: string | null } {
    const b = cloneBuild(this.build.value);
    const steps = new Map<number, number>();
    this.path(b, skill, level, steps);
    let points = 0;
    for (const [id, lv] of steps) {
      const s = this.engine.skills.get(id)!;
      const problem = learnProblem(b, s, lv, this.engine.skills, this.engine.data);
      if (problem) return { points, steps, problem: s === skill ? problem : `${s.name}: ${problem}` };
      points += (lv - (b.skills[id] ?? 0)) * s.points;
      b.skills[id] = lv;
    }
    const left = this.skillsLeft.value;
    return { points, steps, problem: points > left ? `Needs ${points} skill points, ${left} left` : null };
  }

  learn(skill: Skill, level: number) {
    const now = this.build.peek().skills[skill.id] ?? 0;
    if (level <= now) {
      this.change((b) => {
        if (level < 1) delete b.skills[skill.id];
        else b.skills[skill.id] = level;
        // Skills that needed the level that was taken away go too.
        for (let again = true; again; ) {
          again = false;
          for (const id of Object.keys(b.skills).map(Number)) {
            if (!learnProblem(b, this.engine.skills.get(id)!, 1, this.engine.skills, this.engine.data)) continue;
            delete b.skills[id];
            again = true;
          }
        }
      });
      return;
    }
    const { steps, problem } = this.learning(skill, level);
    if (problem) this.say(problem, true);
    else this.change((b) => steps.forEach((lv, id) => (b.skills[id] = Math.max(b.skills[id] ?? 0, lv))));
  }

  /** The highest level the points allow. */
  learnMost(skill: Skill) {
    for (let level = skillCap(skill, this.build.peek().job); level > (this.build.peek().skills[skill.id] ?? 0); level--) {
      if (!this.learning(skill, level).problem) return this.learn(skill, level);
    }
    const { problem } = this.learning(skill, (this.build.peek().skills[skill.id] ?? 0) + 1);
    if (problem) this.say(problem, true);
  }

  toggleBuff(skill: Skill) {
    this.change((b) => {
      b.buffs = b.buffs.includes(skill.id) ? b.buffs.filter((id) => id !== skill.id) : [...b.buffs, skill.id];
    });
  }

  level(skill: Skill) {
    return skillLevel(this.build.value, skill.id);
  }

  // --- Saved builds ---------------------------------------------------------------------------

  private readSaved(): Saved[] {
    try {
      const all = JSON.parse(localStorage.getItem(KEY.saved) ?? '[]') as Saved[];
      return all.flatMap((s) => {
        const build = this.checked(s.build);
        return build && typeof s.id === 'string' ? [{ id: s.id, build, picture: String(s.picture ?? ''), time: Number(s.time) || 0 }] : [];
      });
    } catch {
      return [];
    }
  }

  /** Stored data may come from an older version of the page. */
  private checked(b: unknown): Build | null {
    try {
      const build = { ...newBuild((b as Build).character), ...structuredClone(b as Build) };
      this.legal(build);
      this.engine.sheet(build);
      return build;
    } catch {
      return null;
    }
  }

  save(picture: string) {
    const build = cloneBuild(this.build.peek());
    const old = this.saved.peek().find((s) => s.build.name === build.name);
    const entry: Saved = { id: old?.id ?? crypto.randomUUID(), build, picture, time: Date.now() };
    this.store([entry, ...this.saved.peek().filter((s) => s !== old)], old ? `Updated “${build.name}”` : `Saved “${build.name}”`);
  }

  forget(id: string) {
    const gone = this.saved.peek().find((s) => s.id === id);
    this.store(this.saved.peek().filter((s) => s.id !== id), gone ? `Deleted “${gone.build.name}”` : '');
    if (this.compared.peek()?.includes(id)) this.compared.value = null;
  }

  private store(all: Saved[], done: string) {
    this.saved.value = all;
    if (write(KEY.saved, JSON.stringify(all))) this.say(done);
    else this.say('This browser did not store the build. Copy the link to keep it.', true);
  }

  /** The build from the address, or the one that was open last. */
  async open() {
    try {
      const last = localStorage.getItem(KEY.current);
      const build = last ? this.checked(JSON.parse(last)) : null;
      if (build) this.build.value = build;
    } catch {
      // Nothing usable stored: start with a new build.
    }
    await this.openLink();
    // Only now, or the empty build would overwrite the stored one.
    effect(() => void write(KEY.current, JSON.stringify(this.build.value)));
  }

  async openLink(): Promise<boolean> {
    const code = /^#b=([\w-]+)$/.exec(location.hash)?.[1];
    if (!code) return false;
    const build = await decodeBuild(code);
    history.replaceState(null, '', location.pathname + location.search);
    if (!build) {
      this.say('This link does not hold a readable build.', true);
      return false;
    }
    this.replace(build);
    return true;
  }

  async link(b: Build): Promise<string> {
    return `${location.origin}${location.pathname}#b=${await encodeBuild(b)}`;
  }
}

function write(key: string, text: string): boolean {
  try {
    localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/** Names as in the game's character window. */
export const STATS: { key: StatName; name: string; hint: string }[] = [
  { key: 'MXHP', name: 'Max HP', hint: 'Damage you can take' },
  { key: 'MXSP', name: 'Max SP', hint: 'Fuel for skills' },
  { key: 'MNATK', name: 'Min attack', hint: 'Lowest attack value' },
  { key: 'MXATK', name: 'Max attack', hint: 'Highest attack value' },
  { key: 'DEF', name: 'Defense', hint: 'Taken off every hit' },
  { key: 'PDEF', name: 'Physical resist', hint: 'Percentage taken off every hit before defense, at most 85' },
  { key: 'HIT', name: 'Hit rate', hint: 'Against the dodge of the target' },
  { key: 'FLEE', name: 'Dodge', hint: 'Against the hit rate of the attacker' },
  { key: 'CRT', name: 'Critical', hint: 'Chance of a critical hit in percent, before the level difference; the game window hides it' },
  { key: 'ASPD', name: 'Attack speed', hint: 'As in the game window: 100,000 divided by the milliseconds between two attacks' },
  { key: 'MSPD', name: 'Movement speed', hint: 'Centimetres per second' },
  { key: 'HREC', name: 'HP recovery', hint: 'HP that come back by themselves' },
  { key: 'SREC', name: 'SP recovery', hint: 'SP that come back by themselves' },
  { key: 'MF', name: 'Drop rate', hint: 'Chance of finding items; the game window hides it' },
];

/** Value as shown to the player. */
export const shown = (key: StatName, stats: Record<StatName, number>) =>
  key === 'ASPD' ? (stats.ASPD ? Math.trunc(100000 / stats.ASPD) : 0) : stats[key];
