// The page the invisible browser opens. It draws one film and hands out pictures of any second.
import { createPlayer, type Player, type View } from '../engine/player.ts';
import type { Seen } from '../engine/seen.ts';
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
  see: answer((t: number) => player!.see(t)),
  /** Draws `n` moments in order and then in mixed order. Every picture has to come out the same. */
  order: answer((n: number) => {
    const times = Array.from({ length: n }, (_, i) => (i + 0.5) / n * player!.duration), draw = (t: number) => { player!.seek(t); return pixels(); };
    const first = times.map(draw), mixed = times.map((_, i) => i).sort((a, b) => rnd(a * 7 + 3) - rnd(b * 7 + 3)), wrong = mixed.filter(i => draw(times[i]!) !== first[i]).sort((a, b) => a - b);
    return { same: n - wrong.length, of: n, ...(wrong.length ? { first: times[wrong[0]!]! } : {}) };
  }),
};
(window as unknown as { stage: Stage }).stage = stage;
document.documentElement.dataset.ready = '1';
