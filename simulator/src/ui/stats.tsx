import { STAT_KEYS } from '../engine/build.ts';
import type { Sheet } from '../engine/engine.ts';
import { SLOT_NAMES } from '../engine/slots.ts';
import { BONUS_NAMES, useStore, whole } from './common.tsx';
import { shown, STATS } from './store.ts';

/** Difference to another sheet, as shown to the player. */
function Change({ now, then }: { now: number; then: number | undefined }) {
  if (then === undefined || then === now) return <td class="change" />;
  const d = then - now;
  return <td class={`change ${d > 0 ? 'up' : 'down'}`}>{d > 0 ? `+${whole(d)}` : `−${whole(-d)}`}</td>;
}

export function StatSheet() {
  const store = useStore();
  const { stats, idle } = store.sheet.value;
  const other: Sheet | null = store.preview.value;
  return (
    <aside class="sheet" aria-label="Stat sheet">
      <h2>Stat sheet</h2>
      <table>
        <tbody>
          {STATS.map((s) => (
            <tr key={s.key} title={s.hint} data-stat={s.key}>
              <th scope="row">{s.name}</th>
              <td class="num">{whole(shown(s.key, stats))}</td>
              <Change now={shown(s.key, stats)} then={other ? shown(s.key, other.stats) : undefined} />
            </tr>
          ))}
        </tbody>
        <tbody>
          {STAT_KEYS.map((k) => (
            <tr key={k} data-stat={k}>
              <th scope="row">{BONUS_NAMES[k]}</th>
              <td class="num">{whole(stats[k])}</td>
              <Change now={stats[k]} then={other?.stats[k]} />
            </tr>
          ))}
        </tbody>
      </table>
      {store.buffStates.value.length > 0 && <p class="note">With {store.buffStates.value.map((s) => s.name).join(', ')} running.</p>}
      {idle.length > 0 && (
        <p class="note warn">
          {idle.map((s) => SLOT_NAMES[s]).join(', ')}: this item only counts with a look item worn over it.
        </p>
      )}
    </aside>
  );
}
