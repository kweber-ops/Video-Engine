// The finished MP4. What is in it is read back from the file: with ffmpeg, which gives out single pictures and the parts of the stream, and box by box.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs, { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';
import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import type { Edit, Script } from '../engine/types.ts';
import { approve, createKey, draftReady } from '../project/approve.ts';
import type { StudioError } from '../project/paths.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import { readProject } from '../project/read.ts';
import { withStage } from '../render/browser.ts';
import { drafts, exportFilm, feed, soundOf, type Draft } from '../render/export.ts';
import { mp4Layout } from '../render/layout.ts';
import { forgetTools, run, tool } from '../setup/tools.ts';
import { measure } from '../sound/loud.ts';
import { mixFilm } from '../sound/mix.ts';
import { change, makeRoot, readFile, readPng, screen, type Pixels, type TestRoot } from './helpers.ts';

type Options = Parameters<typeof exportFilm>[1];
const POSIX = process.platform !== 'win32', PIN = '246810', PAPER = [245, 247, 250], ACCENT = [20, 80, 229], NIGHT = [10, 16, 32];
const film = (r: TestRoot) => readProject(r.root, 'mini'), out = (r: TestRoot, ...names: string[]) => join(r.dir, 'out', ...names);
const make = (r: TestRoot, o: Partial<Options> = {}): Promise<Draft> => exportFilm(film(r), { format: 'tall', lang: 'de', ahead: true, say: () => {}, ...o });
const says = (code: string, ...parts: RegExp[]) => (e: StudioError) => { assert.equal(e.code, code, e.stack); for (const x of parts) assert.match(`${e.message}\n${e.fix ?? ''}`, x); return true; };
/** How many browsers and other programs of this test still run. One that has just ended is listed for a moment longer. */
const programs = async () => { await sleep(1); return process.getActiveResourcesInfo().filter(x => x === 'ProcessWrap').length; };
const REAL = { openSync: fs.openSync, renameSync: fs.renameSync, rmSync: fs.rmSync };
/** From now on the computer does this instead, for every part of the studio. Without anything it is itself again. */
const computer = (other: Partial<typeof REAL> = {}) => { Object.assign(fs, REAL, other); syncBuiltinESMExports(); };
const refused = (code: 'EBUSY' | 'EPERM') => Object.assign(new Error(`${code}: not now`), { code });

// ---- a film in which every picture is another one

/** On top the number of the picture as eight fields, white for 1, below a bar that moves on, then two fields in colours of the kit on paper. */
const NUMBERED = `
  const n = Math.round(t * 30);
  k.bg(k.color.paper);
  for (let i = 0; i < 8; i++) k.fill(60 + i * 120, 100, 120, 60, 0, (n >> i) & 1 ? k.color.card : k.color.night);
  k.fill(60 + n * 5, 300, 60, 200, 0, k.color.ink);
  k.fill(0, 600, k.W, 200, 0, k.color.accent); k.fill(0, 800, k.W, 200, 0, k.color.night);`;
/** The same, but every picture takes a while on every computer, so that there is time to do something in the middle. */
const SLOW = `${NUMBERED}\n  let sum = 0; for (let i = 0; i < 1e8; i++) sum += i;\n  if (sum < 0) k.bar();`;
const scene = (r: TestRoot, id: string, code: string) => writeFileSync(join(r.dir, 'scenes', `${id}.js`), `export default { id: '${id}', draw(t, k) {${code}\n} };\n`);

/** One second without a voice: 30 pictures are enough where only the way to the file matters. */
async function short(): Promise<TestRoot> {
  const r = await makeRoot();
  change<Script>(join(r.dir, 'script.json'), s => { s.duration = 1; s.productBy = .5; s.scenes = [{ ...s.scenes[0]!, to: 1, still: .5 }]; s.lines = []; s.texts = []; s.cues = []; });
  change<Edit>(join(r.dir, 'edit.json'), e => { e.moves = []; e.starts = []; e.effects = e.effects.slice(0, 1); e.music.sections = e.music.sections.slice(0, 1); });
  rmSync(join(r.dir, 'scenes', 's02.js')); scene(r, 's01', NUMBERED);
  return r;
}

// ---- reading an MP4

