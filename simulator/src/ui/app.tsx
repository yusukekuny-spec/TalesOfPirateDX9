import { useCallback, useEffect, useMemo, useRef } from 'preact/hooks';
import type { Item, Manifest, Skill } from '../data.ts';
import type { Build } from '../engine/build.ts';
import { BuildsTab, Compare } from './builds.tsx';
import { CharacterTab } from './character.tsx';
import { StoreContext } from './common.tsx';
import { DamageTab } from './damage.tsx';
import { EquipmentTab } from './equipment.tsx';
import { FashionTab } from './fashion.tsx';
import { SkillsTab } from './skills.tsx';
import { StatSheet } from './stats.tsx';
import type { Store, Tab } from './store.ts';
import { View, type ViewHandle } from './view.tsx';

const TABS: { id: Tab; name: string }[] = [
  { id: 'character', name: 'Character' }, { id: 'equipment', name: 'Equipment' }, { id: 'fashion', name: 'Fashion' },
  { id: 'skills', name: 'Skills' },  { id: 'damage', name: 'Damage' }, { id: 'builds', name: 'Builds' },
];
/** Slots whose items show on the character, by the folder of their models. */
const HANDS = [6, 9, 26, 27, 28, 29, 30, 31, 32, 33];
const CLOTHES = [0, 1, 2, 3, 4, 19, 20, 21, 22, 23];
const EFFECTS = [14, 15, 25];

export function App({ store, manifest }: { store: Store; manifest: Manifest }) {
  const view = useRef<ViewHandle | null>(null);
  const tab = store.tab.value;
  const { character, name } = store.build.value;

  const models = useMemo(() => ({ item: new Set(manifest.models.item), character: new Set(manifest.models.character) }), []);
  const effects = useMemo(() => new Set(manifest.effects), []);
  const effectFiles = useMemo(() => new Map(store.engine.data.effects.map((e) => [e.id, e.file])), []);
  const noPreview = useCallback(
    (item: Item) => {
      const slot = item.slots[0];
      const model = item.models[character - 1];
      if (HANDS.includes(slot)) return !models.item.has(model);
      if (CLOTHES.includes(slot)) return !models.character.has(model);
      if (EFFECTS.includes(slot)) return !item.effect || !effects.has(effectFiles.get(item.effect[0] + (slot === 15 ? character - 1 : 0)) ?? '');
      return false;
    },
    [character],
  );

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).matches('input[type=text], input[type=search], textarea')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) store.undo();
      else if (key === 'y' || key === 'z') store.redo();
      else return;
      e.preventDefault();
    };
    const link = () => void store.openLink();
    addEventListener('keydown', keys);
    addEventListener('hashchange', link);
    return () => {
      removeEventListener('keydown', keys);
      removeEventListener('hashchange', link);
    };
  }, []);

  const save = () => store.save(view.current?.portrait() ?? '');
  const share = async (b: Build) => {
    const link = await store.link(b);
    try {
      await navigator.clipboard.writeText(link);
      store.say(`Link to “${b.name}” copied.`);
    } catch {
      // Without access to the clipboard the link is shown to copy by hand.
      window.prompt('Copy this link:', link);
    }
  };
  const play = (skill: Skill, level: number) => view.current?.play(skill, level);
  const notice = store.notice.value;

  return (
    <StoreContext.Provider value={store}>
      <header class="top">
        <h1>Tales of Pirates character simulator</h1>
        <strong class="name">{name}</strong>
        <div class="row">
          <button type="button" class="small" disabled={!store.canUndo.value} onClick={() => store.undo()}>
            Undo
          </button>
          <button type="button" class="small" disabled={!store.canRedo.value} onClick={() => store.redo()}>
            Redo
          </button>
          <button type="button" class="small" onClick={save}>
            Save
          </button>
          <button type="button" class="small" onClick={() => void share(store.build.value)}>
            Copy link
          </button>
        </div>
      </header>
      <main>
        <div class="panel">
          <div class="tabs" role="tablist" aria-label="What to change">
            {TABS.map((t, i) => (
              <button
                key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="panel" tabIndex={tab === t.id ? 0 : -1}
                onClick={() => (store.tab.value = t.id)}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? TABS.length - 1 : 0;
                  if (!step) return;
                  const next = TABS[(i + step) % TABS.length];
                  store.tab.value = next.id;
                  document.getElementById(`tab-${next.id}`)?.focus();
                }}
              >
                {t.name}
              </button>
            ))}
          </div>
          <div class="scroll" role="tabpanel" id="panel" aria-labelledby={`tab-${tab}`} key={tab}>
            {tab === 'character' && <CharacterTab />}
            {tab === 'equipment' && <EquipmentTab noPreview={noPreview} />}
            {tab === 'fashion' && <FashionTab noPreview={noPreview} />}
            {tab === 'skills' && <SkillsTab onPlay={play} />}
            {tab === 'damage' && <DamageTab onPlay={play} />}
            {tab === 'builds' && <BuildsTab onSave={save} onShare={(b) => void share(b)} />}
          </div>
        </div>
        <View manifest={manifest} onReady={(v) => (view.current = v)} />
        <StatSheet />
      </main>
      <Compare />
      <div class={`notice${notice ? ' on' : ''}${notice?.bad ? ' bad' : ''}`} role="status">
        {notice?.text}
      </div>
    </StoreContext.Provider>
  );
}
