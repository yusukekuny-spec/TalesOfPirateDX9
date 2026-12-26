/** Joins the game's tables with what its scripts set up, into the one set of data that the page reads. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BONUS } from '../../simulator/src/data.ts';
import { CLIENT, FileIndex, REPO, SERVER } from '../../simulator/convert/paths.ts';
import type {
  Game, GameMap, Gate, Gem, Goal, MallPack, Npc, Outcome, Page, Quest, Recipe, Report, Rule, Shop, Systems, Trade,
} from '../app/types.ts';
import { clean, clientTable, clientText, hasTable, int, readBeings, readHairs, readItems, readShips, readSkills, readStates, skillEffects, skillScripts, table } from './tables.ts';
import { readable } from './text.ts';
import { loadWorld, type World } from './world.ts';

type Lua = Record<string, any>;
/** Script lists arrive as arrays, or as objects with the keys "1", "2"… and a count. */
const list = (v: any): any[] =>
  Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).filter((k) => /^\d+$/.test(k)).sort((a, b) => +a - +b).map((k) => v[k]) : [];
const entries = (v: any): [number, any][] => (v && typeof v === 'object' ? Object.entries(v).filter(([k]) => /^-?\d+$/.test(k)).map(([k, x]) => [+k, x]) : []);

export const CLASSES: [number, string, number][] = [
  [0, 'Newbie', 0], [1, 'Swordsman', 0], [2, 'Hunter', 0], [4, 'Explorer', 0], [5, 'Herbalist', 0], [8, 'Champion', 1], [9, 'Crusader', 1],
  [12, 'Sharpshooter', 2], [13, 'Cleric', 5], [14, 'Seal Master', 5], [16, 'Voyager', 4],
];

