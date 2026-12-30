// Draws a film on a canvas. seek(t) is the only way in: the studio, the export and the product page all use it.
import { FilmError } from './error.ts';
import { makeKit, newRec, type Picture, type Rec, type View } from './kit.ts';
import { clamp } from './math.ts';
import { watch, type Box, type Seen, type SeenText, type SeenThing } from './seen.ts';
import { SIZE, type Film, type Scene } from './types.ts';

export type { View } from './kit.ts';
export interface Player {
  readonly film: Film; readonly duration: number;
  /** Draws second `t` and gives back the id of its scene. */
  seek(t: number): string;
  view(v: Partial<View>): void;
  /** Loads fonts and pictures, all or only these. Fails if a file is missing. `width` limits the size, for small screens. */
  load(ids?: string[], o?: { width?: number; every?: number }): Promise<void>;
  /** Goes on with another state of this film. Pictures that stay the same are kept, for new ones call load() again. */
  update(film: Film, scenes?: Scene[]): void;
  /** Draws second `t` and tells what is in it. */
  see(t: number): Seen;
  /** The pictures that these scenes show, or only the photos in which they look for words. */
  needs(scenes: string[], what?: 'words'): string[];
  destroy(): void;
}

const STEP = 0.1;                                                                   // seconds before and after, to see what moves
const close = (p?: Picture): void => { if (p && 'close' in p) (p as ImageBitmap).close(); };
const addressOf = (film: Film, id: string): string | undefined => (id === 'brand.mark' ? film.brand.logo.mark : id === 'brand.markOnDark' ? film.brand.logo.markOnDark : film.assets[id]?.url);

