// The film. A click selects what lies under it, dragging moves it, and the free area shows what the app of this place covers.
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { ALSO, PLACES } from '../checks/places.ts';
import type { Box } from '../engine/seen.ts';
import { SIZE, type BrandKit, type Format } from '../engine/types.ts';
import { onTick, pause, select, toggle } from './clock.ts';
import { boxOf, canvas, fit, grip, hit, type Grip, type Hit } from './film.ts';
import { placeName } from './ops.ts';
import { Button, Choice, Head, Icon, IconButton } from './parts.tsx';
import { get, hold, letGo, openFile, release, say, set, useStore } from './store.ts';
import { PlayButton, Time } from './transport.tsx';

/** The parts of the picture that nothing covers. A wide film also keeps the distance that the brand kit wants. */
function freeBoxes(id: string | undefined, format: Format, brand: BrandKit): Box[] {
  const place = id ? PLACES[id] : undefined; if (!place) return [];
  const { w, h } = SIZE[format], x = format === 'wide' ? brand.rules.safe.x : 0, y = format === 'wide' ? brand.rules.safe.y : 0;
  return [place.safe, ...(ALSO[id!] ?? [])].map((s): Box => [Math.max(s.left, x), Math.max(s.top, y), w - Math.max(s.right, x), h - Math.max(s.bottom, y)]);
}

/** Moves a box a little further, so that it stands exactly in the middle or at the edge of the free area. Gives back the way and the lines to show. */
function snap([l, t, r, b]: Box, dx: number, dy: number, free: Box[], near: number, { w, h }: { w: number; h: number }): { dx: number; dy: number; x: number | null; y: number | null } {
  const pull = (list: [edge: number, line: number][]) => list.reduce<{ way: number; line: number | null }>((a, [edge, line]) => (Math.abs(line - edge) < Math.abs(a.way) ? { way: line - edge, line } : a), { way: near, line: null });
  const x = pull([[(l + r) / 2 + dx, w / 2], ...free.flatMap(f => [[l + dx, f[0]], [r + dx, f[2]]] as [number, number][])]);
  const y = pull([[(t + b) / 2 + dy, h / 2], ...free.flatMap(f => [[t + dy, f[1]], [b + dy, f[3]]] as [number, number][])]);
  return { dx: dx + (x.line === null ? 0 : x.way), dy: dy + (y.line === null ? 0 : y.way), x: x.line, y: y.line };
}

export function Stage({ edit }: { edit: boolean }) {
  const scenes = useStore(s => s.script.scenes), format = useStore(s => s.format), large = useStore(s => s.large), scene = useStore(s => s.scene), i = scenes.findIndex(s => s.id === scene);
  const languages = useStore(s => s.script.languages), lang = useStore(s => s.lang), free = useStore(s => s.free), place = useStore(s => s.state!.brief.places[s.format]);
  const grow = () => { set({ large: !large }); if (large) void document.exitFullscreen?.().catch(() => {}); else void document.documentElement.requestFullscreen?.().catch(() => { /* not allowed inside of VS Code, then it fills the window */ }); };
  useEffect(() => { const off = () => { if (!document.fullscreenElement && get().large) set({ large: false }); }; document.addEventListener('fullscreenchange', off); return () => document.removeEventListener('fullscreenchange', off); }, []);
  return (
    <section className="stage" aria-label="Stage" data-format={format}>
      <Head title="Stage" fact={`Scene ${i + 1} of ${scenes.length}`}>
        <Choice label="Format" value={format} options={[['tall', 'Tall', '1080 x 1920'], ['wide', 'Wide', '1920 x 1080']]} onChange={f => set({ format: f })} />
        {languages.length > 1 && <select aria-label="Language" value={lang} onChange={e => set({ lang: e.target.value })}>{languages.map(l => <option key={l}>{l}</option>)}</select>}
        {place && <IconButton icon="free" label={`Show what ${placeName(place)} covers`} on={free} onClick={() => set({ free: !free })} />}
        <IconButton icon={large ? 'small' : 'full'} label={large ? 'Back to the studio' : 'Only the film'} onClick={grow} />
      </Head>
      <div className="room"><Picture edit={edit && !large} place={free ? place : undefined} /></div>
      {large && <div className="show"><PlayButton /><Time /></div>}
    </section>
  );
}

const nameOfMove = (id: string): string | undefined => get().edit.moves.find(m => m.id === id)?.name;
interface Drag { x: number; y: number; hit: Hit; grip: Grip | null; at: { x: number; y: number }; moving: boolean }