/** Dialogue marks: `_` and `<n>` break lines, `<t>` indents, `<r…>`, `<b…>`, `<j…>` colour a phrase. */
export const dialogue = (s: unknown) =>
  readable(String(s ?? '')).replaceAll('_', ' ').replace(/<n>/g, '\n').replace(/<t>/g, '').replace(/<[a-z]([^<>]*)>/g, '$1').replace(/<[a-z]([^<>]*)>/g, '$1')
    // Marks that somebody forgot to close or to open.
    .replace(/<[bjrt](?=[\s(A-Z])/g, '').replace(/^([^<]*[\w).!?'"])>/gm, '$1')
    .replace(/ *\n */g, '\n').replace(/[ \t]+/g, ' ').trim();

const rule = (e: Lua): Rule | null => {
  const name = e?.func?.fn;
  if (!name) return null;
  const values: (string | number | number[])[] = [];
  for (let i = 1; i <= 4; i++) {
    const v = e[`p${i}`];
    values.push(v === undefined ? 0 : v && typeof v === 'object' ? (Array.isArray(v) ? v : list(v)).filter((x) => typeof x === 'number') : typeof v === 'string' ? dialogue(v) : v);
  }
  while (values.length && values.at(-1) === 0) values.pop();
  return [name, ...values];
};
const rules = (v: any): Rule[] => list(v).map(rule).filter((r) => r !== null);

function outcomes(raw: Lua[] | undefined): Outcome[] {
  return (raw ?? []).map((r) => ({
    ...(r.body ? { body: r.body } : {}), ...(r.job ? { job: r.job } : {}),
    items: Object.entries<number>(r.items ?? {}).map(([k, n]): [number, number, number] => {
      const [id, count] = k.split('x').map(Number);
      return [id, count, n / r.total];
    }).filter(([id, count]) => id > 0 && count > 0).sort((a, b) => b[2] - a[2] || a[0] - b[0]),
    takes: entries(r.takes).map(([id, n]): [number, number] => [id, n]),
    money: r.money ? [r.money[0], r.money[1], r.money[2] / r.total] : null,
    sampled: r.sampled === true,
    error: r.error ?? '',
  }));
}

export interface Built {
  game: Game;
  /** NPC and spawn data that only the picture maker needs. */
  mapNames: string[];
}

export async function buildGame(log: (text: string) => void): Promise<Built> {
  const items = readItems();
  const beings = readBeings();
  const skills = readSkills();
  const states = readStates();
  const { ships, parts } = readShips();
  const itemById = new Map(items.map((i) => [i.id, i]));
  const beingById = new Map(beings.map((b) => [b.id, b]));
  const notes: Report['notes'] = [];
  const say = (title: string, text: string, names: string[]) => { if (names.length) notes.push({ title, text, list: names }); };

  // --- Maps that exist on the server, and those that its settings start -----------------------
  const folders = readdirSync(SERVER, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'script').map((d) => d.name);
  const started = new Set<string>();
  const settings = join(REPO, 'server/GameServer');
  for (const f of readdirSync(settings)) {
    if (!/^GameServer\d+\.cfg$/i.test(f)) continue;
    for (const [, name] of readFileSync(join(settings, f), 'latin1').matchAll(/^\s*map\s*=\s*(\w+)/gm)) started.add(name.toLowerCase());
  }
  const mapNames = new Map(table('mapinfo.txt').map((r) => [r[1].toLowerCase(), clean(r[2])]));
  mapNames.set('heilong', 'Black Dragon Lair');

  const npcRows = folders.flatMap((m) => (hasTable(`${m}/${m}npc.txt`) ? table(`${m}/${m}npc.txt`).filter((r) => r.length > 11).map((r) => ({ map: m, r })) : []));
  const scripts = [...new Set(npcRows.map((n) => n.r[11]).filter((s) => s && s !== '0'))];
  const world = await loadWorld(folders, scripts);
  log(`scripts: ${scripts.length} NPCs loaded`);

  // Items that summon monsters add to these lists while they are tried out below.
  const spawns = world.get<[string, number, number, number, number, string][]>('WIKI.spawns');
  const finds = world.get<[string, string, number, number, number, number, number, number][]>('WIKI.entities');

  // --- What using an item does ------------------------------------------------------------------
  for (const i of items) if (i.script) world.call(`WIKI.use(${i.id}, '${i.script}')`);
  const uses = world.get<Record<string, Lua[]>>('WIKI.uses');
  describeUses(world, items, uses, states, skills);
  log(`${items.filter((i) => i.opens.length).length} chests and packages opened`);

  // --- Skills: costs per level ------------------------------------------------------------------
  const name = (s: string) => (s && s !== '0' ? `'${s}'` : 'nil');
  for (const [id, sp, cooldown, energy, endure] of skillScripts()) world.call(`WIKI.skill(${id}, ${name(sp)}, ${name(cooldown)}, ${name(energy)}, ${name(endure)})`);
  const costs = world.get<Record<string, Record<string, number[]>>>('WIKI.skills');
  const books = world.get<Record<string, Lua>>('Server.Player.Skill');
  const lifeBooks = world.get<Record<string, Lua>>('Server.Life.Skill');
  for (const s of skills) {
    const c = costs[s.id] ?? {};
    const useful = (v: number[] | undefined) => (Array.isArray(v) && v.some((x) => x !== 0) ? v : []);
    s.sp = useful(c.sp);
    s.cooldown = useful(c.cooldown).map((ms) => ms / 1000);
    s.energy = useful(c.energy);
    s.endure = useful(c.endure);
    s.books = [...entries(books), ...entries(lifeBooks)].filter(([, b]) => b.Skill === s.id).map(([id]) => id).filter((id) => itemById.has(id));
    s.bookLevel = Math.max(0, ...s.books.map((id) => Number(/Level Requirement: *Lv *(\d+)/i.exec(itemById.get(id)!.text)?.[1] ?? 0)));
  }

  // --- Which skills and items put an effect on somebody -------------------------------------------
  const stateById = new Map(states.map((s) => [s.id, s]));
  const bodies = new Map(world.read('script/calculate/skilleffect.lua').split(/^function /m).slice(1).map((f) => [f.slice(0, f.search(/\W/)), f]));
  for (const [id, functions] of skillEffects()) {
    for (const f of functions) for (const m of (bodies.get(f) ?? '').matchAll(/^[^\n-]*(?:AddState *\([^,]+,[^,]+,|SetRangeState *\() *(\w+)/gm)) {
      const state = stateById.get(/^\d+$/.test(m[1]) ? Number(m[1]) : (world.get<number | null>(m[1]) ?? 0));
      if (state && !state.skills.includes(id) && skills.some((s) => s.id === id)) state.skills.push(id);
    }
  }
  for (const i of items) for (const d of i.does) for (const m of d.matchAll(/\{state:(\d+)\}/g)) stateById.get(Number(m[1]))?.items.push(i.id);

  // --- NPCs, shops, trades ------------------------------------------------------------------------
  const setups = world.get<Record<string, Lua>>('WIKI.npcs');
  const missions = world.get<Record<string, Lua>>('Mission');
  const berthNames = list(world.get('BerthPortList')).map((b) => clean(b?.name));
  const npcs: Npc[] = npcRows.map(({ map, r }, id) => {
    const [x, y] = r[5].split(',').map((v) => int(v) / 100);
    const setup = setups[r[11]];
    return {
      id: id + 1, name: clean(r[1]), map: map.toLowerCase(), x, y, dir: int(r[7]), being: int(r[3]), area: int(r[9]), script: r[11] === '0' ? '' : r[11],
      pages: setup ? pages(setup.page) : [], shop: setup ? shop(setup, berthNames) : null, trades: setup ? trades(world, setup) : [], gives: [], ends: [],
    };
  });

  const quests = readQuests(world, missions, setups, npcs);
  log(`${quests.length} quests, ${npcs.length} NPCs`);

  // --- Maps ---------------------------------------------------------------------------------------
  const berths = world.get<[string, string, number, number, number, number, number][]>('WIKI.berths');
  const weather = world.get<[string, number, number, number, number, number, number, number][]>('WIKI.weather');
  for (const m of folders) world.call(`WIKI.gate('${m}')`);
  const gates = world.get<Record<string, Lua>>('WIKI.gates');
  const areas: Record<number, string> = Object.fromEntries(table('areaset.txt').map((r) => [int(r[0]), clean(r[1])]));
  const serverFiles = new FileIndex(SERVER, true);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const points = new Map<string, GameMap['points']>();
  for (const [, place, map, x, y] of readFileSync(serverFiles.find('script/birth/birth_conf.lua')!, 'latin1').matchAll(/^\s*AddBirthPoint\(\s*"([^"]*)"\s*,\s*"(\w+)"\s*,\s*([\d.]+)\s*,\s*([\d.]+)/gm)) {
    const key = map.toLowerCase();
    points.set(key, [...(points.get(key) ?? []), { name: place, x: +x, y: +y }]);
  }
  const maps: GameMap[] = folders.map((f) => {
    const id = f.toLowerCase();
    const rows = (kind: string) => (hasTable(`${f}/${f}${kind}.txt`) ? table(`${f}/${f}${kind}.txt`) : []);
    const spot = (s: string) => (s ?? '').split(',').map((v) => Number.parseFloat(v) / 100 || 0);
    const attr = serverFiles.find(`${f}/${f}.atr`);
    const land = attr ? readAreas(readFileSync(attr)) : null;
    return {
      id, name: mapNames.get(id) ?? f, on: started.has(id), width: land?.width ?? 0, height: land?.height ?? 0, picture: null,
      areas: land?.areas.filter(([a]) => areas[a]) ?? [],
      spawns: spawns.filter((s) => same(s[0], f) && beingById.has(s[1])).map(([, being, x, y, time]) => [being, x / 100, y / 100, time]),
      zones: rows('ChaSpn').map((r) => {
        const [x1, y1] = spot(r[1]);
        const [x2, y2] = spot(r[2]);
        const counts = r[5].split(',').map(int);
        const times = r[7].split(',').map(int);
        const centre = land?.at((x1 + x2) / 2, (y1 + y2) / 2) ?? 0;
        return {
          name: clean(r[10]) || clean(r[9]), x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2),
          beings: r[4].split(',').map((b, i): [number, number, number] => [int(b), counts[i] ?? counts[0], times[i] ?? times[0]]).filter(([b]) => beingById.has(b)),
          area: areas[centre] ? centre : 0,
        };
      }),
      portals: rows('swhmap').filter((r) => r.length > 6 && r[5] && !/^\d+$/.test(r[5])).map((r) => {
        const [x, y] = spot(r[3]);
        const [tx, ty] = spot(r[6]);
        return { x, y, to: r[5].toLowerCase(), tx, ty, name: /^#.*TXT \d+#$/.test(clean(r[8])) ? '' : clean(r[8]) };
      }),
      finds: finds.filter((e) => same(e[0], f)).map(([, title, being, x, y, item, count, time]) => ({ name: dialogue(title), being, x: x / 100, y: y / 100, item, count, seconds: time })),
      berths: berths.filter((b) => same(b[0], f)).map(([, title, x, y, berth]) => ({ name: dialogue(title), x: x / 100, y: y / 100, berth: berthNames[berth - 1] ?? '' })),
      weather: weather.filter((w) => same(w[0], f)).map(([, kind, , , x, y, w, h]) => ({ kind, x, y, w, h })),
      points: points.get(id) ?? [],
      gate: gates[f] ? readGate(gates[f], readFileSync(serverFiles.find(`${f}/entry.lua`) ?? '/dev/null', 'latin1')) : null,
      rules: mapRules(gates[f]?.rules ?? {}),
    };
  });
  log(`${maps.length} maps, ${spawns.length} spawn points`);

  const systems = readSystems(world);
  const recipes = readRecipes(world, systems);
  const gemVar = entries(world.get('GemVar')).map(([, g]) => g).filter((g) => g.ID > 0 && itemById.has(g.ID));
  const gems: Gem[] = gemVar.map((g) => ({ item: g.ID, effect: g.Effect, attr: BONUS[g.Attribute - 26] ?? '', level: g.Level, equip: list(g.Equip).filter((e) => e > 0) }));
  const mall = readMall(world);
  const itemTypes = readItemTypes();
  const hairs = readHairs();
  const mounts = clientTable('mountinfo.txt').map((r) => ({ id: int(r[0]), name: clean(r[1]), item: int(r[2]) })).filter((m) => itemById.has(m.item));

  // Items that need another item's name before they can be described.
  for (const s of ships) for (const i of [s.deed]) if (itemById.has(i) && !itemById.get(i)!.does.length) itemById.get(i)!.does.push('A shipbuilder needs it to build a ship.');

  // --- Gaps ------------------------------------------------------------------------------------------
  const icons = new FileIndex(join(CLIENT, 'texture/icon'));
  const noIcon = items.filter((i) => !icons.find(`${i.icon}.png`));
  const reach = (id: number) => itemById.has(id);
  const label = (id: number) => `${itemById.get(id)?.name ?? '?'} (${id})`;
  say('Items without a picture', 'The item table names an icon that is not in the client.', noIcon.map((i) => label(i.id)));
  say('Drops of items that do not exist', 'The monster table lists an item number that is not in the item table.',
    beings.flatMap((b) => [...b.drops, ...b.questDrops].filter(([i]) => !reach(i)).map(([i]) => `${b.name} (${b.id}): item ${i}`)));
  say('Items whose script is missing', 'The item table names a script function that the server does not have, so using the item does nothing.',
    items.filter((i) => i.script && !uses[i.id]).map((i) => `${label(i.id)}: ${i.script}`));
  say('Items whose script fails', 'The script stops with an error when the item is used, so the wiki cannot say what comes out.',
    items.flatMap((i) => (uses[i.id]?.[0]?.error ? [`${label(i.id)}: ${uses[i.id][0].error}`] : [])));
  say('Quests that no NPC offers', 'The quest is in the scripts, but no NPC starts or ends it. Items and other quests hand out some of them; the rest are leftovers.',
    quests.filter((q) => ![...q.starts, ...q.ends].some((s) => s.npcs.length)).map((q) => `${q.name} (${q.id})`));
  say('Shops that sell items that do not exist', 'The shop lists an item number that is not in the item table.',
    [...new Set(npcs.flatMap((n) => (n.shop?.tabs ?? []).flatMap((t) => t.goods.filter((g) => !reach(g.id)).map((g) => `${n.name}: item ${g.id}`))))]);
  const gone = (l: [number, ...unknown[]][]) => l.map(([i]) => i).filter((i) => !itemById.has(i) && i > 0);
  say('Chests that hold items that do not exist', 'Whoever draws one of these gets nothing.',
    items.flatMap((i) => [...new Set(gone(i.opens.flatMap((o) => o.items)))].map((x) => `${label(i.id)}: item ${x}`)));
  say('Trades with items that do not exist', 'The NPC offers the trade, but it cannot be made or gives nothing.',
    [...new Set(npcs.flatMap((n) => n.trades.flatMap((t) => gone([...t.takes, ...t.gives]).map((x) => `${n.name}, ${t.name}: item ${x}`))))]);
  say('Recipes with items that do not exist', 'The recipe makes or needs an item number that is not in the item table.',
    [...new Set(recipes.flatMap((r) => [r.makes, ...r.needs.map(([i]) => i)].filter((i) => i > 0 && !itemById.has(i)).map((i) => `${itemById.get(r.makes)?.name ?? 'Unknown result'} (${r.kind}, level ${r.level}): item ${i}`)))]);
  say('Quests about things that do not exist', 'A goal, an action or a reward names an item or a monster that is not in the tables.',
    quests.flatMap((q) => {
      const acts = [...q.starts, ...q.ends].flatMap((s) => s.acts).concat(q.prize).filter((a) => a[0] === 'GiveItem' || a[0] === 'TakeItem').map((a) => a[1] as number);
      const lost = [...acts, ...q.goals.filter((x) => x.kind === 'item').map((x) => x.id)].filter((i) => i > 0 && !itemById.has(i)).map((i) => `item ${i}`);
      const none = q.goals.filter((x) => x.kind === 'kill' && !beings.some((b) => b.id === x.id)).map((x) => `monster ${x.id}`);
      return [...new Set([...lost, ...none])].map((x) => `${q.name} (${q.id}): ${x}`);
    }));
  say('Creatures with skills that do not exist', 'The monster table gives them a skill that is not in the skill table, so they never use it.',
    beings.flatMap((b) => b.skills.filter(([k, share]) => share > 0 && !skills.some((s) => s.id === k)).map(([k]) => `${b.name} (${b.id}): skill ${k}`)));
  say('Script files with errors', 'These server scripts did not load completely.', world.errors());
  for (const b of beings) {
    b.drops = b.drops.filter(([i]) => reach(i));
    b.questDrops = b.questDrops.filter(([i]) => reach(i));
  }
  for (const n of npcs) for (const t of n.shop?.tabs ?? []) t.goods = t.goods.filter((g) => reach(g.id));
  for (const n of npcs) for (const t of n.shop?.tabs ?? []) for (const g of t.goods) if (!g.price) g.price = itemById.get(g.id)!.price;

  const records: Record<number, number[]> = {};
  for (const q of quests) for (const e of q.ends) for (const a of e.acts) if (a[0] === 'SetRecord') (records[a[1] as number] ??= []).push(q.id);

  const help: Game['help'] = [];
  for (const f of ['script/help/help.lua', 'script/help/monsterhelp.lua']) {
    for (const [, title, text] of readFileSync(serverFiles.find(f)!, 'latin1').matchAll(/AddHelpInfo\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)/g)) help.push({ title: clean(title), text: dialogue(text) });
  }
  const music = clientTable('musicinfo.txt').map((r) => r[1]).filter((p) => /\.ogg$/i.test(p ?? '')).map((p) => ({ file: p.replaceAll('\\', '/').replace(/^music\//i, ''), name: '' }));

  const game: Game = {
    items, beings, npcs, quests, skills, states, maps, areas, recipes, mall, ships, shipParts: parts, hairs, mounts, gems, itemTypes, records, systems,
    help, tips: clientText('txt/tips.tx').split(/\r?\n/).map((t) => t.trim()).filter(Boolean), music, missing: { icons: [...new Set([...items, ...skills, ...states].map((x) => x.icon).filter((x) => x && !icons.find(`${x}.png`)))] },
    report: { counts: {}, notes },
  };
  return { game, mapNames: folders };
}

// ---------------------------------------------------------------------------------------------------

function pages(raw: any): Page[] {
  const all = list(raw).map((p): Page => {
    const page: Page = { talk: '', options: [] };
    for (const e of list(p)) {
      if (e?.talk) page.talk = dialogue(e.talk);
      else if (e?.text) {
        const f = e.func?.fn as string | undefined;
        page.options.push({ text: dialogue(e.text), ...(f === 'JumpPage' ? { page: int(String(e.p1)) - 1 } : f && f !== 'CloseTalk' ? { does: f } : {}) });
      }
    }
    return page;
  });
  while (all.length && !all.at(-1)!.talk && !all.at(-1)!.options.length) all.pop();
  return all;
}

function shop(setup: Lua, berths: string[]): Shop | null {
  const goods = setup.trade?.tp === 2;
  const names = goods ? ['You can buy', 'You can sell'] : ['Weapons', 'Clothing and armor', 'Other goods', 'Materials'];
  const tabs = list(setup.trade).map((t, i) => ({
    name: names[t.itemtype ?? i] ?? 'Goods',
    goods: list(t.item).map((g, k) =>
      typeof g === 'number'
        ? { id: g, price: 0 }
        : { id: g.id, price: list(t.price)[k]?.price ?? 0, stock: g.num, level: g.level, range: list(t.price)[k]?.range ?? 0 }),
  })).filter((t) => t.goods.length);
  const opens = JSON.stringify(setup.page ?? '').match(/"(BuyPage|TradeBerthList|TradeGoods)"/);
  return tabs.length && opens ? { tabs, berth: goods ? (berths[setup.trade.berth - 1] ?? '') : '' } : null;
}

const PLAIN = new Set([
  'JumpPage', 'CloseTalk', 'MultiTrigger', 'BuyPage', 'Teleport', 'SetSpawnPos', 'SendExchangeXData', 'PlayerRebirth', 'GoTo', 'ListChallenge', 'Garner2GetWiner',
  'Garner2RequestReorder', 'PKPointToZero',
]);

/** Everything an NPC hands over for something else: scripted menus, the exchange window, and functions with fixed lists. */
function trades(world: World, setup: Lua): Trade[] {
  const out: Trade[] = [];
  list(setup.page).forEach((page) => {
    for (const e of list(page)) {
      const f = e?.func?.fn as string | undefined;
      if (!f) continue;
      const name = dialogue(e.text);
      if (/^MultiTrigger/.test(f)) {
        for (const t of list(e.p1)) {
          const acts = list(t?.actions);
          const random = acts.find((a) => a?.func?.fn === 'RandFunction');
          const gives = acts.filter((a) => a?.func?.fn === 'GiveItem').map((a): [number, number, number] => [a.p1, a.p2 || 1, 1]);
          if (random) {
            const pool = list(random.p1);
            for (const a of pool) if (a?.func?.fn === 'GiveItem') gives.push([a.p1, a.p2 || 1, 1 / (random.p2 || pool.length)]);
          }
          const takes = acts.filter((a) => a?.func?.fn === 'TakeItem').map((a): [number, number] => [a.p1, a.p2 || 1]);
          const money = acts.reduce((n, a) => n + (a?.func?.fn === 'AddMoney' ? a.p1 : a?.func?.fn === 'TakeMoney' ? -a.p1 : 0), 0);
          if (gives.length || takes.length) {
            out.push({ name, takes, gives, money, notes: rules(t.conditions).filter((r) => !['HasItem', 'HasMoney', 'KitbagLock', 'HasLeaveBagGrid'].includes(r[0])) });
          }
        }
      } else if (f === 'SendExchangeXData') {
        const x = setup.exchange;
        list(x.srcid).forEach((id, i) => out.push({ name, takes: [[id, x.srcnum[i]]], gives: [[x.tarid[i], x.tarnum[i], 1]], money: 0, notes: [] }));
      } else if (!PLAIN.has(f) && !/^Open/.test(f)) {
        const args = [1, 2].map((i) => e[`p${i}`]).filter((v) => typeof v === 'number');
        // Functions of the older scripts take the NPC before their values.
        const old = /^(GetChaName|Change_)/.test(f);
        const key = `${f} ${args.join(' ')}`;
        world.call(`if not WIKI.acts['${key}'] then WIKI.act('${key}', '${f}'${old ? ', 0' : ''}${args.map((a) => `, ${a}`).join('')}) end`);
        for (const variants of world.get<Lua[][]>(`WIKI.acts['${key}'] or {}`)) {
          for (const o of outcomes(variants)) {
            if (o.items.length) out.push({ name, takes: o.takes, gives: o.items, money: o.money?.[0] ?? 0, ...(o.job ? { job: o.job } : {}), ...(o.body ? { body: o.body } : {}), notes: [] });
          }
        }
      }
    }
  });
  return out;
}

const GOALS: Goal['kind'][] = ['item', 'kill', 'send', 'convoy', 'explore', 'text'];
function goals(raw: any): Goal[] {
  return list(raw).map((n): Goal => {
    const kind = GOALS[n.tp] ?? 'text';
    if (kind === 'text') return { kind, id: 0, count: 0, text: dialogue(n.p1) };
    return { kind, id: typeof n.p1 === 'number' ? n.p1 : 0, count: typeof n.p2 === 'number' ? n.p2 : 0, text: typeof n.p1 === 'string' ? dialogue(n.p1) : '' };
  });
}
const PRIZES = ['GiveItem', 'AddMoney', 'AddCredit', 'AddLifeExp', 'AddPetExp'];
const prizes = (raw: any): Rule[] => list(raw).filter((p) => p && p.tp !== undefined).map((p): Rule => (p.tp === 0 ? ['GiveItem', p.p1, p.p2 || 1] : [PRIZES[p.tp] ?? 'GiveItem', p.p1]));

/** Quest actions written as code that hand over items; the rest only keep notes or show messages. */
const HANDOVER = new Set([
  'GiveXinZhuangBei', 'AddChaItem1', 'AddChaItem2', 'AddChaItem3', 'AddChaItem4', 'AddChaItem5', 'Givecrab', 'GiveNSDX', 'AddReadingBook', 'AddChaHJ', 'ShuangZiSS', 'ShuangZiHD', 'JINNiuSS', 'JINNiuHD',
]);
function actions(world: World, raw: any): Rule[] {
  return rules(raw).flatMap((r): Rule[] => {
    if (!HANDOVER.has(r[0])) return [r];
    const args = r.slice(1).filter((v) => typeof v === 'number');
    const key = `${r[0]} ${args.join(' ')}`;
    const npc = /^(Add|GiveNSDX|ShuangZi|JINNiu)/.test(r[0]) ? ', 0' : '';
    world.call(`if not WIKI.acts['${key}'] then WIKI.act('${key}', '${r[0]}'${npc}${args.map((a) => `, ${a}`).join('')}) end`);
    const given = outcomes(world.get<Lua[][]>(`WIKI.acts['${key}'] or {}`)[0]).flatMap((o) => o.items.map(([id, n]): Rule => (o.job ? ['GiveFor', id, n, o.job] : ['GiveItem', id, n])));
    return given.length ? given : [r];
  });
}

function readQuests(world: World, missions: Record<string, Lua>, setups: Record<string, Lua>, npcs: Npc[]): Quest[] {
  const holders = new Map<number, number[]>();
  for (const n of npcs) for (const sid of list(setups[n.script]?.missions)) holders.set(sid, [...(holders.get(sid) ?? []), n.id]);
  const byId = new Map<number, Quest>();
  const never = (v: any) => list(v).some((c) => c?.func?.fn === 'AlwaysFailure');
  for (const m of list(missions)) {
    if (!m?.id || !m.name) continue;
    const at = holders.get(m.sid) ?? [];
    let q = byId.get(m.id);
    if (!q) {
      q = { id: m.id, name: dialogue(m.name), kind: 0, level: [0, 0], jobs: [], starts: [], goals: [], help: '', ends: [], pick: false, prize: [], cancel: true, repeat: false, rounds: [], deliverTo: [] };
      byId.set(m.id, q);
    }
    const closing = rules(m.result?.conditions);
    if (closing.some((r) => r[0] === 'HasRandMissionNpc')) {
      q.deliverTo.push(...at.filter((n) => !q!.deliverTo.includes(n)));
      continue;
    }
    q.kind = Math.max(q.kind, m.tp ?? 0);
    if (!never(m.begin?.conditions)) {
      const conditions = rules(m.begin?.conditions);
      q.starts.push({ npcs: at, talk: dialogue(m.begin?.talk), rules: conditions, acts: actions(world, m.begin?.actions) });
      const shut = new Set<number>();
      for (const c of conditions) {
        if (c[0] === 'LvCheck') {
          const n = c[2] as number;
          if (c[1] === '>') q.level[0] = Math.max(q.level[0], n + 1);
          else if (c[1] === '>=' || c[1] === '=') q.level[0] = Math.max(q.level[0], n);
          if (c[1] === '<') q.level[1] = n - 1;
          else if (c[1] === '<=' || c[1] === '=') q.level[1] = n;
        }
        if (c[0] === 'NoPfEqual') shut.add((c[1] as number) ?? 0);
        if (c[0] === 'PfEqual' && !q.jobs.includes(c[1] as number)) q.jobs.push((c[1] as number) ?? 0);
      }
      if (shut.size > 1) q.jobs.push(...CLASSES.map((c) => c[0]).filter((c) => !shut.has(c) && !q!.jobs.includes(c)));
      if (never(m.cancel?.conditions) || list(m.cancel?.actions).some((a) => a?.func?.fn === 'SystemNotice')) q.cancel = false;
      if (!conditions.some((c) => c[0] === 'NoRecord' && c[1] === m.id)) q.repeat = true;
    }
    if (!never(m.result?.conditions) && (closing.length || list(m.result?.actions).length || m.result?.talk)) {
      q.ends.push({ npcs: at, talk: dialogue(m.result?.talk), rules: closing, acts: actions(world, m.result?.actions) });
    }
    if (!q.goals.length) q.goals = goals(m.need);
    if (!q.help) q.help = dialogue(m.result?.help);
    const prize = prizes(m.prize);
    if (!q.prize.length && prize.length) {
      q.prize = prize;
      q.pick = m.prize.seltp === 0 && prize.length > 1;
    }
    if (m.tp === 1 && m.RandInfo && !q.rounds.length) q.rounds = rounds(m);
  }
  const quests = [...byId.values()].sort((a, b) => a.id - b.id);
  const byNpc = new Map(npcs.map((n) => [n.id, n]));
  for (const q of quests) {
    for (const s of q.starts) for (const n of s.npcs) if (!byNpc.get(n)!.gives.includes(q.id)) byNpc.get(n)!.gives.push(q.id);
    for (const s of q.ends) for (const n of s.npcs) if (!byNpc.get(n)!.ends.includes(q.id)) byNpc.get(n)!.ends.push(q.id);
    if (!q.starts.length) q.repeat = false;
  }
  return quests;
}

/** Repeating quests pick their goal from a list per level; neighbouring levels often share one. */
function rounds(m: Lua): Quest['rounds'] {
  const out: Quest['rounds'] = [];
  for (const [level, info] of entries(m.RandInfo).sort((a, b) => a[0] - b[0])) {
    let exp = 0;
    let money = 0;
    const from = (key: string, kind: Goal['kind']) => {
      const seen = new Map<number, Goal>();
      for (const g of list(info[key])) {
        if (typeof g?.p1 !== 'number' || g.p1 <= 0) continue;
        seen.set(g.p1, { kind, id: g.p1, count: g.p2 ?? 1, text: '' });
        exp = Math.max(exp, g.p4 ?? 0);
        money = Math.max(money, g.p5 ?? 0);
      }
      return [...seen.values()];
    };
    const goals = [...from('GetInfo', 'item'), ...from('KillInfo', 'kill')];
    const bonus = list(info.LoopData).map((d, i) => {
      const prizes = list(d?.Prize).filter((p) => p?.p1 > 0 && p.tp === 0);
      const total = prizes.reduce((n, p) => n + p.p2, 0);
      const chance = new Map<number, number>();
      for (const p of prizes) chance.set(p.p1, (chance.get(p.p1) ?? 0) + p.p2 / total);
      return { after: list(m.loopinfo)[i]?.num ?? 0, items: [...chance].sort((a, b) => b[1] - a[1]) };
    }).filter((b) => b.items.length && b.after);
    if (!goals.length && !bonus.length) continue;
    const last = out.at(-1);
    const round = { goals, exp, money, bonus };
    if (last && last.to === level - 1 && JSON.stringify(round) === JSON.stringify({ goals: last.goals, exp: last.exp, money: last.money, bonus: last.bonus })) last.to = level;
    else out.push({ level, to: level, ...round });
  }
  return out;
}

/** `*.atr`: width, height, then per map unit two bytes of flags and one byte for the area. */
function readAreas(b: Buffer) {
  const width = b.readUInt32LE(0);
  const height = b.readUInt32LE(4);
  // Labels sit on the largest patch of each area, found on a grid of 16 units.
  const cell = 16;
  const w = Math.floor(width / cell);
  const h = Math.floor(height / cell);
  const at = (x: number, y: number) => b[8 + (Math.floor(y) * width + Math.floor(x)) * 3 + 2] ?? 0;
  const grid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) grid[y * w + x] = at(x * cell + 8, y * cell + 8);
  const seen = new Uint8Array(w * h);
  const best = new Map<number, [number, number, number, number]>();
  for (let start = 0; start < grid.length; start++) {
    if (seen[start] || !grid[start]) continue;
    const id = grid[start];
    const patch = [start];
    seen[start] = 1;
    for (let i = 0; i < patch.length; i++) {
      const p = patch[i];
      const x = p % w;
      for (const n of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (n >= 0 && n < grid.length && !seen[n] && grid[n] === id) { seen[n] = 1; patch.push(n); }
      }
    }
    if (patch.length <= (best.get(id)?.[3] ?? 0)) continue;
    const mx = patch.reduce((s, p) => s + (p % w), 0) / patch.length;
    const my = patch.reduce((s, p) => s + Math.floor(p / w), 0) / patch.length;
    const centre = patch.reduce((a, p) => (Math.hypot((p % w) - mx, Math.floor(p / w) - my) < Math.hypot((a % w) - mx, Math.floor(a / w) - my) ? p : a));
    best.set(id, [id, (centre % w) * cell + 8, Math.floor(centre / w) * cell + 8, patch.length]);
  }
  return { width, height, areas: [...best.values()].sort((a, b2) => b2[3] - a[3]), at };
}

function readGate(g: Lua, source: string): Gate | null {
  if (!g.from) return null;
  const t: string[] = g.time ?? [];
  const minutes = (s?: string) => {
    const [d, h, m] = (s ?? '').split('/').map(int);
    return d * 1440 + h * 60 + (m ?? 0);
  };
  const words = (s?: string) => {
    const n = minutes(s);
    if (!n) return '';
    const parts = [[Math.floor(n / 1440), 'day'], [Math.floor((n % 1440) / 60), 'hour'], [n % 60, 'minute']] as const;
    return parts.filter(([v]) => v).map(([v, u]) => `${v} ${u}${v > 1 ? 's' : ''}`).join(' ');
  };
  const every = minutes(t[1]);
  const first = int(t[0]?.split('/')[3]);
  let hours = list(g.hours) as number[];
  if ((!hours.length || hours.length === 24) && every >= 60 && every % 60 === 0) {
    hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => (((h - first) * 60) % every + every) % every === 0);
  }
  const check = source.match(/function check_can_enter_[\s\S]*?\nend/)?.[0] ?? '';
  const lines = [...check.matchAll(/(?:SystemNotice|PopupNotice|HelpInfoX?)\([^"\n]*"([^"\n]*)"\s*\)/g)].map((m) => dialogue(m[1])).filter(Boolean);
  return {
    from: String(g.from).toLowerCase(), at: list(g.at), hours: hours.length === 24 ? [] : hours, every: words(t[1]), open: words(t[2]), close: words(t[3]),
    levels: g.levels && !(g.levels[0] <= 1 && g.levels[1] >= 100) ? [g.levels[0], g.levels[1]] : null, item: g.item ?? 0, notes: [...new Set(lines)],
  };
}

function mapRules(r: Lua): string[] {
  const out: string[] = [];
  if (r.MapCanPK === 1) out.push('Players can fight each other here.');
  if (r.MapCanPK === 0) out.push('Players cannot fight each other here.');
  if (r.MapCanSavePos === 0) out.push('Logging out here takes you back to your spawn point.');
  if (r.MapCanTeam === 0) out.push('Parties are not allowed.');
  if (r.MapCanStall === 0) out.push('Setting up a stall is not allowed.');
  return out;
}

const KINDS = [['manufacturing', 'Manufacturing', 2300, 0.4], ['crafting', 'Crafting', 2301, 0.21], ['cooking', 'Cooking', 2302, 0.39]] as const;
/** First and last recipe per blueprint grade, from the server's `Blueprint` function. */
const GRADES = {
  manufacturing: [[1, 28], [29, 56], [57, 84], [85, 112], [113, 140], [141, 168], [169, 196], [197, 224]],
  crafting: [[1, 77], [78, 166], [167, 278], [279, 434], [435, 596], [597, 732], [733, 871], [895, 902]],
  cooking: [[1, 7], [8, 12], [13, 17], [18, 26], [27, 31], [32, 36], [37, 38], [39, 40]],
};

function readRecipes(world: World, systems: Systems): Recipe[] {
  const out: Recipe[] = [];
  for (const [kind, source] of KINDS) {
    const all = list(world.get(source));
    all.forEach((r, i) => {
      const grade = GRADES[kind].findIndex(([a, b]) => i + 1 >= a && i + 1 <= b) + 1;
      const [a, b] = GRADES[kind][grade - 1] ?? [0, -1];
      const total = all.slice(a - 1, b).filter((x) => x.Active === 1).reduce((n, x) => n + x.Rad, 0);
      const last = Math.max(1, grade - 2);
      out.push({
        kind, makes: r.ItemID, level: r.ItemLv, grade, chance: grade && r.Active === 1 ? r.Rad / total : 0, active: r.Active === 1 && grade > 0, money: 0,
        needs: [[r.Material1, 3, 20], [r.Material2, 2, 9], [r.Material3, last, 3 * last]],
      });
    });
  }
  const upgrade = world.get<Lua>('Upgrade');
  const cost = upgrade.Money;
  for (const [, u] of entries(upgrade)) if (u?.ID) out.push({ kind: 'upgrade', makes: u.Result, level: 0, grade: 0, chance: 1, needs: [[u.ID, 1, 1], [u.Catalyst, 1, 1]], money: cost, active: true });
  for (const [, m] of entries(world.get('Server.Fairy.Marriage'))) {
    if (m?.Fairy) out.push({ kind: 'marriage', makes: m.Fairy, level: 20, grade: 0, chance: 1, needs: [[m.ID, 1, 1], [m.Item1, 10, 10], [m.Item2, 10, 10]], money: 0, active: true });
  }
  void systems;
  return out;
}

function readMall(world: World): MallPack[] {
  const tabs = list(world.get('IGS.Tabs'));
  const where = new Map<number, string>();
  tabs.forEach((t) => {
    const parent = tabs[t.Parent - 1];
    for (const p of list(t.Packs)) if (!where.has(p)) where.set(p, parent ? `${parent.Title} › ${t.Title}` : t.Title);
  });
  return list(world.get('IGS.Packs')).map((p, i) => ({
    id: i + 1, title: clean(p.Title), text: dialogue(p.Description), tab: where.get(i + 1) ?? '', price: p.Price, on: p.Enabled !== false && where.has(i + 1), stock: p.Stock ?? -1,
    items: list(p.Items).map((x): [number, number] => (typeof x === 'number' ? [x, p.Quantity || 1] : [x.ID, x.Qty ?? 1])),
  }));
}

/** The game's own list of types stops half-way and is partly unreadable, so these names follow what the items are. */
function readItemTypes(): Record<number, string> {
  return {
    0: 'Internal', 1: 'Sword', 2: 'Greatsword', 3: 'Bow', 4: 'Firegun', 5: 'Blade', 6: 'Boxing gloves', 7: 'Dagger', 9: 'Short staff', 10: 'Hammer', 11: 'Shield',
    12: 'Arrow', 13: 'Ammunition', 17: 'Repair hammer', 18: 'Axe', 19: 'Pickaxe', 20: 'Headgear', 21: 'Face', 22: 'Armor', 23: 'Gloves', 24: 'Shoes', 25: 'Necklace',
    26: 'Ring', 27: 'Tattoo', 28: 'Hairstyle', 29: 'Coral', 31: 'Usable item', 34: 'Skill book', 35: 'Life skill book', 36: 'Ticket', 41: 'Common item', 42: 'Quest item',
    43: 'Vessel deed', 44: 'Wings and auras', 45: 'Commerce permit', 46: 'Medal', 47: 'Gem scroll', 49: 'Gem', 50: 'Refining gem', 51: 'Ship hull', 52: 'Ship bow',
    53: 'Ship engine', 55: 'Ship propeller', 56: 'Ship logo', 57: 'Pet food', 58: 'Pet fruit and skill', 59: 'Pet', 60: 'Fusion scroll', 61: 'Fusion catalyst',
    62: 'Strengthening scroll', 63: 'Strengthening crystal', 64: 'Cannon logo', 65: 'Special item', 66: 'Amulet and power', 67: 'Pet egg', 68: 'Chaos manual', 69: 'Blueprint',
    70: 'Life skill tool', 71: 'Thrown and ship device', 75: 'Lottery ticket', 76: 'Keno ball', 77: 'Spirit', 78: 'Incubate liquid', 80: 'Reset stone', 81: 'Bracelet',
    82: 'Belt', 83: 'Handguard', 88: 'Cloak', 90: 'Mount',
  };
}

function readSystems(world: World): Systems {
  const rate = (code: string, from: number, to: number) => {
    // The scripts roll dice against the chance itself: take it down instead of rolling.
    world.call(`WIKI.rates = {}; local keep = Percentage_Random; local seen; Percentage_Random = function(a) seen = a; return 1 end
      for lv = ${from}, ${to} do seen = 0; ${code}; WIKI.rates[#WIKI.rates + 1] = math.min(1, seen) end; Percentage_Random = keep`);
    return world.get<number[]>('WIKI.rates');
  };
  const fairy = world.get<Lua>('Server.Fairy');
  const analyze = world.get<Record<string, Lua>>('Analyze.Catalyst');
  const numbers = (v: any) => (Array.isArray(v) ? v : list(v)).map(Number);
  const attrs = ['STR', 'AGI', 'DEX', 'CON', 'STA'];
  const rebirth = world.get<Lua>('RebirthVar.Class');
  return {
    exp: numbers(world.get('GetExp')),
    deathExp: numbers(world.get('DEXP')),
    lifeExp: table('lifelvup.txt').map((r) => int(r[2])),
    shipLevels: list(world.get('BoatLevelList')).map((b) => ({ exp: b?.exp ?? 0, money: b?.money ?? 0 })),
    mentor: entries(world.get('MentorSys')).map(([lv, m]): [number, number, number] => [lv, m.Reputation?.Mentor ?? 0, m.Reputation?.Disciple ?? 0]).filter((m) => m[1] || m[2]),
    forge: rate('Forging_Success_Rate(lv, 0)', 1, 9),
    combine: rate('Combine_Success_Rate(lv, 49, 0)', 1, 9),
    combineRefining: rate('Combine_Success_Rate(lv, 50, 0)', 1, 9),
    strengthen: rate('ApparelUpg_Success_Rate(1, lv)', 0, 9),
    strengthenCost: world.get<number>('Server.Equipment.Upgrade.Cost'),
    socketCost: world.get<number>('Server.Socket.Cost'),
    socketLimit: world.get<number>('Server.Socket.Limit'),
    shipRates: world.get<Record<string, number>>('Server.Rates.Global'),
    fairyFruit: entries(fairy.Fruit).map(([id, f]): [number, string, number] => [id, attrs[f.ATTR - 26] ?? '', f.LV]),
    fairyFood: entries(fairy.Ration).map(([id, n]): [number, number] => [id, n]),
    fairyEggs: entries(fairy.Egg).map(([id, e]): [number, number] => [id, e.ID]),
    fairyLevels: { normal: fairy.Level.Normal, highest: fairy.Level.Maximum },
    analyze: entries(analyze).flatMap(([catalyst, levels]) => (Array.isArray(levels) ? levels.map((v, i) => [i, v] as const) : entries(levels)).map(([level, ids]) => ({ catalyst, level: +level, items: numbers(ids) }))),
    // `Blueprint`: the older the paper, the higher the grade of the recipe on it.
    blueprints: [
      { item: 1000, grades: [[1, 1]] }, { item: 1001, grades: [[2, 0.7], [3, 0.25], [4, 0.05]] }, { item: 1002, grades: [[4, 0.7], [5, 0.25], [6, 0.05]] },
      { item: 1003, grades: [[6, 0.7], [7, 0.25], [8, 0.05]] }, { item: 8909, grades: [[1, 1]] },
    ],
    maxLevel: world.get<number>('Server.Level.Limit'),
    guild: {
      items: list(world.get('Guild_item')).map((id, i): [number, number] => [id, list(world.get('Guild_count'))[i]]).filter(([id]) => id > 0),
      money: world.get<number>('Guild_Gold'), fame: world.get<number>('Guild_fame'),
    },
    classes: CLASSES.map(([id, name, from]) => ({ id, name, from, bodies: list(rebirth[id]?.Type).filter((b) => b > 0) })),
    shipLimit: 3,
  };
}

const ATTR_WORDS: Record<string, string> = { STR: 'Strength', AGI: 'Agility', DEX: 'Accuracy', CON: 'Constitution', STA: 'Spirit' };

/** Turns what the server knows about an item's script into sentences. `{item:1}` and the like become links. */
function describeUses(world: World, items: Game['items'], uses: Record<string, Lua[]>, states: Game['states'], skills: Game['skills']) {
  const restore = world.get<Lua>('Server.Restore');
  const fairy = world.get<Lua>('Server.Fairy');
  const books = world.get<Record<string, Lua>>('Server.Player.Skill');
  const life = world.get<Record<string, Lua>>('Server.Life.Skill');
  const stateIds = new Set(states.map((s) => s.id));
  const skillIds = new Set(skills.map((s) => s.id));
  const time = (s: number) => (s >= 3600 && s % 3600 === 0 ? `${s / 3600} h` : s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
  const teach = (s: Lua, level = '') => (skillIds.has(s.Skill) ? [`Teaches {skill:${s.Skill}}${level}.`] : []);
  for (const i of items) {
    const u = uses[i.id];
    const r = restore.Life?.[i.id];
    if (r && u) {
      const parts = (['HP', 'SP'] as const).flatMap((k) => [r.Amount?.[k] ? `${r.Amount[k]} ${k}` : '', r.Percentage?.[k] ? `${Math.round(r.Percentage[k] * 100)}% of your ${k}` : '']).filter(Boolean);
      if (parts.length) i.does.push(`Restores ${parts.join(' and ')}${r.State && r.StateTime ? ` as {state:${r.State}} for ${time(r.StateTime)}` : ''}.${r.Cooldown > 1 ? ` Can be used every ${r.Cooldown} s.` : ''}`);
    }
    const back = restore.Attr?.[i.id];
    if (back && u) i.does.push(back.Amount < 0 ? `Takes back ${-back.Amount} point of ${back.Name.replace('Consitution', 'Constitution')} to spend again.` : `Adds ${back.Amount} ${back.Name}.`);
    if (i.script === 'AddPlayerSkill' && books[i.id]) i.does.push(...teach(books[i.id]));
    else if (life[i.id] && u) i.does.push(...teach(life[i.id], ` up to level ${life[i.id].AddLevel}`), ...(life[i.id].Prerequisite?.Skill ? [`Needs {skill:${life[i.id].Prerequisite.Skill}} level ${life[i.id].Prerequisite.Level}.`] : []));
    if (fairy.Egg?.[i.id]) i.does.push(`Hatches into {item:${fairy.Egg[i.id].ID}}.`);
    if (fairy.Fruit?.[i.id]) i.does.push(`A pet that eats it gains ${fairy.Fruit[i.id].LV} ${ATTR_WORDS[['STR', 'AGI', 'DEX', 'CON', 'STA'][fairy.Fruit[i.id].ATTR - 26]]} when it levels up.`);
    if (fairy.Ration?.[i.id]) i.does.push(`Gives a pet ${fairy.Ration[i.id]} stamina.`);
    const pet = fairy.Skill?.[i.id];
    if (pet) i.does.push(`Teaches a pet {pet:${pet.Skill}.${pet.Level}}.`);
    for (const s of [fairy.Possession?.Skill?.[i.id], fairy.Funny?.Skill?.[i.id]]) if (s) i.does.push(...teach(s, ` level ${s.Level}`));
    if (!u) continue;
    const first = u[0];
    if (!r) for (const s of Object.keys(first.states ?? {})) {
      const [id, lv, seconds] = s.split(',').map(Number);
      if (stateIds.has(id)) i.does.push(`Puts {state:${id}} on you, level ${lv}${seconds > 0 ? `, for ${time(seconds)}` : ''}.`);
    }
    const places = Object.keys(first.places ?? {}).filter((p) => p && p !== '0');
    if (places.length) i.does.push(`Takes you to ${places.join(' or ')}.`);
    if (first.exp) i.does.push(`Gives ${first.exp[0].toLocaleString('en')}${first.exp[1] !== first.exp[0] ? ` to ${first.exp[1].toLocaleString('en')}` : ''} experience to a level 70 character.`);
    // A script that failed half-way has not shown everything that it hands out.
    if (!first.error) {
      const o = outcomes(u);
      if (o.some((x) => x.items.length || (x.money && x.money[1] > 0)) && !fairy.Egg?.[i.id]) i.opens = o;
    }
  }
}

export const sizeOf = (path: string) => statSync(path).size;
export const nameOf = (path: string) => basename(path);
