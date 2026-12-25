/** How the game's systems work on this server, with the numbers of its scripts. */
import type { ComponentChildren } from 'preact';
import { game, items } from './game.ts';
import { Lines } from './items.tsx';
import { Served } from './making.tsx';
import { useKept, type Route } from './router.ts';
import { gemCost } from './sums.ts';
import { BODIES, className, Facts, finder, gold, ItemLink, itemUrl, Page, percent, Rich, Section, SkillLink, Table, useFind, whole } from './ui.tsx';

const Row = ({ head, cells }: { head: string; cells: ComponentChildren[] }) => <tr><th>{head}</th>{cells.map((c, i) => <td class="num" key={i}>{c}</td>)}</tr>;
const Grid = ({ head, columns, rows }: { head: string; columns: ComponentChildren[]; rows: [string, ComponentChildren[]][] }) => (
  <div class="table-box"><table class="table small"><thead><tr><th>{head}</th>{columns.map((c, i) => <th class="num" key={i}>{c}</th>)}</tr></thead><tbody>{rows.map(([h, c]) => <Row key={h} head={h} cells={c} />)}</tbody></table></div>
);
const L = ({ id, count }: { id: number; count?: number }) => <ItemLink id={id} count={count} size={20} />;
const ofType = (t: number) => game.items.filter((i) => i.type === t).map((i) => i.id);
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function Forging() {
  const s = game.systems;
  return (
    <>
      <Section title="Opening gem sockets">
        <p>Equipment takes up to {s.socketLimit} gems, each in its own socket. Opening one uses an <L id={890} />, an <L id={891} /> and gold: {['first', 'second', 'third'].slice(0, s.socketLimit).map((nth, n) => `${gold((n + 1) * s.socketCost)} for the ${nth}`).join(', ')}. It always works.</p>
        <Served does={['OpenMilling']} />
      </Section>
      <Section title="Setting gems">
        <p>To raise a gem on the equipment to a level, both a gem of its kind and a <L id={885} /> of at least that level are used up. The price is 100,000 gold, plus 100,000 for every gem level that the item already carries. A failure destroys both gems, never the equipment.</p>
        <Grid head="To level" columns={LEVELS} rows={[['Success', s.forge.map((p) => percent(p))]]} />
        <p><a href="#/forge">Work out the average cost</a>, or see <a href="#/gems">all gems</a>.</p>
        <Served does={['OpenForge']} />
      </Section>
      <Section title="Combining gems">
        <p>Two equal gems of the same level, one {ofType(47).map((i, k) => <span key={i}>{k ? ' or ' : ''}<L id={i} /></span>)} and 5,000 gold make one gem of the next level. A failure destroys both.</p>
        <Grid head="From level" columns={LEVELS} rows={[['Gems', s.combine.map((p) => percent(p))], ['Refining gems', s.combineRefining.map((p) => percent(p))]]} />
        <h3>Gems of level 1 that go into one gem, on average</h3>
        <Grid head="Level" columns={LEVELS} rows={[['Gems', LEVELS.map((l) => whole(gemCost(l, s.combine).base))], ['Refining gems', LEVELS.map((l) => whole(gemCost(l, s.combineRefining).base))]]} />
        <Served does={['OpenUnite']} />
      </Section>
      <Section title="Taking gems out">
        <p>Pliers take a gem back out: <L id={1020} />, <L id={6870} /> or <L id={6871} />, one for each socket. You get the gem at the level it was set to, and the level on the equipment falls by one. It costs 10,000 gold for every gem level on the item.</p>
        <Served does={['OpenGetStone']} />
      </Section>
      <Section title="Strengthening equipment">
        <p>A strengthening scroll and a crystal raise equipment by one level, up to 10. The price is 10,000 gold × (level + 1)². Scroll and crystal are lost when it fails.</p>
        <Lines id="scrolls" title="Scrolls and crystals" list={[...ofType(62), ...ofType(63)].map((i) => <ItemLink id={i} />)} />
        <Grid head="To level" columns={s.strengthen.map((_, i) => i + 1)} rows={[['Success', s.strengthen.map((p) => percent(p))], ['Gold', s.strengthen.map((_, i) => whole(s.strengthenCost * (i + 1) ** 2))]]} />
        <Served does={['OpenUpgrade']} />
      </Section>
      <Section title="Upgrading to better equipment">
        <p>Some equipment turns into a better piece with a catalyst and 100,000 gold, and keeps its gems. The <a href="#/recipes">recipes</a> list every pair under Equipment upgrade.</p>
        <Served does={['OpenItemTiChun']} />
      </Section>
    </>
  );
}

