import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Item } from '../data.ts';
import type { Gear } from '../engine/build.ts';
import { CLOAK_ITEM, type GemInfo, isCloak, rolled } from '../engine/engine.ts';
import { typeName, wearProblem } from '../engine/rules.ts';
import { GEAR_SLOTS, ItemType, LOOK_SLOTS, SLOT_NAMES, type SlotId } from '../engine/slots.ts';
import { arrows, BONUS_NAMES, bonusLines, gold, Icon, percent, Section, Stepper, useStore } from './common.tsx';

const PAGE = 60;
/** "Locked Slot" is no real item. Hair is chosen with the character. */
const PLACEHOLDER = 32767;

export function EquipmentTab({ noPreview }: { noPreview: (item: Item) => boolean }) {
  const store = useStore();
  const slot = store.slot.value;
  return (
    <>
      <Section title="Worn">
        <Slots slots={GEAR_SLOTS} label="Equipment slots" open={slot} onOpen={(s) => (store.slot.value = s)} />
      </Section>
      <Worn slot={slot} noPreview={noPreview} />
      <Browser key={slot} slot={slot} noPreview={noPreview} />
    </>
  );
}

export function Slots({ slots, label, open, onOpen }: { slots: SlotId[]; label: string; open: SlotId | null; onOpen: (slot: SlotId) => void }) {
  const store = useStore();
  const { gear } = store.build.value;
  return (
    <div class="slots" role="radiogroup" aria-label={label}>
      {slots.map((s) => {
        const item = gear[s] && store.engine.items.get(gear[s].id);
        return (
          <button
            key={s} type="button" role="radio" aria-checked={open === s} onKeyDown={arrows} class={item ? 'filled' : ''} data-slot={s}
            title={item ? `${SLOT_NAMES[s]}: ${item.name}` : `${SLOT_NAMES[s]}: empty`} onClick={() => onOpen(s)}
          >
            {item ? <Icon name={item.icon} label={item.name} size={34} /> : <span class="icon empty" />}
            <small>{SLOT_NAMES[s]}</small>
            {!!gear[s]?.level && <b>+{gear[s].level}</b>}
          </button>
        );
      })}
    </div>
  );
}

// --- The worn item and its enhancements --------------------------------------------------------

export function Worn({ slot, noPreview }: { slot: SlotId; noPreview: (item: Item) => boolean }) {
  const store = useStore();
  const gear = store.build.value.gear[slot];
  const item = gear && store.engine.items.get(gear.id);
  const edit = (run: (g: Gear) => void) => store.change((b) => run(b.gear[slot]!));
  if (!gear || !item) {
    return (
      <Section title={SLOT_NAMES[slot]}>
        <p class="note">Nothing here yet. Pick an item below.</p>
      </Section>
    );
  }
  const look = LOOK_SLOTS.includes(slot);
  return (
    <Section
      title={SLOT_NAMES[slot]}
      side={
        <button type="button" class="small" onClick={() => store.change((b) => delete b.gear[slot])}>
          Take off
        </button>
      }
    >
      <div class="worn">
        <Icon name={item.icon} label={item.name} size={44} />
        <div>
          <strong>{item.name}</strong>
          <small>
            {typeName(item.type, store.engine.data)}
            {item.level > 0 && `, level ${item.level}`}
          </small>
          {noPreview(item) && <small class="warn">The client has no usable model for this item, so the picture does not show it.</small>}
          {item.text && <small>{item.text}</small>}
        </div>
      </div>
      {!look && (
        <>
          <Rolls item={item} gear={gear} edit={edit} />
          <Sockets item={item} gear={gear} edit={edit} />
          <Upgrade item={item} gear={gear} edit={edit} />
        </>
      )}
    </Section>
  );
}

interface EditProps {
  item: Item;
  gear: Gear;
  edit: (run: (g: Gear) => void) => void;
}

