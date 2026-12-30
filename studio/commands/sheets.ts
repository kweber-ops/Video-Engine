// Pictures of any size on sheets that an assistant can look at. A still has a megabyte and a photo of a screen can be 5,000 pixels wide, both would arrive as mush.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project } from '../project/read.ts';
import { LIMIT, pack, type Area, type Sheet } from '../render/sheet.ts';
import type { Picture } from './types.ts';

export interface Shown { png: Buffer; name: string; note?: string }                 // name and note stand under the picture

const EDGE = 24, HEAD = 60, GAP = 24, UNDER = 66, WHITE = '#ffffff', PALE = '#c9d0da';

/** Puts up to `most` pictures on each sheet, as large as they can be. */
export async function sheets(p: Project, name: string, title: string, list: Shown[], most = 6): Promise<Picture[]> {
  if (!list.length) return [];
  const parts = Array.from({ length: Math.ceil(list.length / most) }, (_, i) => list.slice(i * most, (i + 1) * most)), dir = join(p.dir, 'out', 'look');
  const jobs = parts.map((part, i) => { const pictures = part.map(x => x.png), caption = `${title}${parts.length > 1 ? ` (${i + 1} of ${parts.length})` : ''}: ${part.map(x => x.name).join(', ')}`; return { caption, pictures, sheet: arrange(caption, part, pictures.map(b => [b.readUInt32BE(16), b.readUInt32BE(20)])) }; });
  const files = await pack(jobs, p.brand);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (f.startsWith(`${name}-`) && /^-\d+\.(png|jpg)$/.test(f.slice(name.length))) rmSync(join(dir, f), { force: true });        // nobody should look at a sheet from before
  return files.map((f, i) => { const path = join(dir, `${name}-${i + 1}.${f.ext}`); writeFileSync(path, f.data); return { path, caption: jobs[i]!.caption }; });
}

/** Tries every number of columns and takes the one that shows the most. */
function arrange(title: string, part: Shown[], sizes: [number, number][]): Sheet {
  let best: Sheet | null = null, most = 0;
  for (let cols = 1; cols <= part.length; cols++) for (let edge = LIMIT.edge; edge > 400; edge -= 50) {
    const rows = Math.ceil(part.length / cols), w = (edge - 2 * EDGE - (cols - 1) * GAP) / cols, h = (edge - 2 * EDGE - HEAD - rows * UNDER - (rows - 1) * GAP) / rows;
    if (w < 60 || h < 60) break;
    const small = sizes.map(([a, b]) => { const k = Math.min(1, w / a, h / b); return [Math.round(a * k), Math.round(b * k)] as const; }), shown = small.reduce((n, [a, b]) => n + a * b, 0);
    const wide = Array.from({ length: cols }, (_, c) => Math.max(260, ...small.filter((_, i) => i % cols === c).map(x => x[0]))), high = Array.from({ length: rows }, (_, r) => Math.max(...small.slice(r * cols, (r + 1) * cols).map(x => x[1])));
    const x = (c: number): number => EDGE + wide.slice(0, c).reduce((a, v) => a + v + GAP, 0), y = (r: number): number => EDGE + HEAD + high.slice(0, r).reduce((a, v) => a + v + UNDER + GAP, 0), W = x(cols) - GAP + EDGE, H = y(rows) - GAP + EDGE;
    if (W > LIMIT.edge || H > LIMIT.edge || W * H > LIMIT.pixels) continue;
    if (shown > most) {
      most = shown;
      best = {
        w: W, h: H, places: small.map(([a, b], i) => ({ at: [x(i % cols), y(Math.floor(i / cols)), a, b] as Area })),
        texts: [{ text: title, x: EDGE, y: EDGE + 26, w: W - 2 * EDGE, size: 24, color: WHITE, weight: 600 }, ...part.flatMap((s, i) => {
          const left = x(i % cols), below = y(Math.floor(i / cols)) + small[i]![1], room = wide[i % cols]!;
          return [{ text: s.name, x: left, y: below + 28, w: room, size: 22, color: WHITE, weight: 700 }, { text: s.note ?? '', x: left, y: below + 54, w: room, size: 19, color: PALE }];
        })],
      };
    }
    break;                                                                          // with fewer pixels at the edge it only gets smaller
  }
  return best!;
}
