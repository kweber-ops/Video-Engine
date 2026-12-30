// What is really in a picture: texts, things, colours and movement. The checks look at this and not at the code of a scene.
import type { Box, Rec } from './kit.ts';
import type { TextRole } from './types.ts';

export type { Box } from './kit.ts';
export interface SeenText {
  id: string; text: string; role: TextRole | 'caption'; box: Box; size: number; o: number; words: number;   // size after scaling, words in the longest line
  card: Box | null; settled: boolean; move?: string;
  contrast: number;                                                               // 0 to 1: how much it differs from what is behind it. 0 if nobody can see it, for example under a card
  rough?: number;                                                                 // 0 to 1: how much what is behind it changes from place to place. 0 on an even ground, more than 0.15 over other words
}
export interface SeenThing {
  id: string; kind: 'picture' | 'icon' | 'card'; product: boolean; box: Box; o: number; settled: boolean; move?: string;
  whole?: Box;                                                                    // where the complete picture would lie, although only a part of it is shown. Missing if it is turned
  soft?: Box;                                                                     // over so many pixels each edge of a photo fades out (left, top, right, bottom). 0 where the edge is hard
  round?: true;                                                                   // a card whose ends are half circles, like a button
  corners?: [x: number, y: number][];                                             // of something turned: its four corners, one after the other. The box around them is larger than it is
  strong?: Box[];                                                                 // the words of a photo that `strong` has made readable
  empty?: [top: number, bottom: number];                                          // so many pixels at its upper and at its lower end show nothing but the ground of the picture, or nearly its colour
}
/** A frame that `k.outline` has drawn all the way round. `box`: the middle of its line, `line`: how wide that is, both in pixels of the full picture. `card`: what cuts it off. */
export interface SeenFrame { box: Box; line: number; card: Box | null; o: number; settled: boolean; move?: string; after: number }   // after: so many `things` were drawn before it
export interface News { id: string; a: number; b: number; steady: boolean }
export interface Seen {
  t: number; scene: string;
  change: number;                                                                 // share of the picture that differs from 0.1 s before
  colors: string[];                                                               // everything that painted, as '#rrggbb', or as CSS text if it is no plain colour
  fonts: string[]; raw: string[];                                                 // raw: text that was painted past the kit
  texts: SeenText[]; things: SeenThing[]; frames: SeenFrame[]; news: News[];      // news: starts and windows of movement, steady = typing, a sequence, or a line that is being drawn
}

/** Notices colours, fonts and text that something paints, no matter whether the kit or the scene does it. */
export function watch(ctx: CanvasRenderingContext2D, rec: Rec): CanvasRenderingContext2D {
  const plain = (c: unknown) => {
    if (typeof c !== 'string') return;
    if (/^#[0-9a-f]{6}$/i.test(c)) { rec.colors.add(c.toLowerCase()); return; }
    const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(c);
    if (!m) rec.colors.add(c);
    else if (m[4] === undefined || +m[4] > 0) rec.colors.add('#' + [m[1], m[2], m[3]].map(x => (+x!).toString(16).padStart(2, '0')).join(''));
  };
  const read = (c: string) => { const old = ctx.fillStyle; ctx.fillStyle = c; const v = ctx.fillStyle; ctx.fillStyle = old; return v; };
  const paints = (style: 'fillStyle' | 'strokeStyle') => { plain(ctx[style]); if (ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY) plain(ctx.shadowColor); };
  const known = new Map<PropertyKey, unknown>();
  const wrap = (name: PropertyKey, f: (...a: never[]) => unknown) => (...a: never[]): unknown => {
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
