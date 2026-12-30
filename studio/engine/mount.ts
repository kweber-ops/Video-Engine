// A film scene as part of a page: the page says how far the reader has scrolled, the canvas shows that moment.
import { createPlayer } from './player.ts';
import type { Film, Format, Scene } from './types.ts';

export interface MountOptions {
  scenes?: string[]; format?: Format;
  /** `zoom`, and the point `at` of the picture that stands at the share `to` of the canvas. */
  place?: { zoom?: number; at?: [number, number]; to?: [number, number] };
  onError?(e: unknown): void;
}
export interface Mounted { seek(p: number): void; readonly ready: Promise<void>; destroy(): void }

/** `seek(0)` is the first moment of the chosen scenes, `seek(1)` the last one. */
export function mountFilm(canvas: HTMLCanvasElement, project: { film: Film; scenes: Scene[] }, o: MountOptions = {}): Mounted {
  const { film } = project, ids = o.scenes ?? film.scenes.map(s => s.id), parts = film.scenes.filter(s => ids.includes(s.id));
  if (!parts.length) throw new Error(`None of the scenes ${ids.join(', ')} is in the film "${film.id}".`);
  const player = createPlayer(canvas, film, project.scenes, { format: o.format ?? 'tall', mode: 'page', ...o.place });
  const length = parts.reduce((n, s) => n + s.to - s.from, 0), win = canvas.ownerDocument.defaultView!;
  let p = 0, size = '', open = true;

  /** Goes through the chosen scenes one after the other, also if there are others between them. */
  const second = (share: number): number => {
    let left = Math.min(1, Math.max(0, share)) * length;
    for (const s of parts) { const d = s.to - s.from; if (left < d - 1e-4) return s.from + left; left -= d; }
    return parts.at(-1)!.to - 1e-3;
  };
  const draw = () => { if (!open) return; try { player.seek(second(p)); } catch (e) { (o.onError ?? console.error)(e); } };
  const fit = () => {
    const r = canvas.getBoundingClientRect(), z = Math.min(2, win.devicePixelRatio || 1), w = Math.max(1, Math.round(r.width * z)), h = Math.max(1, Math.round(r.height * z));
    if (size === `${w} ${h}`) return;
    size = `${w} ${h}`; canvas.width = w; canvas.height = h; draw();
  };
  const watcher = new win.ResizeObserver(fit); watcher.observe(canvas); fit();
  const ready = player.load(player.needs(ids), { width: Math.ceil(Math.max(canvas.width, 800) * Math.max(1, o.place?.zoom ?? 1)), every: win.innerWidth < 700 ? 2 : 1 }).then(draw);
  draw();
  return { seek(next) { if (next !== p) { p = next; draw(); } }, ready, destroy() { open = false; watcher.disconnect(); player.destroy(); } };
}
