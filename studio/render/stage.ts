// The page the invisible browser opens. It draws one film and hands out pictures of any second.
import { createPlayer, type Player, type View } from '../engine/player.ts';
import type { Box, Seen, SeenThing } from '../engine/seen.ts';
import { SIZE, type Film } from '../engine/types.ts';
import { rnd } from '../engine/math.ts';
import { issueOf, loadScenes, type SceneIssue } from './scenes.ts';

export interface Order { same: number; of: number; first?: number }
export type Answer<T> = { ok: T } | { issue: SceneIssue };
export interface Stage {
  open(o: { film: Film; scenes: Record<string, string>; view: View; width?: number }): Promise<Answer<{ duration: number }>>;
  picture(t: number, type: 'png' | 'jpeg'): Promise<Answer<string>>;          // base64
  see(t: number): Promise<Answer<Seen>>;
  order(n: number): Promise<Answer<Order>>;
}

const canvas = document.querySelector('canvas')!;
let player: Player | null = null;

const answer = <A extends unknown[], T>(f: (...a: A) => T | Promise<T>) => async (...a: A): Promise<Answer<T>> => { try { return { ok: await f(...a) }; } catch (e) { return { issue: issueOf(e) }; } };
const base64 = (b: Blob): Promise<string> => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok((r.result as string).slice((r.result as string).indexOf(',') + 1)); r.onerror = () => bad(r.error); r.readAsDataURL(b); });
/** One number for all pixels of the picture. */
const pixels = (): number => {
  const d = new Uint32Array(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
  let h = 2166136261;
  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 16777619);
  return h >>> 0;
};

const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true, alpha: false })!, ONE = 10;          // so many pixels of the film are one of the small picture
/** Of a card that nobody can see, because the picture goes on over its edges as if there were none: the box around what stands on it. Only the checks ask for that, and the engine has to stay small for the product page. */
const flat = ({ box, corners }: SeenThing, { data: d, width: w, height: h }: ImageData): Box | undefined => {
  const apart = (i: number, j: number) => [0, 1, 2].reduce((n, c) => n + Math.abs(d[i + c]! - d[j + c]!), 0), at = (x: number, y: number) => (y * w + x) * 4;
  const [l, t, r, b] = box.map((v, i) => Math[i < 2 ? 'floor' : 'ceil'](v / ONE + (i < 2 ? 0.01 : -0.01))) as Box, steps: number[] = []; if (corners) return;          // every pixel that it touches
  /** Along two of its edges: the ground a little further out against the pixels beside the edge, on it and inside. An outline lies on the edge. */
  const along = (from: number, to: number, most: number, size: number, sides: number[][], pixel: (n: number, v: number) => number) => {
    const cut = (to - from) / 10; for (const [far, ...near] of sides) if ([far!, ...near].every(v => v >= 0 && v < size)) for (let n = Math.max(0, Math.ceil(from + cut)); n < Math.min(most, to - cut); n++) steps.push(Math.max(...near.map(v => apart(pixel(n, far!), pixel(n, v)))));          // without its corners, they can be round
  };
  along(t, b, h, w, [[l - 2, l - 1, l, l + 1], [r + 1, r, r - 1, r - 2]], (n, v) => at(v, n)); along(l, r, w, h, [[t - 2, t - 1, t, t + 1], [b + 1, b, b - 1, b - 2]], at);
  if (!steps.length || steps.sort((p, q) => p - q)[Math.floor(steps.length * 0.9)]! >= 6) return;          // the palest card of the good films has 14 there, one in the colour of its ground 0
  const x0 = Math.max(0, l + 1), y0 = Math.max(0, t + 1), xs: number[] = [], ys: number[] = [];
  for (let y = y0; y < Math.min(h, b - 1); y++) for (let x = x0; x < Math.min(w, r - 1); x++) if (apart(at(x, y), at(x0, y0)) > 45) { xs.push(x); ys.push(y); }
  return xs.length ? [Math.min(...xs) * ONE, ys[0]! * ONE, (Math.max(...xs) + 1) * ONE, (ys.at(-1)! + 1) * ONE] : [box[0], box[1], box[0], box[1]];
};

const stage: Stage = {
  async open({ film, scenes: urls, view, width }) {
    player?.destroy(); player = null;
    const { w, h } = SIZE[view.format], { scenes, issues } = await loadScenes(urls);
    if (issues[0]) return { issue: issues[0] };
    canvas.width = width ?? w; canvas.height = Math.round(canvas.width * h / w);
    return answer(async () => { player = createPlayer(canvas, film, scenes, view); await player.load(); player.seek(0); return { duration: player.duration }; })();
  },
  picture: answer(async (t: number, type: 'png' | 'jpeg') => {
    player!.seek(t);
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, `image/${type}`, 0.98));
    if (!blob) throw new Error('The browser gave no picture.');
    return base64(blob);
  }),
  see: answer((t: number) => {
    const s = player!.see(t), cards = s.things.filter(x => x.kind === 'card'); if (!cards.length) return s;
    const [w, h] = canvas.width < canvas.height ? [108, 192] : [192, 108]; Object.assign(small.canvas, { width: w, height: h }); small.imageSmoothingQuality = 'medium'; small.drawImage(canvas, 0, 0, w, h);          // the canvas still shows this moment
    const now = small.getImageData(0, 0, w, h); for (const x of cards) { const on = flat(x, now); if (on) x.flat = on; }
    return s;
  }),
  /** Draws `n` moments in order and then in mixed order. Every picture has to come out the same. */
  order: answer((n: number) => {
    const times = Array.from({ length: n }, (_, i) => (i + 0.5) / n * player!.duration), draw = (t: number) => { player!.seek(t); return pixels(); };
    const first = times.map(draw), mixed = times.map((_, i) => i).sort((a, b) => rnd(a * 7 + 3) - rnd(b * 7 + 3)), wrong = mixed.filter(i => draw(times[i]!) !== first[i]).sort((a, b) => a - b);
    return { same: n - wrong.length, of: n, ...(wrong.length ? { first: times[wrong[0]!]! } : {}) };
  }),
};
(window as unknown as { stage: Stage }).stage = stage;
document.documentElement.dataset.ready = '1';
