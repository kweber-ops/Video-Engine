// What is really in a picture: texts, things, colours and movement. The checks look at this and not at the code of a scene.
import { cornersOf, type Box, type Rec } from './kit.ts';
import { rgba } from './math.ts';
import type { Area, TextRole } from './types.ts';

export type { Box } from './kit.ts';
export interface SeenText {
  id: string; text: string; role: TextRole | 'caption'; box: Box; size: number; o: number; words: number;   // size after scaling, words in the longest line
  card: Box | null; settled: boolean; move?: string;
  contrast: number;                                                               // 0 to 1: how much it differs from what is behind it. 0 if nobody can see it, for example under a card
  rough?: number;                                                                 // 0 to 1: how much what is behind it changes from place to place. 0 on an even ground, more than 0.15 over other words
  ratio?: number;                                                                 // contrast as WCAG counts it, 1 to 21: the value that most of its letters reach
  lost?: number;                                                                  // 0 to 1: share of its letters that nobody can see, because something lies on top
  part?: [left: number, right: number];                                           // only between these two pixels its letters are drawn, for example while it is wiped away. Missing if all of them are
}
export interface SeenThing {
  id: string; kind: 'picture' | 'icon' | 'card'; product: boolean; box: Box; o: number; settled: boolean; move?: string;
  whole?: Box;                                                                    // where the complete picture would lie, although only a part of it is shown. Missing if it is turned
  turned?: [x: number, y: number][];                                              // of a turned picture: the four corners of the complete one. whereIs() finds its words with them
  soft?: Box;                                                                     // over so many pixels each edge of a photo fades out (its left, top, right and bottom one). 0 where the edge is hard
  round?: true;                                                                   // a card whose ends are half circles, like a button
  corners?: [x: number, y: number][];                                             // of something turned: its four corners, one after the other. The box around them is larger than it is
  strong?: Box[];                                                                 // the words of a photo that `strong` has made readable
  empty?: [top: number, bottom: number];                                          // so many pixels at its upper and at its lower end show nothing but the ground of the picture, or nearly its colour
  flat?: Box;                                                                     // of a card that nobody can see, because it has the colour of what lies around it and no shadow: the box around what stands on it, without any size if that is nothing. Only the page of the invisible browser measures it
  lost?: number;                                                                  // pictures of the product: share of its visible box in which it changes nothing, because something covers it. A veil over nearly all of it covers it too if less than 40 % of the photo comes through
  blown?: number;                                                                 // a photo drawn larger than its own pixels: 1.4 means 40 % too large. Missing if it has enough of them
}
/** A frame that `k.outline` has drawn all the way round. `box`: the middle of its line, `line`: how wide that is, both in pixels of the full picture. `card`: what cuts it off. */
export interface SeenFrame { box: Box; line: number; card: Box | null; o: number; settled: boolean; move?: string; after: number }   // after: so many `things` were drawn before it
export interface News { id: string; a: number; b: number; steady: boolean; rate?: number }   // rate: letters per second, only while something is typed
export interface Seen {
  t: number; scene: string;
  change: number;                                                                 // share of the picture that differs from 0.1 s before
  colors: string[];                                                               // everything that painted, as '#rrggbb', or as CSS text if it is no plain colour
  fonts: string[]; raw: string[];                                                 // raw: text that was painted past the kit
  texts: SeenText[]; things: SeenThing[]; frames: SeenFrame[]; news: News[];      // news: starts and windows of movement, steady = typing, a sequence, or a line that is being drawn
}

/** Where a part of a photo stands in the picture, for example a word (`at` in Words): its four corners, one after the other, and the box around them. `size`: the pixels of the photo.
 *  Of something turned the box is larger than it is. For the place of a word it does up to 5 degrees: measured with 385 words of real photos, 98 of 100 boxes still cover less than a tenth of any other word there, at 10 degrees 89. For the height of its letters it does not: a long word is already 20 % too high at 2 degrees. That is the distance between the first and the last corner. */
export function whereIs({ whole, turned }: SeenThing, size: { w: number; h: number }, [l, t, w, h]: Area): { box: Box; corners: [x: number, y: number][] } | null {
  const [o, u, , v] = turned ?? (whole ? cornersOf(whole) : []); if (!o || !u || !v) return null;
  const corners = cornersOf([l, t, l + w, t + h]).map(([x, y]) => [0, 1].map(i => o[i]! + (u[i]! - o[i]!) * x / size.w + (v[i]! - o[i]!) * y / size.h) as [number, number]), [xs, ys] = [0, 1].map(i => corners.map(c => c[i]!));
  return { corners, box: [Math.min(...xs!), Math.min(...ys!), Math.max(...xs!), Math.max(...ys!)] };
}

/** Notices colours, fonts and text that something paints, no matter whether the kit or the scene does it. */
export function watch(ctx: CanvasRenderingContext2D, rec: Rec): CanvasRenderingContext2D {
  const plain = (c: unknown) => {
    if (typeof c !== 'string') return;
    const v = /^(#|rgb)/.test(c) ? rgba(c) : []; if (v[3] !== 0) rec.colors.add(v.length ? `#${v.slice(0, 3).map(x => x.toString(16).padStart(2, '0')).join('')}` : c);
  };
  const read = (c: string) => { const old = ctx.fillStyle; ctx.fillStyle = c; const v = ctx.fillStyle; ctx.fillStyle = old; return v; };
  const paints = (style: 'fillStyle' | 'strokeStyle') => { plain(ctx[style]); if (ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY) plain(ctx.shadowColor); };
  const known = new Map<PropertyKey, unknown>();
  const wrap = (name: PropertyKey, f: (...a: never[]) => unknown, paint = /^(fill|stroke|draw|clear|put)/.test(String(name))) => (...a: never[]): unknown => {
    if (paint && (rec.way === 'notes' || (rec.way === 'letters' && !rec.own))) return;
    if (name === 'fill' || name === 'fillRect' || name === 'fillText') paints('fillStyle');
    if (name === 'stroke' || name === 'strokeRect' || name === 'strokeText') paints('strokeStyle');
    if (name === 'fillText' || name === 'strokeText') {
      const family = /(?:^|\s)(?:"([^"]+)"|'([^']+)'|([^\s"',]+))(?:\s*,.*)?$/.exec(ctx.font);
      rec.fonts.add(family?.[1] ?? family?.[2] ?? family?.[3] ?? ctx.font);
      if (!rec.own) rec.raw.push(String(a[0]));
    }
    const result = f.apply(ctx, a);
    if (/^create(Linear|Radial|Conic)Gradient$/.test(String(name))) {
      const g = result as CanvasGradient, add = g.addColorStop.bind(g);
      g.addColorStop = (at, c) => { plain(read(c)); add(at, c); };
    }
    return result;
  };
  return new Proxy(ctx, {
    get(target, name) {
      const v = Reflect.get(target, name, target);
      if (typeof v !== 'function') return v;
      if (!known.has(name)) known.set(name, wrap(name, v));
      return known.get(name);
    },
    set: (target, name, value) => Reflect.set(target, name, value, target),
  });
}
