import { useState } from 'preact/hooks';
import type { Build } from '../engine/build.ts';
import { CHARACTERS, STAT_KEYS } from '../engine/build.ts';
import { SLOT_NAMES } from '../engine/slots.ts';
import { decodeBuild } from '../share.ts';
import { BONUS_NAMES, Section, useStore, whole } from './common.tsx';
import { type Saved, shown, STATS } from './store.ts';

export const CURRENT = 'current';

export function BuildsTab({ onSave, onShare }: { onSave: () => void; onShare: (b: Build) => void }) {
  const store = useStore();
  const saved = store.saved.value;
  const [chosen, setChosen] = useState<string[]>([]);
  const [link, setLink] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const toggle = (id: string) => setChosen(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id].slice(-2));
  const { classNames } = store.engine.data;
  const describe = (b: Build) => `${CHARACTERS[b.character - 1]}, ${classNames[b.job]}, level ${b.level}${b.rebirth ? `, rebirth ${b.rebirth}` : ''}`;
  const openLink = async () => {
    const code = /#b=([\w-]+)/.exec(link)?.[1];
    const b = code ? await decodeBuild(code) : null;
    if (!b) return store.say('That is not a link to a build.', true);
    store.replace(b);
    setLink('');
  };

  return (
    <>
      <Section title="This build">
        <label class="field">
          <span>Name</span>
          <input type="text" maxLength={60} value={store.build.value.name} onChange={(e) => store.change((b) => (b.name = e.currentTarget.value.trim() || 'New build'))} />
        </label>
        <div class="row">
          <button type="button" class="strong" onClick={onSave}>
            Save
          </button>
          <button type="button" onClick={() => onShare(store.build.value)}>
            Copy link
          </button>
        </div>
        <p class="note">Builds stay in this browser. A link holds the whole build, so it also works as a backup.</p>
      </Section>
      <Section
        title="Saved builds"
        side={
          <button type="button" class="small strong" disabled={chosen.length !== 2} onClick={() => (store.compared.value = chosen as [string, string])}>
            Compare{chosen.length ? ` (${chosen.length} of 2)` : ''}
          </button>
        }
      >
        <ul class="saved">
          {[{ id: CURRENT, build: store.build.value, picture: '' } as Saved, ...saved].map((s) => (
            <li key={s.id} data-build={s.build.name}>
              <label class="check">
                <input type="checkbox" checked={chosen.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Compare ${s.build.name}`} />
              </label>
              {s.picture ? <img src={s.picture} alt="" width={48} height={64} /> : <span class="blank" />}
              <div>
                <strong>{s.id === CURRENT ? `${s.build.name} (open now)` : s.build.name}</strong>
                <small>{describe(s.build)}</small>
                {s.id !== CURRENT && (
                  <div class="row">
                    <button type="button" class="small" onClick={() => store.openSaved(s)}>
                      Open
                    </button>
                    <button type="button" class="small" onClick={() => onShare(s.build)}>
                      Copy link
                    </button>
                    {asking === s.id ? (
                      <>
                        <button
                          type="button" class="small bad" ref={(el) => el?.focus()}
                          onClick={() => {
                            store.forget(s.id);
                            setChosen(chosen.filter((c) => c !== s.id));
                            document.getElementById('tab-builds')?.focus();
                          }}
                        >
                          Really delete
                        </button>
                        <button type="button" class="small" onClick={() => setAsking(null)}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button type="button" class="small" onClick={() => setAsking(s.id)}>
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
        {saved.length === 0 && <p class="note">Nothing saved yet. Save this build, change it, then tick both to compare them.</p>}
      </Section>
      <Section title="Open a link">
        <form class="row" onSubmit={(e) => (e.preventDefault(), void openLink())}>
          <input type="text" aria-label="Link to a build" placeholder="Paste a link" value={link} onInput={(e) => setLink(e.currentTarget.value)} />
          <button type="submit" disabled={!link.trim()}>
            Open
          </button>
        </form>
      </Section>
    </>
  );
}

/** The browser keeps the keyboard inside, and closes it with Escape. */
const showModal = (el: HTMLDialogElement | null) => void (el && !el.open && el.showModal());

/** Two builds side by side; the better value of each row stands out. */
export function Compare() {
  const store = useStore();
  const { engine } = store;
  const pair = store.compared.value?.map((id): Saved | undefined =>
    id === CURRENT ? { id, build: store.build.value, picture: '', time: 0 } : store.saved.value.find((s) => s.id === id),
  );
  const [a, b] = pair ?? [];
  if (!a || !b) return null;
  const both = [a, b];
  const [sa, sb] = both.map((s) => engine.sheet(s.build).stats);
  const row = (name: string, x: number, y: number) => (
    <tr key={name}>
      <th scope="row">{name}</th>
      <td class={x > y ? 'up' : ''}>{whole(x)}</td>
      <td class={y > x ? 'up' : ''}>{whole(y)}</td>
      <td class="change">{x === y ? '' : `${y > x ? '+' : '−'}${whole(Math.abs(y - x))}`}</td>
    </tr>
  );
  const gearName = (x: Build, slot: number) => {
    const g = x.gear[slot as keyof Build['gear']];
    if (!g) return '';
    const gems = g.gems.map((q) => `${engine.gems.find((i) => i.no === q.gem)?.item.name} ${q.level}`);
    return `${engine.items.get(g.id)?.name}${g.level ? ` +${g.level}` : ''}${gems.length ? ` (${gems.join(', ')})` : ''}`;
  };
  const slots = [...new Set(both.flatMap((s) => Object.keys(s.build.gear).map(Number)))].sort((x, y) => x - y);
  const skills = [...new Set(both.flatMap((s) => Object.keys(s.build.skills).map(Number)))].sort((x, y) => x - y);
  const words = (name: string, x: string, y: string) => (
    <tr key={name} class={x === y ? '' : 'differs'}>
      <th scope="row">{name}</th>
      <td>{x || '—'}</td>
      <td>{y || '—'}</td>
      <td />
    </tr>
  );
  return (
    <dialog class="compare" ref={showModal} aria-label="Compare builds" onClose={() => (store.compared.value = null)}>
      <div>
        <header>
          <h2>Compare</h2>
          <button type="button" onClick={() => (store.compared.value = null)}>
            Close
          </button>
        </header>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th />
                {both.map((s) => (
                  <th scope="col" key={s.id}>
                    {s.picture && <img src={s.picture} alt="" width={72} height={96} />}
                    {s.build.name}
                  </th>
                ))}
                <th scope="col">Difference</th>
              </tr>
            </thead>
            <tbody>
              {words('Character', ...(both.map((s) => CHARACTERS[s.build.character - 1]) as [string, string]))}
              {words('Class', ...(both.map((s) => engine.data.classNames[s.build.job]) as [string, string]))}
              {row('Level', a.build.level, b.build.level)}
              {STATS.map((s) => row(s.name, shown(s.key, sa), shown(s.key, sb)))}
              {STAT_KEYS.map((k) => row(BONUS_NAMES[k], sa[k], sb[k]))}
            </tbody>
            {slots.length > 0 && (
              <tbody>
                <tr>
                  <th colSpan={4}>Equipment</th>
                </tr>
                {slots.map((s) => words(SLOT_NAMES[s], gearName(a.build, s), gearName(b.build, s)))}
              </tbody>
            )}
            {skills.length > 0 && (
              <tbody>
                <tr>
                  <th colSpan={4}>Skills</th>
                </tr>
                {skills.map((id) => row(engine.skills.get(id)?.name ?? String(id), a.build.skills[id] ?? 0, b.build.skills[id] ?? 0))}
              </tbody>
            )}
          </table>
        </div>
      </div>
    </dialog>
  );
}
