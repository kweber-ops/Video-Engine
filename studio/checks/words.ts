// The words in the photos of a film: where they stand in the picture, how high their letters are, and how well they can be read.
import { lerp, ratio, rgb } from '../engine/math.ts';
import { whereIs, type Box, type Seen, type SeenThing } from '../engine/seen.ts';
import type { Asset, Film, Format, Words } from '../engine/types.ts';
import { colorsOf, plainWord } from '../engine/words.ts';
import { common, follow, hides, inside } from './pace.ts';

/** Height of the smallest letters that can be read where the film is watched, in its own pixels. */
export const LEAST: Record<Format, number> = { tall: 28, wide: 24 };
const LINE = 1.2;                                                                   // the box of a word is as high as its line, and that is so much higher than its letters

export interface Word { text: string; of: Words; i: number; box: Box; ink: Box; colors?: [ink: string, ground: string] }          // of, i: the block of the photo it belongs to, and which word of that it is
export interface Line { text: string; box: Box; size: number; words: Word[] }
/** A photo that one can see, with the lines of which one can see something. `lies`: by how many degrees it is turned. `area`: its part in the picture. `over`: what was drawn after it. `under`: the same photo lies below it already, so this one is a lens or a brighter piece. */
export interface Shown { x: SeenThing; at: number; a: Asset; z: number; lies: number; area: Box; over: SeenThing[]; under?: SeenThing; lines: Line[] }

/** Where a word has ink. Its box is as high as the line. Measured in photos: small letters begin at a third of it, high ones at a sixth, and only some reach below the line. */
function inkOf(word: string, [l, t, r, b]: Box): Box {
  const h = b - t, top = /[ÄÖÜÂÊÉÈ]/.test(word) ? 0 : /[^acemnorsuvwxz.,:;…·–-]/.test(word) ? 0.17 : 0.34;
  return [l, t + h * top, r, /[gjpqyQ,;„§()[\]_/|]/.test(word) ? b : t + h * 0.84];
}

const around = (p: Box, q: Box): Box => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
/** Where the complete photo would lie, of a turned one the box around it. */
export const wholeOf = ({ whole, turned }: SeenThing): Box | undefined => whole ?? turned?.map(([x, y]): Box => [x, y, x, y]).reduce(around);
const size = ([l, t, r, b]: Box): number => Math.max(0, r - l) * Math.max(0, b - t);

/** The lines of a block, as they stand in the film. How high the letters of a turned one are comes from the photo, because the box around it is higher. */
function linesOf(block: Words, x: SeenThing, a: Asset, z: number): Line[] {
  const out: Word[][] = [], { at } = block;
  block.text.split(' ').forEach((word, i) => {
    if (!at[i]) return;
    const [l, t, w, h] = at[i]!, { whole } = x, box: Box = whole ? [whole[0] + l * z, whole[1] + t * z, whole[0] + (l + w) * z, whole[1] + (t + h) * z] : whereIs(x, a, at[i]!)!.box, pair = colorsOf(block, i);
    const now: Word = { text: word, of: block, i, box, ink: inkOf(word, box), ...(pair ? { colors: pair } : {}) }, last = out.at(-1), before = last?.at(-1)?.box;
    if (last && before && box[1] < (before[1] + before[3]) / 2 && box[3] > (before[1] + before[3]) / 2) last.push(now); else out.push([now]);
  });
  return out.map(words => { const box = words.map(w => w.box).reduce(around); return { text: words.map(w => w.text).join(' '), box, words, size: (x.whole ? box[3] - box[1] : Math.max(...words.map(w => at[w.i]![3])) * z) / LINE }; });
}

