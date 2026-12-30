// The drawing kit: everything a scene may use. It draws in pixels of the full picture, whatever size the canvas has.
// Nothing here remembers anything from the picture before. The same second always gives the same picture.
import { FilmError } from './error.ts';
import { ICONS } from './icons.ts';
import { calm, clamp, lerp, light, out, pr, ratio, rgb, rgba, rnd, spring, TAU } from './math.ts';
import { PRESETS } from './presets.ts';
import type { News, SeenFrame, SeenText, SeenThing } from './seen.ts';
import { SIZE, type Area, type Film, type Format, type Kit, type Mode, type Photo, type Pose, type PutStyle, type TextRole, type TypeStyle } from './types.ts';
import { colorsOf, plainWord, signsOf, wordsOf } from './words.ts';

export type Box = [number, number, number, number];                               // left, top, right, bottom in pixels of the full picture
type Color = [number, number, number];
/** A text in rows, all in pixels. `last`: how wide its last row is. */
interface Rows { list: string[]; size: number; high: number; wide: number; last: number }
/** One row of marked words in a photo, with the colours of its letters and of the marker. */
interface Marked { b: Box; ink: Color; dye: Color }
const MORE = 0.3;                                                                  // so far around its words, as a share of their height, the marker of a photo may reach
/** `zoom`, `at` and `to` are for a page: the point `at` of the picture stands at the share `to` of the canvas. */
export interface View { format: Format; mode: Mode; zoom?: number; at?: [number, number]; to?: [number, number] }
export type Picture = CanvasImageSource & { width: number; height: number };
/** What a picture is drawn for. 'notes' paints nothing. 'bare' leaves out the texts. The last three measure what one can see of the texts and of the product: each of them has a colour channel that is full in 'one' and empty in 'two', and all the rest is the same in both. So where the two differ nothing covers it. 'letters' has only the texts, as if they were lights, on black. */
export type Way = 'film' | 'notes' | 'bare' | 'one' | 'two' | 'letters';
/** Which channel it is for the n-th text, or for the n-th picture of the product, and whether it is empty in 'one' instead. Neighbours differ, so nobody takes one for the other where they lie over each other. */
export const channel = (n: number, text: boolean): [number, number] => (text ? [1 + n % 2, n % 4 < 2 ? 1 : -1] : [0, n % 2 ? -1 : 1]);
/** The number of a text. The same words once more on top of it have the same one: they hide nothing, because people still read them. */
export const numberOf = (texts: SeenText[], id: string): number => { const n = texts.findIndex(x => x.id === id); return n < 0 ? texts.length : n; };
/** Notes taken while a picture is drawn. `own` is on while the kit itself writes text. `inks`: the colour of each text. `typed`: how many signs stand there. `assets`: how wide each picture is drawn at most, all of it and not only the part that is shown. */
export interface Rec { way: Way; own: boolean; colors: Set<string>; fonts: Set<string>; raw: string[]; texts: SeenText[]; inks: string[]; things: SeenThing[]; frames: SeenFrame[]; news: News[]; typed: Map<string, number>; assets: Map<string, number>; words: Set<string> }
export const newRec = (way: Way = 'film'): Rec => ({ way, own: false, colors: new Set(), fonts: new Set(), raw: [], texts: [], inks: [], things: [], frames: [], news: [], typed: new Map(), assets: new Map(), words: new Set() });
/** The corners of a rectangle, clockwise from the upper left one. */
export const cornersOf = ([l, t, r, b]: Box): [x: number, y: number][] => [[l, t], [r, t], [r, b], [l, b]];

export interface Engine {
  kit: Kit;
  /** Prepares an empty picture for second `t` of a scene. */
  begin(scene: Film['scenes'][number], t: number, view: View, rec: Rec | null, watched: CanvasRenderingContext2D | null): void;
  /** Call this after fonts have been loaded. */
  forget(): void;
}

/** A scene asks for things by their name. Every object also has a "constructor", which nobody has put there and which leads out of the drawing. */
const own = <T>(all: Record<string, T>, name: string): T | undefined => (Object.hasOwn(all, name) ? all[name] : undefined);

