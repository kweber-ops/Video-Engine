// Draws a film on a canvas. seek(t) is the only way in: the studio, the export and the product page all use it.
import { FilmError } from './error.ts';
import { channel, cornersOf, makeKit, newRec, numberOf, type Picture, type Rec, type View, type Way } from './kit.ts';
import { clamp, lerp, ratio, rgba } from './math.ts';
import { watch, type Box, type Seen, type SeenText, type SeenThing } from './seen.ts';
import { SIZE, type Film, type Scene } from './types.ts';

export type { View } from './kit.ts';
export interface Player {
  readonly film: Film; readonly duration: number;
  /** Draws second `t` and gives back the id of its scene. */
  seek(t: number): string;
  view(v: Partial<View>): void;
  /** Loads fonts and pictures, all or only these. Fails if a file is missing. `width`: so many pixels are enough on this screen, for the whole picture and for each photo. One of which needs() has seen a part drawn larger gets as many as that part needs. */
  load(ids?: string[], o?: { width?: number; every?: number }): Promise<void>;
  /** Goes on with another state of this film. Pictures that stay the same are kept, for new ones call load() again. */
  update(film: Film, scenes?: Scene[]): void;
  /** Draws second `t` and tells what is in it. */
  see(t: number): Seen;
  /** The pictures that these scenes show, or only the photos in which they look for words. load() knows from here how large they are drawn. */
  needs(scenes: string[], what?: 'words'): string[];
  destroy(): void;
}

const STEP = 0.1;                                                                   // seconds before and after, to see what moves
const THROUGH = 0.2, GHOST = 0.4;                                                   // where less than this share of something gets through what lies on it, nobody sees it any more, and a product of which nowhere more gets through than this is only a ghost
const close = (p?: Picture): void => { if (p && 'close' in p) (p as ImageBitmap).close(); };
const addressOf = (film: Film, id: string): string | undefined => (id === 'brand.mark' ? film.brand.logo.mark : id === 'brand.markOnDark' ? film.brand.logo.markOnDark : film.assets[id]?.url);

