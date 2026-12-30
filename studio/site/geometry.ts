// Where the film stands in a window, and what stands in it. The stills, the layout, the first page and the checks all count like this, and the engine does the same.
import type { Box } from '../engine/kit.ts';
import type { Seen } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import type { Placing } from './page.ts';

export type { Box } from '../engine/kit.ts';
/** What a still shows more than the picture itself, on each side, in picture pixels: windows are rarely as wide as the film. */
export const AROUND: Record<Format, [number, number]> = { tall: [180, 480], wide: [320, 180] };

/** Without any wish the picture stands whole in the middle of the window. */
export const placeOf = (format: Format, o: Placing = {}): Required<Placing> => ({ zoom: o.zoom ?? 1, at: o.at ?? [SIZE[format].w / 2, SIZE[format].h / 2], to: o.to ?? [.5, .5] });

/** From the picture to a window of w by h pixels. */
export function onPage(format: Format, { zoom, at, to }: Required<Placing>, w: number, h: number): (b: Box) => Box {
  const u = Math.min(w / SIZE[format].w, h / SIZE[format].h) * zoom, x = (v: number): number => w * to[0] + (v - at[0]) * u, y = (v: number): number => h * to[1] + (v - at[1]) * u;
  return ([l, t, r, b]) => [x(l), y(t), x(r), y(b)];
}

/** A compound with fewer letters than this stays on one line of a headline: "KI-Systeme". Browsers break after every hyphen. */
export const COMPOUND = 12;

/** A side of the picture of the film. */
export type Edge = 'left' | 'upper' | 'right' | 'lower';

export interface Thing { id: string; name: string; box: Box }
/** What stands still in a picture, or with `moving` everything that can be made out in it. A scene can draw the same thing again inside a lens: the first one counts, because the second one is cut off. */
export function solid(film: Film, { things, texts }: Seen, moving = false): Thing[] {
  const out: Thing[] = [], seen = new Set<string>();
  for (const { kind, move, id, box, o, settled } of things) {
    // A card without a movement has no name of its own. It counts as the picture that lies on it, or by its middle: it may come nearer very slowly.
    const on = id === 'card' ? things.find(x => x.kind === 'picture' && x.box.every((v, i) => Math.abs(v - box[i]!) < 30))?.id ?? `card ${Math.round((box[0] + box[2]) / 2)},${Math.round((box[1] + box[3]) / 2)}` : id, key = move ?? on;
    if (kind === 'icon' || seen.has(key)) continue;
    seen.add(key);
    if (moving ? o > .25 : settled && o > .9) out.push({ id: key, box, name: film.moves[move ?? id]?.name ?? texts.find(t => t.card?.join() === box.join())?.text.replace(/\n/g, ' ') ?? on });
  }
  if (moving) for (const t of texts) if (!t.card && t.o > .25) out.push({ id: `text ${t.id}`, box: t.box, name: t.text.replace(/\n/g, ' ') });
  return out;
}

/** What of a box lies inside of the picture of the film, and how much room it takes. */
export const inside = (format: Format, [l, t, r, b]: Box): Box => [Math.max(0, l), Math.max(0, t), Math.min(SIZE[format].w, r), Math.min(SIZE[format].h, b)];
export const areaOf = ([l, t, r, b]: Box): number => Math.max(0, r - l) * Math.max(0, b - t);
/** The largest thing in the picture. A card that fills it is only its ground. */
export const largest = (format: Format, { things }: Seen): Box | undefined => things.filter(x => x.kind !== 'icon').map(x => inside(format, x.box)).filter(b => areaOf(b) && areaOf(b) < SIZE[format].w * SIZE[format].h * .8).sort((a, b) => areaOf(b) - areaOf(a))[0];

/** How much of a piece belongs to what it is about. Each window cuts the piece to its own shape, so that stays in the middle of it. */
export const ABOUT = .72;
/** The middle of a square piece in one direction, around something from here to there. If the piece is larger than the picture of the film, it shows the picture in its middle, as far as that something keeps its room. */
export const middle = (from: number, to: number, side: number, size: number): number => { const own = (from + to) / 2, free = Math.max(0, side * ABOUT - (to - from)) / 2; return side < size ? own : Math.min(own + free, Math.max(own - free, size / 2)); };

interface Way { hold: number; all: number; wait: number; begin?: number }           // a page that an older studio has built knows no beginning
/** How many seconds of its scenes a stage shows when the reader is this far through it, from 0 to 1. */
export const leftAt = ({ hold, all, wait, begin = 0 }: Way, share: number): number => Math.max(begin, hold + Math.max(0, share - wait) / (1 - wait) * (all - hold));
/** The other way round: how far through it the reader is when the stage shows this. */
export const shareAt = ({ hold, all, wait }: Way, left: number): number => wait + (left - hold) / (all - hold) * (1 - wait);

/** The last moment of a beat at which nothing is on its way in or out, so that its still shows nothing half there. If the film never rests in the second half, it is the end. */
export async function restIn(see: (left: number) => Promise<{ things: Fading[]; texts: Fading[] }>, from: number, to: number): Promise<number> {
  for (let left = to - .05; left > (from + to) / 2; left -= .1) { const { things, texts } = await see(left); if (![...things, ...texts].some(x => !x.settled && x.o > .03 && x.o < .97)) return left; }
  return to - .05;
}
type Fading = Pick<Seen['things'][number], 'o' | 'settled'>;

/** The second of the film that lies `left` seconds inside these scenes, put one after the other. Like mountFilm in the engine. */
export function secondIn(film: Film, ids: string[], left: number): number {
  const parts = film.scenes.filter(s => ids.includes(s.id));
  for (const s of parts) { const d = s.to - s.from; if (left < d - 1e-4) return s.from + Math.max(0, left); left -= d; }
  return parts.at(-1)!.to - 1e-3;
}
