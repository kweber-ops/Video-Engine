// Runs in the invisible browser: draws moments of the film the way the product page shows them, and measures what is in them.
import { createPlayer, type Player, type View } from '../engine/player.ts';
import type { Seen, SeenThing } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import { issueOf, loadScenes, type SceneIssue } from '../render/scenes.ts';
import { AROUND, COMPOUND, onPage, placeOf, type Box, type Edge } from './geometry.ts';

export type Type = 'webp' | 'png' | 'jpeg';
export interface Shot { format: Format; t: number; w: number; h: number; place?: Pick<View, 'zoom' | 'at' | 'to'>; type?: Type; film?: boolean }
export interface Metrics { size: number; ascent: number; descent: number; gap: number }
export type Answer<T> = { ok: T } | { issue: SceneIssue };
export interface Drawing {
  open(o: { film: Film; scenes: Record<string, string> }): Promise<Answer<true>>;
  shot(s: Shot): Promise<Answer<string>>;                                         // base64
  piece(s: Shot, ground: string): Promise<Answer<string>>;
  still(o: { format: Format; t: number; width: number; film?: boolean }): Promise<Answer<string>>;
  see(format: Format, t: number, film?: boolean): Promise<Answer<Seen>>;
  ground(format: Format, t: number): Promise<Answer<string>>;
  top(format: Format, t: number): Promise<Answer<number>>;
  hard(s: Shot): Promise<Answer<Edge[]>>;
  sign(format: Format, t: number): Promise<Answer<[number, number]>>;
  same(format: Format, a: number, b: number): Promise<Answer<boolean>>;
  needs(scenes: string[], what?: 'words'): Promise<Answer<string[]>>;
  picture(url: string): Promise<Answer<string | null>>;
  metrics(family: string, weight: number, texts: string): Promise<Answer<Metrics>>;
  widest(text: string, font: { family: string; track: number }): Promise<Answer<number>>;
}

/** How the notes begin that cameras and programs write into a picture: EXIF, XMP, IPTC and C2PA. */
const NOTES = /Exif|EXIF|eXIf|rdf-syntax-ns|adobe\.(?:com|xmp)|Photoshop 3\.0|Raw profile type|c2pa/;
const canvas = document.querySelector('canvas')!;
let player: Player | null = null;
const answer = <A extends unknown[], T>(f: (...a: A) => T | Promise<T>) => async (...a: A): Promise<Answer<T>> => { try { return { ok: await f(...a) }; } catch (e) { return { issue: issueOf(e) }; } };
const base64 = async (c: HTMLCanvasElement | OffscreenCanvas, type: Type, quality: number): Promise<string> => {
  const b = c instanceof HTMLCanvasElement ? await new Promise<Blob | null>(r => { c.toBlob(r, `image/${type}`, quality); }) : await c.convertToBlob({ type: `image/${type}`, quality });
  if (!b) throw new Error('The browser gave no picture.');
  return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => { ok((r.result as string).slice((r.result as string).indexOf(',') + 1)); }; r.onerror = () => { bad(r.error!); }; r.readAsDataURL(b); });
};
/** Each picture has its own view, so the canvas is set up again every time. */
const set = (format: Format, w: number, h: number, place: Shot['place'] = {}, film = false): void => { canvas.width = w; canvas.height = h; player!.view({ format, mode: film ? 'film' : 'page', zoom: 1, at: undefined, to: undefined, ...place }); };

/** What the page draws in this window. With `film`, the film itself lies on top of it with its own words. It ends where its picture ends, and what lies around it comes from the page. */
const paint = ({ format, t, w, h, place, film }: Shot): Box => {
  const box = onPage(format, placeOf(format, place as Parameters<typeof placeOf>[1]), w, h)([0, 0, SIZE[format].w, SIZE[format].h]).map(Math.round) as unknown as Box, [l, u, r, b] = box, whole = film ? new OffscreenCanvas(r - l, b - u) : null;
  if (whole) { set(format, whole.width, whole.height, {}, true); player!.seek(t); whole.getContext('2d')!.drawImage(canvas, 0, 0); }
  set(format, w, h, place); player!.seek(t); if (whole) { const c = canvas.getContext('2d')!; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(whole, l, u); }
  return box;
};

