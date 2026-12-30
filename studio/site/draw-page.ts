// Runs in the invisible browser: draws moments of the film the way the product page shows them, and measures what is in them.
import { createPlayer, type Player, type View } from '../engine/player.ts';
import type { Seen } from '../engine/seen.ts';
import { SIZE, type Film, type Format } from '../engine/types.ts';
import { issueOf, loadScenes, type SceneIssue } from '../render/scenes.ts';
import { AROUND } from './geometry.ts';

export type Type = 'webp' | 'png' | 'jpeg';
export interface Shot { format: Format; t: number; w: number; h: number; place?: Pick<View, 'zoom' | 'at' | 'to'>; type?: Type; film?: boolean }
export interface Metrics { size: number; ascent: number; descent: number; gap: number }
export type Answer<T> = { ok: T } | { issue: SceneIssue };
export interface Drawing {
  open(o: { film: Film; scenes: Record<string, string> }): Promise<Answer<true>>;
  shot(s: Shot): Promise<Answer<string>>;                                         // base64
  still(o: { format: Format; t: number; width: number }): Promise<Answer<string>>;
  see(format: Format, t: number, film?: boolean): Promise<Answer<Seen>>;
  ground(format: Format, t: number): Promise<Answer<string>>;
  same(format: Format, a: number, b: number): Promise<Answer<boolean>>;
  needs(scenes: string[], what?: 'words'): Promise<Answer<string[]>>;
  picture(url: string): Promise<Answer<string | null>>;
  metrics(family: string, weight: number): Promise<Answer<Metrics>>;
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

const drawing: Drawing = {
  open: answer(async ({ film, scenes: urls }) => {
    const { scenes, issues } = await loadScenes(urls);
    if (issues[0]) throw Object.assign(new Error(issues[0].message), issues[0]);
    player = createPlayer(canvas, film, scenes, { format: 'wide', mode: 'page' }); await player.load();
    return true as const;
  }),
  shot: answer(({ format, t, w, h, place, type = 'png', film }: Shot) => { set(format, w, h, place, film); player!.seek(t); return base64(canvas, type, .82); }),
  still: answer(({ format, t, width }) => {
    const { w, h } = SIZE[format], [x, y] = AROUND[format], f = width / (w + 2 * x), W = Math.round((w + 2 * x) * f), H = Math.round((h + 2 * y) * f);
    set(format, W, H, { zoom: f / Math.min(W / w, H / h) }); player!.seek(t);
    return base64(canvas, 'webp', .82);
  }),
  /** Boxes count in pixels of the full picture, whatever size the canvas has. So a small one does, and it is ten times as fast. */
  see: answer((format: Format, t: number, film?: boolean) => { const { w, h } = SIZE[format]; set(format, w / 5, h / 5, {}, film); return player!.see(t); }),
  /** The colour at the edge of the picture, where the page goes on. */
  ground: answer((format: Format, t: number) => {
    const { w, h } = SIZE[format], c = canvas.getContext('2d')!; set(format, w / 4, h / 4); player!.seek(t);
    const [r, g, b] = c.getImageData(1, 1, 1, 1).data; return `#${[r!, g!, b!].map(v => v.toString(16).padStart(2, '0')).join('')}`;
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
  /** How a typeface has to be changed so that Arial takes the same room until it is there. Arial itself may be missing here, so its widths stand in ARIAL. */
  metrics: answer((family: string, weight: number) => {
    const c = canvas.getContext('2d')!, text = 'antworten auf fragen zu vertrag handbuch und rechnung mit einer genauen fundstelle durchsuchbar'; c.font = `${weight} 1000px "${family}"`;
    const m = c.measureText(text), size = m.width / [...text].reduce((n, x) => n + ARIAL[x]!, 0);
    return { size, ascent: m.fontBoundingBoxAscent / 1000 / size, descent: m.fontBoundingBoxDescent / 1000 / size, gap: 0 };
  }),
  /** The widest piece of a headline that cannot be broken, in em. */
  widest: answer((text: string, { family, track }: { family: string; track: number }) => {
    const c = canvas.getContext('2d')!; c.font = `600 100px "${family}"`;
    return Math.max(...text.split(/ +|(?<=-)/).map(x => c.measureText(x).width / 100 + x.length * track));
  }),
};
const ARIAL: Record<string, number> = Object.fromEntries(Object.entries({ 278: ' ft', 556: 'abdeghnopqu', 500: 'cksvxyz', 222: 'ijl', 833: 'm', 333: 'r', 722: 'w' }).flatMap(([n, set]) => [...set].map(x => [x, +n])));

(window as unknown as { drawing: Drawing }).drawing = drawing;
document.documentElement.dataset.ready = '1';