function Rolls({ item, gear, edit }: EditProps) {
  const { engine } = useStore();
  const rolls = engine.rolls(item);
  const fixed = bonusLines({ ...item, flat: Object.fromEntries(Object.entries(item.flat).filter(([k]) => isCloak(item) ? false : !rolls.some((r) => r.bonus === k))) });
  const optional = rolls.filter((r) => !r.always);
  const taken = Object.keys(gear.roll).length;
  const places = engine.places(item);
  const room = taken < places;
  return (
    <div class="block">
      <h3>Bonuses</h3>
      {fixed.length > 0 && (
        <ul class="plain">
          {fixed.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {rolls.length > 0 && (
        <>
          <p class="note">These vary from drop to drop.{rolls.some((r) => r.max > r.usual) && ` Monsters and quests give up to ${Math.max(...rolls.map((r) => r.usual))}% quality, special boxes and exchanges more.`}</p>
          {rolls.map((r) => {
            const pct = gear.roll[r.bonus];
            const set = (v: number | null) =>
              edit((g) => {
                if (v === null) delete g.roll[r.bonus];
                else g.roll[r.bonus] = v;
              });
            return (
              <div class="field roll" key={r.bonus}>
                {r.always ? (
                  <span>{BONUS_NAMES[r.bonus]}</span>
                ) : (
                  <label>
                    <input type="checkbox" checked={pct !== undefined} disabled={pct === undefined && !room} onChange={(e) => set(e.currentTarget.checked ? r.usual || r.max : null)} />
                    {BONUS_NAMES[r.bonus]}
                  </label>
                )}
                <input
                  type="range" min={r.min} max={r.max} step={r.max > 10 ? 10 : 1} value={pct ?? r.min} disabled={pct === undefined || r.min === r.max}
                  aria-label={`Quality of ${BONUS_NAMES[r.bonus]}`} onChange={(e) => set(e.currentTarget.valueAsNumber)}
                />
                <output title={pct === undefined ? undefined : `${pct}% quality`}>{pct === undefined ? 'none' : `+${rolled(item, r.bonus, pct)}`}</output>
              </div>
            );
          })}
          <div class="row">
            <button type="button" class="small" onClick={() => edit((g) => rolls.forEach((r) => (r.always ? (g.roll[r.bonus] = r.min) : delete g.roll[r.bonus])))}>
              Lowest
            </button>
            {(['usual', 'max'] as const).map((best) => (
              <button
                key={best} type="button" class="small"
                onClick={() =>
                  edit((g) => {
                    g.roll = {};
                    for (const r of rolls) if (r.always) g.roll[r.bonus] = r[best];
                    for (const r of optional) if (Object.keys(g.roll).length < places) g.roll[r.bonus] = r[best] || r.min;
                  })
                }
              >
                {best === 'usual' ? 'Best drop' : 'Best possible'}
              </button>
            ))}
          </div>
        </>
      )}
      {!fixed.length && !rolls.length && !isCloak(item) && <p class="note">No stat bonuses.</p>}
    </div>
  );
}

function Sockets({ item, gear, edit }: EditProps) {
  const store = useStore();
  const { engine } = store;
  const gems = engine.gemsFor(item);
  const { sockets: most, socketCost } = engine.limits;
  const [adding, setAdding] = useState(false);
  if (!gems.length) return null;
  const free = gems.filter((g) => !gear.gems.some((x) => x.gem === g.no));
  return (
    <div class="block">
      <h3>
        Sockets and gems{' '}
        <span class="pips" aria-label={`${gear.sockets} of ${most} sockets`}>
          {Array.from({ length: most }, (_, i) => (
            <i key={i} class={i < gear.gems.length ? 'full' : i < gear.sockets ? 'open' : ''} />
          ))}
        </span>
      </h3>
      {gear.gems.map((g, i) => {
        const info = gems.find((x) => x.no === g.gem)!;
        return <GemRow key={g.gem} info={info} level={g.level} edit={edit} index={i} cost={engine.gemCost(gear)} />;
      })}
      <div class="row">
        {gear.sockets < most && (
          <button type="button" class="small" onClick={() => edit((x) => x.sockets++)}>
            Add a socket ({gold((gear.sockets + 1) * socketCost)}, never fails)
          </button>
        )}
        {gear.gems.length < gear.sockets && (
          <button type="button" class="small strong" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            Place a gem
          </button>
        )}
        {gear.sockets > 0 && (
          <button type="button" class="small" onClick={() => edit((x) => ((x.sockets = 0), (x.gems = [])))}>
            Clear
          </button>
        )}
      </div>
      {adding && gear.gems.length < gear.sockets && (
        <ul class="gems">
          {free.map((g) => (
            <li key={g.no}>
              <button
                type="button"
                onClick={() => {
                  edit((x) => x.gems.push({ gem: g.no, level: 1 }));
                  setAdding(false);
                }}
              >
                <Icon name={g.item.icon} label={g.item.name} size={28} />
                <span>
                  {g.item.name}
                  <small>
                    {BONUS_NAMES[g.attr]} +{g.effect} per level, up to level {g.max}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GemRow({ info, level, edit, index, cost }: { info: GemInfo; level: number; edit: EditProps['edit']; index: number; cost: number }) {
  const { engine } = useStore();
  const next = level < info.max ? engine.forgeChance(level + 1) : null;
  // A failed try costs the gems but keeps the level.
  let tries = 0;
  for (let l = 1; l <= level; l++) tries += 1 / engine.forgeChance(l);
  return (
    <div class="gem">
      <Icon name={info.item.icon} label={info.item.name} size={32} />
      <div>
        <strong>{info.item.name}</strong>
        <small>
          {BONUS_NAMES[info.attr]} +{info.effect * level}
        </small>
        <small>
          {next === null ? 'Highest level.' : `Level ${level + 1}: ${percent(next)} chance, ${gold(cost)} a try, with a gem and a refining gem of level ${level + 1}.`}{' '}
          {tries > level && `Reaching level ${level} takes ${tries.toFixed(1)} tries on average.`}
        </small>
      </div>
      <Stepper label={`${info.item.name} level`} value={level} min={1} max={info.max} onChange={(v) => edit((g) => (g.gems[index].level = v))} />
      <button type="button" class="small" aria-label={`Remove ${info.item.name}`} onClick={() => edit((g) => g.gems.splice(index, 1))}>
        ✕
      </button>
    </div>
  );
}

function Upgrade({ item, gear, edit }: EditProps) {
  const { engine } = useStore();
  const { upgrade, upgradeCost, cloak } = engine.limits;
  const cape = item.id === CLOAK_ITEM;
  if (!cape && !engine.canForge(item)) return null;
  const most = cape ? cloak : upgrade;
  const least = cape ? 1 : 0;
  const chance = (l: number) => (cape ? engine.cloakChance(l) : engine.upgradeChance(l));
  return (
    <div class="block">
      <h3>Upgrade level</h3>
      <div class="field wide">
        <span>{cape ? `+${gear.level} to all five stats` : `+${gear.level}% on the item's own bonuses`}</span>
        <Stepper label="upgrade level" value={gear.level} min={least} max={most} onChange={(v) => edit((g) => (g.level = v))} />
      </div>
      <table class="steps">
        <caption>Chance of each step</caption>
        <tbody>
          <tr>
            {Array.from({ length: most - least }, (_, i) => (
              <th scope="col" key={i} class={least + i < gear.level ? 'done' : ''}>
                {least + i + 1}
              </th>
            ))}
          </tr>
          <tr>
            {Array.from({ length: most - least }, (_, i) => (
              <td key={i} class={least + i < gear.level ? 'done' : ''}>
                {percent(chance(least + i))}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      {!cape && gear.level < most && <p class="note">The next step costs {gold((gear.level + 1) ** 2 * upgradeCost)}.</p>}
    </div>
  );
}

// --- Finding items -----------------------------------------------------------------------------

type Order = 'level' | 'name';

export function Browser({ slot, noPreview }: { slot: SlotId; noPreview: (item: Item) => boolean }) {
  const store = useStore();
  const { engine } = store;
  const b = store.build.value;
  const [text, setText] = useState('');
  const [type, setType] = useState(0);
  const [low, setLow] = useState('');
  const [high, setHigh] = useState('');
  const look = LOOK_SLOTS.includes(slot);
  // Fashion has no levels.
  const [order, setOrder] = useState<Order>(look ? 'name' : 'level');
  const [all, setAll] = useState(false);
  const [count, setCount] = useState(PAGE);

  const inSlot = useMemo(() => engine.data.items.filter((i) => i.slots.includes(slot) && i.id !== PLACEHOLDER && i.type !== ItemType.Hair), [slot]);
  const types = useMemo(() => [...new Set(inSlot.map((i) => i.type))], [inSlot]);
  const found = useMemo(() => {
    const q = text.trim().toLowerCase();
    const from = Number.parseInt(low, 10) || 0;
    const to = Number.parseInt(high, 10) || Number.POSITIVE_INFINITY;
    return inSlot
      .filter((i) => (!q || i.name.toLowerCase().includes(q)) && (!type || i.type === type) && i.level >= from && i.level <= to)
      .map((item) => ({ item, why: wearProblem(b, item, engine.data) }))
      .filter((x) => all || !x.why)
      .sort((x, y) => (order === 'name' ? 0 : y.item.level - x.item.level) || x.item.name.localeCompare(y.item.name) || x.item.id - y.item.id);
  }, [inSlot, text, type, low, high, order, all, b.character, b.job, b.level]);
  const worn = b.gear[slot]?.id;
  // A tab can be left with the keyboard while the pointer still rests on an item.
  useEffect(() => () => void (store.preview.value = null), []);
  const consider = (item: Item | null) => (store.preview.value = item ? engine.sheet(store.trying(slot, item)) : null);

  return (
    <Section title="Items" side={<span class="left">{found.length} found</span>}>
      <div class="filters">
        <input type="search" placeholder={`Search ${SLOT_NAMES[slot].toLowerCase()} items`} aria-label="Search items" value={text} onInput={(e) => (setText(e.currentTarget.value), setCount(PAGE))} />
        {types.length > 1 && (
          <select aria-label="Item type" value={type} onChange={(e) => setType(Number(e.currentTarget.value))}>
            <option value={0}>All types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {typeName(t, engine.data)}
              </option>
            ))}
          </select>
        )}
        {!look && (
          <>
            <span class="range">
              <input type="text" inputMode="numeric" placeholder="Level from" aria-label="Lowest level" value={low} onInput={(e) => setLow(e.currentTarget.value)} />
              <input type="text" inputMode="numeric" placeholder="to" aria-label="Highest level" value={high} onInput={(e) => setHigh(e.currentTarget.value)} />
            </span>
            <select aria-label="Order" value={order} onChange={(e) => setOrder(e.currentTarget.value as Order)}>
              <option value="level">Highest level first</option>
              <option value="name">By name</option>
            </select>
          </>
        )}
        <label class="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /> Also show what I can’t wear
        </label>
      </div>
      {found.length === 0 && <p class="note">No item matches. {!all && 'Tick “Also show what I can’t wear” to see items for other classes and levels.'}</p>}
      <ul class="items" onMouseLeave={() => consider(null)}>
        {found.slice(0, count).map(({ item, why }) => (
          <li key={item.id}>
            <button
              type="button" class={worn === item.id ? 'on' : ''} disabled={why !== null} data-item={item.id} aria-pressed={worn === item.id}
              onMouseEnter={() => !why && consider(item)} onFocus={() => !why && consider(item)} onBlur={() => consider(null)}
              onClick={() => (worn === item.id ? store.change((x) => delete x.gear[slot]) : store.wear(slot, item))}
            >
              <Icon name={item.icon} label={item.name} size={34} />
              <span>
                {item.name}
                <small>
                  {[item.level > 0 && `Level ${item.level}`, ...(look ? [] : bonusLines(item).slice(0, 3))].filter(Boolean).join(', ') || typeName(item.type, engine.data)}
                </small>
                {why && <small class="warn">{why}</small>}
              </span>
              {noPreview(item) && (
                <em title="The client has no usable model for this item">no preview</em>
              )}
            </button>
          </li>
        ))}
      </ul>
      {found.length > count && (
        <button type="button" class="small" onClick={() => setCount(count + PAGE)}>
          Show more ({found.length - count})
        </button>
      )}
    </Section>
  );
}