const read = async (file: string, ...args: string[]): Promise<Buffer> => (await run(tool('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-i', file, ...args, '-'])).out;
/** The numbers in the pictures, in the order of the file. */
const numbers = async (file: string): Promise<number[]> => {
  const b = await read(file, '-map', '0:v', '-vf', 'crop=960:60:60:100,scale=8:1:flags=area', '-fps_mode', 'passthrough', '-pix_fmt', 'gray', '-f', 'rawvideo');
  return Array.from({ length: b.length / 8 }, (_, n) => b.subarray(n * 8, n * 8 + 8).reduce((sum, v, i) => sum + (v > 128 ? 1 << i : 0), 0));
};
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
/** One picture as it is in the file, without any conversion. */
const planes = (file: string, n: number) => read(file, '-map', '0:v', '-vf', `select=eq(n\\,${n})`, '-frames:v', '1', '-f', 'rawvideo');
/** The mean colour of 40 x 40 pixels, calculated the way a player does it for BT.709 and range tv. */
function colorAt(yuv: Buffer, w: number, h: number, x: number, y: number): number[] {
  const mean = (from: number, row: number, l: number, t: number, n: number) => { let sum = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sum += yuv[from + (t + j) * row + l + i]!; return sum / n / n; };
  const Y = (mean(0, w, x, y, 40) - 16) / 219, b = (mean(w * h, w / 2, x / 2, y / 2, 20) - 128) / 224, r = (mean(w * h * 5 / 4, w / 2, x / 2, y / 2, 20) - 128) / 224;
  return [Y + 1.5748 * r, Y - .1873 * b - .4681 * r, Y + 1.8556 * b].map(v => v * 255);
}
const nearColor = (found: number[], want: number[], what: string) => found.forEach((v, i) => assert.ok(Math.abs(v - want[i]!) <= 2, `${what} is ${found.map(x => x.toFixed(1))} and not ${want}`));
/** How far the brightness of a picture in the file is from a drawn picture, 0 to 255. */
function distance(yuv: Buffer, p: Pixels): number {
  let sum = 0, n = 0;
  for (let y = 1; y < p.h; y += 3) for (let x = 1; x < p.w; x += 3) { const [r, g, b] = p.at(x, y); sum += Math.abs(16 + 219 / 255 * (.2126 * r + .7152 * g + .0722 * b) - yuv[y * p.w + x]!); n++; }
  return sum / n;
}
/** Brightness, blue and red of a picture in the file and of the drawn one, every second column as one number. Over the whole height the grain is gone, and what is left is the colour that the eye sees. `grain`: how far a pixel is from its column. */
function columns(yuv: Buffer, p: Pixels): { name: string; file: number[]; drawn: number[]; grain: number }[] {
  const W = p.w / 2, soft = (a: number[]) => a.map((_, x) => { const near = a.slice(Math.max(0, x - 4), x + 5); return near.reduce((sum, v) => sum + v) / near.length; });
  const parts = (x: number) => { const [r, g, b] = [0, 1, 2].map(c => upTo(64).reduce((sum, y) => sum + p.at(x, y)[c]!, 0) / 64) as [number, number, number], y = .2126 * r + .7152 * g + .0722 * b; return [16 + y * 219 / 255, 128 + (b - y) / 1.8556 * 224 / 255, 128 + (r - y) / 1.5748 * 224 / 255]; };
  return ['brightness', 'blue', 'red'].map((name, c) => {
    const from = c ? p.w * p.h * (c + 3) / 4 : 0, row = c ? W : p.w, rows = c ? p.h / 2 : p.h, step = row / W, at = (x: number, y: number) => yuv[from + y * row + x * step]!;
    const file = upTo(W).map(x => upTo(rows).reduce((sum, y) => sum + at(x, y), 0) / rows), grain = upTo(W).map(x => upTo(rows).reduce((sum, y) => sum + Math.abs(at(x, y) - file[x]!), 0) / rows).reduce((sum, v) => sum + v) / W;
    return { name, file: soft(file), drawn: soft(upTo(W).map(x => (parts(x * 2)[c]! + parts(x * 2 + 1)[c]!) / 2)), grain };
  });
}
/** By how many samples the sound of a film comes later than its mix: the shift with which the two are most alike. */
async function late(file: string, wav: string, from: number, to: number): Promise<number> {
  const mono = async (f: string) => { const b = await read(f, '-map', '0:a', '-ac', '1', '-f', 's16le'); return new Int16Array(b.buffer, b.byteOffset, b.length / 2); }, mix = await mono(wav), got = await mono(file);
  const alike = upTo(4000).map(n => { let sum = 0; for (let i = from; i < to; i++) sum += mix[i]! * got[i + n]!; return sum; });
  return alike.indexOf(Math.max(...alike));
}
/** The first time stamp of the picture and of the sound. A player puts the two together by nothing else. */
const starts = async (file: string) => { const said = (await read(file, '-map', '0', '-c', 'copy', '-f', 'framecrc')).toString(); return [0, 1].map(i => Math.min(...[...said.matchAll(new RegExp(`^${i}, +-?\\d+, +(-?\\d+),`, 'gm'))].map(m => +m[1]!))); };
/** 5 dB less in a WAV of the same size, so that the export has to encode the sound again. */
const quieter = (wav: string) => { const b = readFileSync(wav); for (let i = 44; i < b.length; i += 2) b.writeInt16LE(Math.round(b.readInt16LE(i) * .5623), i); writeFileSync(wav, b); };
/** What ffmpeg says about the parts of a file. */
const parts = async (file: string) => (await run(tool('ffmpeg'), ['-hide_banner', '-i', file, '-map', '0', '-c', 'copy', '-f', 'null', '-'])).err.split('Output #0')[0]!;
/** The content of all boxes with this path: 'moov/trak/mdia/minf/stbl/stts' is there for the picture and for the sound. */
function boxes(b: Buffer, path: string): Buffer[] {
  const [first, ...rest] = path.split('/'), found: Buffer[] = [], HEAD: Record<string, number> = { stsd: 8, avc1: 78 };
  for (let at = 0; at + 8 <= b.length;) {
    const size = b.readUInt32BE(at), body = b.subarray(at + 8, at + size); assert.ok(size >= 8, `broken box at ${at}`);
    if (b.toString('latin1', at + 4, at + 8) === first) found.push(...(rest.length ? boxes(body.subarray(HEAD[first] ?? 0), rest.join('/')) : [body]));
    at += size;
  }
  return found;
}
/** All values that the H.264 stream gives for a name, read by the part of ffmpeg that writes down every bit. */
async function stream(file: string): Promise<(name: string) => number[]> {
  const lines: string[] = []; await run(tool('ffmpeg'), ['-hide_banner', '-nostats', '-i', file, '-map', '0:v', '-frames:v', '1', '-c', 'copy', '-bsf:v', 'trace_headers', '-f', 'null', '-'], { line: l => { lines.push(l); } });
  return name => lines.flatMap(l => { const m = new RegExp(`\\] \\d+ +${name} .*= (-?\\d+)`).exec(l); return m ? [+m[1]!] : []; });
}