/** All photos of a picture. The words of a turned one have the box around their corners, see whereIs(). */
export function photos(film: Film, s: Seen, format: Format): Shown[] {
  return s.things.flatMap((x, at): Shown[] => {
    const a = film.assets[x.id], [p, q] = (a && whereIs(x, a, [0, 0, a.w, a.h])?.corners) ?? [], area = inside(x.box, format), over = s.things.slice(at + 1).filter(y => y.kind !== 'icon');
    if (x.kind !== 'picture' || !a || !p || !q || !size(area) || over.some(y => hides(y, area))) return [];
    const [wide, high] = [q[0] - p[0], q[1] - p[1]], z = Math.hypot(wide, high) / a.w, lies = Math.abs(Math.atan2(high, wide)) * 180 / Math.PI, under = s.things.slice(0, at).findLast(y => y.id === x.id && size(common(y.box, x.box)) >= size(x.box) / 2);
    const lines = (a.words ?? []).flatMap(b => linesOf(b, x, a, z)).filter(({ box }) => { const on = common(box, area); return on[2] - on[0] > 1 && on[3] - on[1] > 1 && !over.some(y => hides(y, on)); });
    return [{ x, at, a, z, lies, area, over, lines, ...(under ? { under } : {}) }];
  });
}

/** A photo that comes nearer very slowly rests as far as one sees it: only its edges outside of the card are faster than that. The rules judge what rests, and a slow approach must not be a way around them. */
export function resting(seen: Seen[], format: Format): Seen[] {
  return seen.map((s, i) => {
    const sides = [seen[i - 1], seen[i + 1]].filter(y => y?.scene === s.scene), count = new Map<string, number>();
    return { ...s, things: s.things.map(x => {
      const n = count.get(x.id) ?? 0; count.set(x.id, n + 1);          // the same photo may stand there more than once
      return !x.settled && wholeOf(x) && sides.length && sides.every(y => held(x, y!.things.filter(q => q.id === x.id)[n], format)) ? { ...x, settled: true } : x;
    }) };
  });
}

/** True if a photo looks the same there, and everything that one sees of it moves by less than 1.5 px. */
function held(x: SeenThing, there: SeenThing | undefined, format: Format): boolean {
  const from = wholeOf(x), to = there && wholeOf(there); if (!from || !to || Math.abs(there.o - x.o) >= 0.02) return false;
  return inside(x.box, format).every((v, i) => Math.abs(there.box[i]! - x.box[i]!) < 1.5 && Math.abs(follow(v, i, from, to) - v) < 1.5);
}

/** How well words can be read, from 1 to 21. In a photo that is only `o` opaque the ink gets closer to its ground. */
export const contrast = ([ink, ground]: [ink: string, ground: string], o: number): number => { const back = rgb(ground); return ratio(rgb(ink).map((v, i) => lerp(back[i]!, v, o)), back); };

/** Words as a scene writes them. */
const code = (words: string | string[]): string => (Array.isArray(words) ? `[${words.map(code).join(', ')}]` : words.includes("'") ? JSON.stringify(words) : `'${words}'`);
/** Words of a photo as a scene writes them, so that the kit finds just these: every piece that stands there in one go, and its number if it stands there more than once, as in 'Seite 4#2'. */
export function naming(a: Asset, words: Word[]): string {
  const pieces: Word[][] = []; for (const w of words) { const last = pieces.at(-1)?.at(-1); if (last?.of === w.of && last.i === w.i - 1) pieces.at(-1)!.push(w); else pieces.push([w]); }
  const names = pieces.flatMap(piece => {
    const said = piece.map(w => w.text).join(' '), want = piece.map(w => plainWord(w.text)).filter(Boolean), first = piece.find(w => plainWord(w.text)); if (!first) return [];
    const all = (a.words ?? []).flatMap(of => { const list = of.text.split(' ').map((w, i) => ({ of, i, w: plainWord(w) })).filter(x => x.w); return list.filter((_, n) => want.every((w, j) => list[n + j]?.w === w)); }), nth = all.findIndex(x => x.of === first.of && x.i === first.i) + 1;
    return [nth > 1 || /#\d+$/.test(said) ? `${said}#${nth}` : said];
  });
  return code(names.length === 1 ? names[0]! : names);
}
