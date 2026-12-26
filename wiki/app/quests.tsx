/** Quests: list, page and the repeating tasks. */
import { useMemo } from 'preact/hooks';
import { game, items, links, quests } from './game.ts';
import { change, toggle, useOwn } from './own.ts';
import { useKept, type Route } from './router.ts';
import { Rules, sayRule } from './rules.tsx';
import type { Goal, Quest } from './types.ts';
import {
  BeingLink, classNames, Facts, finder, gold, ItemLink, Note, NpcLink, NumberField, Page, percent, plural, QuestLink, Rich, Section, Select, span, Table, useFind, whole,
} from './ui.tsx';

export function GoalLine({ goal: g }: { goal: Goal }) {
  switch (g.kind) {
    case 'item': return <><ItemLink id={g.id} count={g.count} /></>;
    case 'kill': return <>Defeat {g.count} × <BeingLink id={g.id} /></>;
    case 'send': return <>Deliver it to <NpcLink id={g.id} /></>;
    case 'convoy': return <>Escort <BeingLink id={g.id} /></>;
    case 'explore': return <>{g.text ? <Rich text={g.text} /> : 'Go to the place'}</>;
    default: return <Rich text={g.text} />;
  }
}
/** Items to hand in, and who drops them. */
function Goals({ list }: { list: Goal[] }) {
  return (
    <ul class="goals">
      {list.map((g, i) => {
        const from = g.kind === 'item' ? (links.sources.get(g.id) ?? []).filter((s) => s.by === 'drop').sort((a, b) => b.chance - a.chance) : [];
        const placed = g.kind === 'kill' ? (links.places.get(g.id) ?? []) : [];
        return (
          <li key={i}>
            <GoalLine goal={g} />
            {from.length ? <small class="fog"> from {from.slice(0, 3).map((s, k) => <span key={k}>{k ? ', ' : ''}<BeingLink id={s.being} /> ({percent(s.chance)})</span>)}{from.length > 3 ? ` and ${from.length - 3} more` : ''}</small> : null}
            {placed.length ? <small class="fog"> <a href={`#/map/${placed[0].map}?show=${g.id}`}>show on the map</a></small> : null}
          </li>
        );
      })}
    </ul>
  );
}
const starters = (q: Quest) => [...new Set(q.starts.flatMap((s) => s.npcs))];
const KIND = ['Quest', 'Repeating task', 'Story and item quest'];
const exp = (q: Quest) => q.prize.filter((r) => r[0] === 'AddExp').reduce((n, r) => n + Number(r[1] ?? 0), 0) + q.ends.flatMap((e) => e.acts).filter((r) => r[0] === 'AddExp').reduce((n, r) => n + Number(r[1] ?? 0), 0);
const money = (q: Quest) => [...q.prize, ...(q.ends[0]?.acts ?? [])].filter((r) => r[0] === 'AddMoney').reduce((n, r) => n + Number(r[1] ?? 0), 0);

