/** Start page, the reader's own page, and the list of gaps. */
import { useRef, useState } from 'preact/hooks';
import { game } from './game.ts';
import { change, check, keeps, useOwn, type Own } from './own.ts';
import { named } from './search.tsx';
import { Icon, NumberField, Page, plural, QuestLink, Rich, Section, whole } from './ui.tsx';

export function Home() {
  const { stars } = useOwn();
  const [tip, setTip] = useState(() => Math.floor(Math.random() * game.tips.length));
  const facts: [string, number, string][] = [
    ['items', game.items.length, '#/items'], ['creatures', game.beings.length, '#/monsters'], ['quests', game.quests.length, '#/quests'], ['NPCs', game.npcs.length, '#/npcs'],
    ['maps', game.maps.length, '#/maps'], ['recipes', game.recipes.length, '#/recipes'], ['skills', game.skills.length, '#/skills'],
  ];
  const own = stars.map((s) => ({ s, n: named(s) })).filter((x) => x.n).slice(0, 12);
  return (
    <div class="home">
      <section class="hero">
        <a href="#/maps" class="world"><img src="world.webp" alt="The painted world map of the game" width="1024" height="768" /></a>
        <div class="hero-text">
          <h1>Tales of Pirates</h1>
          <p>Everything the game files know, in one place: what an item does and who drops it, where a monster lives, what a quest wants and what it pays.</p>
          <ul class="counts">{facts.map(([name, n, url]) => <li key={name}><a href={url}><b>{whole(n)}</b> {name}</a></li>)}</ul>
        </div>
      </section>
      <div class="home-grid">
        <section>
          <h2>Explore</h2>
          <ul class="cards">{game.maps.filter((m) => ['garner', 'magicsea', 'darkblue'].includes(m.id)).map((m) => <li key={m.id}><a href={`#/map/${m.id}`}><b>{m.name}</b><span>{plural(game.npcs.filter((n) => n.map === m.id).length, 'NPC')}, {plural(new Set([...m.zones.flatMap((z) => z.beings.map((b) => b[0])), ...m.spawns.map((s) => s[0])]).size, 'kind')} of creatures</span></a></li>)}</ul>
        </section>
        <section>
          <h2>Work something out</h2>
          <ul class="cards">
            <li><a href="#/exp"><b>Where to hunt</b><span>The best monsters for your level</span></a></li>
            <li><a href="#/drops"><b>Drop chances</b><span>How many kills an item takes</span></a></li>
            <li><a href="#/forge"><b>Forging costs</b><span>Gems, tries and gold to a level</span></a></li>
          </ul>
        </section>
        <section>
          <h2>Your favourites</h2>
          {own.length ? <ul class="flow">{own.map(({ s, n }) => <li key={s}><a class="thing" href={n!.url}>{n!.icon ? <Icon name={n!.icon} label={n!.name} size={24} /> : null}<span>{n!.name}</span></a></li>)}</ul> : <p class="fog">Press the star on any page to keep it here.</p>}
        </section>
        {game.tips.length ? <section class="tip"><h2>A tip from the game</h2><p><Rich text={game.tips[tip]} /></p><button type="button" class="quiet" onClick={() => setTip((tip + 1) % game.tips.length)}>Another tip</button></section> : null}
      </div>
    </div>
  );
}

export function Mine() {
  const own = useOwn();
  const file = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState('');
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(own, null, 1)], { type: 'application/json' }));
    a.download = 'my-wiki.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const read = async (f: File) => {
    try {
      const raw = JSON.parse(await f.text());
      if (!raw || typeof raw !== 'object' || !('stars' in raw || 'done' in raw || 'notes' in raw)) throw new Error();
      const got = check(raw);
      // What is here stays; the file adds to it.
      change((o): Partial<Own> => ({ stars: [...new Set([...o.stars, ...got.stars])], done: [...new Set([...o.done, ...got.done])], notes: { ...got.notes, ...o.notes }, level: Math.max(o.level, got.level) }));
      setSaid(`Added ${plural(got.stars.length, 'favourite')}, ${plural(got.done.length, 'finished quest')} and ${plural(Object.keys(got.notes).length, 'note')}.`);
    } catch {
      setSaid('That file does not hold a saved wiki. Pick a my-wiki.json that was saved here.');
    }
  };
  const groups = [...new Set(own.stars.map((s) => named(s)?.kind).filter(Boolean))] as string[];
  return (
    <Page title="My wiki" sub={keeps ? 'Your favourites, notes and finished quests. This browser keeps them; save them to a file to move or back them up.' : 'This browser does not let the page keep anything, so your marks last only until you close it. Save them to a file.'}>
      <p class="row">
        <button type="button" onClick={save}>Save to a file</button>
        <button type="button" onClick={() => file.current?.click()}>Load from a file</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void read(f); e.currentTarget.value = ''; }} />
        <NumberField label="My level" value={own.level} min={1} max={game.systems.maxLevel} onChange={(v) => change(() => ({ level: v ?? 1 }))} />
      </p>
      {said ? <p role="status">{said}</p> : null}
      <Section title="Favourites">
        {!own.stars.length ? <p class="empty">None yet. The star beside a title adds that page.</p> : groups.map((g) => <div key={g} class="group"><h3>{g}</h3><ul class="flow">{own.stars.map((s) => ({ s, n: named(s) })).filter((x) => x.n?.kind === g).map(({ s, n }) => <li key={s}><a class="thing" href={n!.url}>{n!.icon ? <Icon name={n!.icon} label={n!.name} size={24} /> : null}<span>{n!.name}</span></a></li>)}</ul></div>)}
      </Section>
      <Section title="Notes">
        {!Object.keys(own.notes).length ? <p class="empty">None yet. Write one on the page of an item, creature, NPC or quest.</p> : <dl class="help">{Object.entries(own.notes).map(([k, v]) => { const n = named(k); return <div key={k}><dt>{n ? <a href={n.url}>{n.name}</a> : k}</dt><dd>{v}</dd></div>; })}</dl>}
      </Section>
      <Section title="Finished quests" note={`${own.done.length} of ${game.quests.length}`}>{own.done.length ? <ul class="flow">{own.done.map((q) => <li key={q}><QuestLink id={q} /></li>)}</ul> : <p class="empty">None yet. Tick a quest off in the list or on its page.</p>}</Section>
    </Page>
  );
}

export function Gaps() {
  return (
    <Page title="Gaps in the game files" sub="What the files themselves leave open or get wrong, found while this wiki was built">
      {game.report.notes.map((n) => (
        <Section key={n.title} title={`${n.title} (${n.list.length})`} note={n.text}><details><summary>Show the list</summary><ul class="lines">{n.list.map((x, i) => <li key={i}>{x}</li>)}</ul></details></Section>
      ))}
    </Page>
  );
}
