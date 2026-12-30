// An empty page of the invisible browser as a work table: many pictures on one sheet, a part of a picture, files small enough to be looked at, and what is different between two pictures.
import { existsSync, readFileSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { SIZE, type BrandKit, type Format } from '../engine/types.ts';
import { openBrowser } from './browser.ts';

export type Kind = 'sheet' | 'cuts';
export type Area = [number, number, number, number];                                 // left, top, width, height in pixels
export interface Grid { cols: number; rows: number; w: number; h: number }           // w, h: size of one picture
export interface Cell { head: string; word: string; starts: string }                 // what stands under one picture
export interface Label { text: string; x: number; y: number; w: number; size: number; color: string; weight?: number; right?: boolean; rows?: number }   // y: the line the letters stand on
export interface Sheet { w: number; h: number; places: { at: Area; from?: Area }[]; texts: Label[] }   // from: only this part of the picture

/** Up to this size an assistant gets a picture as it is. A larger one is scaled down or packed again on the way, and small text is lost. */
export const LIMIT = { bytes: 480_000, edge: 2000, pixels: 3_600_000 };

const MARGIN = 24, HEAD = 84, GAP = 16, NEAR = 6, FAR = 40, NARROW = 240, LEAD = 1.25;
const GROUND = '#3a3f47', WHITE = '#ffffff', PALE = '#c9d0da';                        // a grey that is neither the light nor the dark ground of a film

/** The space between the first `i` pictures of a row and the next one. The two pictures of a change stand close together. */
const gaps = (kind: Kind, i: number): number => (kind === 'cuts' ? Math.ceil(i / 2) * NEAR + Math.floor(i / 2) * FAR : i * GAP);

/** The measures of a sheet with `n` pictures. Under narrow pictures the names of the movements get two rows. */
function measure(kind: Kind, g: Grid, n: number) {
  const col = Math.max(g.w, NARROW), names = col > 500 ? 1 : 2, under = 40 + 24 * names, cols = Math.min(g.cols, n), rows = Math.ceil(n / g.cols);
  return { col, names, under, w: 2 * MARGIN + cols * col + gaps(kind, cols - 1), h: 2 * MARGIN + HEAD + rows * (g.h + under) + (rows - 1) * GAP };
}

/** How many pictures go on one sheet, and how large they can be. `part`: width and height of the part that is shown, if it is not the whole picture. */
export function grid(kind: Kind, format: Format, part: [number, number] = [SIZE[format].w, SIZE[format].h]): Grid {
  const [cols, rows] = ({ sheet: { tall: [5, 2], wide: [3, 4] }, cuts: { tall: [4, 2], wide: [2, 3] } } as const)[kind][format];
  for (let w = part[0]; ; w--) {
    const g = { cols, rows, w, h: Math.max(1, Math.round(w * part[1] / part[0])) }, m = measure(kind, g, cols * rows);
    if (w <= 1 || (m.w <= LIMIT.edge && m.h <= LIMIT.edge && m.w * m.h <= LIMIT.pixels)) return g;
  }
}

export function layout(kind: Kind, g: Grid, title: string, cells: Cell[]): Sheet {
  const { col, names, under, w, h } = measure(kind, g, cells.length);
  const texts: Label[] = [{ text: title, x: MARGIN, y: MARGIN + 28, w: w - 2 * MARGIN, size: 26, color: WHITE, weight: 600, rows: 2 }];
  const places = cells.map((c, i) => {
    const n = i % g.cols, x = MARGIN + n * col + gaps(kind, n), y = MARGIN + HEAD + Math.floor(i / g.cols) * (g.h + under + GAP), below = y + g.h;
    texts.push(
      { text: c.head, x, y: below + 30, w: 165, size: 24, color: WHITE, weight: 700 },
      { text: c.word, x: x + col - 12, y: below + 30, w: col - 190, size: 22, color: WHITE, right: true },
      { text: c.starts, x, y: below + 58, w: col - 12, size: 19, color: PALE, rows: names },
    );
    return { at: [x, y, g.w, g.h] as Area };
  });
  return { w, h, places, texts };
}

async function onTable<T>(use: (page: Page) => Promise<T>): Promise<T> {
  const browser = await openBrowser();
  try { return await use(await browser.newPage()); } finally { await browser.close(); }
}

/** One sheet as a file: as PNG if that has at most `most` bytes, else as JPEG. */
async function draw(page: Page, sheet: Sheet, pictures: Buffer[], most: number): Promise<{ data: Buffer; ext: 'png' | 'jpg' }> {
  const r = await page.evaluate(paint, { sheet, pictures: pictures.map(b => b.toString('base64')), ground: GROUND, lead: LEAD, most });
  return { data: Buffer.from(r.data, 'base64'), ext: r.jpeg ? 'jpg' : 'png' };
}

/** Draws every sheet, small enough to be looked at. */
export const pack = (sheets: { sheet: Sheet; pictures: Buffer[] }[], brand: BrandKit): Promise<{ data: Buffer; ext: 'png' | 'jpg' }[]> => onTable(async page => {
  await page.evaluate(addFonts, brand.fonts.body.files.map(f => ({ weight: f.weight, data: readFileSync(f.url, 'base64') })));
  const out: { data: Buffer; ext: 'png' | 'jpg' }[] = [];
  for (const { sheet, pictures } of sheets) out.push(await draw(page, sheet, pictures, LIMIT.bytes));
  return out;
});

/** Cuts a part out of each picture, pixel by pixel. */
export async function crop(list: { png: Buffer; part: Area }[]): Promise<Buffer[]> {
  if (list.every(({ png, part: [, , w, h] }) => png.readUInt32BE(16) === w && png.readUInt32BE(20) === h)) return list.map(x => x.png);
  return onTable(async page => {
    const out: Buffer[] = [];
    for (const { png, part } of list) out.push((await draw(page, { w: part[2], h: part[3], places: [{ at: [0, 0, part[2], part[3]], from: part }], texts: [] }, [png], Infinity)).data);
    return out;
  });
}

export interface Difference { share: number; most: number; same: boolean }           // share of the pixels that are off by more than 24 of 255 and are no edge drawn in another way, the largest difference, and whether a person would call it the same picture

const EQUAL: Difference = { share: 0, most: 0, same: true };

/** Compares pairs of pictures. A picture that cannot be read or has another size is different in every pixel. */
export async function compare(pairs: [Buffer, Buffer][]): Promise<Difference[]> {
  if (pairs.every(([a, b]) => a.equals(b))) return pairs.map(() => EQUAL);
  return onTable(async page => {
    const out: Difference[] = [];
    for (const [a, b] of pairs) out.push(a.equals(b) ? EQUAL : await page.evaluate(differ, [a.toString('base64'), b.toString('base64')] as const));
    return out;
  });
}

/** Whose file does not show the picture yet. Only those are written: an approval must not become stale just because something was drawn again. */
export async function outdated(list: { file: string; png: Buffer }[]): Promise<boolean[]> {
  const old = list.filter(x => existsSync(x.file)), found = await compare(old.map(x => [readFileSync(x.file), x.png])), same = new Set(old.filter((_, i) => found[i]!.same));
  return list.map(x => !same.has(x));
}

// ---- The functions below run in the browser. They are sent there as text, so they use nothing from outside.

async function addFonts(files: { weight: string; data: string }[]): Promise<void> {
  for (const f of files) document.fonts.add(await new FontFace('Label', `url(data:font/woff2;base64,${f.data})`, { weight: f.weight }).load());
}

async function paint(o: { sheet: Sheet; pictures: string[]; ground: string; lead: number; most: number }): Promise<{ jpeg: boolean; data: string }> {
  const canvasOf = (w: number, h: number) => { const el = document.createElement('canvas'); el.width = w; el.height = h; const c = el.getContext('2d', { alpha: false })!; c.imageSmoothingQuality = 'high'; return { el, c }; };
  const { el, c } = canvasOf(o.sheet.w, o.sheet.h);
  c.fillStyle = o.ground; c.fillRect(0, 0, el.width, el.height);
  for (const [i, { at, from }] of o.sheet.places.entries()) {
    const img = new Image(); img.src = `data:image/png;base64,${o.pictures[i]}`; await img.decode();
    const [x, y, w, h] = from ?? [0, 0, img.naturalWidth, img.naturalHeight];
    c.drawImage(img, x, y, w, h, ...at);
  }

  const wide = (text: string) => c.measureText(text).width;
  const cut = (text: string, w: number) => { let n = text.length; while (n && wide(n < text.length ? `${text.slice(0, n).trimEnd()}…` : text) > w) n--; return n < text.length ? `${text.slice(0, n).trimEnd()}…` : text; };
  for (const t of o.sheet.texts) {
    c.font = `${t.weight ?? 400} ${t.size}px Label, sans-serif`; c.fillStyle = t.color; c.textAlign = t.right ? 'right' : 'left';
    let words = t.text.split(' ');
    for (let left = t.rows ?? 1, y = t.y; words.length && left; left--, y += t.size * o.lead) {
      let n = words.length; while (left > 1 && n > 1 && wide(words.slice(0, n).join(' ')) > t.w) n--;
      c.fillText(cut(words.slice(0, n).join(' '), t.w), t.x, y); words = words.slice(n);
    }
  }

  const file = (from: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob>((ok, bad) => { from.toBlob(b => (b ? ok(b) : bad(new Error('The browser gave no picture.'))), type, quality); });
  let blob = await file(el, 'image/png');
  for (let size = 1; blob.size > o.most; size *= 0.8) {
    const small = canvasOf(Math.round(el.width * size), Math.round(el.height * size)); small.c.drawImage(el, 0, 0, small.el.width, small.el.height);
    for (const quality of [0.92, 0.85, 0.75, 0.6, 0.45]) { blob = await file(small.el, 'image/jpeg', quality); if (blob.size <= o.most) break; }
  }
  const data = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(',')[1]!); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
  return { jpeg: blob.type === 'image/jpeg', data };
}

async function differ([a, b]: readonly [string, string]): Promise<Difference> {
  const read = async (data: string) => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
    const el = document.createElement('canvas'); el.width = img.naturalWidth; el.height = img.naturalHeight;
    const c = el.getContext('2d', { alpha: false, willReadFrequently: true })!; c.drawImage(img, 0, 0); return c.getImageData(0, 0, el.width, el.height);
  };
  const [x, y] = await Promise.all([a, b].map(d => read(d).catch(() => null)));
  if (!x || !y || x.width !== y.width || x.height !== y.height) return { share: 1, most: 255, same: false };
  // Every system draws the grey edges of letters in its own way: single pixels are far apart there, and nobody sees it. So a difference is measured against how far each picture itself goes towards the other within one pixel around.
  // share: one of the pictures comes nowhere near, not even within 24. A shift by one pixel is nothing to it.
  // sums, over 8 x 8 pixels: what goes beyond 0.7 of that way. Next to nothing is left of the edges, but another shade, a thin line that is gone, one letter and a shift by one pixel still show.
  // The fourth sum of a field is what share looks at, because a thin line that only gets another colour shows nowhere else. And there are two grids of fields: a line that one of them cuts in two lies in the middle of a field of the other.
  const { width, height } = x, X = x.data, Y = y.data, side = 8, cols = Math.ceil(width / side) + 1, rows = Math.ceil(height / side) + 1, sums = new Float64Array(2 * rows * cols * 4);
  let far = 0, most = 0;
  for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) {
    const i = (v * width + u) * 4, field = (Math.floor(v / side) * cols + Math.floor(u / side)) * 4, other = ((rows + Math.round(v / side)) * cols + Math.round(u / side)) * 4; let off = 0;
    for (let k = 0; k < 3; k++) {
      const p = X[i + k]!, q = Y[i + k]!; if (p === q) continue;
      const d = Math.abs(p - q), dark = p < q ? X : Y, light = p < q ? Y : X; let top = 0, low = 255;
      for (let m = Math.max(0, v - 1); m <= Math.min(height - 1, v + 1); m++) for (let n = Math.max(0, u - 1); n <= Math.min(width - 1, u + 1); n++) { const j = (m * width + n) * 4 + k; top = Math.max(top, dark[j]!); low = Math.min(low, light[j]!); }
      const up = top - Math.min(p, q), down = Math.max(p, q) - low, more = Math.max(0, d - 0.7 * Math.max(up, down));
      sums[field + k]! += more; sums[other + k]! += more; off = Math.max(off, d - Math.min(up, down)); most = Math.max(most, d);
    }
    if (off > 24) far++;
    sums[field + 3]! += off; sums[other + 3]! += off;
  }
  const share = far / (width * height);
  return { share, most, same: share <= 0.0003 && sums.every((s, i) => s <= (i % 4 < 3 ? 2 : 24) * side * side) };        // the check of the stills is never stricter, so whatever it complains about is drawn again
}
