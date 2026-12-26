/** The maps: a list, and a picture to drag and zoom with everything that stands on it. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { beings, game, GATHER, links, maps, npcs } from './game.ts';
import { go, replace, useKept, type Route } from './router.ts';
import type { GameMap } from './types.ts';
import { BeingLink, Facts, finder, ItemLink, mapName, Page, percent, plural, Section, span, Table, time, whole } from './ui.tsx';
import { services } from './beings.tsx';
import { Walk, type WalkHandle } from './walk.tsx';

const WEATHER: Record<number, string> = { 9: 'Thunderstorm', 10: 'Fog', 11: 'Tornado' };
type Layer = 'npc' | 'monster' | 'gather' | 'portal' | 'berth' | 'find' | 'weather' | 'area';
export const LAYERS: { key: Layer; name: string; colour: string }[] = [
  { key: 'npc', name: 'NPCs', colour: '#e6b04c' }, { key: 'monster', name: 'Monsters', colour: '#f2705c' }, { key: 'gather', name: 'Trees, ore, fish', colour: '#6fd08f' },
  { key: 'portal', name: 'Portals', colour: '#6db7ff' }, { key: 'berth', name: 'Harbors', colour: '#4fd8d2' }, { key: 'find', name: 'Things to collect', colour: '#d59bf2' },
  { key: 'weather', name: 'Weather', colour: '#c4d0d6' }, { key: 'area', name: 'Area names', colour: '#efe7d3' },
];
const COLOUR = Object.fromEntries(LAYERS.map((l) => [l.key, l.colour])) as Record<Layer, string>;

export interface Mark {
  layer: Layer;
  x: number;
  y: number;
  name: string;
  /** Box of an area in which creatures appear. */
  box?: [number, number, number, number];
  being?: number;
  npc?: number;
  index?: number;
}

export function marksOf(m: GameMap): Mark[] {
  const out: Mark[] = [];
  const layer = (b: number): Layer => (GATHER.has(beings.get(b)?.kind ?? 0) ? 'gather' : 'monster');
  m.zones.forEach((z, index) => {
    const own = z.beings.map(([b]) => b);
    if (!own.length) return;
    out.push({
      layer: own.every((b) => layer(b) === 'gather') ? 'gather' : 'monster', x: (z.x1 + z.x2) / 2, y: (z.y1 + z.y2) / 2, box: [z.x1, z.y1, z.x2, z.y2], index,
      name: [...new Set(own.map((b) => beings.get(b)?.name ?? ''))].join(', '),
    });
  });
  m.spawns.forEach(([b, x, y], index) => out.push({ layer: layer(b), x, y, being: b, index, name: beings.get(b)?.name ?? '' }));
  m.weather.forEach((w, index) => out.push({ layer: 'weather', x: w.x, y: w.y, box: [w.x - w.w / 2, w.y - w.h / 2, w.x + w.w / 2, w.y + w.h / 2], index, name: WEATHER[w.kind] ?? 'Weather' }));
  m.finds.forEach((f, index) => out.push({ layer: 'find', x: f.x, y: f.y, being: f.being, index, name: f.name }));
  m.berths.forEach((b, index) => out.push({ layer: 'berth', x: b.x, y: b.y, index, name: b.berth || b.name }));
  m.portals.forEach((p, index) => out.push({ layer: 'portal', x: p.x, y: p.y, index, name: p.name || `To ${mapName(p.to)}` }));
  for (const n of game.npcs) if (n.map === m.id) out.push({ layer: 'npc', x: n.x, y: n.y, npc: n.id, name: n.name });
  return out;
}

interface View { x: number; y: number; zoom: number }
const pictures = new Map<string, HTMLImageElement>();
function picture(src: string, ready: () => void): HTMLImageElement | null {
  let img = pictures.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    pictures.set(src, img);
    if (pictures.size > 260) pictures.delete(pictures.keys().next().value!);
  }
  if (img.complete) return img.naturalWidth ? img : null;
  img.addEventListener('load', ready, { once: true });
  return null;
}