/** The sides on which something ends in a straight line although this window shows more there: where the picture of the film ends, or further out if it is the ground of that side, like a photo a little larger than the picture. `own` is what the kit has drawn: it goes on past the edge, or it is a card that has its own edge there. Nothing of it is cut off. */
const cuts = (s: Shot, own: Pick<SeenThing, 'kind' | 'box'>[] = []): Edge[] => {
  const { w, h } = s, [l, u, r, b] = paint(s), { data: d } = canvas.getContext('2d')!.getImageData(0, 0, w, h), on = onPage(s.format, placeOf(s.format, s.place as Parameters<typeof placeOf>[1]), w, h), things = own.map(({ kind, box }) => ({ kind, box: on(box) })), apart = (p: number, q: number): number => Math.max(Math.abs(d[p]! - d[q]!), Math.abs(d[p + 1]! - d[q + 1]!), Math.abs(d[p + 2]! - d[q + 2]!));
  const ends = (edge: number, way: number, upright: boolean): boolean => {
    const from = Math.max(0, upright ? u : l) + 4, to = Math.min(upright ? h : w, upright ? b : r) - 4, long = to - from, size = upright ? w : h, [along, across] = upright ? [w * 4, 4] : [4, w * 4]; if (edge < 4 || edge > size - 5 || long < 40) return false;
    for (let at = edge; at > 3 && at < size - 4; at += way) {
      const whole = s.film && at === edge ? [] : things.map(({ kind, box: [x, y, x2, y2] }) => ({ kind, near: upright ? x : y, far: upright ? x2 : y2, one: upright ? y : x, two: upright ? y2 : x2 })).filter(({ kind, near, far, one, two }) => (near < at - 4 && far > at + 4) || (kind !== 'picture' && two - one < long * .97 && Math.min(Math.abs(near - at), Math.abs(far - at)) <= 4));
      // Behind a line the ground is even. A shadow or a light changes there as well.
      const next = Math.min(5, way > 0 ? size - at - 3 : at - 3) * Math.sign(way) * across; let run = 0, most = 0, n = 0;
      for (let i = from; i < to; i++) { const p = i * along + (at - 3) * across, q = p + 5 * across, out = way > 0 ? q : p; if (apart(p, q) > 6 + 2 * apart(out, out + next) && !whole.some(x => i >= x.one && i <= x.two)) { n++; run++; } else run = 0; most = Math.max(most, run); }
      if (at === edge ? most > long * .08 : n > long * .6) return true;
    }
    return false;
  };
  return ([['left', l, -4, true], ['upper', u, -4, false], ['right', r, 4, true], ['lower', b, 4, false]] as const).filter(([, edge, way, upright]) => ends(edge, way, upright)).map(([side]) => side);
};
/** The same with what the kit knows about its things. Mostly there is nothing to ask about. */
const cutOff = (s: Shot): Edge[] => {
  if (!cuts(s).length) return []; const { w, h } = SIZE[s.format]; set(s.format, w / 5, h / 5, {}, s.film);
  return cuts(s, player!.see(s.t).things.filter(x => x.o > .05));
};