export function QuestList({ route }: { route: Route }) {
  const [text, box] = useFind('quests', route.query);
  const { done } = useOwn();
  const [kind, setKind] = useKept('quests.kind', -1);
  const [job, setJob] = useKept('quests.job', 0);
  const [state, setState] = useKept('quests.state', 'all');
  const [low, setLow] = useKept<number | null>('quests.low', null);
  const [high, setHigh] = useKept<number | null>('quests.high', null);
  const [map, setMap] = useKept('quests.map', '');
  const npcMap = useMemo(() => new Map(game.npcs.map((n) => [n.id, n.map])), []);
  const rows = useMemo(() => {
    const find = finder(text);
    return game.quests.filter((q) => (kind < 0 || q.kind === kind) && (!job || !q.jobs.length || q.jobs.includes(job)) && (state === 'all' || (state === 'done') === done.includes(q.id))
      && (low === null || q.level[0] >= low) && (high === null || q.level[0] <= high) && (!map || starters(q).some((n) => npcMap.get(n) === map)) && find(q.name, q.id));
  }, [text, kind, job, state, done, low, high, map]);
  return (
    <Page title="Quests" sub={`${whole(rows.length)} of ${whole(game.quests.length)} quests, ${done.length} ticked off`}>
      <div class="filters">
        {box}
        <Select label="Kind" value={kind} options={[{ value: -1, name: 'All kinds' }, ...KIND.map((name, value) => ({ value, name }))]} onChange={setKind} />
        <Select label="Class" value={job} options={[{ value: 0, name: 'Any class' }, ...game.systems.classes.filter((c) => c.id).map((c) => ({ value: c.id, name: c.name }))]} onChange={setJob} />
        <Select label="Starts on" value={map} options={[{ value: '', name: 'All maps' }, ...game.maps.filter((m) => game.npcs.some((n) => n.map === m.id && n.gives.length)).map((m) => ({ value: m.id, name: m.name }))]} onChange={setMap} />
        <NumberField label="Level from" value={low} min={0} max={100} onChange={setLow} />
        <NumberField label="to" value={high} min={0} max={100} onChange={setHigh} />
        <Select label="Progress" value={state} options={[{ value: 'all', name: 'All' }, { value: 'open', name: 'Still to do' }, { value: 'done', name: 'Done' }]} onChange={setState} />
      </div>
      <Table
        id="quests" rows={rows} start="level" rowKey={(q) => q.id} columns={[
          { key: 'done', name: 'Done', show: (q) => <Tick q={q} short /> },
          { key: 'name', name: 'Name', show: (q) => <a class={done.includes(q.id) ? 'done' : ''} href={`#/quest/${q.id}`}>{q.name}</a>, sort: (q) => q.name },
          { key: 'level', name: 'Level', num: true, show: (q) => q.level[0] || '', sort: (q) => q.level[0] },
          { key: 'from', name: 'Starts at', show: (q) => { const s = starters(q); return s.length ? <><NpcLink id={s[0]} />{s.length > 1 ? <small class="fog"> and {s.length - 1} more</small> : null}</> : <span class="fog">no NPC</span>; } },
          { key: 'exp', name: 'Experience', num: true, show: (q) => (exp(q) ? whole(exp(q)) : ''), sort: exp },
          { key: 'gold', name: 'Gold', num: true, show: (q) => (money(q) ? whole(money(q)) : ''), sort: money },
          { key: 'id', name: 'ID', num: true, show: (q) => q.id, sort: (q) => q.id },
        ]}
      />
    </Page>
  );
}
function Tick({ q, short }: { q: Quest; short?: boolean }) {
  const { done } = useOwn();
  return (
    <label class="tick">
      <input type="checkbox" checked={done.includes(q.id)} aria-label={short ? `Done: ${q.name}` : undefined} onChange={() => change((o) => ({ done: toggle(o.done, q.id) }))} />
      {short ? null : <span>I have finished this quest</span>}
    </label>
  );
}

/** Share of the full pay for the n-th task in a row. */
export const payShare = (n: number) => 0.04 + 0.01 * n + 0.05 * Math.floor(n / 10);

