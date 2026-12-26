/** Calculators: experience and hunting, drops, forging. */
import { useMemo, useState } from 'preact/hooks';
import { beings, game, GATHER, items, links } from './game.ts';
import { change, useOwn } from './own.ts';
import { useKept, type Route } from './router.ts';
import { atLeastOne, expCut, expFor, forgeCost, triesFor } from './sums.ts';
import { ATTRS } from './types.ts';
import { ATTR_NAMES, BeingLink, Facts, finder, gold, ItemLink, mapName, NumberField, Page, percent, Section, Select, Table, whole } from './ui.tsx';

const average = (n: number) => (n >= 100 ? whole(n) : String(Number(n.toFixed(1))));

export function Exp({ route }: { route: Route }) {
  const { level } = useOwn();
  const top = game.systems.maxLevel;
  const [goal, setGoal] = useState<number | null>(null);
  const [map, setMap] = useKept('exp.map', '');
  const [order, setOrder] = useKept('exp.order', 'hp');
  const asked = beings.get(Number(route.query.get('being')));
  const next = Math.min(top, Math.max(goal ?? level + 1, Math.min(top, level + 1)));
  const need = (game.systems.exp[next - 1] ?? 0) - (game.systems.exp[level - 1] ?? 0);
  const rows = useMemo(() => game.beings.filter((b) => b.kind === 5 && b.exp > 0 && !GATHER.has(b.kind) && (map ? links.places.get(b.id)?.some((p) => p.map === map) : links.places.get(b.id)?.some((p) => game.maps.find((m) => m.id === p.map)?.on)))
    .map((b) => { const gain = expFor(b, level); const hp = b.attr[ATTRS.indexOf('MXHP')]; return { b, gain, hp, per: (gain / Math.max(1, hp)) * 100, hits: b.attr[ATTRS.indexOf('MXATK')], places: links.places.get(b.id)! }; })
    .filter((r) => r.b.level <= level + 12 && r.b.level >= level - 15)
    .sort((a, b) => (order === 'hp' ? b.per - a.per : b.gain - a.gain)), [level, map, order]);
  return (
    <Page title="Experience and hunting" sub="How long the next levels take, and which monsters give the most for you">
      <div class="filters">
        <NumberField label="My level" value={level} min={1} max={top} onChange={(v) => change(() => ({ level: v ?? 1 }))} />
        <NumberField label="Up to level" value={next} min={2} max={top} onChange={setGoal} />
        <Select label="Map" value={map} options={[{ value: '', name: 'All open maps' }, ...game.maps.filter((m) => m.spawns.length || m.zones.length).map((m) => ({ value: m.id, name: m.name }))]} onChange={setMap} />
        <Select label="Best by" value={order} options={[{ value: 'hp', name: 'Experience for their HP' }, { value: 'gain', name: 'Experience per kill' }]} onChange={setOrder} />
      </div>
      <Facts list={[[`Level ${level} to ${next}`, `${whole(Math.max(0, need))} experience`], asked && [asked.name, <>{whole(expFor(asked, level))} per kill, {need > 0 ? `${whole(Math.ceil(need / expFor(asked, level)))} kills` : 'nothing more needed'}{expCut(level, asked.level) > 1 ? ` (divided by ${average(expCut(level, asked.level))} because of the level difference)` : ''}</>]]} />
      <p class="note">Monsters give their full experience when they are at most 3 levels below and 9 levels above you. Everyone of a party who is near gets the full amount.</p>
      <Table
        key={`${order}${level}${map}`} id="hunt" rows={rows} rowKey={(r) => r.b.id} step={40} empty="No monster near your level lives there." columns={[
          { key: 'name', name: 'Monster', show: (r) => <BeingLink id={r.b.id} />, sort: (r) => r.b.name },
          { key: 'gain', name: 'For you', num: true, show: (r) => whole(r.gain), sort: (r) => r.gain },
          { key: 'kills', name: `Kills to ${next}`, num: true, show: (r) => (need > 0 ? whole(Math.ceil(need / r.gain)) : ''), sort: (r) => need / r.gain },
          { key: 'hp', name: 'HP', num: true, show: (r) => whole(r.hp), sort: (r) => r.hp },
          { key: 'per', name: 'Per 100 HP', num: true, title: 'Experience for every 100 HP you take off', show: (r) => average(r.per), sort: (r) => r.per },
          { key: 'atk', name: 'Highest attack', num: true, show: (r) => whole(r.hits), sort: (r) => r.hits },
          { key: 'where', name: 'Where', show: (r) => r.places.map((p, i) => <span key={p.map}>{i ? ', ' : ''}<a href={`#/map/${p.map}?show=${r.b.id}`}>{mapName(p.map)}</a></span>) },
        ]}
      />
      <Section title="Experience by level" note={`This server ends at level ${top}. Death costs experience up to that level.`}>
        <Table id="levels" step={20} rows={game.systems.exp.slice(0, top).map((exp, i) => ({ level: i + 1, exp, step: i ? exp - game.systems.exp[i - 1] : 0, life: game.systems.lifeExp[i] }))} columns={[
          { key: 'l', name: 'Level', num: true, show: (r) => r.level, sort: (r) => r.level }, { key: 'e', name: 'In all', num: true, show: (r) => whole(r.exp), sort: (r) => r.exp }, { key: 's', name: 'From the level before', num: true, show: (r) => whole(r.step), sort: (r) => r.step },
          { key: 'life', name: 'Life skill experience', num: true, show: (r) => whole(r.life), sort: (r) => r.life },
        ]} />
      </Section>
    </Page>
  );
}

