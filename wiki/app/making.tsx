/** Everything made, opened, bought or worn beside ordinary equipment: recipes, chests, mall, gems, hair, ships, pets and mounts. */
import { useMemo } from 'preact/hooks';
import { beings, game, items } from './game.ts';
import { Lines, RECIPE_KINDS } from './items.tsx';
import { Model } from './model.tsx';
import { useKept, type Route } from './router.ts';
import { SHIP_ATTRS, type Hair, type MallPack, type Recipe, type Ship } from './types.ts';
import {
  ATTR_NAMES, BeingLink, BODIES, bonusLines, Choice, classNames, Facts, finder, gold, ItemLink, NpcLink, Page, percent, plural, Rich, Section, Select, span, Table, typeName, useFind, whole,
} from './ui.tsx';

/** NPCs whose conversation offers one of these services. */
export const servedBy = (...does: string[]) => game.npcs.filter((n) => n.pages.some((p) => p.options.some((o) => o.does && does.includes(o.does)))).map((n) => n.id);
export const Served = ({ does }: { does: string[] }) => {
  const list = servedBy(...does);
  return list.length ? <Lines id={does[0]} title="Where" first={5} list={list.map((n) => <NpcLink id={n} />)} /> : null;
};
const itemName = (id: number) => items.get(id)?.name ?? '';

export function Recipes({ route }: { route: Route }) {
  const [text, box] = useFind('recipes', route.query);
  const [kind, setKind] = useKept<Recipe['kind'] | ''>('recipes.kind', '');
  const [grade, setGrade] = useKept('recipes.grade', 0);
  const rows = useMemo(() => {
    const find = finder(text);
    return game.recipes.filter((r) => (!kind || r.kind === kind) && (!grade || r.grade === grade) && (find(itemName(r.makes), r.makes) || r.needs.some(([i]) => find(itemName(i), i))));
  }, [text, kind, grade]);
  const kinds = [...new Set(game.recipes.map((r) => r.kind))];
  return (
    <Page title="Recipes" sub={<>{plural(rows.length, 'recipe')}. How blueprints work is explained under <a href="#/guide/life">life skills</a>.</>}>
      <div class="filters">
        {box}
        <Select label="Kind" value={kind} options={[{ value: '' as Recipe['kind'] | '', name: 'All kinds' }, ...kinds.map((k) => ({ value: k as Recipe['kind'] | '', name: RECIPE_KINDS[k] }))]} onChange={setKind} />
        <Select label="Blueprint grade" value={grade} options={[{ value: 0, name: 'Any grade' }, ...[1, 2, 3, 4, 5, 6, 7, 8].map((g) => ({ value: g, name: `Grade ${g}` }))]} onChange={setGrade} />
      </div>
      <Table
        id="recipes" rows={rows} columns={[
          { key: 'makes', name: 'Makes', show: (r) => <ItemLink id={r.makes} size={32} />, sort: (r) => itemName(r.makes) },
          { key: 'kind', name: 'Kind', show: (r) => <>{RECIPE_KINDS[r.kind]}{r.active ? '' : <small class="fog"> switched off</small>}</>, sort: (r) => RECIPE_KINDS[r.kind] },
          { key: 'grade', name: 'Grade', num: true, show: (r) => r.grade || '', sort: (r) => r.grade },
          { key: 'needs', name: 'Takes', show: (r) => <>{r.needs.map(([i, a, b], k) => <span class="block" key={k}><ItemLink id={i} count={a === b ? a : span([a, b])} size={20} /></span>)}{r.money ? gold(r.money) : ''}</> },
          { key: 'chance', name: 'Share of blueprints', num: true, title: 'How often a blueprint of this kind and grade shows this recipe', show: (r) => (r.grade ? percent(r.chance) : ''), sort: (r) => (r.grade ? r.chance : 0) },
        ]}
      />
    </Page>
  );
}

