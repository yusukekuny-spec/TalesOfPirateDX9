import { useMemo, useState } from 'preact/hooks';
import type { Monster, Skill } from '../data.ts';
import type { DamageResult } from '../engine/engine.ts';
import { REBIRTH_SKILL, skillLevel, weaponProblem } from '../engine/rules.ts';
import { Icon, percent, Section, useStore, whole } from './common.tsx';

interface Attack {
  skill: Skill;
  level: number;
  result: DamageResult;
}

export function DamageTab({ onPlay }: { onPlay: (skill: Skill, level: number) => void }) {
  const store = useStore();
  const { engine } = store;
  const b = store.build.value;
  const monster = store.monster.value;

  const { attacks, helps, blocked, bare } = useMemo(() => {
    if (!monster) return { attacks: [], helps: [], blocked: [], bare: false };
    const learned = engine.data.skills
      .filter((s) => s.kind === 'active' && s.fn.effect && s.srcType !== 2 && skillLevel(b, s.id) > 0)
      .map((skill) => ({ skill, why: weaponProblem(b, skill, engine.items, engine.data) }));
    const known = learned.filter((x) => !x.why).map((x) => x.skill);
    const basic = engine.basicAttack(b);
    const all: Attack[] = [];
    for (const skill of basic ? [basic, ...known] : known) {
      const level = Math.max(1, skillLevel(b, skill.id));
      const result = engine.damage(b, monster, skill, level);
      if (result) all.push({ skill, level, result });
    }
    return {
      bare: !basic,
      blocked: learned.filter((x) => x.why && x.skill.helpful !== 1),
      attacks: all.filter((a) => a.skill.helpful !== 1),
      helps: all.filter((a) => a.skill.helpful === 1 && (a.result.healed > 0 || a.result.states.some((s) => s.healed > 0))),
    };
  }, [b, monster]);

  return (
    <>
      <MonsterPicker />
      {monster && (
        <>
          <Section title="Your attacks">
            {attacks.map((a) => (
              <AttackRow key={a.skill.id} attack={a} hp={monster.attr.MXHP ?? 0} onPlay={onPlay} />
            ))}
            {bare && <p class="note">The server has no normal attack for what you hold. Axes and pickaxes, for example, are only tools.</p>}
            {blocked.map((x) => (
              <p class="note" key={x.skill.id}>
                {x.skill.name}: {x.why}.
              </p>
            ))}
            {Object.keys(b.skills).length === 0 && !REBIRTH_SKILL[b.job] && <p class="note">Learn attack skills to see them here.</p>}
            <p class="note">
              Worked out by running the server’s own scripts 2,000 times per attack, with your weapon in hand and your running skills on. Lowest and highest are the ends of
              what the scripts can roll.
            </p>
          </Section>
          {helps.length > 0 && (
            <Section title="Healing">
              {helps.map((a) => (
                <div class="attack" key={a.skill.id}>
                  <Icon name={a.skill.icon} label={a.skill.name} size={32} />
                  <div>
                    <strong>{a.skill.name}</strong> <small>level {a.level}</small>
                    <p>
                      {a.result.healed > 0 && `Gives back ${whole(a.result.healed)} HP.`}
                      {a.result.states.filter((s) => s.healed > 0).map((s) => ` ${whole(s.healed)} HP over ${s.time} s for whoever stays in it.`)}
                    </p>
                  </div>
                </div>
              ))}
            </Section>
          )}
        </>
      )}
    </>
  );
}

