import { batch, computed, effect, signal } from '@preact/signals';
import type { Item, Monster, Outfit, Skill, State } from '../data.ts';
import { type Build, cloneBuild, newBuild, STAT_KEYS } from '../engine/build.ts';
import type { Engine, Sheet, StatName } from '../engine/engine.ts';
import { displaced, learnProblem, repair, skillCap, skillLevel, skillPoints, statPoints, usedSkillPoints, usedStats, weaponProblem, wearProblem } from '../engine/rules.ts';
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

const KEY = { current: 'top-simulator.current', saved: 'top-simulator.saved', unreadable: 'top-simulator.saved-unreadable' };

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
  /** The picture lacks something because a file could not be loaded. */
  readonly broken = signal(false);
  /** Counts the requests to load the picture again. */
  readonly retries = signal(0);
  /** Another sheet to hold against the current one while something is being considered. */
  readonly preview = signal<Sheet | null>(null);
  private readonly past = signal<Build[]>([]);
  private readonly future = signal<Build[]>([]);
  private noticeTimer = 0;
  /** Saved build that the open one came from. */
  private origin = '';

  readonly sheet = computed(() => this.engine.sheet(this.build.value));
  readonly buffStates = computed<State[]>(() => {
    const b = this.build.value;
    return b.buffs.flatMap((id) => {
      const s = this.engine.skills.get(id);
      return s && !weaponProblem(b, s, this.engine.items, this.engine.data) ? this.engine.buffInfo(b, s).map((x) => x.state) : [];
    });
  });
  readonly statsLeft = computed(() => statPoints(this.build.value.level) - usedStats(this.build.value));
  readonly skillsLeft = computed(() => skillPoints(this.build.value.level) - usedSkillPoints(this.build.value, this.engine.skills));
  readonly canUndo = computed(() => this.past.value.length > 0);
  readonly canRedo = computed(() => this.future.value.length > 0);

  constructor(engine: Engine) {
    this.engine = engine;
    this.saved.value = this.readSaved();
    // Another tab of this page saved or deleted a build.
    window.addEventListener('storage', (e) => {
      if (e.key === KEY.saved) this.saved.value = this.readSaved();
    });
  }

  // --- Changing the build ---------------------------------------------------------------------

  /** Apply a change, bring the build back inside the rules, and tell what that took away. `asked` needs no telling, `also` does. */
  change(run: (b: Build) => void, asked: string[] = [], also: string[] = []) {
    const next = cloneBuild(this.build.peek());
    run(next);
    const gone = [...also, ...this.legal(next)].filter((g) => !asked.includes(g));
    batch(() => {
      if (gone.length) this.say(`Removed: ${gone.slice(0, 4).join(', ')}${gone.length > 4 ? ` and ${gone.length - 4} more` : ''}`);
      this.preview.value = null;
      // What changes nothing is no step to undo.
      if (JSON.stringify(next) === JSON.stringify(this.build.peek())) return;
      this.past.value = [...this.past.peek().slice(-99), this.build.peek()];
      this.future.value = [];
      this.build.value = next;
    });
  }

  legal(b: Build): string[] {
    const gone = repair(b, this.engine.items, this.engine.skills, this.engine.data);
    for (const [slot, gear] of Object.entries(b.gear)) b.gear[Number(slot) as SlotId] = this.engine.tidyGear(gear!);
    b.buffs = b.buffs.filter((id) => this.engine.isBuff(b, this.engine.skills.get(id)!));
    return gone;
  }

  replace(b: Build) {
    this.origin = '';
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
    if (LOOK_SLOTS.includes(slot)) this.fashion.value = true;
    const now = this.build.peek();
    const others = displaced(now, item, slot, this.engine.items);
    this.change(
      (b) => {
        for (const s of others) delete b.gear[s];
        b.gear[slot] = this.engine.newGear(item);
      },
      [],
      others.map((s) => `${this.engine.items.get(now.gear[s]!.id)!.name} (${item.name} takes its place)`),
    );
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

  /** Reads each build by itself, so that one bad entry does not hide the others. What can not be read is kept aside. */
  private readSaved(): Saved[] {
    let text: string | null = null;
    try {
      text = localStorage.getItem(KEY.saved);
    } catch {
      return [];
    }
    if (!text) return [];
    let all: unknown;
    try {
      all = JSON.parse(text);
    } catch {
      all = null;
    }
    const list = Array.isArray(all) ? (all as (Partial<Saved> | null)[]) : [null];
    const good = list.flatMap((s) => {
      const build = this.checked(s?.build);
      return build && typeof s?.id === 'string' ? [{ id: s.id, build, picture: String(s.picture ?? ''), time: Number(s.time) || 0 }] : [];
    });
    if (good.length < list.length) {
      write(KEY.unreadable, text);
      this.say('Some saved builds could not be read. The others are here, and a copy of the original data is kept in this browser.', true);
    }
    return good;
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
    const all = this.readSaved();
    const now = this.build.peek();
    // Only the build that was opened or saved here before is replaced; another one with the same name gets a number.
    const old = all.find((s) => s.id === this.origin && s.build.name === now.name);
    let name = now.name;
    for (let n = 2; !old && all.some((s) => s.build.name === name); n++) name = `${now.name.slice(0, 54)} (${n})`;
    if (name !== now.name) this.build.value = { ...now, name };
    const entry: Saved = { id: old?.id ?? crypto.randomUUID(), build: cloneBuild(this.build.peek()), picture, time: Date.now() };
    this.origin = entry.id;
    this.store([entry, ...all.filter((s) => s !== old)], old ? `Updated “${name}”` : `Saved “${name}”`);
  }

  openSaved(s: Saved) {
    this.replace(s.build);
    this.origin = s.id;
  }

  forget(id: string) {
    const all = this.readSaved();
    const gone = all.find((s) => s.id === id);
    this.store(all.filter((s) => s.id !== id), gone ? `Deleted “${gone.build.name}”` : '');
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
    if (!location.hash.startsWith('#b=')) return false;
    // A link copied out of a text can carry a stray character at its end.
    const code = /^#b=([\w-]+)/.exec(location.hash)?.[1];
    const build = code ? await decodeBuild(code) : null;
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
