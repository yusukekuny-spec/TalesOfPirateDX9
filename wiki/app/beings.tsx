/** Creatures and NPCs: lists and pages. */
import { useMemo, useState } from 'preact/hooks';
import { beings, game, items, KINDS, links, maps, npcs, type Place } from './game.ts';
import { Costs, Lines } from './items.tsx';
import { Model } from './model.tsx';
import { useKept, type Route } from './router.ts';
import { Rules } from './rules.tsx';
import { ATTRS, type Being, type Npc } from './types.ts';
import {
  ATTR_NAMES, BeingLink, BODIES, className, Facts, finder, gold, ItemLink, mapName, Note, NumberField, Page, percent, plural, QuestLink, Rich, Section, Select, SkillLink, Spot,
  Table, time, useFind, whole, type Column,
} from './ui.tsx';

const attr = (b: Being, k: (typeof ATTRS)[number]) => b.attr[ATTRS.indexOf(k)] ?? 0;
export const placed = (id: number) => links.places.get(id) ?? [];
const total = (p: Place) => p.points + p.zones.reduce((n, z) => n + z.count, 0);

const columns: Column<Being>[] = [
  { key: 'name', name: 'Name', show: (b) => <BeingLink id={b.id} level={false} />, sort: (b) => b.name },
  { key: 'level', name: 'Level', num: true, show: (b) => b.level, sort: (b) => b.level },
  { key: 'hp', name: 'HP', num: true, show: (b) => whole(attr(b, 'MXHP')), sort: (b) => attr(b, 'MXHP') },
  { key: 'atk', name: 'Attack', num: true, show: (b) => `${whole(attr(b, 'MNATK'))}–${whole(attr(b, 'MXATK'))}`, sort: (b) => attr(b, 'MXATK') },
  { key: 'def', name: 'Defense', num: true, show: (b) => whole(attr(b, 'DEF')), sort: (b) => attr(b, 'DEF') },
  { key: 'exp', name: 'Experience', num: true, show: (b) => whole(b.exp), sort: (b) => b.exp },
  { key: 'where', name: 'Where', show: (b) => placed(b.id).map((p) => mapName(p.map)).join(', '), sort: (b) => placed(b.id).map((p) => mapName(p.map)).join(', ') || '~' },
  { key: 'id', name: 'ID', num: true, show: (b) => b.id, sort: (b) => b.id },
];

export function BeingList({ route }: { route: Route }) {
  const [text, box] = useFind('monsters', route.query);
  const [kind, setKind] = useKept('beings.kind', 5);
  const [map, setMap] = useKept('beings.map', '');
  const [low, setLow] = useKept<number | null>('beings.low', null);
  const [high, setHigh] = useKept<number | null>('beings.high', null);
  const rows = useMemo(() => {
    const find = finder(text);
    return game.beings.filter((b) => (kind < 0 || b.kind === kind) && (!map || (map === 'any' ? placed(b.id).length > 0 : map === 'none' ? !placed(b.id).length : placed(b.id).some((p) => p.map === map)))
      && (low === null || b.level >= low) && (high === null || b.level <= high) && find(b.name, b.id));
  }, [text, kind, map, low, high]);
  const kinds = [...new Set(game.beings.map((b) => b.kind))].sort((a, b) => a - b);
  return (
    <Page title="Creatures" sub={`${whole(rows.length)} of ${whole(game.beings.length)} monsters, trees, ores, fish, NPC figures and buildings`}>
      <div class="filters">
        {box}
        <Select label="Kind" value={kind} options={[{ value: -1, name: 'All kinds' }, ...kinds.map((k) => ({ value: k, name: KINDS[k] ?? `Kind ${k}` }))]} onChange={setKind} />
        <Select label="Map" value={map} options={[{ value: '', name: 'Everywhere' }, { value: 'any', name: 'Placed on a map' }, { value: 'none', name: 'Not placed on a map' }, ...game.maps.map((m) => ({ value: m.id, name: m.name }))]} onChange={setMap} />
        <NumberField label="Level from" value={low} min={0} max={200} onChange={setLow} />
        <NumberField label="to" value={high} min={0} max={200} onChange={setHigh} />
      </div>
      <Table id="beings" columns={columns} rows={rows} start="level" rowKey={(b) => b.id} empty="No creature matches. Try another kind or clear a filter." />
    </Page>
  );
}