export function Chests({ route }: { route: Route }) {
  const [text, box] = useFind('chests', route.query);
  const rows = useMemo(() => {
    const find = finder(text);
    return game.items.filter((i) => i.opens.some((o) => o.items.length || o.money || o.error) && (find(i.name, i.id) || i.opens.some((o) => o.items.some(([x]) => find(itemName(x), x)))));
  }, [text]);
  return (
    <Page title="Chests and boxes" sub={`${plural(rows.length, 'item')} that give other items when used. The search also looks inside them.`}>
      <div class="filters">{box}</div>
      <Table
        id="chests" rows={rows} start="name" rowKey={(i) => i.id} columns={[
          { key: 'name', name: 'Name', show: (i) => <ItemLink id={i.id} size={32} />, sort: (i) => i.name },
          { key: 'n', name: 'Different items', num: true, show: (i) => new Set(i.opens.flatMap((o) => o.items.map(([x]) => x))).size, sort: (i) => new Set(i.opens.flatMap((o) => o.items.map(([x]) => x))).size },
          {
            key: 'best', name: 'Most likely', show: (i) => {
              const best = [...(i.opens.find((o) => o.items.length)?.items ?? [])].sort((a, b) => b[2] - a[2]);
              return <>{best.slice(0, 3).map(([x, n, c], k) => <span class="block" key={k}><b class="chance">{percent(c)}</b> <ItemLink id={x} count={n} size={20} /></span>)}{best.length > 3 ? <a href={`#/item/${i.id}`}>and {best.length - 3} more</a> : null}</>;
            },
          },
        ]}
      />
    </Page>
  );
}

export function Mall({ route }: { route: Route }) {
  const [text, box] = useFind('mall', route.query);
  const [tab, setTab] = useKept('mall.tab', '');
  const tabs = useMemo(() => [...new Set(game.mall.map((p) => p.tab))].filter(Boolean).sort(), []);
  const rows = useMemo(() => { const find = finder(text); return game.mall.filter((p) => (!tab || p.tab === tab) && (find(p.title) || p.items.some(([i]) => find(itemName(i), i)))); }, [text, tab]);
  return (
    <Page title="Item mall" sub={`${whole(rows.length)} of ${whole(game.mall.length)} offers, paid with crystals`}>
      <div class="filters">{box}<Select label="Shelf" value={tab} options={[{ value: '', name: 'All shelves' }, ...tabs.map((t) => ({ value: t, name: t }))]} onChange={setTab} /></div>
      <Table<MallPack>
        id="mall" rows={rows} rowKey={(p) => p.id} columns={[
          { key: 'title', name: 'Offer', show: (p) => <>{p.title}{p.on ? '' : <small class="fog"> not on sale</small>}</>, sort: (p) => p.title },
          { key: 'items', name: 'Contains', show: (p) => p.items.map(([i, n]) => <span class="block" key={i}><ItemLink id={i} count={n} /></span>) },
          { key: 'tab', name: 'Shelf', show: (p) => p.tab, sort: (p) => p.tab },
          { key: 'price', name: 'Crystals', num: true, show: (p) => whole(p.price), sort: (p) => p.price },
          { key: 'stock', name: 'Stock', num: true, show: (p) => (p.stock < 0 ? '' : whole(p.stock)), sort: (p) => p.stock },
        ]}
      />
    </Page>
  );
}

export function Gems() {
  const own = game.gems.filter((g) => items.has(g.item));
  return (
    <Page title="Gems" sub={<>{plural(own.length, 'gem')}. Setting, combining and taking out are explained under <a href="#/guide/forging">forging</a>.</>}>
      <Table
        id="gems" rows={own} start="name" rowKey={(g) => g.item} columns={[
          { key: 'name', name: 'Gem', show: (g) => <ItemLink id={g.item} size={32} />, sort: (g) => itemName(g.item) },
          { key: 'attr', name: 'Raises', show: (g) => ATTR_NAMES[g.attr] ?? g.attr, sort: (g) => ATTR_NAMES[g.attr] ?? g.attr },
          { key: 'per', name: 'Per gem level', num: true, show: (g) => `+${whole(g.effect)}`, sort: (g) => g.effect },
{ key: 'top', name: 'Highest level', num: true, show: (g) => g.level, sort: (g) => g.level },
          { key: 'best', name: 'At the highest level', num: true, show: (g) => `+${whole(g.effect * g.level)}`, sort: (g) => g.effect * g.level },
          { key: 'equip', name: 'Fits', show: (g) => g.equip.map(typeName).join(', ') },
        ]}
      />
    </Page>
  );
}