function Picture({ edit, place }: { edit: boolean; place: string | undefined }) {
  const frame = useRef<HTMLDivElement>(null), outline = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null), moved = useRef<{ dx: number; dy: number } | null>(null);
  const format = useStore(s => s.format), brand = useStore(s => s.state!.brand), selected = useStore(s => s.selected), id = useStore(s => s.film!.id), playing = useStore(s => s.playing), issue = useStore(s => s.issue);
  const [over, setOver] = useState<Hit | null>(null), [lines, setLines] = useState<{ x: number | null; y: number | null }>({ x: null, y: null }), size = SIZE[format];

  useLayoutEffect(() => {
    const el = frame.current!; el.prepend(canvas); const o = new ResizeObserver(() => fit(el.clientWidth)); o.observe(el);
    return () => o.disconnect();
  }, []);

  // The outline of what is selected. Measuring draws the picture a few times, so it waits until the film stands still for a moment.
  useEffect(() => {
    let timer = 0, cost = 0, box: Box | null = null; const el = outline.current!;
    const show = (b: Box | null) => { if (el.hidden !== !b) el.hidden = !b; if (b) Object.assign(el.style, { left: `${b[0] / size.w * 100}%`, top: `${b[1] / size.h * 100}%`, width: `${(b[2] - b[0]) / size.w * 100}%`, height: `${(b[3] - b[1]) / size.h * 100}%` }); };
    const measure = () => { const begin = performance.now(); box = selected && !get().playing ? boxOf(selected) : null; cost = performance.now() - begin; show(box); };
    const off = onTick(() => {
      clearTimeout(timer); const d = moved.current; setOver(null);
      if (d && box) { const g = drag.current!.grip!.box; show([g[0] + d.dx, g[1] + d.dy, g[2] + d.dx, g[3] + d.dy]); return; }
      if (get().playing) { show(null); return; }
      timer = window.setTimeout(measure, Math.min(160, cost * 2));
    });
    return () => { off(); clearTimeout(timer); };
  }, [selected, size, id]);

  const point = (e: PointerEvent): [number, number] => { const r = frame.current!.getBoundingClientRect(); return [(e.clientX - r.left) * size.w / r.width, (e.clientY - r.top) * size.h / r.height]; };
  const end = () => { drag.current = null; moved.current = null; setLines({ x: null, y: null }); };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    if (!edit) { toggle(); return; }
    pause(); const [x, y] = point(e), h = hit(x, y); setOver(null);
    if (!h) { set({ selected: null, effect: null }); return; }
    const m = get().film!.moves[h.move]!; select(h.move); drag.current = { x, y, hit: h, grip: null, at: m[format], moving: false }; e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const [x, y] = point(e), d = drag.current, px = size.w / frame.current!.clientWidth;   // px: pixels of the film for one on the screen
    if (!d) { if (edit && !playing && !e.buttons) { const h = hit(x, y); if (h?.move !== over?.move || h?.nth !== over?.nth) setOver(h); } return; }
    if (!d.moving) {
      if (Math.hypot(x - d.x, y - d.y) < 4 * px) return;
      d.moving = true; d.grip = grip(d.hit);
      if (d.grip) { d.at = get().film!.moves[d.grip.move]![format]; set({ selected: d.grip.move }); } else say({ text: 'This part is placed by the code of the scene. It cannot be moved here.' });
    }
    if (!d.grip) return;
    const way = snap(d.grip.box, x - d.x, y - d.y, freeBoxes(get().state!.brief.places[format], format, brand), e.altKey ? 0 : 8 * px, size), [mx, my] = d.grip.xy(way.dx, way.dy), at = `moves/${d.grip.move}/${format}`;
    moved.current = way; setLines(l => (l.x === way.x && l.y === way.y ? l : { x: way.x, y: way.y }));
    hold([{ do: 'set', at: `${at}/x`, to: Math.round(d.at.x + mx) }, { do: 'set', at: `${at}/y`, to: Math.round(d.at.y + my) }]);
  };
  const up = () => { const d = drag.current; end(); if (d?.moving) release(); };
  useEffect(() => { const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && drag.current) { e.stopPropagation(); end(); letGo(); } }; addEventListener('keydown', esc, true); return () => removeEventListener('keydown', esc, true); }, []);

  return (
    <div ref={frame} className="frame" data-format={format} data-grab={over ? '' : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { end(); letGo(); }} onPointerLeave={() => setOver(null)}>
      {place && <Covered boxes={freeBoxes(place, format, brand)} name={placeName(place)} {...size} />}
      {over && over.move !== selected && <div className="over" style={{ left: `${over.box[0] / size.w * 100}%`, top: `${over.box[1] / size.h * 100}%`, width: `${(over.box[2] - over.box[0]) / size.w * 100}%`, height: `${(over.box[3] - over.box[1]) / size.h * 100}%` }}><span>{nameOfMove(over.move)}</span></div>}
      <div ref={outline} className="outline" hidden><span>{selected && nameOfMove(selected)}</span></div>
      {lines.x !== null && <i className="guide-x" style={{ left: `${lines.x / size.w * 100}%` }} />}
      {lines.y !== null && <i className="guide-y" style={{ top: `${lines.y / size.h * 100}%` }} />}
      {issue && (
        <div className="issue" role="alert">
          <Icon name="warn" />
          <p><b>{issue.file ? `${issue.file}${issue.line ? `, line ${issue.line}` : ''}${issue.t === undefined ? '' : `, at ${issue.t.toFixed(2)} s`}` : 'Something is missing'}</b>{issue.text}{issue.file && <span>{issue.empty ? 'There is no older picture of this scene that could stand here.' : 'The picture shows the last state that worked.'}</span>}</p>
          {issue.file && edit && <Button onClick={() => void openFile(get().state!.scenes[issue.scene]?.file ?? issue.file!, issue.line)}>Open the file</Button>}
        </div>
      )}
    </div>
  );
}

/** Darkens what the app or the browser covers. */
function Covered({ boxes, name, w, h }: { boxes: Box[]; name: string; w: number; h: number }) {
  const id = useId();
  return (
    <>
      <svg className="covered" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <mask id={id}><path fill="#fff" d={`M0 0H${w}V${h}H0z`} />{boxes.map((b, i) => <rect key={i} x={b[0]} y={b[1]} width={b[2] - b[0]} height={b[3] - b[1]} />)}</mask>
        <path mask={`url(#${id})`} d={`M0 0H${w}V${h}H0z`} />
      </svg>
      <p className="covered-name">{name} covers the dark part</p>
    </>
  );
}