/** Search box that offers items by name. */
function ItemPicker({ label, value, onPick, among }: { label: string; value: number; onPick: (id: number) => void; among: (id: number) => boolean }) {
  const [text, setText] = useState('');
  const found = useMemo(() => { if (!text) return []; const find = finder(text); return game.items.filter((i) => find(i.name, i.id) && among(i.id)).slice(0, 12); }, [text]);
  return (
    <div class="picker">
      <label class="field grow"><span>{label}</span><input type="search" value={text} placeholder={items.get(value)?.name ?? 'Name or ID'} onInput={(e) => setText(e.currentTarget.value)} /></label>
      {found.length ? <ul>{found.map((i) => <li key={i.id}><button type="button" onClick={() => { onPick(i.id); setText(''); }}>{i.name} <small>{i.id}</small></button></li>)}</ul> : text ? <p class="empty">No creature drops an item with that name.</p> : null}
    </div>
  );
}

export function Drops({ route }: { route: Route }) {
  const [item, setItem] = useKept('drops.item', Number(route.query.get('item')) || 1);
  const [kills, setKills] = useKept('drops.kills', 100);
  const [wanted, setWanted] = useKept('drops.wanted', 1);
  const sources = (links.sources.get(item) ?? []).filter((s) => s.by === 'drop').sort((a, b) => b.chance - a.chance);
  const asked = Number(route.query.get('being'));
  const [being, setBeing] = useKept('drops.being', asked);
  const s = sources.find((x) => x.being === being) ?? sources[0];
  return (
    <Page title="Drop chances" sub="How many kills an item takes">
      <div class="filters">
        <ItemPicker label="Item" value={item} onPick={(i) => { setItem(i); setBeing(0); location.hash = `#/drops?item=${i}`; }} among={(id) => (links.sources.get(id) ?? []).some((x) => x.by === 'drop')} />
        <NumberField label="Kills" value={kills} min={1} max={1e6} onChange={(v) => setKills(v ?? 1)} />
        <NumberField label="Pieces wanted" value={wanted} min={1} max={9999} onChange={(v) => setWanted(v ?? 1)} />
      </div>
      <p class="picked"><ItemLink id={item} size={40} /></p>
      {!s ? <p class="empty">No creature drops this item. Its page tells where else it comes from.</p> : (
        <>
          <Select label="From" value={s.being} options={sources.map((x) => ({ value: x.being, name: `${beings.get(x.being)!.name} (level ${beings.get(x.being)!.level}), ${percent(x.chance)}` }))} onChange={setBeing} />
          <Facts list={[
            ['Creature', <BeingLink id={s.being} />], ['Chance per kill', `${percent(s.chance)}${s.quest ? ', only while a quest asks for it' : ''}`],
            [`After ${whole(kills)} kills`, `${percent(atLeastOne(s.chance, kills))} chance of at least one, ${average(kills * s.chance)} on average`],
            [`For ${whole(wanted)} on average`, `${whole(Math.ceil(wanted / s.chance))} kills`],
            ['For at least one', `${whole(triesFor(s.chance, 0.5))} kills for an even chance, ${whole(triesFor(s.chance, 0.9))} for 90%, ${whole(triesFor(s.chance, 0.99))} for 99%`],
          ]} />
          <Table id="dropsources" rows={sources} columns={[
            { key: 'n', name: 'Creature', show: (x) => <BeingLink id={x.being} />, sort: (x) => beings.get(x.being)!.name }, { key: 'c', name: 'Chance', num: true, show: (x) => percent(x.chance), sort: (x) => x.chance },
            { key: 'k', name: `Kills for ${wanted}`, num: true, show: (x) => whole(Math.ceil(wanted / x.chance)), sort: (x) => 1 / x.chance }, { key: 'hp', name: 'HP to take off', num: true, title: 'HP of one, times the kills', show: (x) => whole((wanted / x.chance) * beings.get(x.being)!.attr[0]), sort: (x) => beings.get(x.being)!.attr[0] / x.chance },
            { key: 'w', name: 'Where', show: (x) => (links.places.get(x.being) ?? []).map((p, i) => <span key={p.map}>{i ? ', ' : ''}<a href={`#/map/${p.map}?show=${x.being}`}>{mapName(p.map)}</a></span>) },
          ]} />
        </>
      )}
    </Page>
  );
}

