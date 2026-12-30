// What a hand can do in the score: pull a line, a movement or a sound, or go through the film. The same with the keyboard.
import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import type { Film, Timed } from '../../engine/types.ts';
import type { Op } from '../../project/store.ts';
import { openSound, seek, select } from '../clock.ts';
import { lastStart } from '../ops.ts';
import { get, hold, letGo, release, type Store } from '../store.ts';
import type { View } from './view.ts';

type Grab = { x: number; moving: boolean; tap(): void; ops(seconds: number, zoom: number): Op[] } | { x: number; moving: true; tap?: undefined; ops: null };
const round = (v: number): number => +v.toFixed(2);

/** The change that puts a line somewhere else. It stops at the lines beside it and at the ends of its scene. */
function moveLine(id: string, by: number, film: Film, s: Store): Op[] {
  const line = film.lines.find(l => l.id === id)!, scene = film.scenes.find(x => x.id === line.scene)!, others = film.lines.filter(l => l.scene === line.scene && l.id !== id);
  const least = Math.max(scene.from, ...others.filter(l => l.at <= line.at).map(l => l.at + l.dur)), most = Math.min(scene.to, ...others.filter(l => l.at > line.at).map(l => l.at)) - line.dur;
  const t = round(Math.max(Math.min(least, line.at), Math.min(Math.max(most, line.at), line.at + by)) - scene.from);
  return s.edit.starts.some(x => x.id === id) ? [{ do: 'set', at: `starts/${id}/t`, to: t }] : [{ do: 'add', at: 'starts', item: { id, t } }];
}

/** The change that lets a movement or a sound start earlier or later. It holds on to its word, or to the beat. */
function moveStart(list: 'moves' | 'effects', id: string, by: number, near: number, film: Film, s: Store): Op[] {
  const x: Timed & { until?: number } = s.edit[list].find(e => e.id === id)!, scene = film.scenes.find(e => e.id === id.split('.')[0])!, beat = 60 / film.bpm;
  if (x.cue !== undefined) { const off = (x.off ?? 0) + by; return [{ do: 'set', at: `${list}/${id}/off`, to: Math.abs(off) < near ? 0 : round(off) }]; }
  const t = (x.t ?? 0) + by, n = Math.round((scene.from + t) / beat) * beat - scene.from, last = list === 'moves' ? lastStart(x, scene) : scene.to - scene.from;
  return [{ do: 'set', at: `${list}/${id}/t`, to: round(Math.min(last, Math.max(-scene.from, Math.abs(t - n) < near ? n : t))) }];
}

const THINGS = '[data-line],[data-move],[data-effect],[data-jump]';
/** What a click on a thing does, and what pulling it changes. Both start from the film as it is now. */
function grabOf(el: HTMLElement | null, edit: boolean): Pick<Exclude<Grab, { ops: null }>, 'tap' | 'ops'> | null {
  const { line, move, effect, jump } = el?.dataset ?? {}, s = get(), film = s.timed!, no = (): Op[] => [];
  if (jump !== undefined) return { tap: () => seek(Number(jump)), ops: no };
  if (line) return { tap: () => seek(film.lines.find(l => l.id === line)!.at), ops: edit ? by => moveLine(line, by, film, s) : no };
  if (move) return { tap: () => select(move), ops: edit ? (by, zoom) => moveStart('moves', move, by, 5 / zoom, film, s) : no };
  if (effect) return { tap: () => openSound(effect), ops: edit ? (by, zoom) => moveStart('effects', effect, by, 5 / zoom, film, s) : no };
  return null;
}

/** `holding`: something is being pulled. `onStop`: the keyboard has come to this thing, its row remembers it. */
export function useDrag(view: RefObject<View | null>, holding: RefObject<boolean>, edit: boolean, onStop: (row: string, id: string) => void) {
  const grab = useRef<Grab | null>(null), timer = useRef(0), stop = () => { grab.current = null; holding.current = false; };
  useEffect(() => { const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && grab.current?.moving) { e.stopPropagation(); stop(); letGo(); } }; addEventListener('keydown', esc, true); return () => removeEventListener('keydown', esc, true); }, []);

  return {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (e.button) return;
      const thing = grabOf((e.target as HTMLElement).closest<HTMLElement>(THINGS), edit); e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = thing ? { x: e.clientX, moving: false, ...thing } : { x: e.clientX, moving: true, ops: null };
      if (!thing) seek(view.current!.second(e.clientX));
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const g = grab.current; if (!g) return;
      if (!g.ops) { seek(view.current!.second(e.clientX)); return; }
      if (!g.moving && Math.abs(e.clientX - g.x) < 4) return;
      g.moving = true; holding.current = true; const ops = g.ops((e.clientX - g.x) / view.current!.zoom, view.current!.zoom); if (ops.length) hold(ops);
    },
    onPointerUp() { const g = grab.current; stop(); if (!g?.ops) return; if (g.moving) release(); else g.tap(); },
    onPointerCancel() { stop(); letGo(); },
    /** Whoever goes through the score with the keyboard sees where they are. */
    onFocus(e: FocusEvent<HTMLDivElement>) {
      const el = e.target as HTMLElement, { row, id } = el.dataset, a = Number(el.style.getPropertyValue('--a')); if (row && id) onStop(row, id);
      if (el.matches(':focus-visible')) view.current?.show(a, a + Number(el.style.getPropertyValue('--n')));
    },
    /** A click that came from the keyboard. */
    onClick(e: MouseEvent<HTMLDivElement>) { if (!e.detail) grabOf(e.target as HTMLElement, edit)?.tap(); },
    /** Arrow keys go through a row. With Alt they move the thing: one hundredth of a second, with shift a tenth. */
    onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
      const el = e.target as HTMLElement, { row } = el.dataset, way = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (!row || e.ctrlKey || e.metaKey) return;
      if (e.altKey) {
        if (!way) return;
        e.preventDefault(); e.stopPropagation(); holding.current = true; const ops = grabOf(el, edit)!.ops(way * (e.shiftKey ? 0.1 : 0.01), 1e4); if (ops.length) hold(ops);
        clearTimeout(timer.current); timer.current = window.setTimeout(() => { holding.current = false; release(); }, 400);
        return;
      }
      const all = [...e.currentTarget.querySelectorAll<HTMLElement>(`[data-row="${row}"]`)], to = way ? all[all.indexOf(el) + way] : e.key === 'Home' ? all[0] : e.key === 'End' ? all.at(-1) : undefined;
      if (way || to) { e.preventDefault(); e.stopPropagation(); to?.focus(); }
    },
  };
}
