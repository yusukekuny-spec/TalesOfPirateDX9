/** The list of items and the page of one item. */
import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { game, groupOf, GROUPS, items, links, type Group, type Source, type Use } from './game.ts';
import { Model } from './model.tsx';
import { change, useOwn } from './own.ts';
import { useKept, type Route } from './router.ts';
import type { Item, Outcome, Recipe, Trade } from './types.ts';
import {
  ATTR_NAMES, BeingLink, BODIES, bonusLines, className, classNames, Facts, finder, gold, Icon, ItemLink, mainBonuses, mapName, Note, NpcLink, NumberField, Page, percent, QuestLink, Rich,
  Section, Select, SkillLink, SLOTS, span, Spot, Table, typeName, useFind, whole, type Column,
} from './ui.tsx';

export const canUse = (i: Item, job: number, body: number) => (!job || !i.jobs.length || i.jobs.includes(job)) && (!body || !i.bodies.length || i.bodies.includes(body));
const known = (i: Item) => (links.sources.get(i.id)?.length ?? 0) > 0;

const NAME: Column<Item> = { key: 'name', name: 'Item', show: (i) => <ItemLink id={i.id} size={32} />, sort: (i) => i.name };
const itemColumns: Column<Item>[] = [
  NAME,
  { key: 'type', name: 'Type', show: (i) => typeName(i.type), sort: (i) => typeName(i.type) },
  { key: 'level', name: 'Level', num: true, show: (i) => i.level || '', sort: (i) => i.level },
  { key: 'jobs', name: 'Classes', show: (i) => classNames(i.jobs) },
  { key: 'main', name: 'Main bonuses', show: (i) => <span class="tight">{mainBonuses(i)}</span> },
  { key: 'price', name: 'Price', num: true, title: 'What an NPC asks for it. NPCs buy for half.', show: (i) => (i.price ? whole(i.price) : ''), sort: (i) => i.price },
  { key: 'id', name: 'ID', num: true, show: (i) => i.id, sort: (i) => i.id },
];

export function ItemList({ route }: { route: Route }) {
  const [text, box] = useFind('items', route.query);
  const [group, setGroup] = useKept<Group | ''>('items.group', '');
  const [type, setType] = useKept('items.type', -1);
  const [job, setJob] = useKept('items.job', 0);
  const [body, setBody] = useKept('items.body', 0);
  const [low, setLow] = useKept<number | null>('items.low', null);
  const [high, setHigh] = useKept<number | null>('items.high', null);
  const [seen, setSeen] = useKept('items.seen', 'all');
  const [by, setBy] = useKept('items.by', '');
  const types = useMemo(() => [...new Set(game.items.filter((i) => !group || groupOf(i) === group).map((i) => i.type))].sort((a, b) => typeName(a).localeCompare(typeName(b))), [group]);
  const rows = useMemo(() => {
    const find = finder(text);
    const t = types.includes(type) ? type : -1;
    const list = game.items.filter((i) => (!group || groupOf(i) === group) && (t < 0 || i.type === t) && canUse(i, job, body) && (low === null || i.level >= low) && (high === null || i.level <= high)
      && (seen === 'all' || known(i) === (seen === 'yes')) && find(i.name, i.id));
    if (!by) return list;
    return list.filter((i) => i.flat[by] || i.coef[by]).sort((a, b) => (b.flat[by]?.[1] ?? 0) - (a.flat[by]?.[1] ?? 0) || (b.coef[by] ?? 0) - (a.coef[by] ?? 0));
  }, [text, group, type, job, body, low, high, seen, by, types]);
  const columns = by ? [
    NAME, itemColumns[1], itemColumns[2], itemColumns[3],
    { key: 'by', name: ATTR_NAMES[by], num: true, sort: (i: Item) => (i.flat[by]?.[1] ?? 0) * 1e4 + (i.coef[by] ?? 0), show: (i: Item) => [i.flat[by] ? span(i.flat[by]) : '', i.coef[by] ? `${i.coef[by] / 10}%` : ''].filter(Boolean).join(', ') },
    itemColumns[5], itemColumns[6],
  ] : itemColumns;
  return (
    <Page title="Items" sub={`${whole(rows.length)} of ${whole(game.items.length)} items`}>
      <div class="filters">
        {box}
        <Select label="Kind" value={group} options={[{ value: '' as Group | '', name: 'Everything' }, ...GROUPS.map((g) => ({ value: g as Group | '', name: g }))]} onChange={setGroup} />
        <Select label="Type" value={types.includes(type) ? type : -1} options={[{ value: -1, name: 'All types' }, ...types.map((t) => ({ value: t, name: typeName(t) }))]} onChange={setType} />
        <Select label="Class" value={job} options={[{ value: 0, name: 'Any class' }, ...game.systems.classes.filter((c) => c.id).map((c) => ({ value: c.id, name: c.name }))]} onChange={setJob} />
        <Select label="Character" value={body} options={BODIES.map((name, value) => ({ value, name: name || 'Any character' }))} onChange={setBody} />
        <NumberField label="Level from" value={low} min={0} max={100} onChange={setLow} />
        <NumberField label="to" value={high} min={0} max={100} onChange={setHigh} />
        <Select label="Best by" value={by} options={[{ value: '', name: 'No bonus chosen' }, ...Object.entries(ATTR_NAMES).filter(([k]) => game.items.some((i) => i.flat[k] || i.coef[k])).map(([value, name]) => ({ value, name }))]} onChange={setBy} />
        <Select label="Can be found" value={seen} options={[{ value: 'all', name: 'All items' }, { value: 'yes', name: 'With a known source' }, { value: 'no', name: 'Without a source' }]} onChange={setSeen} />
      </div>
      <Table key={by} id={`items${by}`} columns={columns} rows={rows} rowKey={(i) => i.id} empty="No item matches. Try fewer letters or clear a filter." />
    </Page>
  );
}

