import { type Build, newBuild, STAT_KEYS } from '../../src/engine/build.ts';
import type { Engine } from '../../src/engine/engine.ts';
import { CLASSES, classLevel, isSecondClass, MAX_LEVEL, mayBecome, repair, skillCap, statPoints, wearProblem } from '../../src/engine/rules.ts';
import { GEAR_SLOTS, type SlotId } from '../../src/engine/slots.ts';

/** Repeatable choices without a random generator. */
const pick = <T>(list: T[], n: number): T | undefined => (list.length ? list[(n * 7919 + 13) % list.length] : undefined);

/** A build of a class with stats, gear, gems, skills and rebirth filled in. */
export function sampleBuild(e: Engine, character: number, job: number, level: number, n: number): Build {
  const b = newBuild(character);
  Object.assign(b, { job, level, rebirth: isSecondClass(job) && level === MAX_LEVEL ? n % 4 : 0 });
  for (let left = statPoints(level), i = n; left > 0; left--, i++) b.stats[STAT_KEYS[(i * i + n) % 5]]++;
  for (const slot of GEAR_SLOTS) {
    const item = pick(e.data.items.filter((i) => i.slots.includes(slot) && i.level >= level - 25 && wearProblem(b, i, e.data) === null), n + slot);
    if (!item || (slot === 6 && b.gear[9 as SlotId])) continue;
    const gear = e.newGear(item);
    e.rolls(item).slice(0, 4).forEach((r, i) => (gear.roll[r.bonus] = Math.min(r.max, Math.max(r.min, ((n + i) % 11) * 10))));
    gear.sockets = n % 4;
    e.gemsFor(item).slice(n % 3, (n % 3) + gear.sockets).forEach((g, i) => gear.gems.push({ gem: g.no, level: Math.min(g.max, 1 + ((n + i) % 9)) }));
    if (gear.level === 0) gear.level = n % 11;
    b.gear[slot] = gear;
  }
  for (const s of e.data.skills) if (skillCap(s, job) && s.book !== null) b.skills[s.id] = skillCap(s, job);
  repair(b, e.items, e.skills, e.data);
  return b;
}

/** Walks through everything the page can ask the scripts. */
export function playScenarios(e: Engine): void {
  let n = 0;
  for (const job of CLASSES) {
    for (const character of [1, 2, 3, 4]) {
      if (!mayBecome(character, job)) continue;
      for (const level of new Set([classLevel(job), 55, MAX_LEVEL])) {
        const b = sampleBuild(e, character, job, level, n++);
        e.sheet(b);
        b.buffs = e.data.skills.filter((s) => b.skills[s.id] && e.isBuff(b, s)).map((s) => s.id);
        e.sheet(b);
        const monster = e.data.monsters[(n * 101) % e.data.monsters.length];
        for (const s of e.data.skills) if (b.skills[s.id] && s.kind === 'active' && s.fn.effect) e.damage(b, monster, s, b.skills[s.id], 40);
        const basic = e.basicAttack(b);
        if (basic) e.damage(b, monster, basic, 1, 40);
      }
    }
  }
  for (const s of e.data.skills) for (const level of [1, 5, 10]) e.numbers(s, level);
  for (let l = 1; l <= 9; l++) {
    e.forgeChance(l);
    e.combineChance(l, false);
    e.combineChance(l, true);
    e.upgradeChance(l);
  }
}
