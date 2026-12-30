// The sound of a film for somebody who cannot hear it: levels in dB, and a picture of voice, music and effects over the time.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Film } from '../engine/types.ts';
import type { Project } from '../project/read.ts';
import type { Label } from '../render/sheet.ts';
import { LOUD } from '../sound/loud.ts';
import type { Mix } from '../sound/mix.ts';
import type { Picture } from './types.ts';

const RATE = 48_000, BLOCK = 480;                                                   // 100 values a second
const STEMS = ['voice', 'music', 'effects'] as const;
type Stem = (typeof STEMS)[number];
interface Track { all: Float64Array; speech: Float64Array }                          // mean power of each block, and of its part between 300 and 4000 Hz, where words are understood

/** A filter of second order for one channel. */
function filter(kind: 'high' | 'low', hz: number): (x: number) => number {
  const w = 2 * Math.PI * hz / RATE, c = Math.cos(w), a = Math.sin(w) * Math.SQRT1_2, side = (kind === 'low' ? 1 - c : 1 + c) / 2 / (1 + a), mid = kind === 'low' ? 2 * side : -2 * side, a1 = -2 * c / (1 + a), a2 = (1 - a) / (1 + a);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => { const y = side * x + mid * x1 + side * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

/** Reads one of our own WAVs: 48 kHz, two channels, 16 bits, 44 bytes in front. */
function track(file: string): Track {
  const b = readFileSync(file), data = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length - (b.length - 44) % 4)), n = Math.ceil(data.length / 2 / BLOCK), all = new Float64Array(n), speech = new Float64Array(n);
  for (const channel of [0, 1]) {
    const high = filter('high', 300), low = filter('low', 4000);
    for (let i = channel; i < data.length; i += 2) { const x = data[i]! / 32768, y = low(high(x)), k = Math.floor(i / 2 / BLOCK); all[k]! += x * x / (2 * BLOCK); speech[k]! += y * y / (2 * BLOCK); }
  }
  return { all, speech };
}

const mean = (x: Float64Array, from: number, to: number): number => { const part = x.subarray(Math.floor(from * RATE / BLOCK), Math.max(Math.floor(from * RATE / BLOCK) + 1, Math.ceil(to * RATE / BLOCK))); return part.reduce((a, v) => a + v, 0) / (part.length || 1); };
const dB = (power: number): number => 10 * Math.log10(Math.max(power, 1e-9));       // -90 is silence

interface Levels { scenes: { id: string; name: string; all: number; voice: number; music: number; effects: number }[]; lines: { id: string; text: string; over: number; overEffects: number }[] }
export interface Sound { levels: Levels; tracks: Record<Stem, Track> }

/** How loud each scene is, and how far the voice stands above music and effects while a line is spoken. */
export function listen(film: Film, mix: Mix): Sound {
  const tracks = Object.fromEntries(STEMS.map(s => [s, track(mix.stems[s])])) as Record<Stem, Track>, all = track(mix.wav).all, round = (x: number) => Math.round(x * 10) / 10;
  const above = (l: Film['lines'][number], s: Stem): number => round(Math.min(60, dB(mean(tracks.voice.speech, l.at, l.at + l.dur)) - dB(mean(tracks[s].speech, l.at, l.at + l.dur))));
  return {
    tracks,
    levels: {
      scenes: film.scenes.map(({ id, name, from, to }) => ({ id, name, all: round(dB(mean(all, from, to))), ...Object.fromEntries(STEMS.map(s => [s, round(dB(mean(tracks[s].all, from, to)))])) as Record<Stem, number> })),
      lines: film.lines.filter(l => !mix.missing.includes(l.id)).map(l => ({ id: l.id, text: l.text, over: above(l, 'music'), overEffects: above(l, 'effects') })),
    },
  };
}

/** The levels as a table. It says nothing about commands, because the reviewer reads it as well. */
export function levelRows(mix: Mix, { scenes, lines }: Levels): string[] {
  const one = (v: number): string => v.toFixed(1), cell = (v: number): string => (v <= -60 ? 'silent' : one(v)).padStart(9), above = (v: number): string => `${v < 0 ? '-' : '+'}${one(Math.abs(v))} dB over the `;
  return [
    `${one(mix.lufs)} LUFS, peak ${one(mix.peak)} dBTP. The film needs ${LOUD.lufs} LUFS and a peak of at most ${LOUD.peak} dBTP.`, '',
    'How loud in dB (0 is the most a file can hold)', `${'scene'.padEnd(26)}${['all', ...STEMS].map(x => x.padStart(9)).join('')}`,
    ...scenes.map(s => `${`${s.id} ${s.name}`.slice(0, 25).padEnd(26)}${cell(s.all)}${cell(s.voice)}${cell(s.music)}${cell(s.effects)}`),
    ...(lines.length ? ['', `By how much the voice is louder, between 300 and 4000 Hz, where words are understood. From ${CLEAR} dB on nothing covers it. Whether the voice has spoken each word clearly, no number here can say.`, ...lines.map(l => `${l.id.padEnd(5)}${`${above(l.over)}music`.padEnd(24)}${`${above(l.overEffects)}effects`.padEnd(26)}"${l.text.replace(/\s+/g, ' ')}"`)] : []),
  ];
}
export const CLEAR = 10;

// ---- the picture

