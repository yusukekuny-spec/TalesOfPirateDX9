/** 3D preview of a creature, or of an item on a character. The viewer is loaded when the first one is shown. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Being, Item } from './types.ts';
import { BODIES, Choice } from './ui.tsx';
import type { Viewer } from './viewer/main.ts';

let loading: Promise<Viewer> | null = null;
export function viewer(): Promise<Viewer> {
  loading ??= new Promise<Viewer>((done, fail) => {
    const s = document.createElement('script');
    s.src = 'viewer.js';
    s.onload = () => { const v = window.WikiViewer; if (v) v.prepare().then(() => done(v), fail); else fail(new Error('the viewer did not start')); };
    s.onerror = () => fail(new Error('viewer.js is missing'));
    document.head.append(s);
  });
  return loading;
}
const POSES: Record<number, string> = { 1: 'Stand', 4: 'Ready', 5: 'Walk', 6: 'Run', 7: 'Attack 1', 8: 'Attack 2', 9: 'Attack 3', 17: 'Die' };
type Kind = { being: number } | { item: number; who: number[] } | { effect: number };

/** Items that may be seen: worn ones, hair, pets and mounts. */
const visible = (i: Item) => i.slots.length > 0 || i.type === 28 || i.type === 59;

export function Model({ being, item }: { being?: Being; item?: Item }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    let here = true;
    setKind(null);
    setFailed('');
    if (item && !visible(item)) return;
    viewer().then((v) => {
      if (!here) return;
      if (being) setKind(v.hasBeing(being.id) ? { being: being.id } : null);
      else if (item!.type === 90) setKind(v.hasBeing(item!.effect) ? { being: item!.effect } : null);
      else if (item!.type === 59) setKind(v.hasEffect(item!.effect) ? { effect: item!.effect } : null);
      else {
        const who = v.wearers(item!.id);
        setKind(who.length ? { item: item!.id, who } : null);
      }
    }, () => here && setFailed('The 3D files are missing. Start the wiki with start.sh to build them.'));
    return () => { here = false; };
  }, [being?.id, item?.id]);
  if (failed) return <p class="fog">{failed}</p>;
  return kind ? <View key={JSON.stringify(kind)} kind={kind} name={(being ?? item)!.name} /> : null;
}

function View({ kind, name }: { kind: Kind; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ReturnType<Viewer['stage']> | null>(null);
  const [who, setWho] = useState('who' in kind ? kind.who[0] : 0);
  const [poses, setPoses] = useState<number[]>([]);
  const [state, setState] = useState<'loading' | 'shown' | 'failed' | 'no3d'>('loading');
  useEffect(() => {
    let here = true;
    void viewer().then((v) => {
      if (!here) return;
      try { stage.current = v.stage(canvas.current!); } catch { setState('no3d'); }
    }).then(() => { if (here) void show(who); });
    return () => { here = false; stage.current?.dispose(); stage.current = null; };
  }, []);
  async function show(w: number) {
    const s = stage.current;
    if (!s) return;
    try {
      const got = await ('being' in kind ? s.being(kind.being) : 'effect' in kind ? s.effect(kind.effect) : s.item(kind.item, w));
      if (stage.current !== s) return;
      setPoses(got?.poses ?? []);
      setState(got ? 'shown' : 'failed');
    } catch { if (stage.current === s) setState('failed'); }
  }
  return (
    <figure class="model">
      <div class="model-box" data-state={state}>
        <canvas ref={canvas} aria-label={`3D model of ${name}. Drag to turn it, scroll to zoom.`} role="img" />
        {state === 'loading' ? <p>Loading the model…</p> : state === 'failed' ? <p>This model could not be read.</p> : state === 'no3d' ? <p>This browser cannot show 3D. Turn on hardware acceleration in its settings.</p> : null}
      </div>
      <div class="row">
        {'who' in kind && kind.who.length > 1 ? <Choice label="Character" value={who} options={kind.who.map((w) => ({ value: w, name: BODIES[w] }))} onChange={(w) => { setWho(w); void show(w); }} /> : null}
        {poses.length > 1 ? <div class="choice">{poses.map((p) => <button key={p} type="button" onClick={() => stage.current?.play(p)}>{POSES[p]}</button>)}</div> : null}
      </div>
    </figure>
  );
}