export function createPlayer(canvas: HTMLCanvasElement, film: Film, scenes: Scene[], start: View): Player {
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const pictures: Record<string, (Picture | undefined)[]> = {};
  let engine = makeKit(canvas, ctx, film, pictures), view = start, small: CanvasRenderingContext2D | null = null, gone = false;

  const entry = (t: number) => film.scenes.findLast(s => t >= s.from) ?? film.scenes[0]!, last = () => film.duration - 1e-6;
  const draw = (t: number, rec: Rec | null): string => {
    const at = clamp(t, 0, last()), s = entry(at), scene = scenes.find(x => x.id === s.id);
    engine.begin(s, at, view, rec, rec && watch(ctx, rec));
    if (!scene) { engine.kit.bg(film.colors.paper); return s.id; }
    try { scene.draw(at, engine.kit); } catch (e) {
      const cause = (e instanceof Error ? e : new Error(String(e))) as Error & Partial<FilmError>;
      throw Object.assign(new FilmError(cause.code && cause instanceof FilmError ? cause.code : 'scene-error', cause.message, s.id), { t: at, scene: s.id, stack: cause.stack });
    }
    return s.id;
  };

  /** A small grey picture of what is on the canvas right now. */
  const shrink = (): Uint8ClampedArray => {
    const [w, h] = view.format === 'tall' ? [108, 192] : [192, 108];
    if (!small) { const c = canvas.ownerDocument.createElement('canvas'); c.width = w; c.height = h; small = c.getContext('2d', { willReadFrequently: true, alpha: false })!; }
    if (small.canvas.width !== w) { small.canvas.width = w; small.canvas.height = h; }
    small.imageSmoothingEnabled = true; small.imageSmoothingQuality = 'medium'; small.drawImage(canvas, 0, 0, w, h);
    return small.getImageData(0, 0, w, h).data;
  };
  const apart = (p: Uint8ClampedArray, q: Uint8ClampedArray, i: number, j = i): number => Math.abs(p[i]! - q[j]!) + Math.abs(p[i + 1]! - q[j + 1]!) + Math.abs(p[i + 2]! - q[j + 2]!);
  /** How much a text differs from the same small picture without it, and how uneven that one is there. The strongest twentieth of its area counts, because letters leave most of it free. */
  const behind = ({ box, card }: SeenText, now: Uint8ClampedArray, bare: Uint8ClampedArray): Pick<SeenText, 'contrast' | 'rough'> => {
    const { width: w, height: h } = small!.canvas, one = SIZE[view.format].w / w, c = card ?? box, all: number[] = [], ground: number[] = [];
    const from = (i: 0 | 1) => Math.max(0, Math.floor(Math.max(box[i], c[i]) / one)), to = (i: 2 | 3, end: number) => Math.min(end, Math.ceil(Math.min(box[i], c[i]) / one));
    for (let y = from(1); y < to(3, h); y++) for (let x = from(0); x < to(2, w); x++) { const i = (y * w + x) * 4; all.push(apart(now, bare, i)); ground.push(bare[i]! + bare[i + 1]! + bare[i + 2]!); }
    const at = (list: number[], share: number) => (list.sort((p, q) => q - p)[Math.floor(list.length * share)] ?? 0) / 765;
    return { contrast: at(all, 0.05), rough: at(ground, 0.05) - at(ground, 0.95) };
  };
  /** How much of a thing is empty at its upper and at its lower end. Its ground is what the picture has in its corner: white on a pale paper is no picture. */
  const empty = ({ box: [l, t, r, b] }: SeenThing, now: Uint8ClampedArray): [number, number] => {
    const { width: w, height: h } = small!.canvas, one = SIZE[view.format].w / w, x0 = Math.max(0, Math.ceil(l / one) + 1), y0 = Math.max(0, Math.ceil(t / one) + 1), x1 = Math.min(w, r / one - 1), y1 = Math.min(h, Math.floor(b / one) - 1); let top = y1, low = y0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (apart(now, now, (y * w + x) * 4, 0) > 45) { top = Math.min(top, y); low = y + 1; }
    return [(top - y0) * one, (y1 - low) * one];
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
        let p = full;
        if (o.width && full.width > o.width && 'close' in full) p = await createImageBitmap(full as ImageBitmap, { resizeWidth: o.width, resizeHeight: Math.round(full.height * o.width / full.width), resizeQuality: 'high' }).then(b => { close(full); return b; }, () => full);
        if (gone || address !== addressOf(film, id)) { close(p); return; }          // nobody needs it any more
        (pictures[id] ??= [])[i] = p;
      };
      const jobs: Promise<unknown>[] = [];
      const families = [film.brand.fonts.display, film.brand.fonts.body, film.brand.fonts.logo];
      for (const f of families) for (const { url, weight } of f.files) {
        const key = `${f.family}|${weight}|${url}`, known = ((doc.defaultView as unknown as { __fonts?: Map<string, Promise<unknown>> }).__fonts ??= new Map());
        if (!known.has(key)) known.set(key, get(url).then(b => b.arrayBuffer()).then(b => new FontFace(f.family, b, { weight }).load()).then(face => { doc.fonts.add(face); }));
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
      engine.forget();
    },

    update(next, code) {
      for (const id of Object.keys(pictures)) if (addressOf(film, id) !== addressOf(next, id)) { pictures[id]!.forEach(close); delete pictures[id]; }
      film = next; scenes = code ?? scenes; engine = makeKit(canvas, ctx, film, pictures);
    },

    see(t) {
      const at = clamp(t, 0, last()), s = entry(at), before = Math.max(s.from, at - STEP), after = Math.min(s.to - 1e-6, last(), at + STEP);
      const a = newRec(); draw(before, a); const old = shrink();
      const b = newRec(); draw(after, b);
      draw(at, newRec(true)); const bare = shrink();
      const r = newRec(); draw(at, r); const now = shrink(); for (const x of r.texts) Object.assign(x, behind(x, now, bare)); for (const x of r.things) x.empty = empty(x, now);          // last, so that the canvas shows this moment as it is
      let changed = 0;
      for (let i = 0; i < now.length; i += 4) if (apart(now, old, i) > 24) changed++;
      const near = (p: Box, q?: Box) => p.every((v, i) => Math.abs(v - (q?.[i] ?? NaN)) < 1.5), same = (x: { o: number; box: Box }, y: { o: number; box: Box }) => Math.abs(y.o - x.o) < 0.02 && near(x.box, y.box);
      const still = <T extends SeenText | SeenThing>(list: T[], ...others: T[][]) => {
        const count = new Map<string, number>(), nth = (x: T, l: T[], n: number) => l.filter(y => y.id === x.id)[n];
        for (const x of list) {
          const n = count.get(x.id) ?? 0; count.set(x.id, n + 1);
          x.settled = others.every(l => { const y = nth(x, l, n); return !!y && same(x, y) && (!('whole' in x) || !x.whole || near(x.whole, (y as SeenThing).whole)) && ('text' in x ? x.text === (y as SeenText).text || x.role === 'caption' : true); });
        }
      };
      const sides = [before < at ? a : null, after > at ? b : null].filter(x => x !== null);
      still(r.texts, ...sides.map(x => x.texts)); still(r.things, ...sides.map(x => x.things)); for (const f of r.frames) f.settled = sides.every(x => x.frames.some(y => same(f, y)));
      const news = [...new Map(r.news.map(n => [`${n.id} ${n.a} ${n.b}`, n])).values()];
      return { t: at, scene: s.id, change: changed / (now.length / 4), colors: [...r.colors], fonts: [...r.fonts], raw: r.raw, texts: r.texts, things: r.things, frames: r.frames, news };
    },

    needs(ids, what) {
      const rec = newRec(), size = [canvas.width, canvas.height] as const; canvas.width = canvas.height = 16;
      try { for (const s of film.scenes) if (ids.includes(s.id)) for (let i = 0; i <= 40; i++) draw(s.from + (s.to - s.from - 1e-3) * i / 40, rec); }
      finally { [canvas.width, canvas.height] = size; }
      return [...(what ? rec.words : rec.assets)];
    },

    destroy() {
      gone = true;
      for (const list of Object.values(pictures)) list.forEach(close);
      for (const k of Object.keys(pictures)) delete pictures[k];
      small = null;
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