export function BeingPage({ route }: { route: Route }) {
  const b = beings.get(Number(route.id));
  if (!b) return <Page title="Creature not found"><p>No creature has the ID {route.id}. <a href="#/monsters">All creatures</a></p></Page>;
  const places = placed(b.id);
  const lives = places.length > 0;
  const gather = [6, 7, 8, 9].includes(b.kind);
  const drops = [...b.drops.map(([id, c]) => ({ id, c, quest: false })), ...b.questDrops.map(([id, c]) => ({ id, c, quest: true }))];
  const finds = game.maps.flatMap((m) => m.finds.filter((f) => f.being === b.id).map((f) => ({ m, f })));
  const ships = game.ships.filter((s) => s.being === b.id);
  return (
    <Page title={b.name} star={`monster:${b.id}`} sub={<>{KINDS[b.kind] ?? 'Creature'} · level {b.level} · creature {b.id}{lives || b.kind !== 5 ? '' : ' · not placed on any map'}</>}>
      <div class="two">
        <div>
          <Facts list={[
            ['HP', whole(attr(b, 'MXHP'))],
            attr(b, 'MXSP') > 0 && ['SP', whole(attr(b, 'MXSP'))],
            b.exp > 0 && ['Experience', <>{whole(b.exp)} <a href={`#/exp?being=${b.id}`}>for my level</a></>],
            ['Attack', `${whole(attr(b, 'MNATK'))}–${whole(attr(b, 'MXATK'))}`],
            ...(['DEF', 'PDEF', 'HIT', 'FLEE', 'CRT', 'HREC'] as const).map((k) => [ATTR_NAMES[k], whole(attr(b, k))] as const),
            ['Attack speed', attr(b, 'ASPD') ? `one blow every ${attr(b, 'ASPD') / 1000} s` : 'does not attack'],
            ['Attack range', whole(attr(b, 'ADIS'))],
            attr(b, 'CDIS') > 0 && ['Chases up to', whole(attr(b, 'CDIS'))],
            ['Movement speed', whole(attr(b, 'MSPD'))],
          ]} />
          <Facts list={(['STR', 'AGI', 'DEX', 'CON', 'STA', 'LUK'] as const).map((k) => attr(b, k) > 0 && ([ATTR_NAMES[k], whole(attr(b, k))] as const))} />
          <Note id={`monster:${b.id}`} />
        </div>
        <Model being={b} />
      </div>
      {drops.length ? (
        <Section title={gather ? 'What it gives' : 'Drops'} note={gather ? 'Chance of each item per successful blow, before skill level (+10% of it per level) and golden tools (double).' : 'Every item is rolled on its own, so one creature can drop several. The server’s drop rate is ×1.'}>
          <Table
            id="drops" rows={drops} start="c" down columns={[
              { key: 'item', name: 'Item', show: (d) => <><ItemLink id={d.id} />{d.quest ? <small class="fog"> only while a quest asks for it</small> : null}</>, sort: (d) => items.get(d.id)?.name ?? '' },
              { key: 'c', name: 'Chance', num: true, show: (d) => percent(d.c), sort: (d) => d.c },
              { key: 'n', name: 'On average one in', num: true, show: (d) => `${1 / d.c < 10 ? Number((1 / d.c).toFixed(1)) : whole(1 / d.c)} ${gather ? 'blows' : 'kills'}` },
              { key: 'calc', name: '', show: (d) => <a href={`#/drops?item=${d.id}&being=${b.id}`}>Work out</a> },
            ]}
          />
        </Section>
      ) : null}
      {lives ? (
        <Section title="Where it lives">
          <Table
            id="places" rows={places} columns={[
              { key: 'map', name: 'Map', show: (p) => <a href={`#/map/${p.map}?show=${b.id}`}>{mapName(p.map)}</a>, sort: (p) => mapName(p.map) },
              { key: 'n', name: 'At once', num: true, show: (p) => whole(total(p)), sort: total },
{ key: 'z', name: 'Areas', show: (p) => <Areas id={b.id} p={p} /> },
              { key: 'p', name: 'Single places', show: (p) => { const s = maps.get(p.map)!.spawns.filter((x) => x[0] === b.id); return s.length ? <>{s.slice(0, 4).map((x, i) => <span key={i}>{i ? '; ' : ''}<a class="spot" href={`#/map/${p.map}?x=${Math.round(x[1])}&y=${Math.round(x[2])}&show=${b.id}`}>{Math.floor(x[1])}, {Math.floor(x[2])}</a></span>)}{s.length > 4 ? ` and ${s.length - 4} more` : ''}, back after {time(Math.round(s[0][3]))}</> : ''; } },
            ]}
          />
        </Section>
      ) : null}
      {finds.length ? <Section title="Found at"><Lines id={`f${b.id}`} title="Places" list={finds.map(({ m, f }) => <><Spot map={m.id} x={f.x} y={f.y} />{f.item ? <> gives <ItemLink id={f.item} count={f.count} /></> : ` ${f.name}`}</>)} /></Section> : null}
      {b.skills.length ? <Section title="Skills" note="The share says how often the creature picks each skill."><ul class="lines">{b.skills.map(([s, share]) => <li key={s}>{share ? <><b class="chance">{share}%</b> </> : null}<SkillLink id={s} />{share ? null : <small class="fog"> never picked on its own</small>}</li>)}</ul></Section> : null}
      {links.hunts.get(b.id)?.length ? <Section title="Quests that ask for it"><ul class="lines">{links.hunts.get(b.id)!.map((q) => <li key={q}><QuestLink id={q} /></li>)}</ul></Section> : null}
      {links.npcsOf.get(b.id)?.length ? <Section title="NPCs with this figure"><ul class="lines">{links.npcsOf.get(b.id)!.map((n) => <li key={n}><a href={`#/npc/${n}`}>{npcs.get(n)!.name}</a> <Spot map={npcs.get(n)!.map} x={npcs.get(n)!.x} y={npcs.get(n)!.y} mark={`npc:${n}`} /></li>)}</ul></Section> : null}
      {ships.length ? <p>This is the ship <a href={`#/ships?ship=${ships[0].id}`}>{ships[0].name}</a>.</p> : null}
    </Page>
  );
}