describe('export: the finished file', () => {
  let r: TestRoot, d: Draft, wanted: string; const lines: { at: number; text: string }[] = [];
  before(async () => {
    r = await makeRoot(); for (const id of ['s01', 's02']) scene(r, id, NUMBERED);
    wanted = await sourcePrint(film(r), 'de', 'tall');
    d = await make(r, { say: text => { lines.push({ at: Date.now(), text }); } });
  });
  after(() => r.done());

  it('is what we promised', async () => {
    const said = await parts(d.file), sound = await read(d.file, '-map', '0:a', '-f', 's16le');
    assert.match(said, /Video: h264 \(High\) \(avc1 [^)]*\), yuv420p\(tv, bt709, progressive\), 1080x1920 \[SAR 1:1 DAR 9:16\],.* 30 fps, 30 tbr/); assert.match(said, /Audio: aac \(LC\) \(mp4a [^)]*\), 48000 Hz, stereo/);
    assert.equal((said.match(/Stream #0:\d+\[/g) ?? []).length, 2); assert.equal(d.frames, 180); assert.equal(d.seconds, 6);
    const seconds = sound.length / 4 / 48000; assert.ok(Math.abs(seconds - 6) <= .05, `the sound lasts ${seconds} s`);
    assert.deepEqual(mp4Layout(d.file), { moovFirst: true, editList: false });
  });

  it('can be played by phones, browsers and the platforms', async () => {
    const b = readFileSync(d.file), track = 'moov/trak/mdia/minf/stbl', number = (x: Buffer, i: number) => x.readUInt32BE(i * 4), entry = `${track}/stsd/avc1`;
    const [avcC] = boxes(b, `${entry}/avcC`), [colr] = boxes(b, `${entry}/colr`), [stts] = boxes(b, `${track}/stts`), [stss] = boxes(b, `${track}/stss`), [mdhd] = boxes(b, 'moov/trak/mdia/mdhd');
    assert.equal(avcC![1], 100, 'profile high'); assert.ok(avcC![3]! <= 41, `level ${avcC![3]}`);
    assert.equal(colr!.toString('hex'), '6e636c78' + '0001' + '0001' + '0001' + '00', 'nclx, three times BT.709, range tv');
    assert.deepEqual([number(stts!, 1), number(stts!, 2), number(mdhd!, 3) / number(stts!, 3)], [1, 180, 30], 'one length for all pictures');
    const keys = Array.from({ length: number(stss!, 1) }, (_, i) => number(stss!, i + 2)), gaps = [...keys, 181].map((k, i, all) => k - (all[i - 1] ?? 1));
    assert.equal(keys[0], 1); assert.ok(Math.max(...gaps) <= 60, `key pictures at ${keys}`);

    const say = await stream(d.file), one = (name: string) => [...new Set(say(name))];
    for (const [name, value] of Object.entries({ profile_idc: 100, colour_primaries: 1, transfer_characteristics: 1, matrix_coefficients: 1, video_full_range_flag: 0, chroma_format_idc: 1, bit_depth_luma_minus8: 0, frame_mbs_only_flag: 1, num_units_in_tick: 1, time_scale: 60, fixed_frame_rate_flag: 1 })) assert.deepEqual(one(name), [value], name);
    assert.ok(one('level_idc')[0]! <= 41); assert.ok(one('max_num_reorder_frames')[0]! <= 2);
    // A group is closed if its first picture is an IDR picture. The kind of a picture stands in the first byte after its length.
    const kinds = upTo(180).map(() => 0), sizes = boxes(b, `${track}/stsz`)[0]!, chunks = boxes(b, `${track}/stco`)[0]!, per = boxes(b, `${track}/stsc`)[0]!;
    for (let c = 0, n = 0, e = 0; c < number(chunks, 1); c++) {
      while (e + 1 < number(per, 1) && number(per, 2 + (e + 1) * 3) <= c + 1) e++;
      for (let i = 0, at = number(chunks, 2 + c); i < number(per, 3 + e * 3); i++, n++) { for (let u = at; u < at + number(sizes, 3 + n); u += 4 + b.readUInt32BE(u)) if ([1, 5].includes(b[u + 4]! & 31)) kinds[n] = b[u + 4]! & 31; at += number(sizes, 3 + n); }
    }
    assert.ok(kinds.every(Boolean)); assert.deepEqual(kinds.flatMap((kind, n) => (kind === 5 ? [n + 1] : [])), keys, 'every key picture starts a closed group');
  });

  it('keeps the colours', async () => {
    const yuv = await planes(d.file, 60);
    nearColor(colorAt(yuv, 1080, 1920, 520, 1400), PAPER, 'paper'); nearColor(colorAt(yuv, 1080, 1920, 520, 680), ACCENT, 'accent'); nearColor(colorAt(yuv, 1080, 1920, 520, 880), NIGHT, 'night');
  });

  it('has every picture once and in its place', async () => { assert.deepEqual(await numbers(d.file), upTo(180)); });

  it('shows the right picture at the right second', async () => {
    await withStage(film(r), { lang: 'de', format: 'tall' }, async ([s]) => {
      const far = async (n: number, second: number) => distance(await planes(d.file, n), readPng(await s!.png(second)));
      const [first, middle, last] = [await far(0, 0), await far(77, 77 / 30), await far(179, 179 / 30)]; assert.ok(Math.max(first, middle, last) < 1, `0, 77 and 179 are ${[first, middle, last]} away from their second`);
      const [before, behind] = [await far(77, 76 / 30), await far(77, 78 / 30)]; assert.ok(Math.min(before, behind) > middle * 1.5, `one picture more or less has to make a difference: ${[before, middle, behind]}`);
    });
  });

  it('is as loud as the platforms want it, measured in the MP4', async () => {
    const now = await measure(d.file); assert.deepEqual({ lufs: d.lufs, peak: d.peak }, now);
    assert.ok(Math.abs(now.lufs + 14) <= .5 && now.peak <= -1, JSON.stringify(now));
  });

  it('has the sound in its place, always 1024 samples late', async () => {
    assert.equal(await late(d.file, (await mixFilm(film(r), 'de')).wav, 48_000, 96_000), 1024); assert.deepEqual(await starts(d.file), [0, 0]);
  });

  it('comes with a note that says what it is and what it was made from', async () => {
    assert.equal(d.file, out(r, 'mini-tall-de-draft.mp4')); assert.equal(d.print, await printFile(d.file)); assert.equal(d.made, wanted); assert.deepEqual([d.format, d.lang], ['tall', 'de']); assert.ok(Math.abs(Date.now() - Date.parse(d.at)) < 600_000);
    assert.deepEqual(readdirSync(out(r)).sort(), ['cache', 'mini-tall-de-draft.json', 'mini-tall-de-draft.mp4']);
    await assert.rejects(draftReady(film(r), 'de.tall'), says('not-checked'));                       // the approval accepts file and sources, only the checks are missing
    assert.deepEqual([...d.ahead].sort(), ['the fact F1', 'the fact F2', 'the plan', 'the still of "der Ort" (tall)', 'the still of "die Frage" (tall)']);
  });

  it('is found again, also in another folder, and a broken note is left out', async () => {
    assert.deepEqual(drafts(film(r)), [d]); assert.ok(!readFile(out(r, 'mini-tall-de-draft.json')).includes('Eva'), 'no folder of a person in the note');
    const moved = join(r.root, '..', 'Woanders'); renameSync(r.root, moved);
    try { assert.deepEqual(drafts(readProject(moved, 'mini')).map(x => x.file), [join(moved, 'projects', 'mini', 'out', 'mini-tall-de-draft.mp4')]); } finally { renameSync(moved, r.root); }
    writeFileSync(out(r, 'mini-wide-de-draft.mp4'), 'x'); writeFileSync(out(r, 'mini-wide-de-draft.json'), '{ "file": '); writeFileSync(out(r, 'mini-tall-en-draft.json'), readFile(out(r, 'mini-tall-de-draft.json')));
    assert.deepEqual(drafts(film(r)), [d]); for (const f of ['mini-wide-de-draft.mp4', 'mini-wide-de-draft.json', 'mini-tall-en-draft.json']) rmSync(out(r, f));
  });

  it('says every few seconds how far it is, and never runs backwards', () => {
    const count = lines.flatMap(l => { const m = /^(\d+) of (\d+) pictures/.exec(l.text); return m ? [[+m[1]!, +m[2]!] as const] : []; });
    assert.ok(count.length >= 3, lines.map(l => l.text).join('\n')); assert.ok(count.every(([n, of], i) => of === 180 && n <= 180 && n >= (count[i - 1]?.[0] ?? 0)), JSON.stringify(count));
    const waits = lines.slice(1).map((l, i) => l.at - lines[i]!.at); assert.ok(Math.max(...waits) < 8000, `${waits}`);
    assert.match(lines.at(-1)!.text, new RegExp(`6 s.* MB.*${d.lufs} LUFS.*${d.peak} dBTP.*mini-tall-de-draft\\.mp4`));
  });

  it('gives out the sound of exactly this file as WAV', async () => {
    const to = join(r.root, 'Ton für Eva', 'film.wav'); await soundOf(d.file, to); await soundOf(d.file, to);
    const wav = readFileSync(to); assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 12), 'RIFFWAVE'); assert.deepEqual([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)], [2, 48000, 16]);
    assert.deepEqual(await measure(to), { lufs: d.lufs, peak: d.peak }); assert.deepEqual(readdirSync(join(r.root, 'Ton für Eva')), ['film.wav']);
    await assert.rejects(soundOf(join(r.root, 'nix.mp4'), to), says('no-file', /nix\.mp4/)); assert.ok(readFileSync(to).equals(wav));
  });
});

