// The drawing kit: everything a scene may use. It draws in pixels of the full picture, whatever size the canvas has.
// Nothing here remembers anything from the picture before. The same second always gives the same picture.
import { FilmError } from './error.ts';
import { ICONS } from './icons.ts';
import { calm, clamp, lerp, light, out, pr, ratio, rgb, rnd, spring, TAU } from './math.ts';
import { PRESETS } from './presets.ts';
import type { News, SeenFrame, SeenText, SeenThing } from './seen.ts';
import { SIZE, type Area, type Film, type Format, type Kit, type Mode, type Photo, type Pose, type PutStyle, type TextRole, type TypeStyle } from './types.ts';
import { colorsOf, plainWord, wordsOf } from './words.ts';

export type Box = [number, number, number, number];                               // left, top, right, bottom in pixels of the full picture
type Color = [number, number, number];
/** `zoom`, `at` and `to` are for a page: the point `at` of the picture stands at the share `to` of the canvas. */
export interface View { format: Format; mode: Mode; zoom?: number; at?: [number, number]; to?: [number, number] }
export type Picture = CanvasImageSource & { width: number; height: number };
/** Notes taken while a picture is drawn. `own` is on while the kit itself writes text. */
export interface Rec { bare: boolean; own: boolean; colors: Set<string>; fonts: Set<string>; raw: string[]; texts: SeenText[]; things: SeenThing[]; frames: SeenFrame[]; news: News[]; assets: Set<string>; words: Set<string> }
/** `bare` draws everything but the texts. */
export const newRec = (bare = false): Rec => ({ bare, own: false, colors: new Set(), fonts: new Set(), raw: [], texts: [], things: [], frames: [], news: [], assets: new Set(), words: new Set() });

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
  let now = 0, W = 1080, H = 1920, from = 0, to = 0, scale = 1, ox = 0, oy = 0, inside = 0, lines = 0, card: Box | null = null, layer: string | undefined;
  let mix: CanvasRenderingContext2D | null = null, side: CanvasRenderingContext2D | null = null;
  const caps = new Map<string, number>(), color = film.colors;

  const left = () => view.mode === 'page' && !inside;                             // free text belongs to the page there, not to the picture
  const visible = (o: number) => rec !== null && cx.globalAlpha * o > 0.004;
  const alpha = (c: string, o: number) => `rgba(${rgb(c)},${o})`;
  const canvas = () => cv.ownerDocument.createElement('canvas').getContext('2d')!;

  const cut = (p: Box, q: Box): Box => [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])];
  const around = (p: Box, q: Box): Box => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
  const corners = ([l, t, r, b]: Box) => [[l, t], [r, t], [r, b], [l, b]] as [number, number][];
  /** What a rectangle fills once `to` has moved each of its corners. */
  const moved = (b: Box, to: (x: number, y: number) => [number, number]): Box => corners(b).map(([x, y]): Box => { const [u, v] = to(x, y); return [u, v, u, v]; }).reduce(around);
  /** Where a rectangle lies on the canvas, after everything that moves, turns or scales it. */
  const spot = (b: Box): Box => { const m = cx.getTransform(); return moved(b, (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); };
  /** The same in pixels of the full picture. */
  const place = (b: Box): Box => spot(b).map((v, i) => (v - (i % 2 ? oy : ox)) / scale) as Box;
  const zoomed = () => { const m = cx.getTransform(); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / scale; };
  const level = () => { const m = cx.getTransform(); return !m.b && !m.c; };        // nothing around it is turned
  const state = () => ({ o: +cx.globalAlpha.toFixed(3), settled: true, move: layer });
  const thing = (id: string, kind: SeenThing['kind'], at: Box, product = false, more: Partial<SeenThing> = {}) => {
    const b = place(at); if (visible(1)) return rec!.things[rec!.things.push({ id, kind, product, box: card ? cut(b, card) : b, ...state(), ...(level() ? {} : { corners: corners(at).map(([x, y]) => place([x, y, x, y]).slice(0, 2) as [number, number]) }), ...more }) - 1];
  };

  /** Runs `draw` moved, turned and scaled like the pose, and puts everything back afterwards. */
  const posed = <T>(m: Partial<Pose> & { x: number; y: number }, draw: () => T): T | undefined => {
    const o = m.o ?? 1; if (o <= 0) return;
    const before = layer; if (m.id) layer = m.id;
    cx.save(); cx.globalAlpha *= clamp(o); cx.translate(m.x, m.y);
    if (m.r) cx.rotate(m.r * Math.PI / 180);
    if (m.s !== undefined && m.s !== 1) cx.scale(m.s, m.s);
    try { return draw(); } finally { cx.restore(); layer = before; }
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
  const write = (s: string, x: number, y: number) => { if (rec?.bare) return; if (rec) rec.own = true; cx.fillText(s, x, y); if (rec) rec.own = false; };
  /** Rows of text around 0, 0. Returns the box of what is really painted. */
  const rows = (list: { full: string; part: string }[], size: number, style: TypeStyle, top: number, shift: number): Box | null => {
    const { track, key } = font(style, size), lead = leading(style) * size, base = cap(key) * size / 2, align = style.align ?? 'center';
    cx.textAlign = 'left'; cx.textBaseline = 'alphabetic'; cx.fillStyle = style.color;
    let b: Box | null = null;
    list.forEach(({ full, part }, i) => {
      if (!part.trim()) return;
      const w = width(full, track), x = shift - (align === 'center' ? w / 2 : align === 'right' ? w : 0), y = top + i * lead + base;
      write(part, x, y);
      if (rec) {
        const m = cx.measureText(part), r: Box = [x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent];
        b = b ? around(b, r) : r;
      }
    });
    return b;
  };
  const note = (id: string, text: string, role: TextRole | 'caption', b: Box | null, size: number, list: string[]) => {
    if (!b || !visible(1)) return;
    const words = Math.max(...list.map(l => wordsOf(l).length));
    rec!.texts.push({ id, text, role, box: place(b), size: size * zoomed(), words, card, ...state(), contrast: 0 });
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
    const a = assetOf(id); rec?.assets.add(id);
    return { list: pictures[id] ?? [], product: a.product ?? false };
  };
  /** Mixes a colour, or a grey, into all that the clip leaves free, however it is turned. */
  const flood = (c: CanvasRenderingContext2D, mode: GlobalCompositeOperation, r: number, g = r, b = r) => { c.globalCompositeOperation = mode; c.fillStyle = `rgb(${[r, g, b].map(Math.round)})`; c.fillRect(-1e5, -1e5, 2e5, 2e5); };
  /** Draws the part `b` of the picture on a canvas of its own, which is just as large, and then lays it onto the picture in one piece: pixel on pixel, so there is no seam. */
  const aside = (b: Box, draw: (c: CanvasRenderingContext2D) => void) => {
    const [l, t, r, u] = cut(spot(b), [0, 0, cv.width, cv.height]), x = Math.floor(l), y = Math.floor(t), w = Math.ceil(r) - x, h = Math.ceil(u) - y;
    if (w <= 0 || h <= 0) return;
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
      return draw(box, whole, c => { if (m) c.drawImage(m, pw * cxs, ph * cys, pw * cw, ph * ch, -w / 2, -h / 2, w, h); }, c => {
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
      const fades = soft.some(Boolean), b = place(box), rest = card ? cut(b, card) : b, z = zoomed();
      if (fades) aside(box, c => { onto(c); fade(c); }); else onto(cx);
      return thing(id, 'picture', box, product, level() ? { whole: place(whole), ...(fades ? { soft: soft.map((n, i) => Math.max(0, n * z - Math.abs(rest[i]! - b[i]!))) as Box } : {}) } : {});
    });

  // ---- words in a photo
  const unmeasured = (id: string, what: string) => new FilmError('words-unknown', `Nobody knows ${what} the picture "${id}". That is measured when the studio takes a photo: npx studio shoot ${film.id} ${id}`, id);
  /** These words of a photo, one by one, with the signs between them. They count as they are read: capital letters and signs make no difference. */
  const find = (id: string, words: string | string[]) => [words].flat().flatMap(one => {
    rec?.words.add(id);
    const a = assetOf(id), [, said = '', nth = '1'] = /^(.*?)(?:#(\d+))?$/s.exec(one.trim())!, want = said.split(/\s+/).map(plainWord).filter(Boolean); let times = 0;
    if (!a.words) throw unmeasured(id, 'where words stand in');
    for (const block of a.words) {
      const text = block.text.split(' '), all = block.at.map((at, i) => ({ at, colors: colorsOf(block, i), i, w: plainWord(text[i] ?? '') })), list = all.filter(x => x.w);
      for (let n = 0; want.length && n + want.length <= list.length; n++) if (want.every((w, j) => list[n + j]!.w === w) && ++times === +nth) return all.slice(list[n]!.i, list[n + want.length - 1]!.i + 1);
    }
    const all = [...new Set(a.words.map(w => w.text))], near = all.filter(t => { const has = t.split(' ').map(plainWord); return want.some(w => has.includes(w)); }), show = [...new Set([...near, ...all])].slice(0, 8);
    throw new FilmError('words-unknown', times ? `"${said}" stands only ${times === 1 ? 'once' : `${times} times`} in the photo "${id}".`
      : `In the photo "${id}" there is no "${said}" in one piece. It has ${show.map(t => `"${t.length > 60 ? `${t.slice(0, 59)}…` : t}"`).join(', ') || 'no words'}${all.length > show.length ? ', and more in assets/words.json' : ''}.`, id);
  });
  /** Where words stand in a photo, in its own pixels. */
  const wordsAt = (id: string, words: string | string[]): Box => find(id, words).map(({ at: [l, t, w, h] }): Box => [l, t, l + w, t + h]).reduce(around);
  const photo = (id: string, m: Picture | undefined, x: number, y: number, w: number, st: PutStyle = {}, seen?: SeenThing): Photo => ({
    strong(words, p = 1) {
      const found = find(id, words); if (found.some(w => !w.colors)) throw unmeasured(id, 'the colours of the words in');
      if (p > 0) lay(id, m, x, y, w, st, (box, [l, t, r], onto, fade) => {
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
    color, get ctx() { return cx; },

    mo(id, t) {
      const m = own(film.moves, id);
      if (!m) throw new FilmError('move-unknown', `There is no movement "${id}" in edit.json.`, id);
      const p = own(PRESETS, m.preset);
      if (!p) throw new FilmError('preset-unknown', `"${id}" arrives with "${m.preset}". Possible are ${Object.keys(PRESETS).join(', ')}.`, id);
      const at = m[view.format], q = p.f(t - m.at, film.brand.ease), end = 1 - pr(t, m.end - 0.12, m.end);
      if (rec) { rec.news.push({ id, a: m.at, b: m.at + p.dur, steady: false }); if (m.end <= to) rec.news.push({ id: `${id} end`, a: m.end - 0.12, b: m.end, steady: false }); }
      return { id, age: t - m.at, x: at.x, y: at.y + p.from.y * (1 - q), s: at.s * lerp(p.from.s, 1, q), r: at.r, o: at.o * clamp((t - m.at) / 0.1) * end };
    },
    pr(t, a, b) { rec?.news.push({ id: 'pr', a, b, steady: false }); return pr(t, a, b); },
    at(cue) {
      const t = own(film.cues, cue);
      if (t === undefined) throw new FilmError('cue-unknown', `There is no cue "${cue}" in script.json.`, cue);
      return t;
    },
    calm, out, lerp, clamp, spring, rnd, alpha, pick: (tall, wide) => (view.format === 'tall' ? tall : wide),

    bg(c) { cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = c; cx.fillRect(0, 0, cv.width, cv.height); cx.restore(); },
    glow(x, y, r, c, o) {
      if (o <= 0 || r <= 0) return;
      const g = cx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, alpha(c, o)); g.addColorStop(0.5, alpha(c, o * 0.32)); g.addColorStop(1, alpha(c, 0));
      cx.fillStyle = g; cx.fillRect(x - r, y - r, r * 2, r * 2);
    },
    put(id, x, y, w, st) { const { list: [m], product } = image(id); return photo(id, m, x, y, w, st, paint(id, m, x, y, w, st, product)); },
    crop(id, words, w, h, margin = 40) {
      const a = assetOf(id), some = [words].flat().length, [l, t, r, b] = some ? wordsAt(id, words) : [0, 0, a.w, 0];
      const near = some ? Math.min(1, (w - 2 * margin) / (r - l), (h - 2 * margin) / (b - t)) : 0, z = Math.max(near, w / a.w, h / a.h), cw = w / z, ch = h / z;      // never larger than the photo is, because then it gets soft, and never more than it has
      return [clamp((l + r - cw) / 2, 0, a.w - cw) / a.w, clamp((t + b - ch) / 2, 0, a.h - ch) / a.h, cw / a.w, ch / a.h];
    },
    rows(id, words, x, y, w, h, p = 1) {
      const { list, product } = image(id), a = assetOf(id), rows = [words].flat().map(v => ({ v: v.replace(/#\d+$/, ''), at: wordsAt(id, v) })), most = (i: number) => Math.max(...rows.map(({ at }) => at[i + 2]! - at[i]!)), step = most(1) * 1.12;
      const z = Math.min(w / most(0), h / (most(1) + step * (rows.length - 1))), left = x - w / 2; let n = Math.round(clamp(p) * rows.reduce((sum, { v }) => sum + v.length, 0));
      busy(`rows ${id}`, p);
      rows.forEach(({ v, at: [l, t, r, b] }, i) => {
        if (n <= 0) return;
        cx.save(); const { track } = font({ color: '', face: 'body' }, 100), part = n < v.length ? width(v.slice(0, n), track) / width(v, track) : 1; cx.restore();          // the letters of the photo are about as wide as these, so none is cut in half
        const long = (r - l) * z * part, mid = y + (i - (rows.length - 1) / 2) * step * z, size = (b - t) * z; n -= v.length;
        paint(id, list[0], left + long / 2, mid, long, { crop: [l / a.w, t / a.h, (r - l) * part / a.w, (b - t) / a.h] }, product);
        if (p < 1 && n <= 0) caret(left + long, mid, size * 0.76);
      });
    },
    zoom(a, b, p) { const r = b[2] / a[2], q = clamp(p), s = Math.abs(r - 1) < 1e-6 ? q : (r ** q - 1) / (r - 1); return a.map((v, i) => (q === 1 ? b[i]! : lerp(v, b[i]!, s))) as Area; },      // each moment makes it larger by the same share
    frame(id, p, x, y, w, st) {
      const { list, product } = image(id), n = list.length - 1, f = clamp(p) * Math.max(0, n);
      busy(`frame ${id}`, p);
      let lo = Math.floor(f + 0.001), hi = Math.min(n, lo + 1);
      while (lo > 0 && !list[lo]) lo--;
      while (hi < n && !list[hi]) hi++;                                            // a page may load only every second picture
      const a = list[lo], b = list[hi], q = clamp((f - lo) / Math.max(1, hi - lo));
      if (!a || !b || a === b || st?.whole || q < 0.02 || q > 0.98) return paint(id, a && (q < 0.5 || !b) ? a : b, x, y, w, st, product);
      mix ??= canvas();                                                            // both pictures mixed, so that slow turns stay smooth
      const c = mix.canvas, mw = Math.max(2, Math.min(a.width, Math.ceil(w * scale * zoomed()))), mh = Math.max(2, Math.round(mw * a.height / a.width));
      if (c.width !== mw || c.height !== mh) { c.width = mw; c.height = mh; }
      mix.globalCompositeOperation = 'source-over'; mix.globalAlpha = 1; mix.clearRect(0, 0, mw, mh); mix.globalCompositeOperation = 'lighter';
      mix.globalAlpha = 1 - q; mix.drawImage(a, 0, 0, mw, mh); mix.globalAlpha = q; mix.drawImage(b, 0, 0, mw, mh);
      paint(id, c, x, y, w, st, product);
    },
    card(m, { w, h, fill, r = 24, shadow }, draw) {
      posed(m, () => {
        cx.save();
        if (shadow) { const z = scale * zoomed(); cx.shadowColor = alpha(color.ink, 0.16); cx.shadowBlur = 60 * z; cx.shadowOffsetY = 24 * z; }
        cx.beginPath(); cx.roundRect(-w / 2, -h / 2, w, h, r); cx.fillStyle = fill; cx.fill(); cx.restore();
        const all: Box = [-w / 2, -h / 2, w / 2, h / 2], b = place(all), outer = card;
        thing(m.id ?? 'card', 'card', all, false, r >= h / 2 - 2 ? { round: true } : {});
        if (!draw) return;
        cx.beginPath(); cx.roundRect(-w / 2, -h / 2, w, h, r); cx.clip();
        inside++; card = outer ? cut(b, outer) : b;
        try { draw(); } finally { inside--; card = outer; }
      });
    },
    group(m, draw) { posed(m, draw); },
    icon(name, x, y, size, c) {
      const path = own(ICONS, name);
      if (!path) throw new FilmError('icon-unknown', `There is no icon "${name}". Possible are ${Object.keys(ICONS).join(', ')}.`, name);
      cx.save(); cx.translate(x, y); cx.scale(size / 24, size / 24); cx.translate(-12, -12);
      cx.strokeStyle = c; cx.lineWidth = 1.7; cx.lineCap = cx.lineJoin = 'round'; cx.stroke(new Path2D(path)); cx.restore();
      thing(`icon ${name}`, 'icon', [x - size / 2, y - size / 2, x + size / 2, y + size / 2]);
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

    type(id, m, style) {
      const t = textOf(id), split = (s: string) => (style.flat ? [s.replaceAll('\n', ' ')] : s.split('\n')), more = [style.with ?? []].flat().flatMap(x => split(textOf(x).text)); if (left()) return;
      posed(m, () => {
        const list = split(t.text); let size = style.size ?? 100;
        if (style.w) { const f = font(style, 100), widest = Math.max(1, ...[...list, ...more].map(l => width(l, f.track))); size = Math.min(style.size ?? Infinity, 100 * style.w / widest); }
        note(id, t.text, t.role, rows(list.map(l => ({ full: l, part: l })), size, style, -(list.length - 1) / 2 * leading(style) * size, 0), size, list);
      });
    },
    typed(id, p, x, y, w, style) {
      const t = textOf(id); if (left() || p <= 0) return;
      const size = style.size ?? 60, st: TypeStyle = { face: 'body', align: 'left', ...style }, { track } = font(st, size), list = wrap(t.text, w, track);
      let rest = Math.round(clamp(p) * list.join('').length), last = 0;
      const shown = list.map((full, i) => { const part = full.slice(0, Math.max(0, rest)); if (rest > 0) last = i; rest -= full.length; return { full, part }; });
      busy(`typed ${id}`, p);
      posed({ x, y }, () => {
        note(id, shown.map(s => s.part).filter(Boolean).join('\n'), t.role, rows(shown, size, st, 0, 0), size, list);
        if (p < 1) {
          const line = shown[last]!, full = width(line.full, track);
          caret((st.align === 'center' ? -full / 2 : st.align === 'right' ? -full : 0) + width(line.part, track), last * leading(st) * size, size);
        }
      });
    },
    caption(t, x, y, style) {
      if (left()) return;
      const l = film.lines.findLast(v => t >= v.at - 0.02 && t < v.at + v.dur + 0.35); if (!l?.words.length) return;
      let i = 0; l.words.forEach((w, j) => { if (t >= w.a - 0.02) i = j; });
      const g = Math.floor(i / 3) * 3, all = l.words.slice(g, g + 3).map(w => w.text), full = all.join(' '), part = all.slice(0, i - g + 1).join(' '), size = style.size ?? 62;
      posed({ x, y }, () => note(`caption ${l.id}`, part, 'caption', rows([{ full, part }], size, style, 0, 0), size, [part]));   // the words stay where they are while the next one comes
    },
    logo(m, size, onDark) {
      if (left()) return;
      const { logo, fonts } = film.brand, word = size * 0.42, [one, two] = logo.words, [c1, c2] = onDark ? logo.wordColorsOnDark : logo.wordColors, mark = pictures[onDark ? 'brand.markOnDark' : 'brand.mark']?.[0], gap = size * 1.28;
      // Without a name beside it the logo has it in its picture. A wide one gets about the room that a sign with its name takes.
      if (!one && !two && mark) { posed(m, () => { const r = mark.height / mark.width, h = Math.min(size, size * 3.2 * r), w = h / r; cx.drawImage(mark, -w / 2, -h / 2, w, h); thing('brand.logo', 'picture', [-w / 2, -h / 2, w / 2, h / 2]); }); return; }
      posed(m, () => {
        const set = (weight: number) => { cx.font = `${weight} ${word}px "${fonts.logo.family}"`; cx.letterSpacing = `${fonts.logo.track * word}px`; };
        set(700); const w1 = cx.measureText(one).width; set(500); const w = gap + Math.max(w1, cx.measureText(two).width), x = -w / 2;
        if (mark) { const r = mark.height / mark.width, mw = Math.min(size, size / r), mh = mw * r; cx.drawImage(mark, x + (size - mw) / 2, -mh / 2, mw, mh); }      // any shape fits into the square and stands in its middle
        cx.textAlign = 'left'; cx.textBaseline = 'alphabetic';
        set(700); cx.fillStyle = c1; write(one, x + gap, -word * 0.16); set(500); cx.fillStyle = c2; write(two, x + gap, word * 0.96);
        thing('brand.logo', 'picture', [x, -size / 2, x + w, size / 2]);
      });
    },
    bar() { if (left()) return; const g = cx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, color.accent); g.addColorStop(1, color.accent2); cx.fillStyle = g; cx.fillRect(0, H - 16, W, 16); },
  };

  return {
    kit,
    begin(scene, t, v, r, watched) {
      view = v; rec = r; cx = watched ?? raw; now = t; from = scene.from; to = scene.to; ({ w: W, h: H } = SIZE[v.format]); inside = lines = 0; card = null; layer = undefined;
      if (raw.reset) raw.reset(); else cv.width = cv.width;                         // also ends every save() a broken scene has left open
      const page = v.mode === 'page', w = cv.width, h = cv.height, at = v.at ?? [W / 2, H / 2], share = v.to ?? [0.5, 0.5];
      scale = page ? Math.min(w / W, h / H) * (v.zoom ?? 1) : w / W;
      ox = page ? w * share[0] - at[0] * scale : 0; oy = page ? h * share[1] - at[1] * scale : 0;
      raw.setTransform(scale, 0, 0, scale, ox, oy);
      raw.imageSmoothingEnabled = true; raw.imageSmoothingQuality = 'high'; raw.fontKerning = 'normal'; raw.textRendering = 'geometricPrecision';
    },
    forget() { caps.clear(); },
  };
}