const drawing: Drawing = {
  open: answer(async ({ film, scenes: urls }) => {
    const { scenes, issues } = await loadScenes(urls);
    if (issues[0]) throw Object.assign(new Error(issues[0].message), issues[0]);
    player = createPlayer(canvas, film, scenes, { format: 'wide', mode: 'page' }); await player.load();
    return true as const;
  }),
  shot: answer(({ format, t, w, h, place, type = 'png', film }: Shot) => { set(format, w, h, place, film); player!.seek(t); return base64(canvas, type, .82); }),
  /** A piece for the page. Where something in it is cut off at the edge of the picture of the film, it fades into the ground, and behind that edge there is only the ground. */
  piece: answer((s: Shot, ground: string) => {
    const { w, h } = s, sides = cutOff(s), [l, u, r, b] = paint(s), c = canvas.getContext('2d')!; c.setTransform(1, 0, 0, 1, 0, 0);
    for (const side of sides) {
      const [at, free, way] = ({ left: [l, l, 1], upper: [u, u, 1], right: [r, w - r, -1], lower: [b, h - b, -1] } as const)[side], to = at + way * Math.min((b - u) * .08, free * 8), upright = side === 'left' || side === 'right';
      const fade = upright ? c.createLinearGradient(at, 0, to, 0) : c.createLinearGradient(0, at, 0, to); fade.addColorStop(0, ground); fade.addColorStop(1, `${ground}00`); c.fillStyle = fade; c.fillRect(0, 0, w, h);
    }
    return base64(canvas, 'webp', .82);
  }),
  still: answer(({ format, t, width, film }) => {
    const { w, h } = SIZE[format], [x, y] = AROUND[format], f = width / (w + 2 * x), W = Math.round((w + 2 * x) * f), H = Math.round((h + 2 * y) * f);
    paint({ format, t, w: W, h: H, place: { zoom: f / Math.min(W / w, H / h) }, film }); return base64(canvas, 'webp', .82);
  }),
  /** Boxes count in pixels of the full picture, whatever size the canvas has. So a small one does, and it is ten times as fast. */
  see: answer((format: Format, t: number, film?: boolean) => { const { w, h } = SIZE[format]; set(format, w / 5, h / 5, {}, film); return player!.see(t); }),
  /** The colour with which the page goes on around the picture: the one that most of the edge has, as far out as a still shows it. A light or a card that reaches it somewhere changes nothing. */
  ground: answer((format: Format, t: number) => {
    const { w, h } = SIZE[format], [mx, my] = AROUND[format], W = (w + 2 * mx) / 4, H = (h + 2 * my) / 4, count = new Map<string, number>(); set(format, W, H, { zoom: .25 / Math.min(W / w, H / h) }); player!.seek(t); const { data: d } = canvas.getContext('2d')!.getImageData(0, 0, W, H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x += y === 1 || y === H - 2 ? 1 : W - 3) { const i = (y * W + x) * 4, c = `#${[d[i]!, d[i + 1]!, d[i + 2]!].map(v => v.toString(16).padStart(2, '0')).join('')}`; count.set(c, (count.get(c) ?? 0) + 1); }
    return [...count].sort((a, b) => b[1] - a[1])[0]![0];
  }),
  /** The first line of the picture in which something stands out, be it as thin and quiet as an outline. A light has no edge and does not count. Far below the picture if there is nothing. */
  top: answer((format: Format, t: number) => {
    const { w, h } = SIZE[format], W = w / 2, H = h / 2; set(format, W, H); player!.seek(t); const { data: d } = canvas.getContext('2d')!.getImageData(0, 0, W, H), apart = (i: number, j: number): boolean => Math.max(Math.abs(d[i]! - d[j]!), Math.abs(d[i + 1]! - d[j + 1]!), Math.abs(d[i + 2]! - d[j + 2]!)) > 6;
    for (let y = 2; y < H; y++) { let n = 0; for (let x = 2; x < W; x++) { const i = (y * W + x) * 4; if (apart(i, i - 8) || apart(i, i - W * 8)) n++; } if (n > 3) return y * 2; }
    return h * 2;
  }),
  /** What is cut off at the edge of the picture. A thing that only passes there with an edge of its own has moved on a tenth of a second later. In a still with the film on top nothing moves. */
  hard: answer((s: Shot) => {
    const now = cutOff(s); if (s.film || !now.length) return now;
    const near = [-.12, .12].flatMap(d => cuts({ ...s, t: Math.min(player!.duration - 1e-3, Math.max(0, s.t + d)) })); return now.filter(x => near.includes(x));
  }),
  /** Where the sign to play covers least of the film with its words: in the middle of the picture or a little beside it, as shares of the picture. */
  sign: answer((format: Format, t: number) => {
    const { w, h } = SIZE[format], W = w / 10, H = h / 10, r = format === 'tall' ? 14 : 10, busy: number[] = []; set(format, W, H, {}, true); player!.seek(t); const { data: d } = canvas.getContext('2d')!.getImageData(0, 0, W, H);
    for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) { const i = (y * W + x) * 4; busy[y * W + x] = [i - 4, i - W * 4].some(j => Math.max(Math.abs(d[i]! - d[j]!), Math.abs(d[i + 1]! - d[j + 1]!), Math.abs(d[i + 2]! - d[j + 2]!)) > 40) ? 1 : 0; }
    let best = Infinity, at: [number, number] = [.5, .5];
    for (let cy = Math.round(H / 4); cy <= H * .75; cy++) for (let cx = Math.round(W / 4); cx <= W * .75; cx++) {
      let n = 0; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) n += busy[(cy + y) * W + cx + x]!;
      const cost = n / (r * r) + Math.hypot(cx - W / 2, cy - H / 2) / W * .4; if (cost < best) { best = cost; at = [cx / W, cy / H]; }
    }
    return at;
  }),
  /** Do two moments look the same? Then the film simply goes on from one to the other. */
  same: answer((format: Format, a: number, b: number) => {
    const { w, h } = SIZE[format], c = canvas.getContext('2d')!, at = (t: number) => { set(format, w / 6, h / 6); player!.seek(t); return c.getImageData(0, 0, w / 6, h / 6).data; }, one = at(a), two = at(b);
    let apart = 0; for (let i = 0; i < one.length; i += 4) if (Math.max(Math.abs(one[i]! - two[i]!), Math.abs(one[i + 1]! - two[i + 1]!), Math.abs(one[i + 2]! - two[i + 2]!)) > 24) apart++;
    return apart < one.length / 4 * .01;
  }),
  needs: answer((ids: string[], what?: 'words') => player!.needs(ids, what)),
  /** The same picture as WebP, if that is smaller. Or if the file also says where and with what it was taken: that is for us, and drawn anew it is gone. Drawings (SVG) stay as they are. */
  picture: answer(async (url: string) => {
    const blob = await (await fetch(url)).blob(), says = NOTES.test(new TextDecoder('latin1').decode(await blob.arrayBuffer())); if (/svg/.test(blob.type) || (!says && /webp|avif/.test(blob.type))) return null;
    const p = await createImageBitmap(blob), c = new OffscreenCanvas(p.width, p.height); c.getContext('2d')!.drawImage(p, 0, 0); p.close();
    const small = await base64(c, 'webp', .9); return says || small.length * .75 < blob.size ? small : null;
  }),
  /** How Arial has to be changed so that it takes the room of a typeface until that is there. The texts of the page are the measure, because capitals and marks run wider in one typeface than in the other. Arial itself may be missing here, so its widths stand in ARIAL. */
  metrics: answer((family: string, weight: number, texts: string) => {
    const c = canvas.getContext('2d')!, text = [...texts].filter(x => ARIAL[x]).join(''); c.font = `${weight} 1000px "${family}"`;
    const m = c.measureText(text), size = m.width / [...text].reduce((n, x) => n + ARIAL[x]!, 0);
    return { size, ascent: m.fontBoundingBoxAscent / 1000 / size, descent: m.fontBoundingBoxDescent / 1000 / size, gap: 0 };
  }),
  /** The widest piece of a headline that cannot be broken, in em. */
  widest: answer((text: string, { family, track }: { family: string; track: number }) => {
    const c = canvas.getContext('2d')!; c.font = `600 100px "${family}"`;
    return Math.max(...text.split(/ +/).flatMap(x => ((/\p{L}+(?:-\p{L}+)+/u.exec(x)?.[0].length ?? 0) < COMPOUND ? [x] : x.split(/(?<=-)/))).map(x => c.measureText(x).width / 100 + x.length * track));
  }),
};
const ARIAL: Record<string, number> = Object.fromEntries(Object.entries({ 222: 'ijl', 278: ' .,:;!/Ift', 333: 'r()-„“”', 500: 'cksvxyzJ', 556: 'abdeghnopquäöüL0123456789?–§€', 611: 'FTZß', 667: 'ABEKPSVXYÄ&', 722: 'wCDHNRUÜ', 778: 'GOQÖ', 833: 'mM', 889: '%', 944: 'W' }).flatMap(([n, set]) => [...set].map(x => [x, +n])));

(window as unknown as { drawing: Drawing }).drawing = drawing;
document.documentElement.dataset.ready = '1';