function Life() {
  const s = game.systems;
  const skills = game.skills.filter((x) => x.books.some((b) => items.get(b)?.type === 35));
  return (
    <>
      <Section title="Life skills"><p>Life skills are learnt from books and have experience of their own (<a href="#/exp">table</a>).</p><ul class="flow">{skills.map((x) => <li key={x.id}><SkillLink id={x.id} /></li>)}</ul></Section>
      <Section title="Gathering">
        <p>Trees, ore, fish and wrecks give items blow by blow. Each skill level adds a tenth to the chances shown on their pages. <L id={207} /> and <L id={208} /> double them. One blow gives one item at most.</p>
        <p><a href="#/monsters">Pick a kind</a> in the list of creatures to see them all.</p>
      </Section>
      <Section title="Blueprints">
        <p>Manufacturing, crafting and cooking follow blueprints. An unread blueprint becomes a recipe of a random kind: 40% manufacturing, 21% crafting, 39% cooking.</p>
        <Table id="blueprints" rows={s.blueprints.filter((b) => items.has(b.item))} columns={[{ key: 'i', name: 'Blueprint', show: (b) => <ItemLink id={b.item} /> }, { key: 'g', name: 'Grade it becomes', show: (b) => b.grades.map(([g, p]) => (p === 1 ? `grade ${g}` : `grade ${g} (${percent(p)})`)).join(', ') }]} />
        <p>The first material takes 3 to 20 pieces, the second 2 to 9 and the third 1 to 3, more from grade 4 on. A blueprint works for 1 to 10 uses. See <a href="#/recipes">all recipes</a>.</p>
        <p>Crafting and cooking succeed with 3% per level of the skill or the blueprint’s grade, whichever is lower, plus 5% per level of the tool, plus a share for how worn the blueprint is.</p>
      </Section>
      <Section title="Analyzing">
        <p>Analyzing takes equipment apart. The catalyst and the level of the equipment decide which materials come out; skill, tool and fairy decide how many, from 1 to 10.</p>
        <Table id="analyze" rows={s.analyze} columns={[
          { key: 'c', name: 'Catalyst', show: (a) => <ItemLink id={a.catalyst} />, sort: (a) => items.get(a.catalyst)?.name ?? '' }, { key: 'l', name: 'Equipment level from', num: true, show: (a) => a.level, sort: (a) => a.level },
          { key: 'i', name: 'Possible materials', show: (a) => [...new Set(a.items)].map((i, k) => <span key={i}>{k ? ', ' : ''}<a href={itemUrl(i)}>{items.get(i)?.name ?? i}</a></span>) },
        ]} />
      </Section>
    </>
  );
}

function Rebirth() {
  const steps = [{ name: 'Phoenix Rebirth', from: 0, to: 9000, stone: 2235 }, { name: 'Athene Rebirth', from: 9000, to: 10000, stone: 5765 }, { name: 'Goddess Rebirth', from: 10000, to: 12000, stone: 2235 }];
  const wings: Record<number, [number, number]> = { 1: [134, 136], 2: [138, 139], 3: [128, 129], 4: [131, 132] };
  const skills: Record<number, number> = { 8: 455, 9: 453, 12: 456, 13: 458, 14: 457, 16: 454 };
  return (
    <>
      <Section title="Rebirth">
        <p>A reborn character gets its fighting skills and attributes back to spend again, may choose another second class, and receives wings and a rebirth skill. All equipment must be off, the inventory unlocked and five places free.</p>
        <Table id="rebirth" rows={steps} columns={[
          { key: 'n', name: 'Step', show: (x) => x.name }, { key: 'f', name: 'Rebirth experience needed', num: true, show: (x) => whole(x.from) }, { key: 't', name: 'Afterwards', num: true, show: (x) => whole(x.to) }, { key: 's', name: 'Takes', show: (x) => <><ItemLink id={x.stone} />{x.from ? ' and the wings of the step before' : ''}</> },
        ]} />
        <Served does={['PlayerRebirth']} />
      </Section>
      <Section title="Wings"><Table id="rwings" rows={[1, 2, 3, 4]} columns={[{ key: 'b', name: 'Character', show: (b) => BODIES[b] }, { key: 'a', name: 'First step', show: (b) => <ItemLink id={wings[b][0]} /> }, { key: 'c', name: 'Second step', show: (b) => <ItemLink id={wings[b][1]} /> }]} />
        <p class="note">The server’s script has no wings set for the third step, so it gives none.</p></Section>
      <Section title="Skills"><p>Every rebirth gives <SkillLink id={459} /> and the skill of the class:</p><ul class="lines">{Object.entries(skills).map(([c, k]) => <li key={c}>{className(+c)}: <SkillLink id={k} /></li>)}</ul></Section>
    </>
  );
}