export function makeKit(cv: HTMLCanvasElement, raw: CanvasRenderingContext2D, film: Film, pictures: Record<string, (Picture | undefined)[]>): Engine {
  let cx = raw, rec: Rec | null = null, view: View = { format: 'tall', mode: 'film' };
  let now = 0, W = 1080, H = 1920, from = 0, to = 0, scale = 1, ox = 0, oy = 0, inside = 0, lines = 0, card: Box | null = null, layer: string | undefined, fade = 1, deep = 0;
  let mix: CanvasRenderingContext2D | null = null, side: CanvasRenderingContext2D | null = null; const kept: CanvasRenderingContext2D[] = [];
  const dyes = new Set<string>(), caps = new Map<string, number>(), sizes = new Map<string, Rows>(), plain = new Map<string, [Picture, Picture | null]>(), color = film.colors;
  const tint = `#${rgb(color.accent2).map(v => Math.round(lerp(255, v, 0.45)).toString(16).padStart(2, '0')).join('')}`;          // what a marker looks like if the product has none

  const left = () => view.mode === 'page' && !inside;                             // free text belongs to the page there, not to the picture
  const visible = (o: number) => rec !== null && fade * cx.globalAlpha * o > 0.004;
  const alpha = (c: string, o: number) => `rgba(${rgb(c)},${o})`;
  /** The picture as people see it, and none that only measures. */
  const real = () => !rec || rec.way === 'film' || rec.way === 'bare';
  /** The colour of a text or of a picture of the product in a picture that only measures. */
  const mark = (n: number, text: boolean, o = 1) => {
    const [c, way] = channel(n, text), lights = rec!.way === 'letters', v = Array(3).fill(lights ? 0 : 128); v[c] = lights || (rec!.way === 'two') === way < 0 ? 255 : 0;
    if (lights) cx.globalCompositeOperation = 'lighter'; return `rgba(${v},${o})`;
  };
  const canvas = () => cv.ownerDocument.createElement('canvas').getContext('2d')!;

  const cut = (p: Box, q: Box): Box => [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])];
  const around = (p: Box, q: Box): Box => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
  /** What a rectangle fills once `to` has moved each of its corners. */
  const moved = (b: Box, to: (x: number, y: number) => [number, number]): Box => cornersOf(b).map(([x, y]): Box => { const [u, v] = to(x, y); return [u, v, u, v]; }).reduce(around);
  /** Where a rectangle lies on the canvas, after everything that moves, turns or scales it. */
  const spot = (b: Box): Box => { const m = cx.getTransform(); return moved(b, (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); };
  /** The same in pixels of the full picture. */
  const place = (b: Box): Box => spot(b).map((v, i) => (v - (i % 2 ? oy : ox)) / scale) as Box;
  const turned = (b: Box) => cornersOf(b).map(([x, y]) => place([x, y, x, y]).slice(0, 2) as [number, number]);
  const zoomed = () => { const m = cx.getTransform(); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / scale; };
  const level = () => { const m = cx.getTransform(); return !m.b && !m.c; };        // nothing around it is turned
  const state = () => ({ o: +(fade * cx.globalAlpha).toFixed(3), settled: true, move: layer });
  const thing = (id: string, kind: SeenThing['kind'], at: Box, product = false, more: Partial<SeenThing> = {}) => {
    const b = place(at); if (visible(1)) return rec!.things[rec!.things.push({ id, kind, product, box: card ? cut(b, card) : b, ...state(), ...(level() ? {} : { corners: turned(at) }), ...more }) - 1];
  };

  /** Runs `draw` moved, turned and scaled like the pose, and puts everything back afterwards. */
  const posed = <T>(m: Partial<Pose> & { x: number; y: number }, draw: () => T): T | undefined => {
    const o = m.o ?? 1; if (o <= 0.004) return;                                     // one step of 255: nobody can see that, see visible()
    const before = layer; if (m.id) layer = m.id;
    cx.save(); cx.globalAlpha *= clamp(o); cx.translate(m.x, m.y);
    if (m.r) cx.rotate(m.r * Math.PI / 180);
    if (m.s !== undefined && m.s !== 1) cx.scale(m.s, m.s);
    try { return draw(); } finally { cx.restore(); layer = before; }
  };

  /** The part `b` of the canvas in whole pixels: left, top, width and height. */
  const area = (b: Box, on = cv): Box => { const [l, t, r, u] = cut(b, [0, 0, on.width, on.height]), x = Math.floor(l), y = Math.floor(t); return [x, y, Math.ceil(r) - x, Math.ceil(u) - y]; };
  /** What is to be seen through is drawn in full, and then so much of the picture from before is laid over it again. So it is one picture whose parts and whose shadow do not shine through each other. It stays on the same canvas, because a scene may hold that. `b`: where it can draw. */
  const asOne = (b: Box, draw: () => void) => {
    const o = cx.globalAlpha, [x, y, w, h] = area(b); if (o > 0.996 || w <= 0 || h <= 0) return draw();
    const before = fade, c = kept[deep] ??= canvas(), paints = rec?.way !== 'notes'; if (paints) { c.canvas.width = w; c.canvas.height = h; c.drawImage(cv, -x, -y); }
    deep++; fade *= o; cx.save(); cx.globalAlpha = 1;
    try { draw(); } finally { cx.restore(); deep--; fade = before; }
    if (paints) { raw.save(); raw.resetTransform(); raw.globalCompositeOperation = 'source-over'; raw.globalAlpha = 1 - o; raw.drawImage(c.canvas, x, y); raw.restore(); }
  };

  // ---- text
  const textOf = (id: string) => {
    const t = own(film.texts, id);
    if (!t) throw new FilmError('text-unknown', `There is no text "${id}" in script.json. A scene names a text, it does not contain it.`, id);
    return t;
  };
  const font = (style: TypeStyle, size: number) => {
    const f = film.brand.fonts[style.face ?? 'display'], weight = style.weight ?? (style.face === 'body' ? 500 : 700), track = style.track ?? f.track;
    cx.font = `${weight} ${size}px "${f.family}"`; cx.letterSpacing = `${track * size}px`;
    return { track: track * size, key: `${weight} 1000px "${f.family}"` };
  };
  const width = (s: string, track: number) => (s ? cx.measureText(s).width - track : 0);
  const leading = (style: TypeStyle) => style.leading ?? (style.face === 'body' ? 1.36 : 1.08);
  /** Where the next letter comes, while something is typed. */
  const caret = (x: number, y: number, size: number) => { cx.fillStyle = color.accent; cx.fillRect(x + size * 0.1, y - size * 0.55, Math.max(3, size * 0.07), size * 1.1); };
  /** Height of a capital letter as a share of the size, so that text stands in the middle and not on a line. Browsers round it to whole pixels, so it is measured once, large. */
  const cap = (key: string) => {
    let c = caps.get(key);
    if (c === undefined) { const before = cx.font; cx.font = key; c = cx.measureText('H').actualBoundingBoxAscent / 1000; cx.font = before; caps.set(key, c); }
    return c;
  };
  const write = (s: string, x: number, y: number) => { if (rec?.way === 'bare') return; if (rec) rec.own = true; cx.fillText(s, x, y); if (rec) rec.own = false; };
  /** Rows of text around 0, 0. Returns the box of what is really painted. */
  const rows = (id: string, list: { full: string; part: string }[], size: number, style: TypeStyle, top = 0): Box | null => {
    const { track, key } = font(style, size), lead = leading(style) * size, base = cap(key) * size / 2, align = style.align ?? 'center';
    cx.textAlign = 'left'; cx.textBaseline = 'alphabetic'; cx.fillStyle = style.color; if (!real()) cx.fillStyle = mark(numberOf(rec!.texts, id), true, rgba(cx.fillStyle)[3]!);
    let b: Box | null = null;
    list.forEach(({ full, part }, i) => {
      if (!part.trim()) return;
      const w = width(full, track), x = align === 'center' ? -w / 2 : align === 'right' ? -w : 0, y = top + i * lead + base;
      write(part, x, y);
      if (rec) {
        const m = cx.measureText(part), r: Box = [x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent];
        b = b ? around(b, r) : r;
      }
    });
    return b;
  };
  /** A marker over the rows that have just been drawn: from the left, one after the other, and the letters on it have the colour that is easiest to read there. */
  const highlight = (list: string[], size: number, style: TypeStyle, top: number) => {
    const [p, dye = tint] = style.marker!, { track, key } = font(style, size), high = cap(key) * size, ink = [color.ink, color.onAccent].reduce((a, b) => (ratio(rgb(a), rgb(dye)) >= ratio(rgb(b), rgb(dye)) ? a : b)), wide = list.map(l => width(l, track)), air = 0.14 * size; let rest = clamp(p) * wide.reduce((a, b) => a + b, 0);
    wide.forEach((w, i) => {
      const go = Math.min(w, rest), x = style.align === 'left' ? 0 : style.align === 'right' ? -w : -w / 2, y = top + i * leading(style) * size - high / 2, box: Box = [x - air, y - air, x + go + (go < w ? 0 : air), y + high + 1.5 * air]; rest -= go; if (go <= 0) return;
      cx.save(); cx.beginPath(); cx.roundRect(box[0], box[1], box[2] - box[0], box[3] - box[1], 0.12 * size); cx.clip();
      if (dye === tint || dyes.has(dye)) aside(box, c => flood(c, 'source-over', ...rgb(dye) as Color)); else { cx.fillStyle = dye; cx.fill(); }          // the marker of the product is no colour of the brand, and no scene has chosen it
      rows('', [{ full: list[i]!, part: list[i]! }], size, { ...style, color: ink }, top + i * leading(style) * size); cx.restore();
    });
    if (p > 0.5) cx.fillStyle = ink;
  };
  const note = (id: string, text: string, role: TextRole | 'caption', b: Box | null, size: number, list: string[]) => {
    if (!b || !visible(1)) return;
    const words = Math.max(...list.map(l => wordsOf(l).length));
    rec!.inks.push(cx.fillStyle as string); rec!.texts.push({ id, text, role, box: place(b), size: size * zoomed(), words, card, ...state(), contrast: 0 });
  };
  /** The letters of the name beside the logo: its first part is bold. */
  const beside = (weight: number, size: number): void => { const { family, track } = film.brand.fonts.logo; cx.font = `${weight} ${size}px "${family}"`; cx.letterSpacing = `${track * size}px`; };
  /** How wide the logo is if its sign is so high. Without a name beside it the logo has it in its picture. A wide one gets about the room that a sign with its name takes. */
  const logoWide = (size: number, mark = pictures['brand.mark']?.[0]): number => {
    const [one, two] = film.brand.logo.words; if (!one && !two && mark) return Math.min(size * mark.width / mark.height, size * 3.2);
    cx.save(); beside(700, size * 0.42); const first = cx.measureText(one).width; beside(500, size * 0.42); const second = cx.measureText(two).width; cx.restore(); return size * 1.28 + Math.max(first, second);
  };
  /** The rows of a text, the size of its letters in this style, and how high it is: from the top of its first capital letter to the line on which the last row stands. */
  const sized = (id: string, style: TypeStyle): Rows => {
    const texts = [id, style.with ?? []].flat().map(x => textOf(x).text), key = JSON.stringify([texts, style]), known = sizes.get(key); if (known) return known;
    cx.save(); const f = font(style, 100), high = (n: number) => (n - 1) * leading(style) + cap(f.key), { w, h, flat } = style, widths = new Map<string, number>();
    const long = (s: string) => { let n = widths.get(s); if (n === undefined) widths.set(s, n = Math.max(1, width(s, f.track)) / 100); return n; }, widest = (list: string[]) => Math.max(...list.map(long));
    /** With an area of w x h it breaks at its spaces too. Tried is every width that one of its rows can have. The largest letters win, then the fewest rows, then the most even ones. */
    const fit = (text: string, most: number): { list: string[]; size: number } => {
      const lines = flat ? [text.replaceAll('\n', ' ')] : text.split('\n'), at = (list: string[]) => ({ list, size: Math.min(most, w ? w / widest(list) : Infinity, h ? h / high(list.length) : Infinity) });
      if (!w || !h || flat) return at(lines);
      const words = lines.map(l => l.split(' ')), least = widest(words.flat());
      return [...new Set(words.flatMap(l => l.flatMap((_, i) => l.slice(i).map((_, n) => long(l.slice(i, i + n + 1).join(' '))))))].filter(v => v >= least).sort((a, b) => a - b).map(v => at(words.flatMap(l => {
        const rows: string[] = []; for (const word of l) { const next = `${rows.at(-1)} ${word}`; if (rows.length && long(next) <= v) rows[rows.length - 1] = next; else rows.push(word); } return rows;
      }))).reduce((p, q) => (q.size > p.size + 0.01 || (q.size > p.size - 0.01 && q.list.length < p.list.length) ? q : p));
    };
    const size = Math.min(...texts.map(x => fit(x, style.size ?? (textOf(id).role === 'note' ? film.brand.rules.minNote : w ? Infinity : 100)).size)), { list } = fit(texts[0]!, size);
    if (sizes.size > 400) sizes.clear();                                          // a size that changes with every picture
    const rows = { list, size, high: high(list.length) * size, wide: widest(list) * size, last: long(list.at(-1)!) * size }; cx.restore(); sizes.set(key, rows); return rows;
  };
  /** Breaks at spaces, and where the text itself has a line break. */
  const wrap = (s: string, w: number, track: number): string[] => s.split('\n').flatMap(part => {
    const lines: string[] = [''];
    for (const word of part.split(' ')) { const l = lines.at(-1)!, next = l ? `${l} ${word}` : word; if (l && width(next, track) > w) lines.push(word); else lines[lines.length - 1] = next; }
    return lines;
  });

  // ---- pictures
  const assetOf = (id: string) => {
    const a = own(film.assets, id);
    if (!a) throw new FilmError('asset-unknown', `There is no picture "${id}" in assets/assets.json.`, id);
    return a;
  };
  const image = (id: string): { list: (Picture | undefined)[]; product: boolean } => {
    const a = assetOf(id); rec?.assets.set(id, rec.assets.get(id) ?? 0);
    return { list: pictures[id] ?? [], product: a.product ?? false };
  };
  /** Mixes a colour, or a grey, into all that the clip leaves free, however it is turned. */
  const flood = (c: CanvasRenderingContext2D, mode: GlobalCompositeOperation, r: number, g = r, b = r) => { c.globalCompositeOperation = mode; c.fillStyle = `rgb(${[r, g, b].map(Math.round)})`; c.fillRect(-1e5, -1e5, 2e5, 2e5); };
  /** Draws the part `b` of the picture on a canvas of its own, which is just as large, and then lays it onto the picture in one piece: pixel on pixel, so there is no seam. */
  const aside = (b: Box, draw: (c: CanvasRenderingContext2D) => void) => {
    const [x, y, w, h] = area(spot(b)); if (w <= 0 || h <= 0 || rec?.way === 'notes') return;
    const c = side ??= canvas(), m = cx.getTransform(); c.canvas.width = w; c.canvas.height = h;
    c.setTransform(m.a, m.b, m.c, m.d, m.e - x, m.f - y); c.imageSmoothingQuality = 'high'; draw(c);
    cx.save(); cx.resetTransform(); cx.drawImage(c.canvas, x, y); cx.restore();
  };
  /** Moves to where a photo lies. `draw` gets its place and that of the whole photo, both around 0, 0, what draws the photo, what fades it, and over how much each edge does. */
  const lay = <T>(id: string, m: Picture | undefined, x: number, y: number, w: number, st: PutStyle, draw: (box: Box, whole: Box, onto: (c: CanvasRenderingContext2D) => void, fade: (c: CanvasRenderingContext2D) => void, soft: Box) => T) => {
    const a = film.assets[id]!, [cxs, cys, cw, ch] = st.crop ?? [0, 0, 1, 1], pw = m?.width ?? a.w, ph = m?.height ?? a.h, h = w * (ph * ch) / (pw * cw), fw = w / cw, fh = h / ch, l = -w / 2 - cxs * fw, u = -h / 2 - cys * fh;
    const box: Box = [-w / 2, -h / 2, w / 2, h / 2], whole: Box = [l, u, l + fw, u + fh];
    const soft = box.map((v, i) => { const off = Math.abs(v - whole[i]!); return off < 0.1 ? 0 : Math.min(st.soft ?? 0, 3 * off, (i % 2 ? h : w) / 2); }) as Box;      // it grows with what is cut off, so that nothing jumps when a crop begins to close in
    return posed({ x, y, s: st.s, r: st.r, o: st.o }, () => {
      if (st.radius) { cx.beginPath(); cx.roundRect(-w / 2, -h / 2, w, h, st.radius); cx.clip(); }
      return draw(box, whole, c => {
        if (m && a.product && !real()) { c.fillStyle = mark(rec!.things.filter(x => x.product).length, false); c.fillRect(-w / 2, -h / 2, w, h); }
        else if (m) c.drawImage(m, pw * cxs, ph * cys, pw * cw, ph * ch, -w / 2, -h / 2, w, h);
      }, c => {
        c.globalCompositeOperation = 'destination-out';
        soft.forEach((n, i) => {                                                    // the paper turns, so that each edge in its turn is the left one
          const to = n - Math.abs(box[i]!), g = c.createLinearGradient(to - n, 0, to, 0);
          for (let q = 0; q <= 1; q += 0.25) g.addColorStop(q, `rgba(0,0,0,${1 - calm(q)})`);
          c.fillStyle = g; if (n) c.fillRect(to, -1e5, -1e5, 2e5);                    // from far outside, so that no faint line stays at the edge
          c.transform(0, 1, -1, 0, 0, 0);
        });
      }, soft);
    });
  };
  const paint = (id: string, m: Picture | undefined, x: number, y: number, w: number, st: PutStyle = {}, product: boolean) =>
    lay(id, m, x, y, w, st, (box, whole, onto, fade, soft) => {
      const fades = soft.some(Boolean), b = place(box), rest = card ? cut(b, card) : b, z = zoomed(), a = film.assets[id]!, wide = (whole[2] - whole[0]) * z, blown = +(wide / a.w).toFixed(2);
      if (fades) aside(box, c => { onto(c); fade(c); }); else onto(cx);
      rec?.assets.set(id, Math.max(rec.assets.get(id)!, wide));
      return thing(id, 'picture', box, product, { ...(blown > 1 && !/\.svg$/i.test(a.file) ? { blown } : {}), ...(level() ? { whole: place(whole) } : { turned: turned(whole) }), ...(fades ? { soft: soft.map((n, i) => Math.max(0, n * z - Math.abs(rest[i]! - b[i]!))) as Box } : {}) });
    });

  // ---- words in a photo
  const unmeasured = (id: string, what: string) => new FilmError('words-unknown', `Nobody knows ${what} the picture "${id}". That is measured when the studio takes a photo: npx studio shoot ${film.id} ${id}`, id);
  /** These words of a photo, one by one, with the signs between them. They count as they are read: capital letters and signs make no difference. A sign alone at the beginning or the end, like that of a paragraph, comes along if it stands right beside them. */
  const find = (id: string, words: string | string[]) => [words].flat().flatMap(one => {
    rec?.words.add(id);
    const a = assetOf(id), [, said = '', nth = '1'] = /^(.*?)(?:#(\d+))?$/s.exec(one.trim())!, parts = said.split(/\s+/), want = parts.map(plainWord).filter(Boolean); let times = 0;
    if (!a.words) throw unmeasured(id, 'where words stand in');
    for (const block of a.words) {
      const text = block.text.split(' '), all = block.at.map((at, i) => ({ at, colors: colorsOf(block, i), i, w: plainWord(text[i] ?? '') })), list = all.filter(x => x.w);
      const beside = (i: number) => { const [p, q] = [block.at[i], block.at[i + 1]]; return p && q && Math.abs(p[1] + p[3] / 2 - q[1] - q[3] / 2) < q[3] / 2 && q[0] - p[0] - p[2] < q[3]; };          // in the same row, and not farther away than a letter is high
      for (let n = 0; want.length && n + want.length <= list.length; n++) if (want.every((w, j) => list[n + j]!.w === w) && ++times === +nth) {
        let from = list[n]!.i, to = list[n + want.length - 1]!.i;
        for (let i = parts.findIndex(plainWord); i-- && text[from - 1] === parts[i] && beside(from - 1);) from--;
        for (let i = parts.findLastIndex(plainWord); ++i < parts.length && text[to + 1] === parts[i] && beside(to);) to++;
        return all.slice(from, to + 1);
      }
    }
    const all = [...new Set(a.words.map(w => w.text))], near = all.filter(t => { const has = t.split(' ').map(plainWord); return want.some(w => has.includes(w)); }), show = [...new Set([...near, ...all])].slice(0, 8);
    throw new FilmError('words-unknown', times ? `"${said}" stands only ${times === 1 ? 'once' : `${times} times`} in the photo "${id}".`
      : `In the photo "${id}" there is no "${said}" in one piece. It has ${show.map(t => `"${t.length > 60 ? `${t.slice(0, 59)}…` : t}"`).join(', ') || 'no words'}${all.length > show.length ? ', and more in assets/words.json' : ''}.`, id);
  });
  /** Where words stand in a photo, in its own pixels. */
  const wordsAt = (id: string, words: string | string[]): Box => find(id, words).map(({ at: [l, t, w, h] }): Box => [l, t, l + w, t + h]).reduce(around);
  /** The rows in which these words of a photo stand, the colour of its paper, and whether they are marked there already. The paper is what most of the other words stand on, and a grey one rather than a coloured one. */
  const marked = (id: string, found: ReturnType<typeof find>) => {
    const lines: Marked[] = [], count = new Map<string, number>(); if (found.some(w => !w.colors)) throw unmeasured(id, 'the colours of the words in');
    for (const { at: [x0, y0, w0, h0], colors: [ink, dye] = ['', ''] } of found) {
      const last = lines.at(-1), b: Box = [x0, y0, x0 + w0, y0 + h0]; if (last && y0 < last.b[3] - h0 / 2) last.b = around(last.b, b); else lines.push({ b, ink: rgb(ink) as Color, dye: rgb(dye) as Color });
    }
    for (const w of film.assets[id]!.words!) w.at.forEach((at, i) => { const c = colorsOf(w, i)?.[1], v = c && rgb(c); if (v) count.set(c, (count.get(c) ?? 0) + (found.some(f => `${f.at}` === `${at}`) ? 0.001 : (1 - (Math.max(...v) - Math.min(...v)) / 255) ** 2)); });
    const paper = rgb([...count].sort((q, r) => r[1] - q[1])[0]![0]) as Color, own = lines.find(({ dye }) => dye.some((v, i) => Math.abs(v - paper[i]!) > 12)); return { lines, paper, there: !!own, dye: own ? found.find(w => `${rgb(w.colors![1])}` === `${own.dye}`)!.colors![1] : tint };
  };
  /** What has to be added to a photo, and what has to be taken from it, so that these words are not marked: every colour between that of the letters and that of the marker goes to the same place between the letters and the paper. It is worked out once, in the pixels of the photo, because a photo that is drawn larger or smaller has other colours at every edge. */
  const unmarked = (id: string, m: Picture, lines: Marked[], paper: Color): [add: Picture, take: Picture | null] => {
    const key = `${id} ${m.width} ${JSON.stringify(lines)}`, known = plain.get(key); if (known) return known;
    const [c, add, take] = [canvas(), canvas(), canvas()], z = m.width / film.assets[id]!.w; for (const x of [c, add, take]) { x.canvas.width = m.width; x.canvas.height = m.height; x.fillRect(0, 0, m.width, m.height); } c.drawImage(m, 0, 0); let less = false;
    for (const { b, ink, dye } of lines) {
      const air = (b[3] - b[1]) * MORE, [x, y, w, h] = area([b[0] - air, b[1] - air, b[2] + air, b[3] + air].map(v => v * z) as Box, c.canvas), { data } = c.getImageData(x, y, w, h), [more, fewer] = [add.getImageData(x, y, w, h), take.getImageData(x, y, w, h)];
      /** How far a colour lies on the way from the letters to this one, and how far beside it. */
      const way = (to: Color) => { const d = to.map((v, i) => v - ink[i]!), long = d.reduce((n, v) => n + v * v, 0) || 1; return (at: number) => { const n = clamp(d.reduce((sum, v, i) => sum + v * (data[at + i]! - ink[i]!), 0) / long); return [n, d.reduce((sum, v, i) => sum + (data[at + i]! - ink[i]! - v * n) ** 2, 0)] as const; }; }, marked = way(dye), free = way(paper);
      for (let at = 0; at < data.length; at += 4) {
        const [n, off] = marked(at); if (off >= free(at)[1]) continue;             // it lies on the way to the paper: another word beside it
        for (let i = 0; i < 3; i++) { const v = lerp(ink[i]!, paper[i]!, n) - data[at + i]!; more.data[at + i] = Math.max(0, v); fewer.data[at + i] = Math.max(0, -v); if (v < -1) less = true; }
      }
      add.putImageData(more, x, y); take.putImageData(fewer, x, y);
    }
    const both: [Picture, Picture | null] = [add.canvas, less ? take.canvas : null]; plain.set(key, both); return both;
  };
  const photo = (id: string, m: Picture | undefined, x: number, y: number, w: number, st: PutStyle = {}, seen?: SeenThing, done = new Map<Area, number>()): Photo => ({
    get at(): Area { const a = film.assets[id]!, [, , cw, ch] = st.crop ?? [0, 0, 1, 1], h = w * (a.h * ch) / (a.w * cw); return [x - w / 2, y - h / 2, w, h]; },
    frame(words, p = 1, margin = 16) { const [l, t, bw, bh] = this.box(words, margin); kit.outline(l, t, bw, bh, 14, color.accent, 7, p); },
    around(words) {
      const a = film.assets[id]!, z = this.at[2] / ((st.crop?.[2] ?? 1) * a.w), [L, T, R, B] = wordsAt(id, words); if (!a.boxes) throw unmeasured(id, 'the buttons and fields in');
      const [l, t, w0, h0, round] = a.boxes.filter(([bl, bt, bw, bh]) => bl <= L + 2 && bt <= T + 2 && bl + bw >= R - 2 && bt + bh >= B - 2).sort((p, q) => p[2] * p[3] - q[2] * q[3])[0] ?? [0, 0, a.w, a.h, a.round ?? 0], [ax, ay] = this.at, [cx0, cy0] = st.crop ?? [0, 0];
      return [ax + (l - cx0 * a.w) * z, ay + (t - cy0 * a.h) * z, w0 * z, h0 * z, round * z];
    },
    tap(words, p) {
      if (p <= 0 || p >= 1) return;
      const [l, t, bw, bh, round] = this.around(words), r = l + bw, b = t + bh, press = calm(clamp(p / 0.25)) * (1 - calm(clamp((p - 0.45) / 0.4))), a = film.assets[id]!, z = this.at[2] / ((st.crop?.[2] ?? 1) * a.w), [ax, ay, aw, ah] = this.at, [cl, ct] = st.crop ?? [0, 0];
      // the ring stays away from everything beside the button, and inside of what holds it
      const free = [[ax, ay, ax + aw, ay + ah], ...[...a.words!.flatMap(w => w.at), ...a.boxes!].map(([x0, y0, w0, h0]) => { const X = ax + (x0 - cl * a.w) * z, Y = ay + (y0 - ct * a.h) * z; return [X, Y, X + w0 * z, Y + h0 * z]; })] as Box[];
      const room = Math.min(26, ...free.flatMap(([L, T, R, B]) => (L <= l + 1 && T <= t + 1 && R >= r - 1 && B >= b - 1 ? [l - L, t - T, R - r, B - b] : [Math.max(L - r, l - R, T - b, t - B)])).filter(v => v > 1)) - 5, far = 2 + room * out(p);
      kit.fill(l, t, bw, bh, round, color.ink, 0.32 * press); if (room > 3) kit.outline(l - far, t - far, bw + 2 * far, bh + 2 * far, round + far, alpha(color.accent, 0.8 * (1 - p)), 5);
    },
    typed(words, p, empty) {
      if (p >= 1) return;
      const [l, t, bw, bh] = this.box(words); kit.put(empty, x, y, w, st); kit.rows(id, words, l + bw / 2, t + bh / 2, bw, bh, p);
    },
    marker(words, p = 1) {
      const a = film.assets[id]!, { lines, paper, there } = marked(id, find(id, words)); let rest = clamp(p) * lines.reduce((n, { b }) => n + b[2] - b[0], 0);
      busy(`marker ${id} ${[words].flat()[0]}`, p); if (!real() || !m) return;
      lay(id, m, x, y, w, st, (box, [l, t, r, u], onto, fade) => {
        const z = (r - l) / a.w, on = ([x0, y0, x1, y1]: Box): Box => cut([l + x0 * z, t + y0 * z, l + x1 * z, t + y1 * z], box), done: Box[] = [];
        lines.forEach(({ b, ink }, i) => {
          const wide = b[2] - b[0], high = b[3] - b[1], to = b[0] + Math.min(wide, rest); rest -= to - b[0]; if (to > b[0]) done.push(on([b[0], b[1], to, b[3]]));
          // up to the middle between two rows, so that none touches the marker of the other
          const half = (n: Marked | undefined, side: 1 | 3) => (n ? Math.min(high * MORE, Math.abs(n.b[4 - side]! - b[side]!) / 2) : high * MORE), area = on(there ? [to > b[0] ? to : b[0] - high * MORE, b[1] - half(lines[i - 1], 1), b[2] + high * MORE, b[3] + half(lines[i + 1], 3)] : [b[0] - high * 0.06, b[1], to + high * 0.06, b[3]]);
          if ((there ? to >= b[2] : to <= b[0]) || area[2] <= area[0] || area[3] <= area[1]) return;
          const dark = light(ink) < light(paper); cx.save(); cx.beginPath(); cx.roundRect(area[0], area[1], area[2] - area[0], area[3] - area[1], there ? 0 : high * 0.12 * z); cx.clip();
          if (there) unmarked(id, m, lines, paper).forEach((of, i) => { if (!of) return; cx.globalCompositeOperation = i ? 'difference' : 'lighter'; aside(area, c => { c.drawImage(of, l, t, r - l, u - t); c.globalCompositeOperation = 'destination-in'; onto(c); fade(c); }); });          // right while the photo fades, too
          else { cx.globalCompositeOperation = dark ? 'multiply' : 'screen'; aside(area, c => { flood(c, 'source-over', ...rgb(dark ? tint : color.accent2).map(v => (dark ? v : v * 0.45)) as Color); c.globalCompositeOperation = 'destination-in'; onto(c); fade(c); }); }
          cx.restore();
        });
        if (seen && p > 0.99) seen.strong = [...(seen.strong ?? []), ...done.filter(b => b[2] > b[0] && b[3] > b[1]).map(place)];
      });
    },
    strong(words, p = 1) {
      const all = find(id, words); if (all.some(w => !w.colors)) throw unmeasured(id, 'the colours of the words in');
      const found = all.filter(({ at }) => p > (done.get(at) ?? 0)); for (const { at } of found) done.set(at, p);          // twice would be too much
      if (found.length && real()) lay(id, m, x, y, w, st, (box, [l, t, r], onto, fade) => {
        const z = (r - l) / film.assets[id]!.w;
        for (const pair of new Set(found.map(w => `${w.colors}`))) {               // words with the same colours are done in one go
          const [ink, ground] = pair.split(',').map(rgb) as [Color, Color], dark = light(ink) < light(ground), reads = (n: number) => ratio(ink.map(v => lerp(v, dark ? 0 : 255, n)), ground);
          let n = 0; while (reads(n) < 7.1 && reads(n) + 0.05 < reads(1)) n += 0.01;                   // so far towards black or white. On a middle blue even white does not get to 7
          const far = ink.reduce((sum, v, i) => sum + [0.3, 0.59, 0.11][i]! * Math.abs(v - ground[i]!), 0);        // from the ground to the letters, as the mode "color" counts it
          const boxes = found.filter(w => `${w.colors}` === pair).map(({ at: [x, y, w, h] }) => cut([l + (x - h * 0.06) * z, t + y * z, l + (x + w + h * 0.06) * z, t + (y + h) * z], box)).filter(b => b[2] > b[0] && b[3] > b[1]); if (!boxes.length) continue;
          if (seen && p > 0.99) seen.strong = [...(seen.strong ?? []), ...boxes.map(place)];
          if (!n) continue;
          cx.save(); cx.beginPath(); for (const [x0, y0, x1, y1] of boxes) cx.rect(x0, y0, x1 - x0, y1 - y0); cx.clip(); cx.globalAlpha *= clamp(p); cx.globalCompositeOperation = dark ? 'multiply' : 'screen';
          // How near everything is to the colour of the letters, as a grey picture: the letters are white in it, and what is as far away from them as the ground, or farther, is black. So the ground stays exactly as it is, whatever its colour. Up to 5 steps nearer count as ground too, because the photos of a page are packed.
          aside(boxes.reduce(around), c => {
            flood(c, 'source-over', ...ink); onto(c); flood(c, 'difference', ...ink); flood(c, 'color', 0); flood(c, 'difference', 255); flood(c, 'color-burn', far - 5); flood(c, 'multiply', 255 * n); if (dark) flood(c, 'difference', 255); fade(c);
          });
          cx.restore();
        }
      });
    },
    box(words, margin = 0) {
      const a = film.assets[id]!, [l, t, cw, ch] = st.crop ?? [0, 0, 1, 1], z = w / (cw * a.w) * (st.s ?? 1), turn = (st.r ?? 0) * Math.PI / 180, b = wordsAt(id, words), mx = (l + cw / 2) * a.w, my = (t + ch / 2) * a.h;
      const [left, top, right, bottom] = moved(b, (px, py) => { const dx = (px - mx) * z, dy = (py - my) * z; return [x + dx * Math.cos(turn) - dy * Math.sin(turn), y + dx * Math.sin(turn) + dy * Math.cos(turn)]; });
      // A frame must not touch the words beside it. With a line of 8 or 9 px this leaves the 6 px there and the 4 px inside that check 8 wants, wherever there is room for both. Above its letters a line has air of its own.
      const air: Box = [margin, margin, margin, margin], less = (i: number, gap: number) => { if (gap > -2) air[i] = Math.max(0, Math.min(air[i]!, Math.max(Math.min(gap * z / 2, i === 1 ? 3.5 : 8.5), gap * z - 11))); };
      if (!turn) for (const { at } of a.words!) for (const [L, T, W, H] of at) {
        const R = L + W, B = T + H, over = L < b[2] + margin / z && R > b[0] - margin / z, beside = T < b[3] - 2 && B > b[1] + 2;
        if (over && !beside) { less(1, b[1] - B); less(3, T - b[3]); } else if (beside) { less(0, b[0] - R); less(2, L - b[2]); }
      }
      return [left - air[0], top - air[1], right - left + air[0] + air[2], bottom - top + air[1] + air[3]];
    },
  });

  /** Something that goes on right now, picture after picture. A spring never gets to 1, so the last hundredth does not count. */
  const busy = (id: string, p: number) => { if (rec && p > 0 && p <= 0.99) rec.news.push({ id, a: now, b: now, steady: true }); };
  /** What stands there of these rows when the share `p` of their signs is typed, and in which row the next one comes. */
  const typing = (id: string, list: string[], p: number) => {
    const all = list.map(signsOf), n = clamp(p) * all.flat().length; let rest = Math.round(n), last = 0; rec?.typed.set(id, n); busy(id, p);
    return { parts: all.map((signs, i) => { const part = signs.slice(0, Math.max(0, rest)).join(''); if (rest > 0) last = i; rest -= signs.length; return part; }), last };
  };
  /** A frame or a line that draws itself. Each has its number in the picture, so that two of them stay apart. */
  const grows = (p: number) => busy(`line ${++lines}`, p);
  const poly = (pts: [number, number][], p: number, lw: number, c: string, o = 1) => {
    grows(p);
    if (p <= 0 || o <= 0 || lw <= 0 || pts.length < 2) return;
    const len = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    let rest = clamp(p) * pts.slice(1).reduce((n, q, i) => n + len(pts[i]!, q), 0);
    cx.save(); cx.globalAlpha *= clamp(o); cx.strokeStyle = c; cx.lineWidth = lw; cx.lineCap = cx.lineJoin = 'round'; cx.beginPath(); cx.moveTo(...pts[0]!);
    for (let i = 1; i < pts.length && rest > 0; i++) { const a = pts[i - 1]!, b = pts[i]!, d = len(a, b), u = d ? Math.min(1, rest / d) : 1; cx.lineTo(lerp(a[0], b[0], u), lerp(a[1], b[1], u)); rest -= d; }
    cx.stroke(); cx.restore();
  };

  const kit: Kit = {
    get format() { return view.format; }, get mode() { return view.mode; }, lang: film.lang,
    get W() { return W; }, get H() { return H; }, get from() { return from; }, get to() { return to; },
    color, get ctx() { return cx; }, shared: {},

    mo(id, t) {
      const m = own(film.moves, id);
      if (!m) throw new FilmError('move-unknown', `There is no movement "${id}" in edit.json.`, id);
      const p = own(PRESETS, m.preset);
      if (!p) throw new FilmError('preset-unknown', `"${id}" arrives with "${m.preset}". Possible are ${Object.keys(PRESETS).join(', ')}.`, id);
      const at = m[view.format], q = p.f(t - m.at, film.brand.ease), end = 1 - pr(t, m.end - 0.12, m.end);
      if (rec) { rec.news.push({ id, a: m.at, b: m.at + p.dur, steady: false }); if (m.end <= to) rec.news.push({ id: `${id} end`, a: m.end - 0.12, b: m.end, steady: false }); }
      return { id, age: t - m.at, x: at.x, y: at.y + p.from.y * (1 - q), s: at.s * lerp(p.from.s, 1, q), r: at.r + (p.from.r ?? 0) * (1 - q) * (at.r < 0 ? -1 : 1), o: at.o * (p.falls ? +(t > m.at - 1e-6) : clamp((t - m.at) / 0.1)) * end };
    },
    pr(t, a, b) { rec?.news.push({ id: 'pr', a, b, steady: false }); return pr(t, a, b); },
    at(cue) {
      const t = own(film.cues, cue);
      if (t === undefined) throw new FilmError('cue-unknown', `There is no cue "${cue}" in script.json.`, cue);
      return t;
    },
    calm, out, lerp, clamp, spring, rnd, alpha, pick: (tall, wide) => (view.format === 'tall' ? tall : wide),

    bg(c) { cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = c; cx.fillRect(0, 0, cv.width, cv.height); cx.restore(); },
    glow(x, y, r, c, o, shape) {
      if (o <= 0 || r <= 0) return;
      if (shape) {                                                                  // the shadow of a shape far outside of the picture. A canvas neither scales nor turns a shadow with the picture, so that is done here
        const [w, h, corner] = shape, m = cx.getTransform(), z = Math.hypot(m.a, m.b), far = 1e4 / z;
        cx.save(); cx.globalCompositeOperation = 'lighter'; cx.shadowColor = alpha(c, o); cx.shadowBlur = r * z; cx.shadowOffsetX = far * m.a; cx.shadowOffsetY = far * m.b;
        cx.fillStyle = c; cx.beginPath(); cx.roundRect(x - w / 2 - far, y - h / 2, w, h, corner); cx.fill(); cx.restore(); return;
      }
      const g = cx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, alpha(c, o)); g.addColorStop(0.5, alpha(c, o * 0.32)); g.addColorStop(1, alpha(c, 0));
      cx.fillStyle = g; cx.fillRect(x - r, y - r, r * 2, r * 2);
    },
    put(id, x, y, w, style) {
      const { list: [m], product } = image(id), a = assetOf(id), st = a.round && !style?.crop && style?.radius === undefined ? { ...style, radius: a.round * w / a.w } : style;        // a thing that was photographed whole keeps its round corners
      return photo(id, m, x, y, w, st, paint(id, m, x, y, w, st, product));
    },
    high(id, w) { const a = assetOf(id); return w * a.h / a.w; },
    crop(id, words, w, h, margin = 40) {
      const a = assetOf(id), some = [words].flat().length, [l, t, r, b] = some ? wordsAt(id, words) : [0, 0, a.w, 0];
      const near = some ? Math.min(1, (w - 2 * margin) / (r - l), (h - 2 * margin) / (b - t)) : 0, z = Math.max(near, w / a.w, h / a.h), cw = w / z, ch = h / z;      // never larger than the photo is, because then it gets soft, and never more than it has
      return [clamp((l + r - cw) / 2, 0, a.w - cw) / a.w, clamp((t + b - ch) / 2, 0, a.h - ch) / a.h, cw / a.w, ch / a.h];
    },
    rows(id, words, x, y, w, h, p = 1) {
      const { list, product } = image(id), a = assetOf(id), rows = [words].flat().map(v => ({ v: v.replace(/#\d+$/, ''), at: wordsAt(id, v) })), most = (i: number) => Math.max(...rows.map(({ at }) => at[i + 2]! - at[i]!)), step = most(1) * 1.12;
      const z = Math.min(w / most(0), h / (most(1) + step * (rows.length - 1))), left = x - w / 2, { parts, last } = typing(`rows ${id}`, rows.map(({ v }) => v), p), shown: Photo[] = [];
      const full = rows.map(({ v, at: [l, t, r, b] }, i) => {
        const mid = y + (i - (rows.length - 1) / 2) * step * z, row = (part: number, draw?: true) => {
          const long = (r - l) * z * part, st: PutStyle = { crop: [l / a.w, t / a.h, (r - l) * part / a.w, (b - t) / a.h] };
          return photo(id, list[0], left + long / 2, mid, long, st, draw && paint(id, list[0], left + long / 2, mid, long, st, product));
        };
        if (parts[i]) {
          cx.save(); const { track } = font({ color: '', face: 'body' }, 100), part = width(parts[i]!, track) / width(v, track); cx.restore();          // the letters of the photo are about as wide as these, so none is cut in half
          shown.push(row(part, true)); if (p < 1 && i === last) caret(left + (r - l) * z * part, mid, (b - t) * z * 0.76);
        }
        return row(1);
      });
      const rowOf = (one: string) => {
        const [l, t, r, b] = wordsAt(id, one), i = rows.findIndex(({ at }) => l >= at[0] && t >= at[1] && r <= at[2] && b <= at[3]);
        if (i < 0) throw new FilmError('words-unknown', `"${one}" stands in the photo "${id}", but in none of these rows in one piece.`, id); return full[i]!;
      };
      return {
        strong(words, p) { [words].flat().forEach(rowOf); for (const x of shown) x.strong(words, p); },
        box(words, margin) { const [l, t, r, b] = [words].flat().map((one): Box => { const [x, y, w, h] = rowOf(one).box(one, margin); return [x, y, x + w, y + h]; }).reduce(around); return [l, t, r - l, b - t]; },
      };
    },
    zoom(a, b, p) { const r = b[2] / a[2], q = clamp(p), s = Math.abs(r - 1) < 1e-6 ? q : (r ** q - 1) / (r - 1); return a.map((v, i) => (q === 1 ? b[i]! : lerp(v, b[i]!, s))) as Area; },      // each moment makes it larger by the same share
    frame(id, p, x, y, w, st) {
      const { list, product } = image(id), n = list.length - 1, f = clamp(p) * Math.max(0, n);
      busy(`frame ${id}`, p);
      let lo = Math.floor(f + 0.001), hi = Math.min(n, lo + 1);
      while (lo > 0 && !list[lo]) lo--;
      while (hi < n && !list[hi]) hi++;                                            // a page may load only every second picture
      const a = list[lo], b = list[hi], q = clamp((f - lo) / Math.max(1, hi - lo));
      if (!a || !b || a === b || st?.whole || q < 0.02 || q > 0.98 || !real()) return paint(id, a && (q < 0.5 || !b) ? a : b, x, y, w, st, product);
      mix ??= canvas();                                                            // both pictures mixed, so that slow turns stay smooth. Not on a small canvas, where the mixture would be so small that it gets another shape
      const c = mix.canvas, mw = Math.max(2, Math.min(a.width, Math.ceil(w * scale * zoomed()))), mh = Math.max(2, Math.round(mw * a.height / a.width));
      if (c.width !== mw || c.height !== mh) { c.width = mw; c.height = mh; }
      mix.globalCompositeOperation = 'source-over'; mix.globalAlpha = 1; mix.clearRect(0, 0, mw, mh); mix.globalCompositeOperation = 'lighter';
      mix.globalAlpha = 1 - q; mix.drawImage(a, 0, 0, mw, mh); mix.globalAlpha = q; mix.drawImage(b, 0, 0, mw, mh);
      paint(id, c, x, y, w, st, product);
    },
    card(m, { w, photo: face, h = face === undefined ? w : kit.high(face, w), fill = color.card, r = face === undefined ? 24 : (assetOf(face).round ?? 0) * w / assetOf(face).w, shadow, from: hangs }, draw) {
      const far = shadow ? 115 : 0;                                                // so many pixels the shadow reaches at most
      posed(hangs ? { ...m, y: m.y + h / 2 * (m.s ?? 1) } : m, () => asOne(spot([-w / 2 - far, -h / 2 - far, w / 2 + far, h / 2 + far]), () => {
        cx.save();
        if (shadow) { const z = scale * zoomed(); cx.shadowColor = alpha(color.ink, 0.16); cx.shadowBlur = 60 * z; cx.shadowOffsetY = 24 * z; }
        cx.beginPath(); cx.roundRect(-w / 2, -h / 2, w, h, r); cx.fillStyle = fill; cx.fill(); cx.restore();
        const all: Box = [-w / 2, -h / 2, w / 2, h / 2], b = place(all), outer = card;
        thing(m.id ?? 'card', 'card', all, false, r >= h / 2 - 2 ? { round: true } : {});
        if (!draw && face === undefined) return;
        cx.beginPath(); cx.roundRect(-w / 2, -h / 2, w, h, r); cx.clip();
        inside++; card = outer ? cut(b, outer) : b;
        try { const on = face === undefined ? undefined : kit.put(face, 0, 0, w, { radius: 0 }); draw?.(on!); } finally { inside--; card = outer; }
      }));
    },
    group(m, draw) { posed(m, () => asOne(card ? card.map((v, i) => v * scale + (i % 2 ? oy : ox)) as Box : [0, 0, cv.width, cv.height], draw)); },
    icon(name, x, y, size, c) {
      const path = own(ICONS, name);
      if (!path) throw new FilmError('icon-unknown', `There is no icon "${name}". Possible are ${Object.keys(ICONS).join(', ')}.`, name);
      cx.save(); cx.translate(x, y); cx.scale(size / 24, size / 24); cx.translate(-12, -12);
      cx.strokeStyle = c; const ink = rgba(cx.strokeStyle)[3]!; cx.lineWidth = 1.7; cx.lineCap = cx.lineJoin = 'round'; cx.stroke(new Path2D(path)); cx.restore();
      thing(`icon ${name}`, 'icon', [x - size / 2, y - size / 2, x + size / 2, y + size / 2], false, { o: +(state().o * ink).toFixed(3) });
    },
    fill(x, y, w, h, r, c, o = 1) { if (o <= 0 || w <= 0 || h <= 0) return; cx.save(); cx.globalAlpha *= clamp(o); cx.fillStyle = c; cx.beginPath(); cx.roundRect(x, y, w, h, r); cx.fill(); cx.restore(); },
    outline(x, y, w, h, r, c, lw, p = 1) {
      grows(p);
      if (lw <= 0 || p <= 0) return;
      cx.save(); cx.strokeStyle = c; cx.lineWidth = lw; cx.beginPath(); cx.roundRect(x, y, w, h, r);
      if (p < 1) { const long = 2 * (w + h) - Math.min(r, w / 2, h / 2) * (8 - TAU); cx.lineCap = 'round'; cx.setLineDash([long * p, long]); }
      cx.stroke(); cx.restore();
      if (p > 0.99 && visible(1) && level()) rec!.frames.push({ box: place([x, y, x + w, y + h]), line: lw * zoomed(), card, ...state(), after: rec!.things.length });
    },
    line: poly,
    pointer(pts, p, lw, c, o) { if (!left()) poly(pts, p, lw, c, o); },
    tap(x, y, p, c) {
      if (p <= 0 || p >= 1) return;
      const down = calm(p / 0.35), run = clamp((p - 0.35) / 0.65), ring = (r: number, o: number, lw: number) => {
        cx.save(); cx.globalAlpha *= clamp(o); cx.beginPath(); cx.arc(x, y, r, 0, TAU);
        if (lw) { cx.strokeStyle = c; cx.lineWidth = lw; cx.stroke(); } else { cx.fillStyle = c; cx.fill(); } cx.restore();
      };
      ring(lerp(52, 34, down), 0.32 * clamp(p / 0.12) * (1 - run), 0);
      if (run > 0) ring(lerp(34, 104, out(run)), 0.8 * (1 - run), 7);
    },

    dye(id, words) { const { dye } = marked(id, find(id, words)); dyes.add(dye); return dye; },
    size(id, style) { if (id === 'brand.logo') { const high = style.size ?? 100, wide = logoWide(high); return [wide, high, high, wide]; } const { wide, high, size, last } = sized(id, style); return [wide, high, size, last]; },
    type(id, m, style) {
      const t = textOf(id); [style.with ?? []].flat().forEach(textOf); if (left()) return;          // a wrong name is said on a page too, where this text is not drawn
      const { list, size, high } = sized(id, style), mid = (list.length - 1) / 2 * leading(style) * size;
      const top = style.from ? high / 2 - mid : -mid, on = style.marker?.[0] ?? 0; if (style.marker) busy(`marker ${id}`, on);
      posed(m, () => { const b = rows(id, list.map(l => ({ full: l, part: l })), size, style, top); if (on > 0 && real()) highlight(list, size, style, top); note(id, t.text, t.role, b, size, list); });
    },
    typed(id, p, x, y, w, style) {
      const t = textOf(id); if (left() || p <= 0) return;
      const st: TypeStyle = { face: 'body', align: 'left', ...(style.h ? {} : { size: 60 }), ...style, w }, area = st.h ? sized(id, st) : null, size = area?.size ?? st.size!, { track, key } = font(st, size), list = area?.list ?? wrap(t.text, w, track);
      const { parts, last } = typing(`typed ${id}`, list, p);
      posed({ x, y: st.from ? y + cap(key) * size / 2 : y }, () => {
        note(id, parts.filter(Boolean).join('\n'), t.role, rows(id, list.map((full, i) => ({ full, part: parts[i]! })), size, st), size, list);
        if (p < 1 && st.caret !== false) { const full = width(list[last]!, track); caret((st.align === 'center' ? -full / 2 : st.align === 'right' ? -full : 0) + width(parts[last]!, track), last * leading(st) * size, size); }
      });
    },
    spoken(line, t, words) {
      const l = film.lines.find(x => x.id === line); if (!l) throw new FilmError('line-unknown', `There is no line "${line}" in script.json.`, line);
      const want = (words ?? '').split(/\s+/).map(plainWord).filter(Boolean), first = l.words.findIndex((_, i) => want.every((w, j) => plainWord(l.words[i + j]?.text ?? '') === w));
      if (first < 0) throw new FilmError('line-unknown', `The line "${line}" does not say "${words}". It says: "${l.text}"`, line);
      const said = want.length ? l.words.slice(first, first + want.length) : l.words, long = (w: { text: string }) => w.text.length + 1;
      return said.reduce((n, w) => n + long(w) * pr(t, w.a, w.b), 0) / said.reduce((n, w) => n + long(w), 0);
    },
    caption(t, x, y, style) {
      if (left()) return;
      const l = film.lines.findLast(v => t >= v.at - 0.02 && t < v.at + v.dur + 0.35); if (!l?.words.length) return;
      let i = 0; l.words.forEach((w, j) => { if (t >= w.a - 0.02) i = j; });
      const g = Math.floor(i / 3) * 3, all = l.words.slice(g, g + 3).map(w => w.text), full = all.join(' '), part = all.slice(0, i - g + 1).join(' '), size = style.size ?? 62, id = `caption ${l.id}`;
      posed({ x, y }, () => note(id, part, 'caption', rows(id, [{ full, part }], size, style), size, [part]));   // the words stay where they are while the next one comes
    },
    logo(m, size, onDark, sign) {
      if (left()) return;
      const { logo } = film.brand, word = size * 0.42, [one, two] = logo.words, [c1, c2] = onDark ? logo.wordColorsOnDark : logo.wordColors, mark = pictures[onDark ? 'brand.markOnDark' : 'brand.mark']?.[0], w = logoWide(size, mark), x = -w / 2, gap = size * 1.28;
      /** The mark, whatever its shape is: it fits into the square and stands in its middle. */
      const emblem = (x: number): void => { if (!mark) return; const r = mark.height / mark.width, w = Math.min(size, size / r), h = w * r; cx.drawImage(mark, x + (size - w) / 2, -h / 2, w, h); };
      if (sign) { posed(m, () => { emblem(-size / 2); thing('brand.logo', 'picture', [-size / 2, -size / 2, size / 2, size / 2]); }); return; }
      if (!one && !two && mark) { posed(m, () => { const h = w * mark.height / mark.width; cx.drawImage(mark, x, -h / 2, w, h); thing('brand.logo', 'picture', [x, -h / 2, -x, h / 2]); }); return; }
      posed(m, () => {
        emblem(x);
        cx.textAlign = 'left'; cx.textBaseline = 'alphabetic';
        beside(700, word); cx.fillStyle = c1; write(one, x + gap, -word * 0.16); beside(500, word); cx.fillStyle = c2; write(two, x + gap, word * 0.96);
        thing('brand.logo', 'picture', [x, -size / 2, x + w, size / 2]);
      });
    },
    bar() { if (left()) return; const g = cx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, color.accent); g.addColorStop(1, color.accent2); cx.fillStyle = g; cx.fillRect(0, H - 16, W, 16); },
  };

  return {
    kit,
    begin(scene, t, v, r, watched) {
      view = v; rec = r; cx = watched ?? raw; now = t; from = scene.from; to = scene.to; ({ w: W, h: H } = SIZE[v.format]); inside = lines = deep = 0; fade = 1; card = null; layer = undefined;
      if (raw.reset) raw.reset(); else cv.width = cv.width;                         // also ends every save() a broken scene has left open
      const page = v.mode === 'page', w = cv.width, h = cv.height, at = v.at ?? [W / 2, H / 2], share = v.to ?? [0.5, 0.5];
      scale = page ? Math.min(w / W, h / H) * (v.zoom ?? 1) : w / W;
      ox = page ? w * share[0] - at[0] * scale : 0; oy = page ? h * share[1] - at[1] * scale : 0;
      raw.setTransform(scale, 0, 0, scale, ox, oy);
      raw.imageSmoothingEnabled = true; raw.imageSmoothingQuality = 'high'; raw.fontKerning = 'normal'; raw.textRendering = 'geometricPrecision';
    },
    forget() { caps.clear(); sizes.clear(); plain.clear(); },
  };
}