describe('export: what has to be there first', () => {
  let r: TestRoot;
  before(async () => { r = await makeRoot(); });
  after(() => r.done());
  afterEach(async () => { assert.equal(existsSync(out(r)), false, 'nothing was begun'); assert.equal(await programs(), 0); });

  it('an old sentence is never exported', async () => {
    const file = join(r.dir, 'script.json'), was = readFile(file);
    change<Script>(file, s => { s.lines[0]!.text.de = 'Alles an einem Platz.'; });
    try { for (const ahead of [false, true]) await assert.rejects(make(r, { ahead }), says('line-changed', /l1/, /npx studio voice mini/)); } finally { writeFileSync(file, was); }
    renameSync(join(r.dir, 'voice', 'de', 'l2.wav'), join(r.dir, 'l2.wav'));
    try { await assert.rejects(make(r), says('line-missing', /l2/, /npx studio voice mini/)); } finally { renameSync(join(r.dir, 'l2.wav'), join(r.dir, 'voice', 'de', 'l2.wav')); }
  });

  it('a mistake in the plan stops it, and says how many more there are', async () => {
    const file = join(r.dir, 'edit.json'), was = readFile(file);
    change<Edit>(file, e => { e.effects[0]!.kind = 'bang' as 'hit'; e.effects[1]!.kind = 'boom' as 'hit'; });
    try { await assert.rejects(make(r), says('edit-value', /s01\.hit/, /bang/, /1 more/, /npx studio show mini --part problems/)); } finally { writeFileSync(file, was); }
    change<Edit>(file, e => { e.effects[0]!.kind = 'bang' as 'hit'; });
    try { await assert.rejects(make(r), says('edit-value', /bang/, /npx studio show mini --part problems/)); } finally { writeFileSync(file, was); }
  });

  it('works ahead only when told to', async () => { await assert.rejects(make(r, { ahead: false }), says('not-approved', /the plan/, /the still of "die Frage" \(tall\)/)); });

  it('a language the film does not have', async () => { await assert.rejects(make(r, { lang: 'fr' }), says('no-lang', /"fr"/, /de, en/)); });
});