function Rules() {
  const s = game.systems;
  const rate: Record<string, string> = { EXP: 'Experience', TeamEXP: 'Experience in a party', ShipEXP: 'Ship experience', FairyEXP: 'Fairy growth', DROP: 'Drops', Resource: 'Gathering', MissionGold: 'Quest gold' };
  return (
    <>
      <Section title="This server"><Facts list={[['Highest level', s.maxLevel], ...Object.entries(s.shipRates).map(([k, v]) => [rate[k] ?? k, `×${v}`] as const), ['Ships per player', s.shipLimit]]} /></Section>
      <Section title="Experience from kills">
        <p>A monster gives its full experience from 3 levels below you up to 9 above. For each further level below, the divisor grows by 0.4 until only a tenth is left. From 10 levels above you, it is divided by 3, and by up to 4 at 20 levels.</p>
        <p>In a party everyone near gets the full amount. From a ship, land monsters give a fifth. A lucky strike doubles the experience, or multiplies it by five.</p>
        <p><a href="#/exp">Find the best monsters for your level</a></p>
      </Section>
      <Section title="Drops"><p>Each item on a creature’s list is rolled on its own, so several can fall at once. Quest items fall only while the quest still needs them. <a href="#/drops">Work out drop chances</a></p></Section>
      <Section title="Shops"><p>NPCs buy at half of an item’s price. The teleporters are free up to level 40 and take 500 gold after that.</p></Section>
      <Section title="Founding a guild"><p>It takes {s.guild.items.map(([i, n]) => <L key={i} id={i} count={n} />)} and {gold(s.guild.money)}.</p></Section>
      <Section title="Mentors" note="Reputation that a mentor receives when the pupil reaches a level.">
        <Table id="mentor" step={20} rows={s.mentor} columns={[{ key: 'l', name: 'Pupil’s level', num: true, show: (m) => m[0], sort: (m) => m[0] }, { key: 'm', name: 'Reputation for the mentor', num: true, show: (m) => whole(m[1]), sort: (m) => m[1] }]} />
      </Section>
      <Section title="Ship levels" note="Experience a ship needs for each level, and what the shipyard asks to raise it.">
        <Table id="shiplevels" step={20} rows={s.shipLevels.map((l, i) => ({ i, ...l })).filter((l) => l.exp)} columns={[{ key: 'l', name: 'Level', num: true, show: (l) => l.i + 1, sort: (l) => l.i }, { key: 'e', name: 'Experience', num: true, show: (l) => whole(l.exp), sort: (l) => l.exp }, { key: 'm', name: 'Gold', num: true, show: (l) => whole(l.money), sort: (l) => l.money }]} />
      </Section>
    </>
  );
}

export const GUIDES: { id: string; name: string; about: string; body: () => ComponentChildren }[] = [
  { id: 'rules', name: 'Levels, drops and shops', about: 'Rates and rules of this server', body: Rules },
  { id: 'forging', name: 'Forging', about: 'Sockets, gems, strengthening and upgrades', body: Forging },
  { id: 'life', name: 'Life skills', about: 'Gathering, blueprints and analyzing', body: Life },
  { id: 'rebirth', name: 'Rebirth', about: 'What it takes and what it gives', body: Rebirth },
];
export function Guide({ route }: { route: Route }) {
  const g = GUIDES.find((x) => x.id === route.id);
  if (!g) return <Page title="Guides" sub="How the game’s systems work, with the server’s own numbers"><ul class="cards">{GUIDES.map((x) => <li key={x.id}><a href={`#/guide/${x.id}`}><b>{x.name}</b><span>{x.about}</span></a></li>)}<li><a href="#/pets"><b>Pets</b><span>Fairies: growing, food and marriage</span></a></li><li><a href="#/help"><b>The game’s own help</b><span>{whole(game.help.length)} entries from the client</span></a></li></ul></Page>;
  const Body = g.body as () => preact.JSX.Element;
  return <Page title={g.name} sub={g.about}><Body /></Page>;
}

export function Help({ route }: { route: Route }) {
  const [text, box] = useFind('help', route.query);
  const find = finder(text);
  const [shown, setShown] = useKept('help.shown', 60);
  const rows = game.help.filter((h) => find(`${h.title} ${h.text}`));
  return (
    <Page title="Help from the game" sub={`${whole(rows.length)} of ${whole(game.help.length)} entries. They were written for the original game, so numbers may differ from this server’s.`}>
      <div class="filters">{box}</div>
      {text ? null : <Section title="Tips"><ul class="lines">{game.tips.map((t, i) => <li key={i}><Rich text={t} /></li>)}</ul></Section>}
      <Section title="Entries"><dl class="help">{rows.slice(0, shown).map((h, i) => <div key={i}><dt>{h.title}</dt><dd><Rich text={h.text} /></dd></div>)}</dl></Section>
      {rows.length > shown ? <p class="more"><button type="button" onClick={() => setShown(shown + 120)}>Show more</button></p> : null}
    </Page>
  );
}
export function Music() {
  return (
    <Page title="Music" sub="The songs of the game">
      <ul class="music">{game.music.map((m, i) => <li key={m.file}><span>{m.name || `Song ${i + 1}`} <small class="fog">{m.file}</small></span><audio controls preload="none" src={`music/${encodeURIComponent(m.file)}`} /></li>)}</ul>
    </Page>
  );
}