/** Middle of each area with the number of creatures in it; the time to come back is said once when it is the same everywhere. */
function Areas({ id, p }: { id: number; p: Place }) {
  if (!p.zones.length) return null;
  const same = p.zones.every((z) => z.seconds === p.zones[0].seconds);
  return (
    <>
      {p.zones.slice(0, 12).map((z, i) => {
        const q = maps.get(p.map)!.zones[z.zone];
        const [x, y] = [Math.round((q.x1 + q.x2) / 2), Math.round((q.y1 + q.y2) / 2)];
        return <span key={i}>{i ? ', ' : ''}{z.count} at <a class="spot" href={`#/map/${p.map}?x=${x}&y=${y}&show=${id}`}>{x}, {y}</a>{same ? '' : ` (${time(z.seconds)})`}</span>;
      })}
      {p.zones.length > 12 ? ` and ${p.zones.length - 12} more areas` : ''}{same ? `; back after ${time(p.zones[0].seconds)}` : ''}
    </>
  );
}

/** What an NPC does, told from its script. */
const SERVICES: Record<string, string> = {
  Teleport: 'Teleports', SetSpawnPos: 'Sets the spawn point', OpenRepair: 'Repairs equipment', OpenForge: 'Forges gems into equipment', OpenMilling: 'Opens gem sockets', OpenUpgrade: 'Strengthens equipment',
  OpenItemTiChun: 'Upgrades equipment', OpenGetStone: 'Takes gems out', OpenUnite: 'Combines gems', OpenHair: 'Cuts hair', OpenFusion: 'Fuses looks', OpenItemEnergy: 'Charges corals', OpenItemFix: 'Repairs items',
  OpenEidolonMetempsychosis: 'Pet marriage', PlayerRebirth: 'Rebirth', PKPointToZero: 'Clears PK points', AbaddonExchange: 'Exchanges Abaddon goods', ListChallenge: 'Guild wars',
  OpenItemOven: 'Item oven', TransferDiamond: 'Exchanges gems', UnsJewelTrade: 'Exchanges gems', IllusionFragmentExchange: 'Exchanges fragments', SendExchangeXData: 'Exchanges items',
};
export function services(n: Npc): string[] {
  const out = new Set<string>();
  if (n.shop?.tabs.length) out.add(n.shop.berth ? 'Trades goods between harbors' : 'Shop');
  if (n.gives.length) out.add('Gives quests');
  for (const p of n.pages) for (const o of p.options) if (o.does && SERVICES[o.does]) out.add(SERVICES[o.does]);
  if (n.trades.length) out.add('Trades items');
  return [...out];
}
export function NpcList({ route }: { route: Route }) {
  const [text, box] = useFind('npcs', route.query);
  const [map, setMap] = useKept('npcs.map', '');
  const [does, setDoes] = useKept('npcs.does', '');
  const all = useMemo(() => new Map(game.npcs.map((n) => [n.id, services(n)])), []);
  const kinds = useMemo(() => [...new Set([...all.values()].flat())].sort(), []);
  const rows = useMemo(() => {
    const find = finder(text);
    return game.npcs.filter((n) => (!map || n.map === map) && (!does || all.get(n.id)!.includes(does)) && find(n.name, n.id));
  }, [text, map, does]);
  return (
    <Page title="NPCs" sub={`${whole(rows.length)} of ${whole(game.npcs.length)} NPCs`}>
      <div class="filters">
        {box}
        <Select label="Map" value={map} options={[{ value: '', name: 'All maps' }, ...game.maps.filter((m) => game.npcs.some((n) => n.map === m.id)).map((m) => ({ value: m.id, name: m.name }))]} onChange={setMap} />
        <Select label="Service" value={does} options={[{ value: '', name: 'Any service' }, ...kinds.map((k) => ({ value: k, name: k }))]} onChange={setDoes} />
      </div>
      <Table
        id="npcs" rows={rows} start="name" rowKey={(n) => n.id} columns={[
          { key: 'name', name: 'Name', show: (n) => <a href={`#/npc/${n.id}`}>{n.name}</a>, sort: (n) => n.name },
          { key: 'map', name: 'Where', show: (n) => <Spot map={n.map} x={n.x} y={n.y} mark={`npc:${n.id}`} />, sort: (n) => `${mapName(n.map)} ${game.areas[n.area] ?? ''}` },
          { key: 'area', name: 'Area', show: (n) => game.areas[n.area] ?? '', sort: (n) => game.areas[n.area] ?? '' },
          { key: 'does', name: 'What for', show: (n) => all.get(n.id)!.join(', ') },
          { key: 'id', name: 'ID', num: true, show: (n) => n.id, sort: (n) => n.id },
        ]}
      />
    </Page>
  );
}