export function QuestPage({ route }: { route: Route }) {
  const q = quests.get(Number(route.id));
  if (!q) return <Page title="Quest not found"><p>No quest has the ID {route.id}. <a href="#/quests">All quests</a></p></Page>;
  const before = links.before.get(q.id) ?? [];
  const after = links.after.get(q.id) ?? [];
  const extra = q.ends.flatMap((e) => e.acts).map((r) => [r, sayRule(r)] as const).filter(([, s]) => s !== null);
  return (
    <Page title={q.name} star={`quest:${q.id}`} sub={<>{KIND[q.kind]} · quest {q.id}{q.level[0] ? ` · level ${q.level[1] && q.level[1] < 200 ? span(q.level) : `${q.level[0]} and up`}` : ''}</>}>
      <p class="row"><Tick q={q} /> <Note id={`quest:${q.id}`} /></p>
      {before.length || after.length ? (
        <Facts list={[
          before.length > 0 && ['Comes after', before.map((b, i) => <span key={b}>{i ? ', ' : ''}<QuestLink id={b} /></span>)],
          after.length > 0 && ['Leads to', after.map((b, i) => <span key={b}>{i ? ', ' : ''}<QuestLink id={b} /></span>)],
        ]} />
      ) : null}
      {q.jobs.length ? <p>For {classNames(q.jobs)}.</p> : null}
      <Section title="Start">
        {q.starts.map((s, i) => (
          <div key={i} class="group">
            {s.npcs.length ? <p>{s.npcs.map((n) => <span class="block" key={n}><NpcLink id={n} /></span>)}</p> : <p class="fog">{q.kind === 2 ? 'Begins on its own, by an item or in the story.' : 'No NPC in the server’s scripts offers this quest.'}</p>}
            <Rules list={s.rules.filter((r) => r[0] !== 'NoPfEqual' || !q.jobs.length)} />
            {s.talk ? <blockquote><Rich text={s.talk} /></blockquote> : null}
            {s.acts.some((r) => sayRule(r) !== null) ? <><h3>You receive at the start</h3><Rules list={s.acts} /></> : null}
          </div>
        ))}
      </Section>
      {q.goals.length ? <Section title="What to do"><Goals list={q.goals} />{q.help && q.help !== q.starts[0]?.talk ? <blockquote><Rich text={q.help} /></blockquote> : null}</Section> : null}
      {q.ends.length ? (
        <Section title="Finish">
          {q.ends.map((e, i) => (
            <div key={i} class="group">
              {e.npcs.length ? <p>{e.npcs.map((n) => <span class="block" key={n}><NpcLink id={n} /></span>)}</p> : null}
              {e.talk ? <blockquote><Rich text={e.talk} /></blockquote> : null}
            </div>
          ))}
        </Section>
      ) : null}
      {q.prize.length || extra.length ? (
        <Section title="Rewards" note={q.pick && q.prize.filter((r) => r[0] === 'GiveItem').length > 1 ? 'Pick one of the items.' : undefined}>
          <Rules list={q.prize} />
          <Rules list={q.ends.flatMap((e) => e.acts)} />
        </Section>
      ) : null}
      {q.rounds.length ? <Rounds q={q} /> : null}
    </Page>
  );
}
function Rounds({ q }: { q: Quest }) {
  return (
    <Section title="Tasks" note="The NPC picks one goal of your level bracket at random. The first task in a row pays 5% of the full experience and gold; each further one pays 1% more, and every tenth adds 5% on top.">
      {q.deliverTo.length ? <p>Deliveries go to {q.deliverTo.slice(0, 12).map((n, i) => <span key={n}>{i ? ', ' : ''}<NpcLink id={n} place={false} /></span>)}{q.deliverTo.length > 12 ? ` and ${q.deliverTo.length - 12} more NPCs` : ''}.</p> : null}
      {q.rounds.map((r, i) => (
        <details key={i}>
          <summary>Level {r.level === r.to ? r.level : `${r.level}–${r.to}`}: {whole(r.exp)} experience and {gold(r.money)} at full pay, {plural(r.goals.length, 'goal')}</summary>
          <p class="fog">First task {whole(r.exp * payShare(1))} experience and {gold(r.money * payShare(1))}, tenth {whole(r.exp * payShare(10))} and {gold(r.money * payShare(10))}, twentieth {whole(r.exp * payShare(20))} and {gold(r.money * payShare(20))}.</p>
          <Goals list={r.goals} />
          {r.bonus.map((b) => (
            <div key={b.after} class="group">
              <h3>Bonus after {b.after} tasks</h3>
              <ul class="flow">{[...b.items].sort((x, y) => y[1] - x[1]).filter(([id]) => items.has(id)).map(([id, c]) => <li key={id}><b class="chance">{percent(c)}</b> <ItemLink id={id} /></li>)}</ul>
            </div>
          ))}
        </details>
      ))}
    </Section>
  );
}
