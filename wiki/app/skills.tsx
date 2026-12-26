/** Classes, skills and the effects they leave behind. */
import { useMemo, useState } from 'preact/hooks';
import { game } from './game.ts';
import { useKept, type Route } from './router.ts';
import type { Skill } from './types.ts';
import { BeingLink, BODIES, Choice, className, Facts, finder, Icon, ItemLink, Page, Rich, Section, Select, SkillLink, StateName, Table, typeName, useFind, whole } from './ui.tsx';

const forAll = (s: Skill) => s.jobs.some(([j]) => j < 0);
/** Level at which a player can learn it: the book's, where the table names none. */
const from = (s: Skill) => (s.level > 0 ? s.level : s.bookLevel || Infinity);
const level = (s: Skill) => (Number.isFinite(from(s)) ? from(s) : '');
/** Skills and items that put an effect on somebody, the first few until all are wanted. */
function From({ skills, items: from }: { skills: number[]; items: number[] }) {
  const [all, setAll] = useState(false);
  const list = [...skills.map((k) => <SkillLink id={k} />), ...from.map((k) => <ItemLink id={k} size={20} />)];
  return (
    <>
      {(all ? list : list.slice(0, 4)).map((x, i) => <span class="block" key={i}>{x}</span>)}
      {list.length > 4 && !all ? <button type="button" class="quiet" onClick={() => setAll(true)}>{`and ${list.length - 4} more`}</button> : null}
    </>
  );
}
const learnable = (s: Skill) => s.books.length > 0;
const KIND: Record<number, string> = { 0: 'Basic', 1: 'Active', 2: 'Passive' };

export function SkillList({ route }: { route: Route }) {
  const [text, box] = useFind('skills', route.query);
  const [job, setJob] = useKept('skills.job', 0);
  const [only, setOnly] = useKept('skills.only', 'book');
  const rows = useMemo(() => {
    const find = finder(text);
    return game.skills.filter((s) => (!job || forAll(s) || s.jobs.some(([j]) => j === job)) && (only === 'all' || learnable(s) === (only === 'book')) && find(s.name, s.id));
  }, [text, job, only]);
  return (
    <Page title="Skills" sub={`${whole(rows.length)} of ${whole(game.skills.length)} skills`}>
      <div class="filters">
        {box}
        <Select label="Class" value={job} options={[{ value: 0, name: 'Any class' }, ...game.systems.classes.filter((c) => c.id).map((c) => ({ value: c.id, name: c.name }))]} onChange={setJob} />
        <Choice label="Kind" value={only} options={[{ value: 'book', name: 'Players learn' }, { value: 'other', name: 'Monsters and system' }, { value: 'all', name: 'All' }]} onChange={setOnly} />
      </div>
      <Table
        id="skills" rows={rows} start="name" rowKey={(s) => s.id} columns={[
          { key: 'name', name: 'Skill', show: (s) => <a class="thing" href={`#/skill/${s.id}`}><Icon name={s.icon} label={s.name} size={32} /><span>{s.name}</span></a>, sort: (s) => s.name },
          { key: 'jobs', name: 'Classes', show: (s) => (forAll(s) ? 'All' : s.jobs.map(([j]) => className(j)).join(', ')) },
          { key: 'level', name: 'From level', num: true, show: level, sort: from },
          { key: 'max', name: 'Highest', num: true, show: (s) => Math.max(...s.jobs.map(([, n]) => n), 0) || '', sort: (s) => Math.max(...s.jobs.map(([, n]) => n), 0) },
          { key: 'text', name: 'What it does', show: (s) => <Rich text={s.text} /> },
          { key: 'id', name: 'ID', num: true, show: (s) => s.id, sort: (s) => s.id },
        ]}
      />
    </Page>
  );
}