export function NpcPage({ route }: { route: Route }) {
  const n = npcs.get(Number(route.id));
  if (!n) return <Page title="NPC not found"><p>No NPC has the ID {route.id}. <a href="#/npcs">All NPCs</a></p></Page>;
  const b = beings.get(n.being);
  const quests = [...new Set([...n.gives, ...n.ends])];
  return (
    <Page title={n.name} star={`npc:${n.id}`} sub={<><Spot map={n.map} x={n.x} y={n.y} mark={`npc:${n.id}`} />{game.areas[n.area] ? ` · ${game.areas[n.area]}` : ''} · {services(n).join(', ') || 'only talks'}</>}>
      <div class="two">
        <div>
          {n.pages.length ? <Section title="What they say"><Conversation key={n.id} n={n} /></Section> : null}
          <Note id={`npc:${n.id}`} />
        </div>
        {b ? <Model being={b} /> : null}
      </div>
      {n.shop?.tabs.map((t) => (
        <Section key={t.name} title={t.name} note={n.shop!.berth ? `Trade goods at ${n.shop!.berth}. The price moves around the middle value shown.` : undefined}>
          <Table
            id={`shop.${t.name}`} rows={t.goods} columns={[
              { key: 'item', name: 'Item', show: (g) => <ItemLink id={g.id} />, sort: (g) => items.get(g.id)?.name ?? '' },
              { key: 'price', name: 'Price', num: true, show: (g) => `${gold(g.price)}${g.range ? ` ±${whole(g.range)}` : ''}`, sort: (g) => g.price },
              ...(t.goods.some((g) => g.stock !== undefined) ? [{ key: 'stock', name: 'Stock', num: true, show: (g: (typeof t.goods)[number]) => g.stock ?? '', sort: (g: (typeof t.goods)[number]) => g.stock ?? 0 }] : []),
              ...(t.goods.some((g) => g.level) ? [{ key: 'lv', name: 'Permit level', num: true, show: (g: (typeof t.goods)[number]) => g.level ?? '', sort: (g: (typeof t.goods)[number]) => g.level ?? 0 }] : []),
            ]}
          />
        </Section>
      ))}
      {n.trades.length ? (
        <Section title="Trades and services" note={plural(n.trades.length, 'offer')}>
          <Table
            id="trades" rows={n.trades} columns={[
              { key: 'name', name: 'Option', show: (t) => <>{t.name}{t.job ? <small class="fog"> as {className(t.job)}</small> : null}{t.body ? <small class="fog"> as {BODIES[t.body]}</small> : null}</> },
              { key: 'takes', name: 'You hand over', show: (t) => <Costs trade={t} /> },
              { key: 'gives', name: 'You get', show: (t) => <>{t.gives.map(([i, c, p], k) => <div key={k}>{p < 1 ? <b class="chance">{percent(p)} </b> : null}<ItemLink id={i} count={c} /></div>)}{t.money > 0 ? gold(t.money) : ''}</> },
              { key: 'notes', name: 'Conditions', show: (t) => <Rules list={t.notes} /> },
            ]}
          />
        </Section>
      ) : null}
      {quests.length ? (
        <Section title="Quests">
          <ul class="lines">{quests.map((q) => <li key={q}><QuestLink id={q} /> <small class="fog">{[n.gives.includes(q) && 'starts here', n.ends.includes(q) && 'ends here'].filter(Boolean).join(' and ')}</small></li>)}</ul>
        </Section>
      ) : null}
    </Page>
  );
}
/** The conversation as in the game, one page at a time, or everything at once. */
function Conversation({ n }: { n: Npc }) {
  const [path, setPath] = useState([0]);
  const [all, setAll] = useState(false);
  const at = path[path.length - 1];
  return (
    <>
      {all ? n.pages.map((p, i) => (p.talk || p.options.length ? <Talk key={i} n={n} at={i} open={(to) => document.getElementById(`talk-${to}`)?.scrollIntoView({ block: 'center' })} /> : null)) : <Talk n={n} at={at} open={(to) => setPath([...path, to])} />}
      {n.pages.length > 1 ? (
        <p class="row">
          {!all && path.length > 1 ? <button type="button" class="quiet" onClick={() => setPath(path.slice(0, -1))}>Back</button> : null}
          <button type="button" class="quiet" onClick={() => setAll(!all)}>{all ? 'Show it as a conversation' : `Show all ${n.pages.length} pages`}</button>
        </p>
      ) : null}
    </>
  );
}
function Talk({ n, at, open }: { n: Npc; at: number; open: (page: number) => void }) {
  const p = n.pages[at];
  return (
    <div class="talk" id={`talk-${at}`}>
      {p.talk ? <p><Rich text={p.talk} /></p> : null}
      {p.options.length ? (
        <ul>
          {p.options.map((o, i) => (
            <li key={i}>
              {o.page !== undefined && n.pages[o.page] ? <button type="button" class="linklike" onClick={() => open(o.page!)}>{o.text}</button> : o.text}
              {o.does && SERVICES[o.does] ? <small class="fog"> {SERVICES[o.does].toLowerCase()}</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
