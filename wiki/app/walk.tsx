/** The walk through a map in 3D: buttons, names and what is known about the place, around the viewer's picture. */
import { forwardRef } from 'preact/compat';
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'preact/hooks';
import { dice } from './dice.ts';
import { beings, game, GATHER, npcs } from './game.ts';
import { LAYERS, type Mark } from './map.tsx';
import { viewer } from './model.tsx';
import { useKept } from './router.ts';
import type { GameMap } from './types.ts';
import type { Sight, Walk as Stage } from './viewer/walk.ts';

export interface WalkHandle { look: (x: number, y: number) => void; place: () => [number, number] }
interface Props {
  map: GameMap;
  marks: Mark[];
  x: number;
  y: number;
  hidden: string[];
  onPick: (k: Mark | null) => void;
  onFlat: () => void;
}
const REACH = [120, 180, 260, 400];

/** Everybody and everything that has a place of its own on the map; creatures of an area are spread over it. */
function sightsOf(m: GameMap, marks: Mark[]): Sight[] {
  const colour = Object.fromEntries(LAYERS.map((l) => [l.key, l.colour]));
  const out: Sight[] = [];
  marks.forEach((k, mark) => {
    if (k.layer === 'weather' || k.layer === 'area') return;
    if (k.npc) {
      const n = npcs.get(k.npc)!;
      out.push({ mark, kind: 'npc', name: k.name, x: k.x, y: k.y, being: n.being, dir: n.dir, colour: colour.npc });
      return;
    }
    if (!k.box) {
      out.push({ mark, kind: k.layer, name: k.name, x: k.x, y: k.y, being: k.being ?? 0, dir: null, colour: colour[k.layer] });
      return;
    }
    const roll = dice(k.index! + 1);
    const [x1, y1, x2, y2] = k.box;
    for (const [b, count] of m.zones[k.index!].beings) {
      const kind = GATHER.has(beings.get(b)?.kind ?? 0) ? 'gather' : 'monster';
      for (let i = 0; i < count; i++) {
        out.push({ mark, kind, name: beings.get(b)?.name ?? '', x: x1 + roll() * (x2 - x1), y: y1 + roll() * (y2 - y1), being: b, dir: null, colour: colour[kind], box: k.box, area: m.zones[k.index!].area });
      }
    }
  });
  return out;
}

export const Walk = forwardRef<WalkHandle, Props>(function Walk({ map: m, marks, x, y, hidden, onPick, onFlat }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(true);
  const [at, setAt] = useState<[number, number, number]>([x, y, 0]);
  const [reach, setReach] = useKept<number>('map.reach', 260);
  const sights = useMemo(() => sightsOf(m, marks), [m, marks]);
  const pick = useRef(onPick);
  pick.current = onPick;
  useImperativeHandle(ref, () => ({ look: (px, py) => stage.current?.look(px, py), place: () => stage.current?.place ?? [x, y] }), []);

  useEffect(() => {
    let here = true;
    viewer().then(async (v) => {
      if (!here) return;
      if (!v.hasLand(m.id)) { setWhy('The game has no ground for this map.'); setState('failed'); return; }
      const s = await v.walk(canvas.current!, {
        map: m.id, x, y, labels: labels.current!, sights, reach,
        onPick: (i) => pick.current(i === null ? null : marks[i]),
        onMove: (px, py, area) => setAt([px, py, area]), onLoading: setBusy,
      });
      if (!here) { s.dispose(); return; }
      stage.current = s;
      s.hide(hidden);
      setState('shown');
      canvas.current!.focus({ preventScroll: true });
    }).catch((e: Error) => {
      if (!here) return;
      setWhy(/webgl/i.test(e.message) ? 'This browser cannot show 3D. Turn on hardware acceleration in its settings.' : 'The 3D files are missing. Start the wiki with start.sh to build them.');
      setState('failed');
    });
    return () => { here = false; stage.current?.dispose(); stage.current = null; };
  }, [m.id]);
  useEffect(() => stage.current?.hide(hidden), [hidden]);
  // A link to another place on the same map.
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else stage.current?.look(x, y); }, [x, y]);

  return (
    <div class="walk" data-state={state} data-busy={busy}>
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={`${m.name} in 3D. W, A, S, D move, Q and E turn, R and F go closer and further away.`} />
      <div class="walk-names" ref={labels} />
      {state === 'loading' ? <p class="walk-note">Loading the map…</p> : state === 'failed' ? <p class="walk-note">{why}</p> : null}
      <div class="map-tools">
        <button type="button" aria-label="Closer" onClick={() => stage.current?.zoom(0.7)}>+</button>
        <button type="button" aria-label="Further away" onClick={() => stage.current?.zoom(1.4)}>−</button>
        <button type="button" aria-label="Turn left" onClick={() => stage.current?.turn(-0.5)}>↺</button>
        <button type="button" aria-label="Turn right" onClick={() => stage.current?.turn(0.5)}>↻</button>
        <label class="walk-reach">View <select value={reach} onChange={(e) => { const v = Number(e.currentTarget.value); setReach(v); if (stage.current) stage.current.reach = v; }}>{REACH.map((r) => <option key={r} value={r}>{r}</option>)}</select></label>
        <button type="button" class="main" onClick={onFlat}>Flat map</button>
      </div>
      <output class="map-at">{Math.floor(at[0])}, {Math.floor(at[1])}{game.areas[at[2]] ? ` · ${game.areas[at[2]]}` : ''}{busy && state === 'shown' ? ' · loading' : ''}</output>
      <p class="walk-help">Drag to move, right-drag to turn, scroll to zoom. Or W A S D, Q E, R F. Double-click goes there.</p>
    </div>
  );
});
