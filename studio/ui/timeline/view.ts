// Which part of the film the score shows. It follows the playhead, so it is moved directly and never through React.
import { clock, onTick } from '../clock.ts';
import { get, subscribe } from '../store.ts';
import { MOST } from '../transport.tsx';

export interface Parts { room: HTMLElement; tape: HTMLElement; head: HTMLElement; frame: HTMLElement }
export interface View {
  /** The film second under this place of the screen. */
  second(clientX: number): number;
  /** Pixels for one second. */
  readonly zoom: number;
  shift(seconds: number): void;
  /** Puts this second at the left edge. */
  start(second: number): void;
  /** Moves as little as needed, so that this part of the film can be seen. */
  show(from: number, to: number): void;
  close(): void;
}
const PAD = 8;                                                                      // pixels before the first and after the last second
const STAND = 0.35;                                                                 // where the playhead stands while the film runs past it
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** `onFit` tells the zoom at which the whole film can be seen, `onZoom` runs after every other zoom. */
export function makeView({ room, tape, head, frame }: Parts, duration: number, onFit: (whole: number) => void, onZoom: (zoom: number) => void): View {
  let left = 0, zoom = 0, width = 0, whole = 1, last = 0, glide = 0, stood = clock.t;
  const span = () => width / zoom, limit = (s: number) => Math.max(-PAD / zoom, Math.min(duration + PAD / zoom - span(), s));
  const place = () => {
    tape.style.transform = `translate3d(${-left * zoom}px,0,0)`; head.style.transform = `translate3d(${(clock.t - left) * zoom}px,0,0)`;
    const a = Math.max(0, left), b = Math.min(duration, left + span()); frame.style.transform = `translate3d(${a / duration * 100}%,0,0) scaleX(${(b - a) / duration})`;
  };
  /** Changes the zoom and keeps one second where it stands. */
  const scale = (hold: number) => {
    const next = Math.max(whole, Math.min(MOST, get().zoom)), at = (hold - left) * zoom; if (next === zoom) return;
    zoom = next; left = limit(hold - at / zoom); tape.style.setProperty('--z', String(zoom)); onZoom(zoom); place();
  };
  const seen = (t: number) => t >= left && t <= left + span();
  const slide = (to: number) => {
    cancelAnimationFrame(glide); const from = left, begin = performance.now(), goal = limit(to); if (still.matches) { left = goal; place(); return; }
    const run = () => { const p = Math.min(1, (performance.now() - begin) / 260); left = from + (goal - from) * (1 - (1 - p) ** 3); place(); if (p < 1) glide = requestAnimationFrame(run); };
    run();
  };

  const watch = new ResizeObserver(() => {
    width = room.clientWidth; whole = (width - 2 * PAD) / duration; onFit(whole);
    if (!zoom) { zoom = Math.max(whole, Math.min(MOST, get().zoom)); left = limit(clock.t - span() * STAND); tape.style.setProperty('--z', String(zoom)); onZoom(zoom); } else scale(clock.t);
    left = limit(left); place();
  });
  watch.observe(room);

  const offTick = onTick(t => {
    if (!width) return;
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000), gone = t !== stood; last = now; stood = t;
    if (get().playing) {
      cancelAnimationFrame(glide);
      if (still.matches) { if (!seen(t)) left = limit(t); } else left += (limit(t - span() * STAND) - left) * (1 - Math.exp(-dt / 0.18));
    } else if (gone && !seen(t)) { slide(t - span() * STAND); return; }              // the same second again means that something else has changed: then the view stays
    place();
  });
  const offZoom = subscribe(() => { if (zoom) scale(seen(clock.t) ? clock.t : left + span() / 2); });

  return {
    second: x => left + (x - room.getBoundingClientRect().left) / zoom,
    get zoom() { return zoom; },
    shift(s) { cancelAnimationFrame(glide); left = limit(left + s); place(); },
    start(s) { cancelAnimationFrame(glide); left = limit(s); place(); },
    show(a, b) { const edge = 24 / zoom; if (a < left + edge) slide(a - edge); else if (b > left + span() - edge) slide(Math.min(a - edge, b + edge - span())); },
    close() { watch.disconnect(); offTick(); offZoom(); cancelAnimationFrame(glide); },
  };
}