export function createPlayer(canvas: HTMLCanvasElement, film: Film, scenes: Scene[], start: View): Player {
  const pictures: Record<string, (Picture | undefined)[]> = {}, on = (ctx: CanvasRenderingContext2D) => ({ ctx, ...makeKit(ctx.canvas, ctx, film, pictures) });
  const widest = new Map<string, number>();                                         // how wide a picture is drawn at most, all of it and not only the part that is shown
  let main = on(canvas.getContext('2d', { alpha: false })!), little: typeof main | null = null, view = start, gone = false;

  const entry = (t: number) => film.scenes.findLast(s => t >= s.from) ?? film.scenes[0]!, last = () => film.duration - 1e-6;
  const draw = (t: number, rec: Rec | null, { ctx, begin, kit } = main): string => {
    const at = clamp(t, 0, last()), s = entry(at), scene = scenes.find(x => x.id === s.id);
    begin(s, at, view, rec, rec && watch(ctx, rec));
    if (!scene) { kit.bg(film.colors.paper); return s.id; }
    try { kit.shared = scenes.find(x => x.id === 'shared')?.draw(at, kit) ?? {}; scene.draw(at, kit); } catch (e) {
      const cause = (e instanceof Error ? e : new Error(String(e))) as Error & Partial<FilmError>;
      throw Object.assign(new FilmError(cause.code && cause instanceof FilmError ? cause.code : 'scene-error', cause.message, s.id), { t: at, scene: s.id, stack: cause.stack });
    }
    return s.id;
  };

  /** A small canvas, empty again. It takes a small picture of the large one, and the same kit draws on it what is only measured. */
  const small = () => {
    little ??= on(canvas.ownerDocument.createElement('canvas').getContext('2d', { willReadFrequently: true, alpha: false })!);
    [little.ctx.canvas.width, little.ctx.canvas.height] = view.format === 'tall' ? [108, 192] : [192, 108]; return little;
  };
  const pixels = ({ ctx }: typeof main): Uint8ClampedArray => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
  /** A small picture of what is on the canvas right now. */
  const shrink = (): Uint8ClampedArray => { const s = small(), { width, height } = s.ctx.canvas; s.ctx.imageSmoothingQuality = 'medium'; s.ctx.drawImage(canvas, 0, 0, width, height); return pixels(s); };
  const measure = (t: number, way: Way): Uint8ClampedArray => { const s = small(); draw(t, newRec(way), s); return pixels(s); };
  /** Goes through the small picture where it touches this box. `i`: where a pixel begins in the list. `x`, `y`: its corner in the full picture, where it is as large as `one`. */
  const over = (box: Box, card: Box | null, each: (i: number, x: number, y: number, one: number) => void): void => {
    const { width: w, height: h } = little!.ctx.canvas, one = SIZE[view.format].w / w, c = card ?? box;
    const from = (i: 0 | 1) => Math.max(0, Math.floor(Math.max(box[i], c[i]) / one)), to = (i: 2 | 3, end: number) => Math.min(end, Math.ceil(Math.min(box[i], c[i]) / one));
    for (let y = from(1); y < to(3, h); y++) for (let x = from(0); x < to(2, w); x++) each((y * w + x) * 4, x * one, y * one, one);
  };
  const apart = (p: Uint8ClampedArray, q: Uint8ClampedArray, i: number, j = i): number => Math.abs(p[i]! - q[j]!) + Math.abs(p[i + 1]! - q[j + 1]!) + Math.abs(p[i + 2]! - q[j + 2]!);
  /** How much a text differs from the same small picture without it, and how uneven that one is there. The strongest twentieth of its area counts, because letters leave most of it free. */
  const behind = ({ box, card }: SeenText, now: Uint8ClampedArray, bare: Uint8ClampedArray): Pick<SeenText, 'contrast' | 'rough'> => {
    const all: number[] = [], ground: number[] = []; over(box, card, i => { all.push(apart(now, bare, i)); ground.push(bare[i]! + bare[i + 1]! + bare[i + 2]!); });
    const at = (list: number[], share: number) => (list.sort((p, q) => q - p)[Math.floor(list.length * share)] ?? 0) / 765;
    return { contrast: at(all, 0.05), rough: at(ground, 0.05) - at(ground, 0.95) };
  };
  /** How much of a thing is empty at its upper and at its lower end. Its ground is what the picture has in its corner: white on a pale paper is no picture. */
  const empty = ({ box: [l, t, r, b] }: SeenThing, now: Uint8ClampedArray): [number, number] => {
    const { width: w, height: h } = little!.ctx.canvas, one = SIZE[view.format].w / w, x0 = Math.max(0, Math.ceil(l / one) + 1), y0 = Math.max(0, Math.ceil(t / one) + 1), x1 = Math.min(w, r / one - 1), y1 = Math.min(h, Math.floor(b / one) - 1); let top = y1, low = y0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (apart(now, now, (y * w + x) * 4, 0) > 45) { top = Math.min(top, y); low = y + 1; }
    return [(top - y0) * one, (y1 - low) * one];
  };
  /** Finds out how much of the texts and of the product lies under something, and how well the letters can be read. The pictures for that are small and have nothing to do with the colours of the film: a pale word is not a covered one. */
  const uncover = (t: number, { texts, inks, things }: Rec, bare: Uint8ClampedArray): void => {
    const product = things.filter(x => x.product); if (!texts.length && !product.length) return;
    const one = measure(t, 'one'), two = measure(t, 'two'), letters = texts.length ? measure(t, 'letters') : one;
    /** How much of a pixel is still the n-th text, or the n-th picture of the product. */
    const left = (n: number, text: boolean) => { const [c, way] = channel(n, text); return (i: number) => way * (one[i + c]! - two[i + c]!) / 255; };
    product.forEach((x, n) => {
      const [l, u, r, b] = x.box, here = left(n, false); let all = 0, gone = 0, pale = 0;     // only the pixels that it fills: beside its edges there may be another picture of the product
      over(x.box, null, (i, p, q, d) => {
        if (p >= l && p + d <= r && q >= u && q + d <= b && (x.corners ?? []).every(([v, w], j, all) => { const [y, z] = all[(j + 1) % 4]!; return (y - v) * (q + (y < v ? d : 0) - w) >= (z - w) * (p + (z > w ? d : 0) - v); }) && ++all && here(i) < x.o * GHOST) { pale++; if (here(i) < x.o * THROUGH) gone++; }
      });
      if (all) x.lost = (pale > all * 0.95 ? pale : gone) / all;                    // a shade behind a headline covers a part of it
    });
    texts.forEach((x, n) => {
      const [r, g, b, a] = rgba(inks[n]!) as [number, number, number, number], nr = numberOf(texts, x.id), c = channel(nr, true)[0], here = left(nr, true), spots: [number, number][] = []; let all = 0, gone = 0, first = Infinity, last = 0;
      const times = texts.filter(y => y.id === x.id && y.box.every((v, i) => Math.abs(v - x.box[i]!) < 1)).length;          // drawn once more at the same place its letters are twice as bright in that picture, and nobody sees more of them
      over(x.box, x.card, (i, left, _, wide) => {
        const there = letters[i + c]! / 255 / times, now = here(i); if (there < 0.04 || letters[i]! + letters[i + 3 - c]! > 5 || now < there / -2) return;          // another colour there is an emoji, which has its own and tells nothing. The same colour the other way round is a letter of another text, like that of a button beside a short last row
        first = Math.min(first, left); last = Math.max(last, left + wide);
        const ground = [...bare.subarray(i, i + 3)], o = x.o * a * (now < there * 0.8 ? now / there : 1); all += there; if (now < there * THROUGH) gone += there; else spots.push([ratio([r, g, b].map((v, j) => lerp(ground[j]!, v, o)), ground), now]);
      });
      if (!all) return;
      let rest = 0.7 * spots.reduce((sum, [, now]) => sum + now, 0); x.lost = gone / all; x.ratio = 1;
      const [begins, ends] = [0, 2].map(e => x.card ? Math[e ? 'min' : 'max'](x.box[e]!, x.card[e]!) : x.box[e]!) as [number, number]; if (first - begins > x.size / 2 || ends - last > x.size / 2) x.part = [first, last];
      for (const [v, now] of spots.sort((p, q) => q[0] - p[0])) { x.ratio = v; if ((rest -= now) <= 0) break; }
    });
  };

  return {
    get film() { return film; }, get duration() { return film.duration; },
    seek: t => draw(t, null),
    view(v) { view = { ...view, ...v }; },

    async load(ids, o = {}) {
      const doc = canvas.ownerDocument, get = async (url: string): Promise<Blob> => {
        const r = await fetch(url).catch(() => null);
        if (!r?.ok) throw new FilmError('load', `The file ${nameOf(url)} cannot be loaded${r ? ` (${r.status})` : ''}.`, url);
        return r.blob();
      };
      const picture = async (id: string, i: number, url: string) => {
        if (pictures[id]?.[i]) return;
        const address = addressOf(film, id), blob = await get(url), full = await bitmap(blob, url, doc);
        let p = full; const most = Math.ceil((o.width ?? Infinity) * Math.max(1, (widest.get(id) ?? 0) / SIZE[view.format].w));
        if (full.width > most && 'close' in full) p = await createImageBitmap(full as ImageBitmap, { resizeWidth: most, resizeHeight: Math.round(full.height * most / full.width), resizeQuality: 'high' }).then(b => { close(full); return b; }, () => full);
        if (gone || address !== addressOf(film, id)) { close(p); return; }          // nobody needs it any more
        (pictures[id] ??= [])[i] = p;
      };
      const jobs: Promise<unknown>[] = [];
      const families = [film.brand.fonts.display, film.brand.fonts.body, film.brand.fonts.logo];
      for (const f of families) for (const { url, weight } of f.files) {
        const key = `${f.family}|${weight}|${url}`, known = ((doc.defaultView as unknown as { __fonts?: Map<string, Promise<unknown>> }).__fonts ??= new Map());
        if (!known.has(key)) known.set(key, get(url).then(b => b.arrayBuffer()).then(b => new FontFace(f.family, b, { weight }).load()).then(face => { doc.fonts.add(face); }).catch(e => { known.delete(key); throw e; }));          // what has failed is tried again the next time
        jobs.push(known.get(key)!);
      }
      jobs.push(picture('brand.mark', 0, film.brand.logo.mark), picture('brand.markOnDark', 0, film.brand.logo.markOnDark));
      for (const a of Object.values(film.assets)) {
        if (ids && !ids.includes(a.id)) continue;
        if (!a.frames) { jobs.push(picture(a.id, 0, a.url)); continue; }
        const list = (pictures[a.id] ??= Array.from({ length: a.frames }, () => undefined)), every = o.every ?? 1;
        for (let i = 0; i < list.length; i++) if (i % every === 0 || i === list.length - 1) jobs.push(picture(a.id, i, a.url.replace(/%0(\d)d/, (_, n: string) => String(i).padStart(+n, '0'))));
      }
      await Promise.all(jobs);
      main.forget(); little = null;
    },

    update(next, code) {
      for (const id of Object.keys(pictures)) if (addressOf(film, id) !== addressOf(next, id)) { pictures[id]!.forEach(close); delete pictures[id]; }
      film = next; scenes = code ?? scenes; main = on(main.ctx); little = null;
    },

    see(t) {
      const at = clamp(t, 0, last()), s = entry(at), before = Math.max(s.from, at - STEP), after = Math.min(s.to - 1e-6, last(), at + STEP);
      const a = newRec(); draw(before, a); const old = shrink();
      const b = newRec('notes'); draw(after, b, small());
      draw(at, newRec('bare')); const bare = shrink();
      const r = newRec(); draw(at, r); const now = shrink();                        // last on the large canvas, so that it shows this moment as it is
      for (const x of r.texts) Object.assign(x, behind(x, now, bare)); for (const x of r.things) x.empty = empty(x, now); uncover(at, r, bare);
      let changed = 0;
      for (let i = 0; i < now.length; i += 4) if (apart(now, old, i) > 24) changed++;
      const near = (p: number[], q?: number[]) => p.every((v, i) => Math.abs(v - (q?.[i] ?? NaN)) < 1.5), same = (x: { o: number; box: Box }, y: { o: number; box: Box }) => Math.abs(y.o - x.o) < 0.02 && near(x.box, y.box);
      const all = (x: SeenText | SeenThing) => ('text' in x ? [] : x.turned ?? (x.whole ? cornersOf(x.whole) : [])).flat();              // of a photo also what is cut off, because a crop can move while its place stays
      const still = <T extends SeenText | SeenThing>(list: T[], ...others: T[][]) => {
        const count = new Map<string, number>(), nth = (x: T, l: T[], n: number) => l.filter(y => y.id === x.id)[n];
        for (const x of list) {
          const n = count.get(x.id) ?? 0; count.set(x.id, n + 1);
          x.settled = others.every(l => { const y = nth(x, l, n); return !!y && same(x, y) && near(all(x), all(y)) && ('text' in x ? x.text === (y as SeenText).text || x.role === 'caption' : true); });
        }
      };
      const sides = [before < at ? a : null, after > at ? b : null].filter(x => x !== null);
      still(r.texts, ...sides.map(x => x.texts)); still(r.things, ...sides.map(x => x.things)); for (const f of r.frames) f.settled = sides.every(x => x.frames.some(y => same(f, y)));
      const news = [...new Map(r.news.map(n => [`${n.id} ${n.a} ${n.b}`, n])).values()], typed = (id: string, x: Rec, none = 0) => x.typed.get(id) ?? none;
      for (const n of news) if (r.typed.has(n.id)) n.rate = (typed(n.id, b, typed(n.id, r)) - typed(n.id, a)) / (after - before);
      return { t: at, scene: s.id, change: changed / (now.length / 4), colors: [...r.colors], fonts: [...r.fonts], raw: r.raw, texts: r.texts, things: r.things, frames: r.frames, news };
    },

    needs(ids, what) {
      const rec = newRec('notes'); for (const s of film.scenes) if (ids.includes(s.id)) for (let i = 0; i <= 40; i++) draw(s.from + (s.to - s.from - 1e-3) * i / 40, rec, small());
      for (const [id, w] of rec.assets) widest.set(id, Math.max(widest.get(id) ?? 0, w));
      return [...(what ? rec.words : rec.assets.keys())];
    },

    destroy() {
      gone = true;
      for (const list of Object.values(pictures)) list.forEach(close);
      for (const k of Object.keys(pictures)) delete pictures[k];
      little = null;
    },
  };
}

/** Address without the mark of its version, for people. */
const nameOf = (url: string): string => url.split('?')[0]!;

/** SVG files have no size of their own in createImageBitmap, so they go through an image element. */
async function bitmap(blob: Blob, url: string, doc: Document): Promise<Picture> {
  const broken = (): FilmError => new FilmError('load', `The picture ${nameOf(url)} is broken.`, url);
  if (!/svg/.test(blob.type) && !/\.svg(\?|$)/.test(url)) return createImageBitmap(blob).catch(() => { throw broken(); });
  const img = doc.createElement('img'), address = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'image/svg+xml' }));
  try { img.src = address; await img.decode(); } catch { throw broken(); } finally { URL.revokeObjectURL(address); }
  return img as Picture;
}