/** Long groups show the first few and open on demand. */
function Lines({ id, title, list, first = 12, note }: { id: string; title: string; list: ComponentChildren[]; first?: number; note?: ComponentChildren }) {
  const [open, setOpen] = useKept(`lines.${id}`, false);
  if (!list.length) return null;
  return (
    <div class="group">
      <h3>{title} <small>{list.length}</small></h3>
      {note ? <p class="note">{note}</p> : null}
      <ul class="lines">{(open ? list : list.slice(0, first)).map((x, i) => <li key={i}>{x}</li>)}</ul>
      {list.length > first ? <button type="button" class="quiet" onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${list.length}`}</button> : null}
    </div>
  );
}
export { Lines };

const only = <K extends string, T extends { by: string }>(list: T[], by: K) => list.filter((x): x is Extract<T, { by: K }> => x.by === by);
export const Costs = ({ trade, without }: { trade: Trade; without?: number }) => (
  <>
    {trade.takes.filter(([i]) => i !== without).map(([i, n], k) => <span key={i}>{k ? ' + ' : ''}<ItemLink id={i} count={n} size={20} /></span>)}
    {trade.money < 0 ? `${trade.takes.length ? ' + ' : ''}${gold(-trade.money)}` : ''}
  </>
);
const who = (o: { job?: number; body?: number }) => [o.job ? className(o.job) : '', o.body ? BODIES[o.body] : ''].filter(Boolean).join(', ');

function Sources({ id }: { id: number }) {
  const list = links.sources.get(id) ?? [];
  if (!list.length) return <p class="empty">No creature, shop, quest, chest or recipe of the game files gives this item.</p>;
  const drops = only(list, 'drop').sort((a, b) => b.chance - a.chance);
  const row = (d: Extract<Source, { by: 'drop' }>) => {
    const places = (links.places.get(d.being) ?? []).map((p) => mapName(p.map));
    return <><b class="chance">{percent(d.chance)}</b> <BeingLink id={d.being} /> <small class="fog">{places.length ? [...new Set(places)].join(', ') : 'not placed on a map'}</small></>;
  };
  const shops = only(list, 'shop');
  const trades = only(list, 'trade');
  return (
    <div class="groups">
      <Lines id={`${id}.drop`} title="Dropped by" list={drops.filter((d) => !d.quest).map(row)} />
      <Lines id={`${id}.qdrop`} title="Dropped while a quest asks for it" list={drops.filter((d) => d.quest).map(row)} />
      <Lines id={`${id}.shop`} title="Sold by" list={shops.sort((a, b) => a.price - b.price).map((s) => <><b class="chance">{s.range ? `about ${gold(s.price)}` : gold(s.price)}</b> <NpcLink id={s.npc} /></>)} />
      <Lines id={`${id}.trade`} title="Traded by" list={trades.map((t) => <><NpcLink id={t.npc} />{t.trade.takes.length || t.trade.money < 0 ? <> for <Costs trade={t.trade} /></> : null}{t.chance < 1 ? ` (${percent(t.chance)})` : ''}{who(t.trade) ? ` as ${who(t.trade)}` : ''}</>)} />
      <Lines id={`${id}.quest`} title="Given by quests" list={only(list, 'quest').map((q) => <><QuestLink id={q.quest} /> <small class="fog">{[q.count > 1 ? `${q.count} pieces` : '', q.when === 'start' ? 'handed over at the start' : q.when === 'bonus' ? `bonus, ${percent(q.chance)}` : q.pick ? 'one of several to pick' : 'reward'].filter(Boolean).join(', ')}</small></>)} />
      <Lines id={`${id}.chest`} title="Comes out of" list={only(list, 'chest').sort((a, b) => b.chance - a.chance).map((c) => <><b class="chance">{percent(c.chance)}</b> <ItemLink id={c.item} />{c.count > 1 ? ` (${c.count} pieces)` : ''}</>)} />
      <Lines id={`${id}.recipe`} title="Made by" first={4} list={only(list, 'recipe').map((r) => <RecipeLine recipe={game.recipes[r.recipe]} />)} />
      <Lines id={`${id}.mall`} title="In the item mall" list={only(list, 'mall').map((m) => { const p = game.mall.find((x) => x.id === m.pack)!; return <><b class="chance">{whole(p.price)} crystals</b> {p.title}{m.count > 1 ? `, ${m.count} pieces` : ''} <small class="fog">{p.tab}</small></>; })} />
      <Lines id={`${id}.find`} title="Lies around at" list={only(list, 'find').map((f) => { const x = game.maps.find((m) => m.id === f.map)!.finds[f.find]; return <><Spot map={f.map} x={x.x} y={x.y} /> {x.name}</>; })} />
      <Lines id={`${id}.analyze`} title="Reward for analyzing" list={only(list, 'analyze').map((a) => <>with <ItemLink id={a.catalyst} />, items of level {a.level} and up</>)} />
    </div>
  );
}

function Uses({ id }: { id: number }) {
  const list: Use[] = links.uses.get(id) ?? [];
  if (!list.length) return null;
  return (
    <Section title="What it is needed for">
      <div class="groups">
        <Lines id={`${id}.uquest`} title="Quests" list={only(list, 'quest').map((q) => <><QuestLink id={q.quest} />{q.count > 1 ? ` needs ${q.count}` : ''}</>)} />
        <Lines id={`${id}.urecipe`} title="Making" list={only(list, 'recipe').map((r) => { const x = game.recipes[r.recipe]; return <><ItemLink id={x.makes} /> <small class="fog">{RECIPE_KINDS[x.kind]}, takes {span(r.count)}</small></>; })} />
        <Lines id={`${id}.utrade`} title="Trades" list={only(list, 'trade').map((t) => <><NpcLink id={t.npc} />: {t.count} for {t.trade.gives.length ? t.trade.gives.slice(0, 6).map(([i, n], k) => <span key={i}>{k ? ', ' : ''}<ItemLink id={i} count={n} size={20} /></span>) : t.trade.name}{t.trade.gives.length > 6 ? ` and ${t.trade.gives.length - 6} more` : ''}</>)} />
        <Lines id={`${id}.usell`} title="Harbors that buy it" list={only(list, 'sell').sort((a, b) => b.price - a.price).map((s) => <><b class="chance">about {gold(s.price)}</b> <NpcLink id={s.npc} />{s.port ? <small class="fog"> {s.port}</small> : null}</>)} />
        <Lines id={`${id}.uhair`} title="Hairstyles" list={only(list, 'hair').map((h) => { const x = game.hairs.find((y) => y.id === h.hair)!; return <>{x.name}, {x.colour} ({x.bodies.map((b) => BODIES[b]).join(', ')}): {h.count}</>; })} />
        <Lines id={`${id}.utext`} title="Other" list={only(list, 'text').map((t) => t.text)} />
      </div>
    </Section>
  );
}

export const RECIPE_KINDS: Record<Recipe['kind'], string> = { manufacturing: 'Manufacturing', crafting: 'Crafting', cooking: 'Cooking', upgrade: 'Equipment upgrade', marriage: 'Pet marriage', sealed: 'Unsealing' };
export function RecipeLine({ recipe: r }: { recipe: Recipe }) {
  return (
    <div class="recipe">
      <span class="fog">{RECIPE_KINDS[r.kind]}{r.grade ? `, blueprint grade ${r.grade}` : ''}{r.active ? '' : ' (switched off)'}</span>
      <span>{r.needs.map(([i, a, b], k) => <span key={k}>{k ? ' + ' : ''}<ItemLink id={i} count={a === b ? a : span([a, b])} size={20} /></span>)}{r.money ? ` + ${gold(r.money)}` : ''}</span>
    </div>
  );
}

export function Opens({ list }: { list: Outcome[] }) {
  const shown = list.filter((o) => o.items.length || o.money || o.error);
  if (!shown.length) return null;
  return (
    <Section title="What comes out" note={shown.some((o) => o.sampled) ? 'Rare results decide this chest in many steps, so these chances were measured by opening it 20,000 times with the server’s own script.' : 'Worked out from the server’s own script.'}>
      {shown.map((o, k) => (
        <div key={k} class="group">
          {who(o) ? <h3>As {who(o)}</h3> : null}
          {o.error ? <p class="warn">The server’s script for this chest stops with an error, so opening it gives nothing ({o.error}).</p> : null}
          {o.takes.length ? <p>Also uses up {o.takes.map(([i, n], j) => <span key={i}>{j ? ', ' : ''}<ItemLink id={i} count={n} /></span>)}</p> : null}
          {o.money ? <p><b class="chance">{percent(o.money[2])}</b> {gold(o.money[0])}{o.money[1] !== o.money[0] ? ` to ${gold(o.money[1])}` : ''}</p> : null}
          {o.items.length ? (
            <Table
              id={`opens.${k}`} rows={o.items} start="chance" down step={30} columns={[
                { key: 'item', name: 'Item', show: ([i, n]) => <ItemLink id={i} count={n} />, sort: ([i]) => items.get(i)?.name ?? '' },
                { key: 'chance', name: 'Chance', num: true, show: (x) => percent(x[2]), sort: (x) => x[2] },
              ]}
            />
          ) : null}
        </div>
      ))}
    </Section>
  );
}

export function CompareButton({ id }: { id: number }) {
  const { compare } = useOwn();
  const on = compare.includes(id);
  return (
    <button type="button" aria-pressed={on} disabled={!on && compare.length >= 5} title={!on && compare.length >= 5 ? 'Five items at most: take one out first' : undefined} onClick={() => change((o) => ({ compare: on ? o.compare.filter((x) => x !== id) : [...o.compare, id].slice(0, 5) }))}>
      {on ? 'Take out of the comparison' : 'Compare'}
    </button>
  );
}

export function ItemPage({ route }: { route: Route }) {
  const i = items.get(Number(route.id));
  if (!i) return <Page title="Item not found"><p>No item has the ID {route.id}. <a href="#/items">All items</a></p></Page>;
  const wear = i.slots.length > 0;
  const bonus = bonusLines(i);
  const gem = game.gems.find((g) => g.item === i.id);
  const books = links.books.get(i.id) ?? [];
  const deed = game.ships.filter((s) => s.deed === i.id);
  const mounts = game.mounts.filter((m) => m.item === i.id);
  const hairs = game.hairs.filter((h) => h.item === i.id);
  const flags = [!i.trade && 'cannot be traded', !i.drop && 'cannot be thrown away', !i.pick && 'cannot be picked up'].filter(Boolean).join(', ');
  return (
    <Page title={i.name} star={`item:${i.id}`} icon={<Icon name={i.icon} label={i.name} size={64} />} sub={<>{typeName(i.type)} · item {i.id}</>}>
      <div class="two">
        <div>
          {i.text ? <p class="lead"><Rich text={i.text} /></p> : null}
          {i.does.length ? <ul class="does">{i.does.map((d, k) => <li key={k}><Rich text={d} /></li>)}</ul> : null}
          <Facts list={[
            i.level > 0 && ['Level', i.level],
            classNames(i.jobs) !== '' && ['Classes', classNames(i.jobs)],
            i.bodies.length > 0 && ['Characters', i.bodies.map((b) => BODIES[b]).join(', ')],
            wear && ['Worn on', [...new Set(i.slots.map((s) => SLOTS[s] ?? `slot ${s}`))].join(' or ')],
            i.sockets > 0 && ['Gem sockets', `up to ${i.sockets}`],
            i.durability[1] > 0 && ['Durability', i.durability[0] === i.durability[1] ? whole(i.durability[1]) : `${whole(i.durability[0])} of ${whole(i.durability[1])}`],
            i.energy[1] > 0 && (i.type === 29 || !wear) && ['Energy', i.energy[0] === i.energy[1] ? whole(i.energy[1]) : `${whole(i.energy[0])} of ${whole(i.energy[1])}`],
            i.stack > 1 && ['In one stack', whole(i.stack)],
            i.price > 0 && ['Price', <>{gold(i.price)} <small class="fog">(NPCs buy it for {whole(Math.floor(i.price / 2))})</small></>],
            Boolean(flags) && ['Limits', flags],
          ]} />
          <p class="row">{wear ? <CompareButton id={i.id} /> : null} <Note id={`item:${i.id}`} /></p>
        </div>
        <div>
          {bonus.length ? <><h3>Bonuses</h3><Facts list={bonus} /></> : null}
          {gem ? <><h3>Set into equipment</h3><p>{ATTR_NAMES[gem.attr] ?? gem.attr} +{whole(gem.effect)} for every gem level. Fits {gem.equip.map(typeName).join(', ')}. <a href="#/gems">All gems</a></p></> : null}
          {books.length ? <p>Teaches {books.map((s) => <SkillLink key={s} id={s} />)}</p> : null}
          {deed.map((s) => <p key={s.id}>Deed of the ship <a href={`#/ships?ship=${s.id}`}>{s.name}</a></p>)}
          {mounts.length ? <p>Riding: <a href="#/mounts">{mounts.map((m) => m.name).join(', ')}</a></p> : null}
          {hairs.length ? <p>Hairstyle: <a href="#/hair">{hairs.map((h) => `${h.name}, ${h.colour}`).join('; ')}</a></p> : null}
          <Model item={i} />
        </div>
      </div>
      <Opens list={i.opens} />
      <Section title="Where it comes from"><Sources id={i.id} /></Section>
      <Uses id={i.id} />
    </Page>
  );
}

export function Compare() {
  const { compare } = useOwn();
  const list = compare.map((id) => items.get(id)).filter((i): i is Item => !!i);
  const keys = Object.keys(ATTR_NAMES).filter((k) => list.some((i) => i.flat[k] || i.coef[k]));
  const cell = (i: Item, k: string) => [i.flat[k] ? span(i.flat[k]) : '', i.coef[k] ? `${i.coef[k] / 10}%` : ''].filter(Boolean).join(', ');
  const best = (k: string) => Math.max(...list.map((i) => (i.flat[k]?.[1] ?? 0) * 1e3 + (i.coef[k] ?? 0)));
  return (
    <Page title="Compare items" sub="Up to five items side by side. Add them with the Compare button on an item’s page.">
      {!list.length ? <p class="empty">Nothing to compare yet. Open an <a href="#/items">item</a> and press Compare.</p> : (
        <div class="table-box">
          <table class="table compare">
            <thead><tr><th />{list.map((i) => <th key={i.id}><ItemLink id={i.id} size={40} /></th>)}</tr></thead>
            <tbody>
              <tr><th>Type</th>{list.map((i) => <td key={i.id}>{typeName(i.type)}</td>)}</tr>
              <tr><th>Level</th>{list.map((i) => <td key={i.id}>{i.level || ''}</td>)}</tr>
              <tr><th>Classes</th>{list.map((i) => <td key={i.id}>{classNames(i.jobs) || 'all'}</td>)}</tr>
              {keys.map((k) => {
                const top = best(k);
                return <tr key={k}><th>{ATTR_NAMES[k]}</th>{list.map((i) => <td key={i.id} class={list.length > 1 && (i.flat[k]?.[1] ?? 0) * 1e3 + (i.coef[k] ?? 0) === top ? 'best' : ''}>{cell(i, k)}</td>)}</tr>;
              })}
              <tr><th>Gem sockets</th>{list.map((i) => <td key={i.id}>{i.sockets || ''}</td>)}</tr>
              <tr><th>Durability</th>{list.map((i) => <td key={i.id}>{i.durability[1] ? whole(i.durability[1]) : ''}</td>)}</tr>
              <tr><th>Price</th>{list.map((i) => <td key={i.id}>{i.price ? whole(i.price) : ''}</td>)}</tr>
              <tr><th /> {list.map((i) => <td key={i.id}><CompareButton id={i.id} /></td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