export function Forge() {
  const s = game.systems;
  const list = game.gems.filter((g) => items.has(g.item));
  const [gem, setGem] = useKept('forge.gem', list.find((g) => items.get(g.item)!.name === 'Fiery Gem')?.item ?? list[0].item);
  const [from, setFrom] = useKept('forge.from', 0);
  const [to, setTo] = useKept('forge.to', 5);
  const [other, setOther] = useKept('forge.other', 0);
  const [bonus, setBonus] = useKept('forge.bonus', 0);
  const g = list.find((x) => x.item === gem)!;
  const top = Math.min(9, g.level);
  const [a, b] = [Math.min(from, top - 1), Math.min(top, Math.max(to, Math.min(from, top - 1) + 1))];
  const { steps, total } = forgeCost(a, b, other, s.forge, s.combine, s.combineRefining, bonus / 10);
  return (
    <Page title="Forging costs" sub="What it takes on average to set a gem to a level, with gems combined from level 1">
      <div class="filters">
        <Select label="Gem" value={gem} options={[...list].sort((x, y) => items.get(x.item)!.name.localeCompare(items.get(y.item)!.name)).map((x) => ({ value: x.item, name: items.get(x.item)!.name }))} onChange={setGem} />
        <NumberField label="From level" value={a} min={0} max={8} onChange={(v) => setFrom(v ?? 0)} />
        <NumberField label="To level" value={b} min={1} max={9} onChange={(v) => setTo(v ?? 1)} />
        <NumberField label="Other gem levels on it" value={other} min={0} max={18} onChange={(v) => setOther(v ?? 0)} />
        <Select label="Forging fruit" value={bonus} options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, name: n ? `+${n * 10}%` : 'none' }))} onChange={setBonus} />
      </div>
      <p class="picked"><ItemLink id={gem} size={40} /> <span>gives {ATTR_NAMES[g.attr] ?? g.attr} +{whole(g.effect * b)} at level {b}{g.level < 9 ? `, which ends at level ${g.level}` : ''}</span></p>
      <Facts list={[
        ['Tries', average(total.tries)], ['Gems of level 1', average(total.gems)], ['Refining gems of level 1', average(total.refining)], ['Combining scrolls', average(total.scrolls)], ['Gold', gold(total.gold)],
      ]} />
      <Table id="forge" rows={steps} columns={[
        { key: 'l', name: 'To level', num: true, show: (x) => x.level }, { key: 'r', name: 'Success', num: true, show: (x) => percent(x.rate) }, { key: 't', name: 'Tries', num: true, show: (x) => average(x.tries) },
        { key: 'g', name: 'Gems of level 1', num: true, show: (x) => average(x.gems) }, { key: 'f', name: 'Refining gems of level 1', num: true, show: (x) => average(x.refining) }, { key: 'm', name: 'Gold', num: true, show: (x) => whole(x.gold) },
      ]} />
      <p class="note">These are averages: luck can make it much cheaper or dearer. A failure destroys both gems but never the equipment. <a href="#/guide/forging">How forging works</a></p>
    </Page>
  );
}
