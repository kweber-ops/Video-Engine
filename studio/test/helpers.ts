// Builds a small repository for a test: in a folder with spaces and umlauts, because real people have such folders.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import type { Lang, Timing } from '../engine/types.ts';
import { wordsOf } from '../engine/words.ts';
import { toText } from '../project/json.ts';
import { linePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';

let count = 0;

export interface TestRoot { root: string; film: string; dir: string; home: string; done(): Promise<void> }

/** 'mini' is a complete film of six seconds that keeps every rule. 'empty' has only the brand kit. */
export async function makeRoot(fixture: 'mini' | 'empty' = 'mini'): Promise<TestRoot> {
  const base = mkdtempSync(join(tmpdir(), 'studio-test-')), root = join(base, 'Eva Müller', `Meine Filme ${++count}`), home = join(base, 'Zuhause Müller');
  mkdirSync(home, { recursive: true });
  cpSync(join(import.meta.dirname, 'fixtures', 'brand'), join(root, 'brand'), { recursive: true });
  mkdirSync(join(root, 'projects'), { recursive: true });
  const dir = join(root, 'projects', 'mini');
  if (fixture === 'mini') {
    cpSync(join(import.meta.dirname, 'fixtures', 'mini'), dir, { recursive: true });
    writeFileSync(join(dir, 'assets', 'screen.png'), screen(900, 560));
    for (const lang of ['de', 'en']) writeVoice(root, lang);
  }
  return { root, film: 'mini', dir, home, done: async () => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

/** Takes the kits of this repository instead of the one of the tests: the film that belongs to it names one of them. */
export function kitsInto(root: string): void {
  for (const x of ['brand', 'brands']) { const from = join(import.meta.dirname, '..', '..', x); if (existsSync(from)) cpSync(from, join(root, x), { recursive: true }); }
}

/** Speaks every line as one short tone per word, so that no test needs a real voice. Each word lasts 0.3 s, with a pause of 0.05 s. */
export function writeVoice(root: string, lang: Lang, only?: string[]): void {
  const p = readProject(root, 'mini'), timing: Timing = p.timing[lang] ?? { version: 1, lang, voice: p.voice[lang]!, lines: {} };
  mkdirSync(join(p.dir, 'voice', lang), { recursive: true });
  for (const l of p.script.lines) {
    if (only && !only.includes(l.id)) continue;
    const n = wordsOf(l.text[lang]!).length, words = Array.from({ length: n }, (_, i): [number, number] => [+(i * .35).toFixed(3), +(i * .35 + .3).toFixed(3)]), dur = +(n * .35).toFixed(3);
    writeFileSync(join(p.dir, 'voice', lang, `${l.id}.wav`), tones(words, dur));
    timing.lines[l.id] = { file: `voice/${lang}/${l.id}.wav`, of: linePrint(p, l.id, lang), dur, words };
  }
  writeFileSync(join(p.dir, `timing.${lang}.json`), toText(timing));
}

/** 22 050 Hz, one channel, 16 bit, like the local voice. */
export function tones(words: [number, number][], dur: number, hz = 180): Buffer {
  const sr = 22050, n = Math.round(dur * sr), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / sr, w = words.find(([a, b]) => t >= a && t < b);
    if (w) data.writeInt16LE(Math.round(9000 * Math.min(1, (t - w[0]) / .01, (w[1] - t) / .02) * (Math.sin(2 * Math.PI * hz * t) + .4 * Math.sin(2 * Math.PI * hz * 5 * t)) / 1.4), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** A PNG that looks a little like a program: a bar on top, a list at the left, a blue button. */
export function screen(w: number, h: number): Buffer {
  const row = 1 + w * 3, raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = y < 60 ? [16, 24, 40] : x < 200 ? [231, 236, 243] : x > w - 220 && x < w - 40 && y > 90 && y < 150 ? [20, 80, 229] : (y - 190) % 70 < 14 && y > 190 && x > 240 && x < w - 120 ? [84, 99, 120] : [255, 255, 255];
    raw.set(c, y * row + 1 + x * 3);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  let c = 0xffffffff; for (const b of body) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  len.writeUInt32BE(data.length); crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crc]);
}

/** Changes a project file the way another program would: past the studio. */
export function change<T>(file: string, edit: (data: T) => void): void {
  const data = JSON.parse(readFile(file)) as T; edit(data); writeFileSync(file, toText(data));
}
export const readFile = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** The pixels of a PNG as the browser writes it: 8 bits, with or without transparency. */
export interface Pixels { w: number; h: number; at(x: number, y: number): [number, number, number]; box(match: (rgb: [number, number, number]) => boolean): [number, number, number, number] | null }
export function readPng(png: Buffer): Pixels {
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), n = png[25] === 6 ? 4 : 3, parts: Buffer[] = [];
  for (let i = 8; i < png.length;) { const len = png.readUInt32BE(i), type = png.toString('latin1', i + 4, i + 8); if (type === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + len)); i += len + 12; }
  const raw = inflateSync(Buffer.concat(parts)), row = w * n, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)]!, src = y * (row + 1) + 1;
    for (let i = 0; i < row; i++) {
      const a = i >= n ? out[y * row + i - n]! : 0, b = y ? out[(y - 1) * row + i]! : 0, c = y && i >= n ? out[(y - 1) * row + i - n]! : 0, p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
      out[y * row + i] = raw[src + i]! + [0, a, b, (a + b) >> 1, da <= db && da <= dc ? a : db <= dc ? b : c][f]!;
    }
  }
  const at = (x: number, y: number): [number, number, number] => { const i = y * row + x * n; return [out[i]!, out[i + 1]!, out[i + 2]!]; };
  return {
    w, h, at,
    box(match) { let l = w, t = h, r = -1, b = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (match(at(x, y))) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + 1); b = Math.max(b, y + 1); } return r < 0 ? null : [l, t, r, b]; },
  };
}
export const hex = ([r, g, b]: [number, number, number]): string => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
