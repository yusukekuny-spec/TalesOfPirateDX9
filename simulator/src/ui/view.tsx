import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Manifest, Skill } from '../data.ts';
import type { Build } from '../engine/build.ts';
import { LOOK_SLOTS, Slot, type SlotId, weaponLookSlot } from '../engine/slots.ts';
import { Caster } from '../viewer/cast.ts';
import type { Look } from '../viewer/character.ts';
import { Stage } from '../viewer/stage.ts';
import { useStore } from './common.tsx';
import type { Store } from './store.ts';

/** Poses offered in the picture, by number in the pose table. */
const POSES = [2, 3, 5, 6, 16, 18, 19, 20, 21, 22, 23, 17];
/** Skills that reach no further than this are used right in front of the target, in centimetres. */
const CLOSE = 400;

function lookOf(store: Store, b: Build, armed: boolean, fashion: boolean): Look {
  const worn: Look['worn'] = {};
  for (const [slot, gear] of Object.entries(b.gear)) {
    if (!fashion && LOOK_SLOTS.includes(Number(slot) as SlotId)) continue;
    const item = store.engine.items.get(gear!.id);
    if (item) worn[Number(slot) as SlotId] = { item, glow: store.engine.glow(gear!), level: gear!.level };
  }
  // The gems of the real weapon shine through its look, in the way of the look item.
  for (const [slot, hand] of [[Slot.Right, 'right'], [Slot.Left, 'left']] as const) {
    const real = worn[slot];
    const cover = real && worn[weaponLookSlot(real.item.type, hand) ?? slot];
    if (cover && cover !== real) cover.glow = store.engine.glow(b.gear[slot]!, cover.item.id);
  }
  return { character: b.character, hair: b.hair, worn, armed };
}

/** What the rest of the page can ask of the picture. */
export interface ViewHandle {
  play(skill: Skill, level: number): void;
  portrait(): string;
}

export function View({ manifest, onReady }: { manifest: Manifest; onReady: (view: ViewHandle) => void }) {
  const store = useStore();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let s: Stage;
    try {
      s = new Stage(canvas.current!, store.engine.data, manifest);
    } catch (e) {
      console.error(e);
      setFailed(true);
      onReady({ play: () => store.say('Skills can not be played without the 3D picture.', true), portrait: () => '' });
      return;
    }
    stage.current = s;
    const caster = new Caster(s);
    const stops = [
      effect(() => {
        const b = store.build.value;
        const armed = store.armed.value;
        const fashion = store.fashion.value;
        void store.retries.value;
        const basic = store.engine.basicAttack(b);
        s.setReach(basic && basic.distance > CLOSE ? 'far' : 'near');
        void s.character.setLook(lookOf(store, b, armed, fashion)).then(() => {
          if (store.build.peek() !== b) return;
          store.missing.value = [...new Set(s.character.missing)];
          store.broken.value = s.character.broken;
        });
      }),
      effect(() => caster.setAuras(store.buffStates.value)),
      effect(() => {
        const wanted = store.tab.value === 'damage' || store.tab.value === 'skills' ? store.monster.value : null;
        void s.showTarget(wanted).then((ok) => {
          if (!ok && wanted && store.monster.peek() === wanted) store.say(`The client has no usable model for ${wanted.name}. The damage is still right.`);
        });
      }),
    ];
    let asked = 0;
    onReady({
      play: (skill, level) => {
        const { engine } = store;
        const b = store.build.peek();
        if (skill.helpful !== 1 && !store.monster.peek()) {
          const gap = (m: { level: number }) => Math.abs(m.level - b.level);
          const near = [...engine.data.monsters].filter((m) => m.icon && (m.attr.MXHP ?? 0) > 0).sort((x, y) => gap(x) - gap(y))[0];
          store.monster.value = near ?? null;
        }
        store.armed.value = true;
        const monster = store.monster.peek() ?? engine.data.monsters[0];
        const result = engine.damage(b, monster, skill, level, 20);
        const info = { range: engine.numbers(skill, level).range, states: result?.states ?? [], interval: engine.sheet(b).stats.ASPD };
        const turn = ++asked;
        void caster.prepare(skill, info).then(() => {
          // Only the last skill asked for is played, and none after the view has closed.
          if (turn !== asked || !stage.current || caster.play(skill, info)) return;
          store.say(`This character has no movement for ${skill.name} with these weapons.`, true);
        });
      },
      portrait: () => s.portrait(96, 128),
    });
    s.start();
    if (import.meta.env.DEV) Object.assign(window, { stage: s, caster });
    return () => {
      for (const stop of stops) stop();
      s.dispose();
      stage.current = null;
    };
  }, []);

  const pose = (n: number) => {
    const s = stage.current;
    if (n && s && !s.character.play(n, { loop: false })) store.say('This character does not have that movement with these weapons.', true);
  };
  const names = store.engine.data.poseNames;
  const missing = store.missing.value;

  return (
    <div class="view" aria-label="3D view">
      <canvas ref={canvas} aria-label="The character. Drag to turn, scroll to zoom." />
      {failed && (
        <p class="failed">
          This browser can not show the 3D picture (WebGL is off). Everything else on the page works. Turning on hardware acceleration in the browser settings usually helps.
        </p>
      )}
      {missing.length > 0 && <p class="missing">No picture in the client for: {missing.join(', ')}</p>}
      {store.broken.value && (
        <p class="missing broken">
          Some files of the picture could not be loaded. Is the simulator still running?{' '}
          <button type="button" class="small" onClick={() => store.retries.value++}>
            Try again
          </button>
        </p>
      )}
      {!failed && (
        <div class="tools">
          <button type="button" class="small toggle" aria-pressed={store.armed.value} onClick={() => (store.armed.value = !store.armed.value)}>
            Weapons drawn
          </button>
          {LOOK_SLOTS.some((s) => store.build.value.gear[s]) && (
            <button type="button" class="small toggle" aria-pressed={store.fashion.value} onClick={() => (store.fashion.value = !store.fashion.value)}>
              Fashion shown
            </button>
          )}
          <select
            aria-label="Pose" value={0}
            onChange={(e) => {
              pose(Number(e.currentTarget.value));
              e.currentTarget.value = '0';
            }}
          >
            <option value={0}>Pose…</option>
            {POSES.map((p) => (
              <option key={p} value={p}>
                {names[p].replace(/\s*\(.*\)/, '')}
              </option>
            ))}
          </select>
          <button
            type="button" class="small toggle" aria-pressed={paused}
            onClick={() => {
              if (paused) stage.current?.start();
              else stage.current?.stop();
              setPaused(!paused);
            }}
          >
            Freeze
          </button>
          <button type="button" class="small" onClick={() => (stage.current?.resetCamera(), stage.current?.draw())}>
            Reset view
          </button>
        </div>
      )}
    </div>
  );
}