function AttackRow({ attack: { skill, level, result: r }, hp, onPlay }: { attack: Attack; hp: number; onPlay: (skill: Skill, level: number) => void }) {
  const hurt = r.states.reduce((n, s) => n + s.hurt * s.chance, 0);
  const total = r.average + hurt;
  const uses = total > 0 ? Math.ceil(hp / total) : null;
  // Without a miss or a critical there is only one kind of hit.
  const normal = r.normal ?? r.critical;
  return (
    <div class="attack" data-attack={skill.id}>
      <Icon name={skill.icon} label={skill.name} size={32} />
      <div>
        <strong>{skill.kind === 'inborn' ? 'Basic attack' : skill.name}</strong>{' '}
        <small>
          {skill.kind === 'inborn' ? `with ${skill.name}` : `level ${level}`}, every {(r.interval / 1000).toFixed(1)} s
        </small>
        {total > 0 ? (
          <dl>
            <div>
              <dt>Lowest</dt>
              <dd>{whole(normal?.min ?? 0)}</dd>
            </div>
            <div>
              <dt>Highest</dt>
              <dd>{whole(normal?.max ?? 0)}</dd>
            </div>
            <div class="main">
              <dt>Average</dt>
              <dd>{whole(total)}</dd>
            </div>
            <div>
              <dt>Per second</dt>
              <dd>{whole(total / (r.interval / 1000))}</dd>
            </div>
            <div>
              <dt>To kill</dt>
              <dd>{uses === null ? 'never' : `${whole(uses)}×`}</dd>
            </div>
          </dl>
        ) : (
          <p>No direct damage.</p>
        )}
        <p>
          {[
            r.miss > 0 && `misses ${percent(r.miss)}`,
            r.crit > 0 && r.critical && r.normal && `critical ${percent(r.crit)} for ${whole(r.critical.min)} to ${whole(r.critical.max)}, counted in the average`,
            ...r.states.map((s) => {
              const what = `${s.ground ? 'leaves' : s.own ? 'gives you' : 'puts on'} ${s.state.name}${s.time > 0 ? ` for ${s.time} s` : ''}`;
              return `${s.chance < 1 ? `${percent(s.chance)} chance: ` : ''}${what}${s.hurt > 0 ? ` (${whole(s.hurt)} damage in ${s.pulses} steps, counted in the average)` : ''}`;
            }),
          ]
            .filter(Boolean)
            .join('; ')}
        </p>
      </div>
      <button type="button" class="small" onClick={() => onPlay(skill, level)} aria-label={`Play ${skill.name}`}>
        ▶ Play
      </button>
    </div>
  );
}

function MonsterPicker() {
  const store = useStore();
  const { data } = store.engine;
  const monster = store.monster.value;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(!monster);
  const list = useMemo(() => {
    const q = text.trim().toLowerCase();
    const near = store.build.value.level;
    const seen = new Set<string>();
    return data.monsters
      .filter((m) => m.name.toLowerCase().includes(q) && (m.attr.MXHP ?? 0) > 0)
      .filter((m) => {
        // The table repeats many monsters with the same values.
        const key = `${m.name}/${m.level}/${m.attr.MXHP}/${m.attr.DEF}`;
        return !seen.has(key) && seen.add(key);
      })
      .sort((a, b) => (q ? a.level - b.level : Math.abs(a.level - near) - Math.abs(b.level - near)) || a.name.localeCompare(b.name))
      .slice(0, 80);
  }, [text, store.build.value.level]);
  const pick = (m: Monster | null) => {
    store.monster.value = m;
    setOpen(!m);
  };
  return (
    <Section
      title="Target"
      side={
        monster && (
          <span class="row">
            <button type="button" class="small" onClick={() => setOpen(!open)}>
              Change
            </button>
            <button type="button" class="small" onClick={() => pick(null)}>
              Remove
            </button>
          </span>
        )
      }
    >
      {monster && (
        <div class="worn" data-testid="monster">
          <Icon name={monster.icon} label={monster.name} size={40} />
          <div>
            <strong>{monster.name}</strong>
            <small>
              Level {monster.level}, {whole(monster.attr.MXHP ?? 0)} HP, defense {monster.attr.DEF ?? 0}, physical resist {monster.attr.PDEF ?? 0}, dodge {monster.attr.FLEE ?? 0}
            </small>
          </div>
        </div>
      )}
      {open && (
        <>
          <input type="search" placeholder="Search monsters" aria-label="Search monsters" value={text} onInput={(e) => setText(e.currentTarget.value)} />
          {!text && <p class="note">Closest to your level first.</p>}
          <ul class="items short">
            {list.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => pick(m)} data-monster={m.id}>
                  <Icon name={m.icon} label={m.name} size={28} />
                  <span>
                    {m.name}
                    <small>
                      Level {m.level}, {whole(m.attr.MXHP ?? 0)} HP
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}
