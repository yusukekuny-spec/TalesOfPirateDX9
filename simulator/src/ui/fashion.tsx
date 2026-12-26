import { useMemo, useState } from 'preact/hooks';
import type { Item, Outfit } from '../data.ts';
import { typeName } from '../engine/rules.ts';
import { coveredBy, LOOK_SLOTS, OUTFIT_SLOTS, type SlotId } from '../engine/slots.ts';
import { Icon, Section, useStore } from './common.tsx';
import { Browser, Slots, Worn } from './equipment.tsx';

const PAGE = 40;
const PIECE_NAMES: Record<number, string> = { 19: 'hat', 21: 'body', 22: 'gloves', 23: 'shoes' };

export function FashionTab({ noPreview }: { noPreview: (item: Item) => boolean }) {
  const store = useStore();
  const slot = store.look.value;
  const { gear } = store.build.value;
  const any = LOOK_SLOTS.some((s) => gear[s]);
  return (
    <>
      <Section
        title="Fashion worn"
        side={
          <button type="button" class="small" disabled={!any} onClick={() => store.takeOff()}>
            Take all off
          </button>
        }
      >
        <Slots slots={LOOK_SLOTS} label="Fashion slots" open={slot} onOpen={(s) => (store.look.value = s === slot ? null : s)} />
        <p class="note">Fashion goes over your equipment and changes only the look. It adds no stats, but some old boss gear only counts with fashion over it.</p>
      </Section>
      {slot === null ? (
        <Outfits noPreview={noPreview} />
      ) : (
        <>
          <div class="bar">
            <button type="button" class="small" onClick={() => (store.look.value = null)}>
              Back to outfits
            </button>
          </div>
          <Worn slot={slot} noPreview={noPreview} />
          <Covering slot={slot} />
          <Browser key={slot} slot={slot} noPreview={noPreview} />
        </>
      )}
    </>
  );
}

/** A weapon look shows only over a weapon of its kind: say so when there is none in that hand. */
function Covering({ slot }: { slot: SlotId }) {
  const store = useStore();
  const need = coveredBy(slot);
  if (!need) return null;
  const held = store.build.value.gear[need.hand === 'left' ? 6 : 9];
  if (held && store.engine.items.get(held.id)?.type === need.type) return null;
  return (
    <p class="note warn hint">
      This shows only while you hold a weapon of the type {typeName(need.type, store.engine.data)} in the {need.hand} hand.{' '}
      <button
        type="button" class="small"
        onClick={() => {
          store.slot.value = need.hand === 'left' ? 6 : 9;
          store.tab.value = 'equipment';
        }}
      >
        Pick one
      </button>
    </p>
  );
}

function Outfits({ noPreview }: { noPreview: (item: Item) => boolean }) {
  const store = useStore();
  const b = store.build.value;
  const [text, setText] = useState('');
  const [sold, setSold] = useState(false);
  const [count, setCount] = useState(PAGE);

  const fitting = useMemo(
    () => distinct(store.engine.data.outfits.map((outfit) => ({ outfit, pieces: store.pieces(outfit) })).filter((x) => x.pieces.length > 1), b.character),
    [b.character, b.job, b.level],
  );
  const found = useMemo(() => {
    const q = text.trim().toLowerCase();
    return fitting.filter(({ outfit, pieces }) => (!sold || outfit.price !== null) && (!q || [outfit.name, ...pieces.map((p) => p.item.name)].some((n) => n.toLowerCase().includes(q))));
  }, [fitting, text, sold]);
  const wornNow = (pieces: Fitting['pieces']) => OUTFIT_SLOTS.every((s) => b.gear[s]?.id === pieces.find((p) => p.slot === s)?.item.id);

  return (
    <Section title="Outfits" side={<span class="left">{found.length} found</span>}>
      <div class="filters">
        <input type="search" placeholder="Search outfits" aria-label="Search outfits" value={text} onInput={(e) => (setText(e.currentTarget.value), setCount(PAGE))} />
        <label class="check">
          <input type="checkbox" checked={sold} onChange={(e) => setSold(e.currentTarget.checked)} /> Only what the server’s shop sells
        </label>
      </div>
      <p class="note">Pick a slot above for single pieces, auras and weapon looks.</p>
      {found.length === 0 && <p class="note">No outfit matches.</p>}
      <ul class="items outfits">
        {found.slice(0, count).map(({ outfit, pieces }) => {
          const on = wornNow(pieces);
          return (
            <li key={outfit.items.join()}>
              <button type="button" class={on ? 'on' : ''} aria-pressed={on} data-outfit={outfit.items.join()} onClick={() => (on ? store.takeOff(OUTFIT_SLOTS) : store.wearOutfit(outfit))}>
                <span class="pieces icon">
                  {OUTFIT_SLOTS.map((s) => {
                    const item = pieces.find((p) => p.slot === s)?.item;
                    return item ? <Icon key={s} name={item.icon} label={item.name} size={26} /> : <span key={s} class="icon gap" title={`No ${PIECE_NAMES[s]}`} />;
                  })}
                </span>
                <span>
                  {outfit.name}
                  <small>{about(outfit, pieces)}</small>
                </span>
                {pieces.some((p) => noPreview(p.item)) && (
                  <em title="The client has no usable model for this outfit or a part of it">{pieces.every((p) => noPreview(p.item)) ? 'no preview' : 'partly no preview'}</em>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {found.length > count && (
        <button type="button" class="small" onClick={() => setCount(count + PAGE)}>
          Show more ({found.length - count})
        </button>
      )}
    </Section>
  );
}

interface Fitting {
  outfit: Outfit;
  pieces: { slot: SlotId; item: Item }[];
}

/** The shop sells some outfits once for everybody and once for each character. Of those that look the same, the cheapest stays. */
function distinct(all: Fitting[], character: number): Fitting[] {
  const best = new Map<string, Fitting>();
  const cost = (f: Fitting) => f.outfit.price ?? Number.POSITIVE_INFINITY;
  for (const f of all) {
    const key = `${f.outfit.name}|${f.pieces.map((p) => p.item.models[character - 1]).join()}`;
    const other = best.get(key);
    if (!other || cost(f) < cost(other)) best.set(key, f);
  }
  return [...best.values()];
}

function about(outfit: Outfit, pieces: Fitting['pieces']): string {
  const lacks = OUTFIT_SLOTS.filter((s) => !pieces.some((p) => p.slot === s)).map((s) => PIECE_NAMES[s]);
  const extra = pieces.filter((p) => outfit.extra.includes(p.item.id)).map((p) => PIECE_NAMES[p.slot]);
  return [
    outfit.price === null ? 'Not in the shop' : `${outfit.price} crystals`,
    extra.length > 0 && `${extra.join(' and ')} not in the shop’s pack`,
    lacks.length > 0 && `no ${lacks.join(' or ')}`,
  ].filter(Boolean).join(', ');
}