export function MapPage({ route }: { route: Route }) {
  const m = maps.get(route.id);
  return m ? <MapView key={m.id} map={m} query={route.query} /> : <Page title="Map not found"><p>There is no map called {route.id}. <a href="#/maps">All maps</a></p></Page>;
}

function MapView({ map: m, query }: { map: GameMap; query: URLSearchParams }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = useMemo(() => marksOf(m), [m]);
  const [hidden, setHidden] = useKept<Layer[]>('map.hidden', []);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Mark | null>(null);
  const [near, setNear] = useState<{ mark: Mark; left: number; top: number } | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const show = Number(query.get('show')) || 0;
  const [px, py] = [Number(query.get('x')), Number(query.get('y'))];
  const pointed = query.has('x') && query.has('y');
  const view = useRef<View>({ x: m.width / 2, y: m.height / 2, zoom: 0 });
  const frame = useRef(0);

  const has = (k: Mark) => (show && (k.being === show || (k.layer !== 'weather' && k.layer !== 'portal' && k.box && k.index !== undefined && m.zones[k.index]?.beings.some(([b]) => b === show))));
  const shown = useMemo(() => all.filter((k) => (show ? has(k) || (k.layer !== 'monster' && k.layer !== 'gather' && !hidden.includes(k.layer)) : !hidden.includes(k.layer))), [all, hidden, show]);
  const deep = query.get('view') === '3d';
  const walk = useRef<WalkHandle | null>(null);
  const live = useRef({ shown, picked, show, pointed, px, py, areas: !hidden.includes('area') });
  live.current = { shown, picked, show, pointed, px, py, areas: !hidden.includes('area') };

  const least = () => {
    const c = canvas.current!;
    return Math.min(c.clientWidth / m.width, c.clientHeight / m.height) * 0.95;
  };
  const clamp = (v: View): View => ({ zoom: Math.min(12, Math.max(least(), v.zoom)), x: Math.min(m.width, Math.max(0, v.x)), y: Math.min(m.height, Math.max(0, v.y)) });
  const redraw = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  };
  const look = (v: Partial<View>) => {
    view.current = clamp({ ...view.current, ...v });
    redraw();
  };

  function draw() {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const ratio = devicePixelRatio || 1;
    const [w, h] = [c.clientWidth, c.clientHeight];
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#1b3f75';
    g.fillRect(0, 0, w, h);
    const v = view.current;
    const sx = (x: number) => (x - v.x) * v.zoom + w / 2;
    const sy = (y: number) => (y - v.y) * v.zoom + h / 2;
    const now = live.current;
    const p = m.picture;
    if (p) {
      // The level whose pixels come closest to the screen's; coarser ones below it fill gaps while tiles load.
      const best = Math.min(p.levels - 1, Math.max(0, Math.floor(Math.log2(p.size / (v.zoom * ratio)) + 0.35)));
      for (let level = p.levels - 1; level >= best; level--) {
        if (level !== best && level !== p.levels - 1) continue;
        const side = (512 * 2 ** level) / p.size;
        for (let ty = Math.max(0, Math.floor((v.y - h / 2 / v.zoom - p.top) / side)); ty * side + p.top < v.y + h / 2 / v.zoom; ty++) {
          for (let tx = Math.max(0, Math.floor((v.x - w / 2 / v.zoom - p.left) / side)); tx * side + p.left < v.x + w / 2 / v.zoom; tx++) {
            const key = `${level}_${tx}_${ty}`;
            if (!tiles.has(key)) continue;
            const img = picture(`map/${m.id}/${key}.webp`, redraw);
            if (!img) continue;
            const scale = (2 ** level / p.size) * v.zoom;
            const [left, top] = [sx(tx * side + p.left), sy(ty * side + p.top)];
            g.drawImage(img, left, top, img.naturalWidth * scale + 0.5, img.naturalHeight * scale + 0.5);
          }
        }
      }
    } else {
      g.strokeStyle = 'rgba(166,185,192,.18)';
      g.beginPath();
      for (let x = 0; x <= m.width; x += 50) { g.moveTo(sx(x), sy(0)); g.lineTo(sx(x), sy(m.height)); }
      for (let y = 0; y <= m.height; y += 50) { g.moveTo(sx(0), sy(y)); g.lineTo(sx(m.width), sy(y)); }
      g.stroke();
    }
    const label = (s: string, x: number, y: number, colour: string, size = 12) => {
      g.font = `600 ${size}px "Segoe UI", "Noto Sans", sans-serif`;
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(8,16,22,.85)';
      g.strokeText(s, x, y);
      g.fillStyle = colour;
      g.fillText(s, x, y);
    };
    const taken: [number, number, number, number][] = [];
    const room = (x: number, y: number, s: string, size = 12) => {
      const half = s.length * size * 0.29;
      const box: [number, number, number, number] = [x - half, y - size, x + half, y + 3];
      if (box[2] < 0 || box[0] > w || box[3] < 0 || box[1] > h || taken.some((t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1])) return false;
      taken.push(box);
      return true;
    };
    for (const k of now.shown) {
      if (!k.box) continue;
      const [l, t, r, b] = [sx(k.box[0]), sy(k.box[1]), sx(k.box[2]), sy(k.box[3])];
      if (r < 0 || l > w || b < 0 || t > h) continue;
      const strong = now.show || k === now.picked;
      g.fillStyle = `${COLOUR[k.layer]}${strong ? '3a' : v.zoom < 0.5 ? '00' : '14'}`;
      g.strokeStyle = `${COLOUR[k.layer]}${strong ? 'ff' : v.zoom < 0.5 ? '40' : '88'}`;
      g.lineWidth = strong ? 2 : 1;
      g.fillRect(l, t, r - l, b - t);
      g.strokeRect(l, t, r - l, b - t);
    }
    const dot = Math.min(6, Math.max(2.2, v.zoom * 1.3));
    for (const k of now.shown) {
      if (k.box) continue;
      const [x, y] = [sx(k.x), sy(k.y)];
      if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;
      const crowd = k.layer === 'monster' || k.layer === 'gather';
      g.beginPath();
      if (k.layer === 'portal') {
        g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.closePath();
      } else g.arc(x, y, crowd && !now.show ? dot * 0.8 : Math.max(4, dot), 0, 7);
      g.fillStyle = COLOUR[k.layer];
      g.strokeStyle = '#08141b';
      g.lineWidth = 1.2;
      g.fill();
      g.stroke();
    }
    // Names, the important ones first; each only where it has room.
    for (const layer of ['portal', 'berth', 'npc', 'find', 'monster', 'gather', 'weather'] as Layer[]) {
      const from = { portal: 0.25, berth: 0.25, npc: 2, find: 3, monster: 2.5, gather: 3.5, weather: 1, area: 0 }[layer];
      if (v.zoom < from && !(now.show && (layer === 'monster' || layer === 'gather'))) continue;
      const said = new Set<string>();
      for (const k of now.shown) {
        if (k.layer !== layer) continue;
        const [x, y] = [sx(k.x), k.box ? sy(k.y) : sy(k.y) - 9];
        if (x < 0 || x > w || y < 0 || y > h) continue;
        // A herd of the same creature gets its name once per part of the screen.
        const herd = `${k.name}${Math.floor(x / 150)}${Math.floor(y / 110)}`;
        if ((layer === 'monster' || layer === 'gather') && said.has(herd)) continue;
        const name = now.show && k.box && k.layer !== 'weather' ? (beings.get(now.show)?.name ?? k.name) : k.name;
        const s = name.length > 44 ? `${name.slice(0, 42)}…` : name;
        if (room(x, y, s)) { label(s, x, y, COLOUR[layer]); said.add(herd); }
      }
    }
    if (now.areas) {
      const list = [...m.areas].sort((a, b) => b[3] - a[3]);
      for (const [id, x, y, size] of list) {
        const name = game.areas[id];
        if (name && Math.sqrt(size) * v.zoom > 26 && v.zoom < 5 && room(sx(x), sy(y), name, 14)) label(name, sx(x), sy(y), '#efe7d3', 14);
      }
    }
    const ring = (x: number, y: number) => {
      g.beginPath(); g.arc(sx(x), sy(y), 13, 0, 7); g.lineWidth = 4; g.strokeStyle = '#08141b'; g.stroke(); g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke();
    };
    if (now.pointed) ring(now.px, now.py);
    if (now.picked && !now.picked.box) ring(now.picked.x, now.picked.y);
  }
  const tiles = useMemo(() => new Set(m.picture?.tiles ?? []), [m]);

  // First look, and again whenever a link points somewhere else on this map.
  useEffect(() => {
    const own = all.filter(has);
    if (deep) return;
    if (pointed) view.current = clamp({ x: px, y: py, zoom: Math.max(view.current.zoom, 3) });
    else if (own.length) {
      const xs = own.flatMap((k) => (k.box ? [k.box[0], k.box[2]] : [k.x]));
      const ys = own.flatMap((k) => (k.box ? [k.box[1], k.box[3]] : [k.y]));
      const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const c = canvas.current!;
      view.current = clamp({ x: (l + r) / 2, y: (t + b) / 2, zoom: Math.min(5, c.clientWidth / (r - l + 60), c.clientHeight / (b - t + 60)) });
    } else if (!view.current.zoom) {
      view.current = clamp({ x: m.width / 2, y: m.height / 2, zoom: 0 });
    }
    const mark = query.get('mark');
    if (mark?.startsWith('npc:')) setPicked(all.find((k) => k.npc === Number(mark.slice(4))) ?? null);
    redraw();
  }, [px, py, pointed, show, query.get('mark')]);
  useEffect(redraw, [shown, picked]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const size = new ResizeObserver(redraw);
    size.observe(c);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.offsetX, e.offsetY, 1.0018 ** -(e.deltaMode ? e.deltaY * 30 : e.deltaY));
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => { size.disconnect(); c.removeEventListener('wheel', wheel); cancelAnimationFrame(frame.current); };
  }, [deep]);

  function zoomAt(left: number, top: number, by: number) {
    const c = canvas.current!;
    const v = view.current;
    const zoom = clamp({ ...v, zoom: v.zoom * by }).zoom;
    const [dx, dy] = [left - c.clientWidth / 2, top - c.clientHeight / 2];
    look({ zoom, x: v.x + dx / v.zoom - dx / zoom, y: v.y + dy / v.zoom - dy / zoom });
  }
  const at = (left: number, top: number): [number, number] => {
    const c = canvas.current!;
    return [view.current.x + (left - c.clientWidth / 2) / view.current.zoom, view.current.y + (top - c.clientHeight / 2) / view.current.zoom];
  };
  /** The closest mark under the pointer; areas only when no single thing is there. */
  const under = (left: number, top: number): Mark | null => {
    const [x, y] = at(left, top);
    let best: Mark | null = null;
    let far = 11 / view.current.zoom;
    for (const k of live.current.shown) {
      if (k.box) continue;
      const d = Math.hypot(k.x - x, k.y - y) - (k.layer === 'npc' ? 1 / view.current.zoom : 0);
      if (d <= far) { far = d; best = k; }
    }
    if (best) return best;
    let small = Infinity;
    for (const k of live.current.shown) {
      if (!k.box || x < k.box[0] || x > k.box[2] || y < k.box[1] || y > k.box[3]) continue;
      const size = (k.box[2] - k.box[0]) * (k.box[3] - k.box[1]);
      if (size < small) { small = size; best = k; }
    }
    return best;
  };
  /** Where the walk begins: at the thing that is chosen, at the place that is pointed at, in the middle of the picture, or where most NPCs are. */
  const start = (): [number, number] => {
    if (picked && !picked.box) return [picked.x, picked.y];
    if (pointed) return [px, py];
    const own = show ? all.filter(has)[0] : undefined;
    if (own) return [own.x, own.y];
    const v = view.current;
    if (v.zoom > least0.current * 1.05) return [v.x, v.y];
    const people = all.filter((k) => k.layer === 'npc');
    const count = (k: Mark) => people.filter((o) => Math.hypot(o.x - k.x, o.y - k.y) < 60).length;
    const best = people.map((k) => ({ k, n: count(k) })).sort((a, b) => b.n - a.n)[0]?.k ?? all.find((k) => k.layer === 'monster') ?? { x: m.width / 2, y: m.height / 2 };
    return [best.x, best.y];
  };
  const least0 = useRef(0);
  const turn = (on: boolean) => {
    if (on) {
      least0.current = least();
      const [x, y] = start();
      go(`#/map/${m.id}?view=3d&x=${Math.round(x)}&y=${Math.round(y)}`);
    } else {
      const [x, y] = walk.current?.place() ?? [px, py];
      view.current = { x, y, zoom: 3 };
      go(`#/map/${m.id}?x=${Math.round(x)}&y=${Math.round(y)}`);
    }
  };
  /** Shows a thing of the list, on the picture or on the walk. */
  const visit = (x: { mark: Mark; being: number }) => {
    if (deep) {
      setPicked(x.mark);
      walk.current?.look(x.mark.x, x.mark.y);
    } else if (x.being) go(`#/map/${m.id}?show=${x.being}`);
    else {
      setPicked(x.mark);
      look({ x: x.mark.x, y: x.mark.y, zoom: Math.max(3, view.current.zoom) });
      replace(`#/map/${m.id}`);
    }
  };
  const drag = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);

  const list = useMemo(() => {
    const find = finder(text);
    const out = new Map<string, { mark: Mark; count: number; level: number; being: number }>();
    for (const k of all) {
      if (k.layer === 'weather') continue;
      const own = k.box ? m.zones[k.index!].beings.map(([b, n]) => ({ b, n })) : [{ b: k.being ?? 0, n: 1 }];
      for (const { b, n } of own) {
        const name = b && k.layer !== 'find' ? (beings.get(b)?.name ?? '') : k.name;
        if (!find(name, b || k.npc)) continue;
        const key = k.npc ? `npc${k.npc}` : b && k.layer !== 'find' ? `b${b}` : `${k.layer}${name}`;
        const old = out.get(key);
        if (old) old.count += n;
        else out.set(key, { mark: k, count: n, level: b ? (beings.get(b)?.level ?? 0) : 0, being: k.layer === 'find' ? 0 : b });
      }
    }
    return [...out.values()];
  }, [all, text]);
  const groups: [string, Layer][] = [['Monsters', 'monster'], ['NPCs', 'npc'], ['Trees, ore, fish', 'gather'], ['Portals', 'portal'], ['Harbors', 'berth'], ['Things to collect', 'find']];
  const realm = (x: (typeof list)[number]): Layer => (x.being ? (GATHER.has(beings.get(x.being)?.kind ?? 0) ? 'gather' : 'monster') : x.mark.layer);
  const [open, setOpen] = useKept<string>('map.group', 'monster');

  return (
    <Page title={m.name} star={`map:${m.id}`} sub={<>{m.on ? 'Open on this server' : 'Switched off in the server’s settings'} · {m.width} × {m.height} · {m.id}{m.picture ? '' : ' · the game has no picture of this map'}</>}>
      <div class="map-box">
        <div class="map-stage">
          {deep ? <Walk ref={walk} map={m} marks={all} x={px} y={py} hidden={hidden} onPick={setPicked} onFlat={() => turn(false)} /> : <>
          <canvas
            ref={canvas} tabIndex={0} role="img" aria-label={`Map of ${m.name}. Arrow keys move it, plus and minus zoom.`}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); if (!drag.current.size) moved.current = 0; drag.current.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); setNear(null); }}
            onPointerMove={(e) => {
              const held = drag.current.get(e.pointerId);
              const [x, y] = at(e.offsetX, e.offsetY);
              setCursor([x, y]);
              if (!held) {
                const k = under(e.offsetX, e.offsetY);
                setNear(k ? { mark: k, left: e.offsetX, top: e.offsetY } : null);
                return;
              }
              const other = [...drag.current].find(([id]) => id !== e.pointerId)?.[1];
              const [dx, dy] = [e.offsetX - held.x, e.offsetY - held.y];
              moved.current += Math.abs(dx) + Math.abs(dy);
              if (other) {
                const before = Math.hypot(held.x - other.x, held.y - other.y);
                const after = Math.hypot(e.offsetX - other.x, e.offsetY - other.y);
                look({ x: view.current.x - dx / 2 / view.current.zoom, y: view.current.y - dy / 2 / view.current.zoom });
                if (before > 10) zoomAt((e.offsetX + other.x) / 2, (e.offsetY + other.y) / 2, after / before);
              } else look({ x: view.current.x - dx / view.current.zoom, y: view.current.y - dy / view.current.zoom });
              held.x = e.offsetX;
              held.y = e.offsetY;
            }}
            onPointerUp={(e) => { drag.current.delete(e.pointerId); if (moved.current < 5) setPicked(under(e.offsetX, e.offsetY)); }}
            onPointerCancel={(e) => drag.current.delete(e.pointerId)}
            onPointerLeave={() => { setNear(null); setCursor(null); }}
            onDblClick={(e) => zoomAt(e.offsetX, e.offsetY, 2)}
            onKeyDown={(e) => {
              const step = 80 / view.current.zoom;
              const move: Record<string, Partial<View>> = { ArrowLeft: { x: view.current.x - step }, ArrowRight: { x: view.current.x + step }, ArrowUp: { y: view.current.y - step }, ArrowDown: { y: view.current.y + step }, '+': { zoom: view.current.zoom * 1.5 }, '=': { zoom: view.current.zoom * 1.5 }, '-': { zoom: view.current.zoom / 1.5 } };
              if (!move[e.key]) return;
              e.preventDefault();
              look(move[e.key]);
            }}
          />
          <div class="map-tools">
            <button type="button" aria-label="Zoom in" onClick={() => look({ zoom: view.current.zoom * 1.6 })}>+</button>
            <button type="button" aria-label="Zoom out" onClick={() => look({ zoom: view.current.zoom / 1.6 })}>−</button>
            <button type="button" onClick={() => look({ zoom: 0, x: m.width / 2, y: m.height / 2 })}>Whole map</button>
            <button type="button" class="main" onClick={() => turn(true)}>Walk in 3D</button>
          </div>
          {cursor ? <output class="map-at">{Math.max(0, Math.floor(cursor[0]))}, {Math.max(0, Math.floor(cursor[1]))}</output> : null}
          </>}
          {near && !deep && near.mark !== picked ? <div class="map-tip" style={{ left: `${near.left + 14}px`, top: `${near.top + 14}px` }}>{near.mark.name}</div> : null}
          {picked ? <div class="map-card"><button type="button" class="close" aria-label="Close" onClick={() => setPicked(null)}>×</button><Card m={m} k={picked} /></div> : null}
        </div>
        <aside class="map-side">
          {show ? <p class="map-only">Only <BeingLink id={show} /> <button type="button" onClick={() => go(`#/map/${m.id}`)}>Show everything</button></p> : null}
          <fieldset class="layers">
            <legend>Show</legend>
            {LAYERS.filter((l) => !deep || (l.key !== 'area' && l.key !== 'weather')).filter((l) => (l.key === 'area' ? m.areas.length : all.some((k) => k.layer === l.key))).map((l) => (
              <label key={l.key}><input type="checkbox" checked={!hidden.includes(l.key)} onChange={() => setHidden(hidden.includes(l.key) ? hidden.filter((h) => h !== l.key) : [...hidden, l.key])} /><i style={{ background: l.colour }} />{l.name}</label>
            ))}
          </fieldset>
          <label class="field"><span>Find on this map</span><input type="search" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
          <div class="map-list">
            {groups.map(([name, layer]) => {
              const own = list.filter((x) => realm(x) === layer).sort((a, b) => (layer === 'npc' ? a.mark.name.localeCompare(b.mark.name) : a.level - b.level));
              if (!own.length) return null;
              const unfolded = text !== '' || open === layer;
              return (
                <div key={layer}>
                  <button type="button" class="fold" aria-expanded={unfolded} onClick={() => setOpen(open === layer ? '' : layer)}>{name} <small>{own.length}</small></button>
                  {unfolded ? (
                    <ul>
                      {own.map((x, i) => (
                        <li key={i}>
                          <button type="button" aria-pressed={x.being > 0 && x.being === show} onClick={() => visit(x)}>
                            {x.being ? beings.get(x.being)!.name : x.mark.name}{x.level ? <small> Lv {x.level}</small> : null}{x.count > 1 ? <small class="n">{whole(x.count)}</small> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
      <Gate m={m} />
      {m.rules.length ? <Section title="Rules here"><ul class="lines">{m.rules.map((r) => <li key={r}>{r}</li>)}</ul></Section> : null}
    </Page>
  );
}

function Card({ m, k }: { m: GameMap; k: Mark }) {
  const where = <small class="fog">{Math.floor(k.x)}, {Math.floor(k.y)}</small>;
  if (k.npc) {
    const n = npcs.get(k.npc)!;
    return <><h3><a href={`#/npc/${n.id}`}>{n.name}</a></h3><p>{services(n).join(', ') || 'Only talks'}</p>{where}</>;
  }
  if (k.layer === 'weather') return <><h3>{k.name}</h3><p>Corals can be charged here at sea.</p>{where}</>;
  if (k.layer === 'portal') {
    const p = m.portals[k.index!];
    return <><h3>{k.name}</h3><p>Leads to <a href={`#/map/${p.to}?x=${Math.round(p.tx)}&y=${Math.round(p.ty)}`}>{mapName(p.to)} {Math.floor(p.tx)}, {Math.floor(p.ty)}</a></p>{where}</>;
  }
  if (k.layer === 'berth') return <><h3>{k.name}</h3><p>Ships land here.</p>{where}</>;
  if (k.layer === 'find') {
    const f = m.finds[k.index!];
    return <><h3>{f.name}</h3><p>{f.item ? <>Gives <ItemLink id={f.item} count={f.count} />, back after {time(f.seconds)}</> : 'Belongs to a quest'}</p>{where}</>;
  }
  if (k.box) {
    const z = m.zones[k.index!];
    return <><h3>{z.name || 'Spawn area'}</h3><ul class="lines">{z.beings.map(([b, n, s], i) => <li key={i}>{n} × <BeingLink id={b} /> <small class="fog">back after {time(s)}</small></li>)}</ul><small class="fog">{z.x1}, {z.y1} to {z.x2}, {z.y2}</small></>;
  }
  const b = beings.get(k.being!)!;
  const s = m.spawns[k.index!];
  return (
    <>
      <h3><BeingLink id={b.id} /></h3>
      <p>Back after {time(Math.round(s[3]))}. <a href={`#/map/${m.id}?show=${b.id}`}>Show only this one</a></p>
      {b.drops.length ? <ul class="lines">{[...b.drops].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([i, c]) => <li key={i}><b class="chance">{percent(c)}</b> <ItemLink id={i} size={20} /></li>)}</ul> : null}
      {where}
    </>
  );
}

function Gate({ m }: { m: GameMap }) {
  const g = m.gate;
  if (!g) return null;
  return (
    <Section title="Getting in">
      <Facts list={[
        g.from ? ['Entrance on', mapName(g.from)] : null,
        g.at.length > 0 && [g.at.length > 1 ? 'At one of these places' : 'At', g.at.map(([x, y], i) => <span key={i}>{i ? '; ' : ''}<a class="spot" href={`#/map/${g.from}?x=${x}&y=${y}`}>{x}, {y}</a></span>)],
        g.hours.length > 0 && ['Opens at', `${g.hours.map((h) => `${h}:00`).join(', ')} (server time)`],
        g.every ? ['Opens every', g.every] : null,
        g.open ? ['Entrance stays for', g.open] : null,
        g.close ? ['Map closes after', g.close] : null,
        g.levels && ['Levels', span(g.levels)],
        g.item > 0 && ['Needs', <ItemLink id={g.item} />],
      ]} />
      {g.notes.length ? <ul class="lines">{g.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
    </Section>
  );
}

export function MapList() {
  const rows = game.maps.map((m) => ({ m, npcs: game.npcs.filter((n) => n.map === m.id).length, kinds: [...links.places.values()].filter((p) => p.some((x) => x.map === m.id)).length }));
  const levels = (m: GameMap) => {
    const ids = new Set([...m.spawns.map((s) => s[0]), ...m.zones.flatMap((z) => z.beings.map((b) => b[0]))]);
    const l = [...ids].map((b) => beings.get(b)).filter((b) => b?.kind === 5).map((b) => b!.level);
    return l.length ? ([Math.min(...l), Math.max(...l)] as [number, number]) : null;
  };
  return (
    <Page title="Maps" sub={`${plural(rows.length, 'map')}, ${rows.filter((r) => r.m.on).length} of them open on this server`}>
      <Table
        id="maps" rows={rows} start="name" rowKey={(r) => r.m.id} columns={[
          { key: 'name', name: 'Map', show: (r) => <a class="thing" href={`#/map/${r.m.id}`}>{r.m.picture ? <img class="map-thumb" src={`map/${r.m.id}/${r.m.picture.levels - 1}_0_0.webp`} alt="" loading="lazy" /> : <span class="map-thumb" />}{r.m.name}</a>, sort: (r) => r.m.name },
          { key: 'on', name: 'Open', show: (r) => (r.m.on ? 'Yes' : 'Switched off'), sort: (r) => (r.m.on ? 0 : 1) },
          { key: 'lv', name: 'Monster levels', num: true, show: (r) => { const l = levels(r.m); return l ? span(l) : ''; }, sort: (r) => levels(r.m)?.[0] ?? 999 },
          { key: 'npcs', name: 'NPCs', num: true, show: (r) => r.npcs || '', sort: (r) => r.npcs },
          { key: 'kinds', name: 'Kinds of creatures', num: true, show: (r) => r.kinds || '', sort: (r) => r.kinds },
          { key: 'gate', name: 'Way in', show: (r) => (r.m.gate ? <>from {mapName(r.m.gate.from)}{r.m.gate.levels ? `, level ${span(r.m.gate.levels)}` : ''}</> : ''), sort: (r) => r.m.gate?.from ?? '' },
          { key: 'size', name: 'Size', num: true, show: (r) => `${r.m.width} × ${r.m.height}`, sort: (r) => r.m.width * r.m.height },
        ]}
      />
    </Page>
  );
}