describe('export: short films', () => {
  it('an approved film needs nobody who works ahead', async t => {
    const r = await short(); t.after(() => r.done());
    await createKey(r.home, r.root, PIN, 'Test'); mkdirSync(join(r.dir, 'stills')); writeFileSync(join(r.dir, 'stills', 's01.tall.png'), screen(90, 160));
    await approve(film(r), [{ what: 'plan', item: 'plan' }], PIN, r.home); await approve(film(r), [{ what: 'still', item: 's01.tall' }], PIN, r.home);
    await assert.rejects(make(r, { ahead: false, format: 'wide' }), says('not-approved', /the still of "der Ort" \(wide\)/));
    const d = await make(r, { ahead: false }); assert.deepEqual(d.ahead, []); assert.deepEqual(await numbers(d.file), upTo(30));
  });

  it('wide, in the other language and without any sound', async t => {
    const r = await short(), lines: string[] = []; t.after(() => r.done());
    change<Edit>(join(r.dir, 'edit.json'), e => { e.volume = { voice: 0, music: 0, effects: 0 }; }); scene(r, 's01', `${NUMBERED}\n  if (k.lang === 'en') k.fill(k.W - 200, 200, 200, 200, 0, k.color.accent);`);
    const d = await make(r, { format: 'wide', lang: 'en', say: l => { lines.push(l); } }); assert.equal(basename(d.file), 'mini-wide-en-draft.mp4'); assert.match(await parts(d.file), /1920x1080 \[SAR 1:1 DAR 16:9\]/);
    assert.deepEqual(await numbers(d.file), upTo(30)); nearColor(colorAt(await planes(d.file, 10), 1920, 1080, 1800, 280), ACCENT, 'the English corner');
    assert.equal(d.made, await sourcePrint(film(r), 'en', 'wide')); assert.deepEqual([d.lufs, d.peak], [-70, -120]); assert.match(lines.at(-1)!, /no sound/); assert.deepEqual(drafts(film(r)), [d]);
  });

  it('soft light in the dark does not break into rings, no colour moves, and the same film is the same file once more', async t => {
    const r = await short(); t.after(() => r.done());
    scene(r, 's01', `\n  const light = k.ctx.createLinearGradient(0, 0, k.W, 0); light.addColorStop(0, k.color.night); light.addColorStop(1, '#0d1730');\n  k.ctx.fillStyle = light; k.ctx.fillRect(0, 0, k.W, k.H);`);
    const d = await make(r), drawn = await withStage(film(r), { lang: 'de', format: 'tall' }, async ([s]) => readPng(await s!.png(.5)));
    for (const x of columns(await planes(d.file, 15), drawn)) {
      const far = (a: number[]) => Math.max(...a.slice(10).map((v, i) => Math.abs(v - a[i]!))), moved = x.file.reduce((sum, v, i) => sum + v - x.drawn[i]!, 0) / x.file.length, what = `${x.name}: ${far(x.file).toFixed(2)} within 20 pixels, moved by ${moved.toFixed(2)}, grain ${x.grain.toFixed(2)}`;
      assert.ok(far(x.drawn) < .2, 'the drawn light changes slowly'); assert.ok(far(x.file) < .75, what); assert.ok(Math.abs(moved) < .2, what); assert.ok(x.grain > .4, what);
    }
    assert.equal((await make(r)).print, d.print);
  });

  it('encodes only the sound again if it is off, and the file keeps its form', async t => {
    const r = await short(), lines: string[] = []; t.after(() => r.done());
    const { wav } = await mixFilm(film(r), 'de'); quieter(wav);
    const moved: string[][] = []; computer({ renameSync: (...x) => { moved.push(x.map(f => basename(String(f)))); REAL.renameSync(...x); } }); t.after(() => { computer(); });
    const d = await make(r, { say: l => { lines.push(l); } }), now = await measure(d.file); assert.deepEqual({ lufs: d.lufs, peak: d.peak }, now); assert.ok(Math.abs(now.lufs + 14) <= .5 && now.peak <= -1, JSON.stringify(now));
    const own = /^\.mini-tall-de-draft\.mp4\..+\.tmp$/, again = moved.filter(([, to]) => own.test(to!)); assert.ok(again.length >= 1 && again.every(([from]) => own.test(from!)), `${JSON.stringify(moved)}: only by this name the next export finds what a killed one has left`);
    assert.ok(lines.some(l => /-1[89](\.\d)? LUFS/.test(l) && /only the sound/.test(l)), lines.join('\n')); assert.equal(d.print, await printFile(d.file));
    assert.deepEqual(mp4Layout(d.file), { moovFirst: true, editList: false }); assert.deepEqual(await numbers(d.file), upTo(30)); assert.match(await parts(d.file), /yuv420p\(tv, bt709, progressive\)/);
    assert.equal(boxes(readFileSync(d.file), 'moov/trak/mdia/minf/stbl/stsd/avc1/colr').length, 1); assert.equal(await late(d.file, wav, 4000, 44_000), 1024); assert.deepEqual(await starts(d.file), [0, 0]);
  });

  it('makes the mix again if it was cleared away in the meantime', async t => {
    const r = await short(), lines: string[] = []; t.after(() => r.done());
    const { wav } = await mixFilm(film(r), 'de'); quieter(wav);
    const d = await make(r, { say: l => { lines.push(l); if (/^30 of 30/.test(l)) rmSync(dirname(wav), { recursive: true, force: true }); } });
    assert.ok(lines.some(l => /only the sound/.test(l)), lines.join('\n')); assert.ok(Math.abs(d.lufs + 14) <= .5 && d.peak <= -1, JSON.stringify(d));
  });

  it('a film that is quiet on purpose is as loud as its mix, and it is said', async t => {
    const r = await short(), lines: string[] = []; t.after(() => r.done());
    change<Edit>(join(r.dir, 'edit.json'), e => { e.volume = { voice: 0, music: 0, effects: .1 }; });
    const mix = await mixFilm(film(r), 'de'), d = await make(r, { say: l => { lines.push(l); } }); assert.ok(mix.lufs < -20, `the mix has ${mix.lufs}`); assert.ok(Math.abs(d.lufs - mix.lufs) <= .5, `${d.lufs} and not ${mix.lufs}`);
    assert.ok(lines.at(-1)!.includes(`${d.lufs} LUFS instead of -14, because the film has so little sound`), lines.at(-1));
  });
});

