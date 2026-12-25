import type { Skill } from '../data.ts';
import { classLevel, isSecondClass, MYSTIC_POWER, PARENT, REBIRTH_SKILL, skillCap, UNAVAILABLE, weaponProblem } from '../engine/rules.ts';
import { Icon, Section, Stepper, useStore } from './common.tsx';

interface Node {
  skill: Skill;
  below: Node[];
}

const SHAPES: Record<number, (r: number[]) => string> = {
  1: (r) => `line, ${r[1] / 100} m long`,
  2: (r) => `fan, ${r[1] / 100} m`,
  3: (r) => `square, ${r[1] / 100} m`,
  4: (r) => `circle, ${r[1] / 100} m`,
};

export function SkillsTab({ onPlay }: { onPlay: (skill: Skill, level: number) => void }) {
  const store = useStore();
  const { engine } = store;
  const b = store.build.value;
  const names = engine.data.classNames;
  const rebirth = [REBIRTH_SKILL[b.job], MYSTIC_POWER].map((id) => engine.skills.get(id)).filter((s) => s !== undefined);
  const mine = engine.data.skills.filter((s) => s.kind !== 'inborn' && skillCap(s, b.job) > 0 && !(s.id === MYSTIC_POWER || Object.values(REBIRTH_SKILL).includes(s.id)));
  const first = PARENT[b.job];
  const early = isSecondClass(b.job) ? mine.filter((s) => skillCap(s, first) > 0) : mine;
  const late = mine.filter((s) => !early.includes(s));
  const groups = [
    { title: `${names[isSecondClass(b.job) ? first : b.job]} skills`, skills: early },
    { title: `${names[b.job]} skills`, skills: late },
  ].filter((g) => g.skills.length);

  return (
    <>
      <div class="bar">
        <span class={`left${store.skillsLeft.value > 0 ? ' some' : ''}`} data-testid="skill-points">
          {store.skillsLeft.value} skill points left
        </span>
        <button type="button" class="small" onClick={() => store.change((x) => ((x.skills = {}), (x.buffs = [])))}>
          Forget all skills
        </button>
      </div>
      {b.job === 0 && (
        <Section title="No class yet">
          <p class="note">Skills open up with a class at level {classLevel(1)}. Pick one under Character.</p>
        </Section>
      )}
      {groups.map((g) => (
        <Section key={g.title} title={g.title}>
          <Tree nodes={tree(g.skills)} onPlay={onPlay} />
        </Section>
      ))}
      {isSecondClass(b.job) && (
        <Section title="Rebirth skills">
          {b.rebirth ? (
            <Tree nodes={rebirth.map((skill) => ({ skill, below: [] }))} onPlay={onPlay} />
          ) : (
            <p class="note">{rebirth.map((s) => s.name).join(' and ')} come with a rebirth. Choose one under Character.</p>
          )}
        </Section>
      )}
    </>
  );
}

/** Every skill hangs below the last skill that it needs. */
function tree(skills: Skill[]): Node[] {
  const nodes = new Map(skills.map((s) => [s.id, { skill: s, below: [] as Node[] }]));
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.skill.needs.map((n) => nodes.get(n.id)).filter((n) => n && n !== node).pop();
    (parent ? parent.below : roots).push(node);
  }
  const order = (a: Node, c: Node) => a.skill.level - c.skill.level || a.skill.id - c.skill.id;
  const sort = (list: Node[]) => {
    list.sort(order);
    for (const n of list) sort(n.below);
  };
  sort(roots);
  return roots;
}

function Tree({ nodes, onPlay }: { nodes: Node[]; onPlay: (skill: Skill, level: number) => void }) {
  return (
    <ul class="tree">
      {nodes.map((n) => (
        <li key={n.skill.id}>
          <SkillRow skill={n.skill} onPlay={onPlay} />
          {n.below.length > 0 && <Tree nodes={n.below} onPlay={onPlay} />}
        </li>
      ))}
    </ul>
  );
}

function SkillRow({ skill, onPlay }: { skill: Skill; onPlay: (skill: Skill, level: number) => void }) {
  const store = useStore();
  const { engine } = store;
  const b = store.build.value;
  const given = skill.id === MYSTIC_POWER || Object.values(REBIRTH_SKILL).includes(skill.id);
  const level = store.level(skill);
  const cap = skillCap(skill, b.job);
  const gone = UNAVAILABLE[skill.id] ?? (skill.book === null && !given ? 'No skill book teaches this on the server.' : null);
  const next = !gone && !given && level < cap ? store.learning(skill, level + 1) : null;
  const weapon = weaponProblem(b, skill, engine.items, engine.data);
  const n = engine.numbers(skill, Math.max(level, 1));
  const buff = !gone && skill.kind === 'active' && engine.isBuff(b, skill);
  const on = b.buffs.includes(skill.id);
  const facts = [
    n.sp > 0 && `${n.sp} SP`,
    n.energy > 0 && `${n.energy} coral energy`,
    skill.kind === 'active' && n.cooldown !== null && `${n.cooldown} s cooldown`,
    skill.kind === 'active' && skill.distance > 0 && `reach ${skill.distance / 100} m`,
    n.range && SHAPES[n.range[0]]?.(n.range),
  ].filter(Boolean);

  return (
    <div class={`skill${level ? ' known' : ''}${gone ? ' gone' : ''}`} data-skill={skill.id}>
      <Icon name={skill.icon} label={skill.name} size={36} />
      <div class="about">
        <strong>
          {skill.name} {skill.kind === 'passive' && <em>always on</em>} {skill.srcType === 2 && <em>ship only</em>}
        </strong>
        <small>{skill.text}</small>
        {skill.effectText && <small>{skill.effectText}</small>}
        {!gone && facts.length > 0 && (
          <small class="facts">
            {level ? `Level ${level}` : 'Level 1'}: {facts.join(', ')}
          </small>
        )}
        {gone && <small class="warn">{gone}</small>}
        {!gone && !level && skill.needs.length > 0 && (
          <small>Needs {skill.needs.map((x) => `${engine.skills.get(x.id)?.name ?? x.id} ${x.level}`).join(', ')}</small>
        )}
        {!gone && next?.problem && <small class="warn">{next.problem}</small>}
        {!gone && level > 0 && weapon && <small class="warn">{weapon}</small>}
      </div>
      {!gone && (
        <div class="act">
          {given ? (
            <span class="given">Level {level}</span>
          ) : (
            <>
              <Stepper label={`${skill.name} level`} value={level} min={0} max={cap} onChange={(v) => store.learn(skill, v)} />
              <button type="button" class="small" disabled={level >= cap || !!next?.problem} onClick={() => store.learnMost(skill)}>
                Max
              </button>
            </>
          )}
          {skill.kind === 'active' && skill.srcType !== 2 && (
            <button type="button" class="small" disabled={!!weapon} title={weapon ?? undefined} onClick={() => onPlay(skill, Math.max(level, 1))}>
              ▶ Play
            </button>
          )}
          {buff && (
            <button type="button" class="small toggle" aria-pressed={on} disabled={!on && (!level || !!weapon)} onClick={() => store.toggleBuff(skill)}>
              {!on ? 'Switch on' : weapon ? 'Paused' : 'Running'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
