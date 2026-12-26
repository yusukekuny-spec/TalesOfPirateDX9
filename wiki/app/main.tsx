import { Component, render, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { BeingList, BeingPage, NpcList, NpcPage } from './beings.tsx';
import { Drops, Exp, Forge } from './calculators.tsx';
import { load } from './game.ts';
import { Guide, Help, Music } from './guides.tsx';
import { Gaps, Home, Mine } from './home.tsx';
import { Compare, ItemList, ItemPage } from './items.tsx';
import { Chests, Gems, HairList, Mall, Mounts, Pets, Recipes, Ships } from './making.tsx';
import { MapList, MapPage } from './map.tsx';
import { QuestList, QuestPage } from './quests.tsx';
import { useRoute, type Route } from './router.ts';
import { PAGES, SearchBox, SearchPage } from './search.tsx';
import { Classes, SkillList, SkillPage, StateList } from './skills.tsx';
import { Page } from './ui.tsx';

const ROUTES: Record<string, (p: { route: Route }) => preact.JSX.Element> = {
  home: Home, items: ItemList, item: ItemPage, compare: Compare, monsters: BeingList, monster: BeingPage, npcs: NpcList, npc: NpcPage, quests: QuestList, quest: QuestPage, maps: MapList, map: MapPage,
  classes: Classes, skills: SkillList, skill: SkillPage, states: StateList, recipes: Recipes, chests: Chests, mall: Mall, gems: Gems, hair: HairList, ships: Ships, pets: Pets, mounts: Mounts,
  exp: Exp, drops: Drops, forge: Forge, guide: Guide, help: Help, music: Music, mine: Mine, report: Gaps, search: SearchPage,
};
/** Single pages light up their list in the menu. */
const PARENT: Record<string, string> = { item: 'items', monster: 'monsters', npc: 'npcs', quest: 'quests', map: 'maps', skill: 'skills' };

class Guard extends Component<{ children: ComponentChildren }, { failed: string }> {
  state = { failed: '' };
  static getDerivedStateFromError(e: unknown) { return { failed: String(e) }; }
  render() {
    return this.state.failed ? <Page title="This page could not be shown"><p>Something in the wiki went wrong here: {this.state.failed}</p><p><a href="#/">Back to the start</a></p></Page> : this.props.children;
  }
}

function App() {
  const route = useRoute();
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); if (route.page === 'home') document.title = 'Tales of Pirates wiki'; }, [route]);
  const Shown = ROUTES[route.page];
  const active = PARENT[route.page] ?? route.page;
  return (
    <>
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')!.focus(); }}>Skip to the page</a>
      <header class="top">
        <button type="button" class="menu" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu(!menu)}>Menu</button>
        <a class="brand" href="#/">Tales of Pirates <span>wiki</span></a>
        <SearchBox />
      </header>
      <div class="frame">
        <nav id="nav" class={menu ? 'open' : ''} aria-label="Pages">
          {[...new Set(PAGES.map((p) => p.group))].map((g) => (
            <div key={g}><h2>{g}</h2><ul>{PAGES.filter((p) => p.group === g).map((p) => <li key={p.url}><a href={p.url} aria-current={active === p.page ? 'page' : undefined}>{p.name}</a></li>)}</ul></div>
          ))}
        </nav>
        <main id="main" tabIndex={-1}>
          <Guard key={`${route.page}/${route.id}`}>{Shown ? <Shown route={route} /> : <Page title="Page not found"><p>There is no such page. <a href="#/">Back to the start</a></p></Page>}</Guard>
        </main>
      </div>
    </>
  );
}

const root = document.getElementById('app')!;
if (window.GAME_DATA) {
  load(JSON.parse(window.GAME_DATA));
  window.GAME_DATA = '';
  root.textContent = '';
  render(<App />, root);
} else {
  root.textContent = 'The file data/game.js is missing beside this page. Start the wiki with start.sh, which builds it.';
}