describe('export: when something goes wrong', () => {
  let r: TestRoot, was: [string, Buffer][]; const real = tool('ffmpeg'), env = process.env.STUDIO_FFMPEG;
  const files = () => readdirSync(out(r)).filter(f => f !== 'cache').sort().map((f): [string, Buffer] => [f, readFileSync(out(r, f))]);
  /** Nothing of the export that failed is left, and the draft from before is still there. */
  const asBefore = async (what: string) => { assert.equal(await programs(), 0, `${what}: programs still run`); assert.deepEqual(files().map(([f]) => f), was.map(([f]) => f), what); files().forEach(([f, b], i) => assert.ok(b.equals(was[i]![1]), `${what}: ${f} is another one`)); };
  /** Does something at the first line that fits. */
  const when = (line: RegExp, act: () => void) => { let done = false; return (l: string) => { if (!done && line.test(l)) { done = true; act(); } }; };
  /** From now on ffmpeg does this instead of the work that has this word in its order. Everything else it still does. */
  const broken = (instead: string, work = 'image2pipe') => { const file = join(r.root, 'mein ffmpeg'); writeFileSync(file, `#!/bin/sh\ncase "$*" in *${work}*) ${instead};; esac\nexec "${real}" "$@"\n`); chmodSync(file, 0o755); process.env.STUDIO_FFMPEG = file; forgetTools(); };
  before(async () => { r = await short(); await make(r); });
  beforeEach(() => { was = files(); assert.deepEqual(was.map(([f]) => f), ['mini-tall-de-draft.json', 'mini-tall-de-draft.mp4']); });
  after(() => r.done());
  afterEach(() => { computer(); scene(r, 's01', NUMBERED); if (env === undefined) delete process.env.STUDIO_FFMPEG; else process.env.STUDIO_FFMPEG = env; forgetTools(); });

  it('stops cleanly, no matter when', async () => {
    const never = new AbortController(); never.abort(); await assert.rejects(make(r, { signal: never.signal }), says('stopped')); await asBefore('before it began');
    scene(r, 's01', SLOW);
    for (const [line, wait] of [[/^Opening/, 0], [/^0 of/, 0], [/^0 of/, 1], [/^0 of/, 200]] as const) {
      const stop = new AbortController(), now = () => { at = Date.now(); stop.abort(); }, act = when(line, () => { if (wait) setTimeout(now, wait); else now(); }), lines: string[] = []; let at = 0;
      await assert.rejects(make(r, { signal: stop.signal, say: l => { lines.push(l); act(l); } }), says('stopped')); assert.ok(!lines.some(l => /^30 of/.test(l)), `it goes on after the stop: ${lines.join(', ')}`);
      assert.ok(at > 0 && Date.now() - at < 20_000); await asBefore(`${line} and ${wait} ms`);
    }
  });

  it('stops also when a scene never comes to an end', async () => {
    scene(r, 's01', `${NUMBERED}\n  if (n > 5) for (;;);`); const stop = new AbortController();
    await assert.rejects(make(r, { signal: stop.signal, say: when(/^[1-9]\d* of/, () => { stop.abort(); }) }), says('stopped')); await asBefore('an endless loop');
  });

  it('a fault in a scene has its file, line and second', async () => {
    scene(r, 's01', `\n  k.bg(k.color.paper);\n  if (t > .5) k.nothing.here();`);
    await assert.rejects(make(r), says('scene-error', /scenes\/s01\.js, line 3, at second 0\.53/)); await asBefore('a fault in a scene');
  });

  it('ffmpeg that gives up says why', { skip: !POSIX }, async () => {
    broken(`head -c 400000 >/dev/null; echo "Unknown encoder 'libx264'" >&2; echo "Conversion failed!" >&2; exit 1`);
    await assert.rejects(make(r), says('ffmpeg-failed', /Unknown encoder 'libx264'\nConversion failed!/)); await asBefore('ffmpeg that gives up');
  });

  it('ffmpeg that is ended from outside is not broken', { skip: !POSIX }, async () => {
    broken('head -c 400000 >/dev/null; kill -9 $$'); await assert.rejects(make(r), (e: StudioError) => says('ffmpeg-failed', /killed/, /memory/, /Close some programs/)(e) && !/doctor/.test(e.fix!)); await asBefore('ffmpeg that is ended');
  });

  it('a full disk needs room and no doctor, whatever ffmpeg is doing', { skip: !existsSync('/dev/full') }, async () => {
    // For /dev/full there is never any room. So these are the words of the real ffmpeg, and the file it was to make is there as well.
    const full = says('disk-full', /The disk is full\. Nothing was changed\./, /room/), too = (form: string) => `exec "${real}" "$@" -f ${form} /dev/full`, mp4 = out(r, 'mini-tall-de-draft.mp4');
    broken(too('mp4')); await assert.rejects(make(r), full); await asBefore('while the pictures come');
    const { wav } = await mixFilm(film(r), 'de'), mix = readFileSync(wav), lines: string[] = []; quieter(wav); broken(too('mp4'), 'volume=');
    try { await assert.rejects(make(r, { say: l => { lines.push(l); } }), full); } finally { writeFileSync(wav, mix); }
    assert.match(lines.at(-1)!, /only the sound/); await asBefore('while only the sound is encoded again');
    broken(too('wav'), 'pcm_s16le'); mkdirSync(join(r.root, 'Ton')); await assert.rejects(soundOf(mp4, join(r.root, 'Ton', 'film.wav')), full); assert.deepEqual(readdirSync(join(r.root, 'Ton')), []);
  });

  it('Ctrl+C that ffmpeg hears before us is a stop and no fault', { skip: !POSIX }, async () => {
    const heard = join(r.root, 'heard'); broken(`touch "${heard}"; exit 255`);
    const late = { get aborted() { return existsSync(heard); }, addEventListener() {}, removeEventListener() {} } as unknown as AbortSignal;
    await assert.rejects(make(r, { signal: late }), says('stopped')); await asBefore('Ctrl+C');
  });

  it('a draft that another program holds open stays, and it is said before the work begins', async () => {
    const held = (...x: unknown[]) => { if (x.some(f => String(f).endsWith('draft.mp4'))) throw refused('EBUSY'); }, lines: string[] = [];
    computer({ openSync: (...x) => { held(...x); return REAL.openSync(...x); } });                  // what Windows does while a player shows the film
    await assert.rejects(make(r, { say: l => { lines.push(l); } }), says('in-use', /mini-tall-de-draft\.mp4/, /[Cc]lose/)); assert.deepEqual(lines, []); computer(); await asBefore('held at the beginning');
    computer({ renameSync: (...x) => { held(...x); REAL.renameSync(...x); } });
    await assert.rejects(make(r), says('in-use', /mini-tall-de-draft\.mp4/, /[Cc]lose/)); computer(); await asBefore('held at the end');
  });

  it('a draft that the studio page plays makes room for the new one', async () => {
    const to = out(r, 'cache', 'film.wav'); await soundOf(out(r, 'mini-tall-de-draft.mp4'), to); writeFileSync(to, 'the sound from before');
    // Windows never replaces a file that somebody reads. If the reader is a program like ours, it may at least be moved away.
    computer({ renameSync: (from, onto) => { if (/draft\.mp4$|film\.wav$/.test(String(onto)) && existsSync(onto)) throw refused('EPERM'); REAL.renameSync(from, onto); } });
    const d = await make(r); assert.equal(d.print, await printFile(d.file)); assert.deepEqual(files().map(([f]) => f), was.map(([f]) => f));
    await soundOf(d.file, to); assert.deepEqual(await measure(to), { lufs: d.lufs, peak: d.peak }); assert.deepEqual(readdirSync(join(to, '..')).filter(f => f.endsWith('.tmp')), []);
  });

  it('something that changes while the film is opened stops it', async () => {
    const file = join(r.dir, 'edit.json'), before = readFile(file), changes: [string, () => void][] = [
      ['a scene', () => { scene(r, 's01', 'k.bg(k.color.accent);'); }], ['a value', () => { change<Edit>(file, e => { e.volume.music = .4; }); }], ['a file that is half written', () => { writeFileSync(file, '{ "moves": ['); }],
    ];
    for (const [what, act] of changes) {
      try { await assert.rejects(make(r, { say: when(/^Opening/, act) }), says('changed', /npx studio export mini --format tall --lang de --ahead$/)); await asBefore(what); } finally { scene(r, 's01', NUMBERED); writeFileSync(file, before); }
    }
  });

  it('something that changes later makes the draft an old one, and it is said', async () => {
    const lines: string[] = [], made = await sourcePrint(film(r), 'de', 'tall'), change = when(/^0 of/, () => { scene(r, 's01', 'k.bg(k.color.accent);'); });
    const d = await make(r, { say: l => { lines.push(l); change(l); } });
    assert.equal(d.made, made); await assert.rejects(draftReady(film(r), 'de.tall'), says('draft-old')); assert.match(lines.at(-1)!, /changed/); assert.match(lines.at(-1)!, /npx studio export mini --format tall --lang de --ahead$/);
    assert.deepEqual(await numbers(d.file), upTo(30), 'all pictures are from before the change');
    scene(r, 's01', NUMBERED); await assert.rejects(draftReady(film(r), 'de.tall'), says('not-checked'));
  });

  it('something that cannot be deleted yet does not block the next export', async () => {
    // A virus scanner looks at the unfinished file. The mark has to go nevertheless, or another program would have to wait for a minute.
    computer({ rmSync: (...x) => { if (/draft\.mp4\..+\.tmp$/.test(String(x[0]))) throw refused('EBUSY'); REAL.rmSync(...x); } });
    const stop = new AbortController(); writeFileSync(out(r, '.mini-tall-de-draft.mp4.0a1b2c3d.tmp'), 'half'); await assert.rejects(make(r, { signal: stop.signal, say: () => { stop.abort(); } }), says('stopped'));
    assert.deepEqual(readdirSync(out(r)).filter(f => f.startsWith('.')), ['.mini-tall-de-draft.mp4.0a1b2c3d.tmp']); computer();
    const again = new AbortController(); await assert.rejects(make(r, { signal: again.signal, say: () => { again.abort(); } }), says('stopped')); await asBefore('the next export');
  });

  it('leaves alone what a check writes beside the draft at the same moment', async () => {
    const theirs = out(r, '.mini-tall-de-draft.checks.json.4711-0a1b2c3d.0.tmp'), stop = new AbortController(); writeFileSync(theirs, '{}');
    try { await assert.rejects(make(r, { signal: stop.signal, say: () => { stop.abort(); } }), says('stopped')); assert.ok(existsSync(theirs)); } finally { rmSync(theirs, { force: true }); }
    await asBefore('a check at the same time');
  });

  it('says first what the plan has no scene for, and goes on', async () => {
    rmSync(join(r.dir, 'scenes', 's01.js')); const lines: string[] = [], stop = new AbortController();
    await assert.rejects(make(r, { signal: stop.signal, say: l => { lines.push(l); stop.abort(); } }), says('stopped')); assert.match(lines[0]!, /scenes\/s01\.js does not exist yet/); await asBefore('a scene without a file');
  });

  it('two at the same time: the second one is refused, and a killed one is in nobody\'s way', async () => {
    // ffmpeg creates its file as soon as it has got 5 MB, with this much detail after some eight pictures. Later the other program hangs, so it is in the middle of its work for as long as this test needs.
    scene(r, 's01', `${NUMBERED}\n  for (let i = 0; i < 1500; i++) k.fill((i * 7919 + n * 31) % k.W, (i * 104729) % k.H, 24, 24, 0, i % 2 ? k.color.ink : k.color.accent);\n  if (n > 25) for (;;);`);
    const url = (f: string) => JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', f)).href);
    const code = `const { exportFilm } = await import(${url('render/export.ts')}), { readProject } = await import(${url('project/read.ts')});
      await exportFilm(readProject(process.argv[1], 'mini'), { format: 'tall', lang: 'de', ahead: true, say: l => console.log(l) });`;
    const other = spawn(process.execPath, ['--input-type=module', '-e', code, r.root], { stdio: ['ignore', 'pipe', 'inherit'] }), closed = once(other, 'close'), half = () => readdirSync(out(r)).filter(f => f.endsWith('.tmp'));
    const mark = '.mini-tall-de-draft.lock', old = new Date(Date.now() - 300_000), until = async (done: () => boolean) => { for (const end = Date.now() + 60_000; !done() && Date.now() < end;) await sleep(10); return done(); };
    try {
      let said = ''; await new Promise<void>((ok, bad) => { other.stdout.on('data', b => { said += String(b); if (/^\d+ of/m.test(said)) ok(); }); void closed.then(() => { bad(new Error(`It ended too early: ${said}`)); }); });
      utimesSync(out(r, mark), old, old); assert.ok(await until(() => statSync(out(r, mark)).mtimeMs > Date.now() - 30_000), 'an export takes longer than its mark counts, so it has to renew it');
      await assert.rejects(make(r), says('busy', /mini \(tall, de\)/, new RegExp(`\\b${other.pid}\\b`))); assert.ok(await until(() => half().length > 0), 'ffmpeg has begun its file');
    } finally { other.kill('SIGKILL'); await closed; }
    assert.ok(existsSync(out(r, mark)) && half().length, 'this test can see what a killed export leaves behind'); scene(r, 's01', NUMBERED);

    // After a restart its number can belong to any other program. It counts only as long as somebody keeps the mark fresh.
    writeFileSync(out(r, mark), readFile(out(r, mark)).replace(String(other.pid), String(process.ppid))); await assert.rejects(make(r), says('busy', new RegExp(`\\b${process.ppid}\\b`)));
    utimesSync(out(r, mark), old, old);
    const begun = Promise.withResolvers<void>(), first = make(r, { say: () => { begun.resolve(); } }); await Promise.race([begun.promise, first]);
    await assert.rejects(exportFilm(readProject(relative('.', r.root), 'mini'), { format: 'tall', lang: 'de', ahead: true, say: () => {} }), says('busy', new RegExp(`\\b${process.pid}\\b`))); const d = await first;
    was = files(); assert.equal(was.length, 2); assert.deepEqual(await numbers(d.file), upTo(30));
    writeFileSync(out(r, mark), String(process.pid)); const stop = new AbortController();
    await assert.rejects(make(r, { signal: stop.signal, say: () => { stop.abort(); } }), says('stopped')); await asBefore('a mark with our own number, from a program before us');
  });
});