const W = 1900, SIDE = 24, LEFT = 112, HEAD = 76, PLOT = W - LEFT - SIDE, FLOOR = -48;                                                                     // dB at the bottom of a lane
const LANES = { voice: 84, music: 52, effects: 52 }, WORDS = 2, SOUNDS = 2, ROW = 24, SPACE = 26, HIGH = ROW * (1 + WORDS + SOUNDS + 1) + LANES.voice + LANES.music + LANES.effects + 12 + SPACE;
const GROUND = [58, 63, 71], LANE = [45, 49, 56], LINE = [225, 230, 238], TICK = [92, 99, 110], COLOR: Record<Stem, number[]> = { voice: [127, 178, 255], music: [164, 176, 194], effects: [244, 180, 92] };
const WHITE = '#ffffff', PALE = '#c9d0da', AMBER = '#f4b45c';

/** One picture for the whole film: rows of a few seconds with the scenes, the words, and how loud voice, music and effects are. */
export async function soundPicture(p: Project, film: Film, { tracks }: Sound, to = join(p.dir, 'out', 'look')): Promise<Picture> {
  const rows = Math.min(5, Math.max(1, Math.ceil(film.duration / 7))), span = film.duration / rows, h = HEAD + rows * HIGH, rgb = Buffer.alloc(W * h * 3), texts: Label[] = [];
  const fill = (x: number, y: number, w: number, high: number, color: number[]): void => { for (let j = Math.max(0, Math.round(y)); j < Math.min(h, Math.round(y + high)); j++) for (let i = Math.max(0, Math.round(x)); i < Math.min(W, Math.round(x + w)); i++) { const k = (j * W + i) * 3; rgb[k] = color[0]!; rgb[k + 1] = color[1]!; rgb[k + 2] = color[2]!; } };
  const label = (text: string, x: number, y: number, color = WHITE, size = 19, weight = 400): void => { texts.push({ text, x, y, w: Math.min(W - x - 4, text.length * size * 0.66 + 14), size, color, weight }); };
  fill(0, 0, W, h, GROUND);
  const title = `${p.film}, sound, ${film.lang}, 0 to ${+film.duration.toFixed(2)} s: the words, then voice, music and effects, each from ${FLOOR} dB (bottom) to 0 dB (top)`;
  texts.push({ text: title, x: SIDE, y: 34, w: W - 2 * SIDE, size: 22, color: WHITE, weight: 600, rows: 2 });

  for (let r = 0; r < rows; r++) {
    const a = r * span, b = a + span, y0 = HEAD + r * HIGH, x = (t: number): number => LEFT + (t - a) / span * PLOT, inside = (t: number): boolean => t >= a - 1e-6 && t < b - 1e-6;
    let y = y0 + ROW * (1 + WORDS);
    for (const s of STEMS) {
      fill(LEFT, y, PLOT, LANES[s], LANE); label(s, SIDE, y + LANES[s] / 2 + 7, PALE);
      for (let i = 0; i < PLOT; i += 4) { const t = a + i / PLOT * span, level = (dB(mean(tracks[s].all, t, t + 4 / PLOT * span)) - FLOOR) / -FLOOR; if (level > 0) fill(LEFT + i, y + LANES[s] * (1 - Math.min(1, level)), 3, LANES[s] * Math.min(1, level), COLOR[s]); }
      y += LANES[s] + 6;
    }
    // Labels go into the first row that has room, so that they never cover each other.
    const place = (list: { text: string; at: number }[], top: number, count: number, color: string): void => {
      const end = Array.from({ length: count }, () => 0);
      for (const { text, at } of list) { const mark = Math.max(LEFT, x(at)), wide = text.length * 11.5 + 12, left = Math.min(mark, W - SIDE - wide), k = end.findIndex(e => e <= left); if (k < 0) continue; end[k] = left + wide; fill(mark, top + k * ROW + 4, 2, ROW - 4, TICK); label(text, left + 5, top + (k + 1) * ROW - 5, color); }
    };
    place(film.lines.flatMap(l => l.words).filter(w => inside((w.a + w.b) / 2)).map(w => ({ text: w.text, at: w.a })), y0 + ROW, WORDS, WHITE);          // a word stands in the row that holds most of it
    const group = Object.groupBy(film.effects, e => e.id.split('#')[0]!);            // a row of clicks is one entry, and named once
    place(Object.values(group).flatMap(g => { const first = g!.find(e => inside(e.at)); return first ? [{ text: `${first.kind}${g!.length > 1 ? ` (${g!.length} times)` : ''}`, at: first.at }] : []; }).sort((u, v) => u.at - v.at), y, SOUNDS, AMBER);
    for (let t = Math.ceil(a - 1e-6); t < b; t++) { fill(x(t), y + ROW * SOUNDS, 2, 6, LINE); label(`${t} s`, x(t) + 5, y + ROW * SOUNDS + 18, PALE, 17); }
    for (const s of film.scenes) if (inside(s.from) || (s.from < a && s.to > a + 1e-6)) { const left = x(Math.max(a, s.from)); if (inside(s.from)) fill(left, y0 + 4, 2, HIGH - SPACE - ROW - 4, LINE); label(`${s.id} "${s.name}"`, left + 8, y0 + ROW - 6, WHITE, 19, 700); }
  }

  const { pack } = await import('../render/sheet.ts'), [file] = await pack([{ sheet: { w: W, h, places: [{ at: [0, 0, W, h] }], texts }, pictures: [png(W, h, rgb)] }], p.brand), path = join(to, `sound-${film.lang}.${file!.ext}`);
  mkdirSync(to, { recursive: true }); writeFileSync(path, file!.data);
  return { path, caption: `${title}; the bright lines are changes of scene` };
}

/** The smallest writer that makes a correct PNG: one block of pixels, without any prediction. */
function png(w: number, h: number, rgb: Buffer): Buffer {
  const row = w * 3, raw = Buffer.alloc((row + 1) * h), head = Buffer.alloc(13);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (row + 1) + 1, y * row, (y + 1) * row);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const chunk = (type: string, data: Buffer): Buffer => { const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}