export function SkillPage({ route }: { route: Route }) {
  const s = game.skills.find((x) => x.id === Number(route.id));
  if (!s) return <Page title="Skill not found"><p>No skill has the ID {route.id}. <a href="#/skills">All skills</a></p></Page>;
  const levels = Math.max(s.sp.length, s.cooldown.length, s.energy.length, s.endure.length);
  const top = Math.max(...s.jobs.map(([, n]) => n), 0);
  const changes = (l: number[]) => l.some((v) => v);
  const next = game.skills.filter((x) => x.needs.some(([n]) => n === s.id));
  const puts = game.states.filter((x) => x.skills.includes(s.id));
  const users = game.beings.filter((b) => b.skills.some(([k, share]) => k === s.id && share > 0));
  const table: [string, number[], string][] = [['SP', s.sp, ''], ['Cooldown', s.cooldown, ' s'], ['Energy', s.energy, ''], ['Durability', s.endure, '']];
  const shown = table.filter(([, l]) => changes(l));
  return (
    <Page title={s.name} star={`skill:${s.id}`} icon={<Icon name={s.icon} label={s.name} size={64} />} sub={<>{KIND[s.kind] ?? 'Internal'} skill · skill {s.id}</>}>
      {s.text ? <p class="lead"><Rich text={s.text} /></p> : null}
      {s.effect ? <p><Rich text={s.effect} /></p> : null}
      {s.cost ? <p><Rich text={s.cost} /></p> : null}
      <Facts list={[
        ['Classes', forAll(s) ? 'All' : s.jobs.map(([j, n]) => `${className(j)} (up to level ${n})`).join(', ')],
        level(s) !== '' && ['Character level', s.level > 0 ? level(s) : <>{level(s)} <small class="fog">says its book; the server does not check it</small></>],
        s.points > 0 && learnable(s) && ['Skill points per level', s.points],
        s.needs.length > 0 && ['Needs', s.needs.map(([k, n], i) => <span key={k}>{i ? ', ' : ''}<SkillLink id={k} /> level {n}</span>)],
        next.length > 0 && ['Opens', next.map((k, i) => <span key={k.id}>{i ? ', ' : ''}<SkillLink id={k.id} /></span>)],
        s.weapons.length > 0 && ['With', s.weapons.map(typeName).join(', ')],
        s.distance > 0 && ['Reach', whole(s.distance)],
        s.state > 0 && ['Leaves the effect', <StateName id={s.state} />],
        puts.length > 0 && ['Effect', puts.map((x, i) => <span key={x.id}>{i ? ', ' : ''}<StateName id={x.id} /></span>)],
        s.books.length > 0 && ['Skill book', s.books.map((b) => <span class="block" key={b}><ItemLink id={b} /></span>)],
      ]} />
      {levels > 0 && shown.length ? (
        <Section title="By level" note="As the server’s own formulas give them.">
          <div class="table-box">
            <table class="table small">
              <thead><tr><th>Level</th>{Array.from({ length: Math.min(levels, top || levels) }, (_, i) => <th class="num" key={i}>{i + 1}</th>)}</tr></thead>
              <tbody>{shown.map(([name, l, unit]) => <tr key={name}><th>{name}</th>{l.slice(0, top || levels).map((v, i) => <td class="num" key={i}>{Number(v.toFixed(2))}{unit}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Section>
      ) : null}
      {users.length ? <Section title="Creatures that use it"><ul class="flow">{users.slice(0, 80).map((b) => <li key={b.id}><BeingLink id={b.id} /></li>)}</ul>{users.length > 80 ? <p class="fog">and {users.length - 80} more</p> : null}</Section> : null}
    </Page>
  );
}

const CAN = ['move', 'use skills', 'attack', 'trade', 'use items', 'be attacked', 'be helped with items', 'be reached by skills', '', '', 'open the inventory', 'talk to NPCs'];
export function StateList({ route }: { route: Route }) {
  const [text, box] = useFind('states', route.query);
  const rows = useMemo(() => { const find = finder(text); return game.states.filter((s) => find(s.name, s.id)); }, [text]);
  return (
    <Page title="Effects" sub="Everything that skills, items and places can put on a character">
      <div class="filters">{box}</div>
      <Table
        id="states" rows={rows} start="name" rowKey={(s) => s.id} columns={[
          { key: 'name', name: 'Effect', show: (s) => <span class="thing">{s.icon ? <Icon name={s.icon} label={s.name} size={28} /> : null}<span>{s.name}</span></span>, sort: (s) => s.name },
          { key: 'text', name: 'What it does', show: (s) => <Rich text={s.text} /> },
          { key: 'can', name: 'While it lasts', show: (s) => { const no = CAN.filter((c, i) => c && !s.can[i]); return no.length ? `cannot ${no.join(', ')}${s.can[8] ? '' : '; invisible'}` : s.can[8] ? '' : 'invisible'; } },
          { key: 'from', name: 'From', show: (s) => <From key={s.id} skills={s.skills} items={s.items} /> },
          { key: 'id', name: 'ID', num: true, show: (s) => s.id, sort: (s) => s.id },
        ]}
      />
    </Page>
  );
}

export function Classes() {
  const { classes } = game.systems;
  const [picked, setPicked] = useKept('classes', 1);
  const c = classes.find((x) => x.id === picked) ?? classes[1];
  const first = c.from ? classes.find((x) => x.id === c.from)! : null;
  const later = classes.filter((x) => x.from === c.id && c.id);
  const bodies = [...new Set(c.bodies.length ? c.bodies : later.flatMap((x) => x.bodies))].sort();
  const own = game.skills.filter((s) => learnable(s) && s.jobs.some(([j]) => j === c.id)).sort((a, b) => from(a) - from(b) || a.id - b.id);
  const change = game.quests.filter((q) => [...q.prize, ...q.ends.flatMap((e) => e.acts)].some((r) => r[0] === 'SetProfession' && r[1] === c.id));
  const gear = game.items.filter((i) => i.jobs.includes(c.id) && i.slots.length);
  const types = [...new Set(gear.map((i) => i.type))].filter((t) => ![31, 41, 42].includes(t));
  return (
    <Page title="Classes" sub="Choose a first class, then its second class from level 40">
      <Choice label="Class" value={c.id} options={classes.filter((x) => x.id).map((x) => ({ value: x.id, name: x.name }))} onChange={setPicked} />
      <Section title={c.name}>
        <Facts list={[
          first && ['Grows out of', first.name],
          later.length > 0 && ['Becomes', later.map((x) => x.name).join(' or ')],
          [first ? 'Characters' : 'Characters with a second class', bodies.map((b) => BODIES[b]).join(', ')],
          types.length > 0 && ['Equipment made for it', types.map(typeName).join(', ')],
          change.length > 0 && ['Class quest', change.map((q, i) => <span key={q.id}>{i ? ', ' : ''}<a href={`#/quest/${q.id}`}>{q.name}</a></span>)],
        ]} />
      </Section>
      <Section title="Skills" note={first ? `${c.name}s also keep the skills of the ${first.name}.` : undefined}>
        <Table
          key={c.id} id={`class${c.id}`} rows={own} columns={[
            { key: 'name', name: 'Skill', show: (s) => <SkillLink id={s.id} />, sort: (s) => s.name },
            { key: 'level', name: 'From level', num: true, show: level, sort: from },
            { key: 'max', name: 'Highest', num: true, show: (s) => s.jobs.find(([j]) => j === c.id)![1], sort: (s) => s.jobs.find(([j]) => j === c.id)![1] },
            { key: 'needs', name: 'Needs', show: (s) => s.needs.map(([k, n], i) => <span key={k}>{i ? ', ' : ''}<SkillLink id={k} /> {n}</span>) },
            { key: 'book', name: 'Book', show: (s) => s.books.slice(0, 2).map((b) => <ItemLink key={b} id={b} />) },
            { key: 'text', name: 'What it does', show: (s) => <Rich text={s.text} /> },
          ]}
        />
      </Section>
    </Page>
  );
}