describe('export: from the pages to ffmpeg', () => {
  const picture = (n: number) => Buffer.alloc(100_000, n);

  it('keeps the order, and if ffmpeg is slow, the pages wait', async () => {
    let drawn = 0, written = 0, most = 0; const got: number[] = [], sent: number[] = [];
    const pages = [30, 5, 1].map(ms => ({ async jpg(t: number) { most = Math.max(most, ++drawn - written); await sleep(ms); return picture(Math.round(t * 30)); } }));
    const slow = new Writable({ write(b: Buffer, _, done) { setTimeout(() => { got.push(b[0]!); written++; done(); }, 15); } });
    await feed(pages, 50, slow, n => { sent.push(n); }); await finished(slow);
    assert.deepEqual(got, upTo(50)); assert.deepEqual(sent, upTo(50).map(n => n + 1)); assert.equal(drawn, 50); assert.ok(most <= 4, `${most} pictures at once`);
  });

  it('fewer pictures than pages, and a page that fails', async () => {
    const got: number[] = [], to = () => new Writable({ write(b: Buffer, _, done) { got.push(b[0]!); done(); } }), good = { jpg: async (t: number) => picture(Math.round(t * 30)) };
    await feed([good, good, good], 2, to(), () => {}); assert.deepEqual(got, [0, 1]);
    const bad = { jpg: async (): Promise<Buffer> => { throw new Error('broken'); } };
    await assert.rejects(feed([{ jpg: async t => { await sleep(50); return good.jpg(t); } }, bad, bad], 9, to(), () => {}), /broken/);
  });
});