export function HairList() {
  const [body, setBody] = useKept('hair.body', 1);
  const rows = game.hairs.filter((h) => h.bodies.includes(body));
  return (
    <Page title="Hairstyles" sub="Cut by the hairdressers for materials and gold">
      <Choice label="Character" value={body} options={[1, 2, 3, 4].map((b) => ({ value: b, name: BODIES[b] }))} onChange={setBody} />
      <Table<Hair>
        key={body} id="hair" rows={rows} rowKey={(h) => h.id} columns={[
          { key: 'name', name: 'Style', show: (h) => (items.has(h.item) ? <a href={`#/item/${h.item}`}>{h.name}</a> : h.name), sort: (h) => h.name },
          { key: 'colour', name: 'Colour', show: (h) => h.colour, sort: (h) => h.colour },
          { key: 'needs', name: 'Takes', show: (h) => h.needs.map(([i, n]) => <span class="block" key={i}><ItemLink id={i} count={n} size={20} /></span>) },
          { key: 'money', name: 'Gold', num: true, show: (h) => whole(h.money), sort: (h) => h.money },
        ]}
      />
      <Served does={['OpenHair']} />
    </Page>
  );
}

const part = (id: number) => game.shipParts.find((p) => p.id === id);
export function Ships({ route }: { route: Route }) {
  const [picked, setPicked] = useKept('ships.ship', game.ships[0].id);
  const ship: Ship = game.ships.find((s) => s.id === (Number(route.query.get('ship')) || picked)) ?? game.ships[0];
  const groups: [string, number[]][] = [['Hull', [ship.hull]], ['Engine', ship.engines], ['Bow', ship.heads], ['Cannon', ship.guns], ['Extras', ship.extras]];
  const used = SHIP_ATTRS.map((name, i) => ({ name, i })).filter(({ i }) => groups.some(([, l]) => l.some((id) => part(id)?.attr[i])));
  const b = beings.get(ship.being);
  return (
    <Page title="Ships" sub="Shipyards build them from parts; each part is chosen when the ship is built">
      <Select label="Ship" value={ship.id} options={game.ships.map((s) => ({ value: s.id, name: `${s.name} (level ${s.level})` }))} onChange={(v) => { setPicked(v); location.hash = `#/ships?ship=${v}`; }} />
      <Section title={ship.name}>
        {b ? <div class="half"><Model being={b} /></div> : null}
        <Facts list={[
          ['Character level', ship.level], ['Classes', ship.jobs.length ? classNames(ship.jobs) : 'all'], ['Cargo', plural(ship.cargo, 'place')],
          items.has(ship.deed) && ['Deed', <ItemLink id={ship.deed} />], b && ['Creature', <BeingLink id={b.id} />],
        ]} />
        <div class="table-box">
          <table class="table">
            <thead><tr><th>Part</th><th class="num">Price</th>{used.map((u) => <th class="num" key={u.i}>{u.name}</th>)}</tr></thead>
            <tbody>
              {groups.map(([name, list]) => list.map((id) => part(id)).filter((p) => !!p).map((p) => (
                <tr key={`${name}${p.id}`}><td>{p.name} <small class="fog">{name}</small></td><td class="num">{whole(p.price)}</td>{used.map((u) => <td class="num" key={u.i}>{p.attr[u.i] ? whole(p.attr[u.i]) : ''}</td>)}</tr>
              )))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="All ship parts">
        <Table
          id="parts" rows={game.shipParts} start="name" rowKey={(p) => p.id} columns={[
            { key: 'name', name: 'Part', show: (p) => p.name, sort: (p) => p.name }, { key: 'price', name: 'Price', num: true, show: (p) => whole(p.price), sort: (p) => p.price },
            { key: 'attr', name: 'Values', show: (p) => p.attr.map((v, i) => (v ? `${SHIP_ATTRS[i]} ${whole(v)}` : '')).filter(Boolean).join(', ') }, { key: 'id', name: 'ID', num: true, show: (p) => p.id, sort: (p) => p.id },
          ]}
        />
      </Section>
    </Page>
  );
}

export function Pets() {
  const s = game.systems;
  const pets = game.items.filter((i) => i.type === 59);
  const eggOf = new Map(s.fairyEggs.map(([e, p]) => [p, e]));
  const marriages = game.recipes.filter((r) => r.kind === 'marriage');
  const food = s.fairyFood.filter(([i]) => items.has(i));
  const books = game.items.filter((i) => i.type === 58 && i.does.some((d) => d.includes('{pet:')));
  return (
    <Page title="Pets" sub="Fairies that grow at your side, raise your attributes and carry skills">
      <Section title="All fairies">
        <Table id="pets" rows={pets} rowKey={(p) => p.id} columns={[
          { key: 'name', name: 'Fairy', show: (p) => <ItemLink id={p.id} size={36} />, sort: (p) => p.name },
          { key: 'egg', name: 'Hatches from', show: (p) => (eggOf.has(p.id) ? <ItemLink id={eggOf.get(p.id)!} /> : '') },
          { key: 'text', name: 'About', show: (p) => <Rich text={p.text} /> },
        ]} />
      </Section>
      <Section title="Growing">
        <p>A fairy worn on its slot uses up stamina and fills its growth. With full growth, a fruit raises one attribute by the number shown and with it the fairy’s level, which is the sum of its attributes, up to {s.fairyLevels.highest}.</p>
        <Table id="fruit" rows={s.fairyFruit.filter(([i]) => items.has(i))} columns={[
          { key: 'i', name: 'Fruit', show: ([i]) => <ItemLink id={i} />, sort: ([i]) => itemName(i) }, { key: 'a', name: 'Raises', show: ([, a]) => ATTR_NAMES[a], sort: ([, a]) => a }, { key: 'n', name: 'By', num: true, show: ([, , n]) => `+${n}`, sort: ([, , n]) => n },
        ]} />
        <p>The higher an attribute already is, the easier it grows further, so a fairy with one strong attribute levels far faster than a mixed one. When a fruit fails, half the growth is lost. Each level adds 20 to the highest stamina, up to 640.</p>
        <div class="table-box"><table class="table small"><thead><tr><th>Fairy level</th>{[0, 5, 10, 15, 20, 25, 30, 35, 40].map((l) => <th class="num" key={l}>{l}</th>)}</tr></thead>
          <tbody><tr><th>All points already in this attribute</th>{[0, 5, 10, 15, 20, 25, 30, 35, 40].map((l) => <td class="num" key={l}>{percent(growChance(l, l))}</td>)}</tr><tr><th>First point in this attribute</th>{[0, 5, 10, 15, 20, 25, 30, 35, 40].map((l) => <td class="num" key={l}>{percent(growChance(l, 0))}</td>)}</tr></tbody></table></div>
      </Section>
      <Section title="Food"><ul class="lines">{food.map(([i, n]) => <li key={i}><ItemLink id={i} /> restores {n} stamina</li>)}</ul></Section>
      {books.length ? <Section title="Skills to teach"><ul class="flow">{books.map((b) => <li key={b.id}><ItemLink id={b.id} /></li>)}</ul></Section> : null}
      <Section title="Marriage" note="Both fairies must be level 20 or higher, with full stamina, and no attribute may be equal in the two. It costs (60 − first level) × (60 − second level) × 100 gold and gives the egg of a new fairy.">
        <Table id="marriage" rows={marriages} columns={[{ key: 'm', name: 'Egg', show: (r) => <ItemLink id={r.makes} size={32} />, sort: (r) => itemName(r.makes) }, { key: 'n', name: 'Takes', show: (r) => r.needs.map(([i, n]) => <span class="block" key={i}><ItemLink id={i} count={n} /></span>) }]} />
        <Served does={['OpenEidolonMetempsychosis']} />
      </Section>
    </Page>
  );
}
/** Chance of a fruit: falls with the fairy's level, and rises with the attribute that it feeds. */
export const growChance = (level: number, attr: number) => Math.min(1, 1 / ((Math.floor((1 + (level / 10) ** 3) * 10) / 10) * Math.max(0.01, 1 - attr * 0.05)));

export function Mounts() {
  return (
    <Page title="Mounts" sub={plural(game.mounts.length, 'mount')}>
      <Table id="mounts" rows={game.mounts} start="name" rowKey={(m) => m.id} columns={[
        { key: 'name', name: 'Mount', show: (m) => { const b = items.get(m.item)?.effect ?? 0; return beings.has(b) ? <a href={`#/monster/${b}`}>{m.name}</a> : m.name; }, sort: (m) => m.name }, { key: 'item', name: 'Item', show: (m) => <ItemLink id={m.item} size={36} />, sort: (m) => itemName(m.item) },
        { key: 'speed', name: 'Bonuses', show: (m) => { const i = items.get(m.item); return i ? bonusLines(i).map(([name, value]) => `${name} ${value}`).join(', ') : ''; } },
      ]} />
    </Page>
  );
}
