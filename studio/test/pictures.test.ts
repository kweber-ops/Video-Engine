// Pictures of the film for people and assistants, the reference pictures, and the photos of the real product.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { chromium, type LaunchOptions } from 'playwright-core';
import { wordsOf } from '../checks/facts.ts';
import type { Asset, Edit, Film, Format, Script } from '../engine/types.ts';
import { colorsOf } from '../engine/words.ts';
import { filmFor } from '../project/film.ts';
import type { StudioError } from '../project/paths.ts';
import { problems } from '../project/problems.ts';
import { readProject } from '../project/read.ts';
import { withStage } from '../render/browser.ts';
import { look, momentAt, secondsOf, type LookOptions } from '../render/look.ts';
import { grid, layout, LIMIT } from '../render/sheet.ts';
import { serveFolder, shoot, WAIT, type Shot } from '../render/shoot.ts';
import { compareStill, drawStills, stillFile } from '../render/stills.ts';
import { change, hex, makeRoot, readPng, type TestRoot } from './helpers.ts';

const PAPER = '#f5f7fa', ACCENT = '#1450e5', NIGHT = '#0a1020', WHITE = '#ffffff';
const film = (r: TestRoot) => readProject(r.root, 'mini');
const scene = (r: TestRoot, id: string, code: string) => writeFileSync(join(r.dir, 'scenes', `${id}.js`), `export default { id: '${id}', draw(t, k) {\n${code}\n} };\n`);
const see = (r: TestRoot, o: Partial<LookOptions>) => look(film(r), { format: 'tall', lang: 'de', ...o });
const names = (list: { path: string }[]) => list.map(x => basename(x.path));
const open = (file: string) => readPng(readFileSync(file));
const says = (code: string, ...parts: RegExp[]) => (e: StudioError) => { assert.equal(e.code, code, e.message); for (const x of parts) assert.match(`${e.message}\n${e.fix ?? ''}`, x); return true; };
/** Width and height of a JPEG, and how coarse it is: 3 at quality 0.92, 16 at 0.5. */
function readJpeg(b: Buffer): { w: number; h: number; coarse: number } {
  let coarse = 0;
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) { const kind = b[i + 1]!; if (kind === 0xdb) coarse ||= b[i + 5]!; if (kind >= 0xc0 && kind <= 0xc2) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), coarse }; }
  throw new Error('no JPEG');
}
/** The same pixels in another file, or slightly other pixels. */
const repack = (png: Buffer, by: (raw: Buffer) => void = () => {}): Buffer => {
  const parts: Buffer[] = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i); if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + n)); i += n + 12; }
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), p = readPng(png), raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(p.at(x, y), y * (w * 3 + 1) + 1 + x * 3);
  assert.ok(inflateSync(Buffer.concat(parts)).length); by(raw);
  const chunk = (type: string, data: Buffer) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.from(png.subarray(16, 29)); head[9] = 2; return Buffer.concat([png.subarray(0, 8), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
};
/** A film for one test. It goes away again, also when the test fails. */
const own = async (t: TestContext): Promise<TestRoot> => { const r = await makeRoot(); t.after(() => r.done()); return r; };
/** A film without pictures and gradients: every scene is one colour. */
const flat = async (t: TestContext): Promise<TestRoot> => { const r = await own(t); scene(r, 's01', 'k.bg(t < 1.5 ? k.color.accent : k.color.night);'); scene(r, 's02', 'k.bg(k.color.card);'); return r; };

const SOON = { ...WAIT, rest: 2000 };                                               // for something that never comes, or never rests

describe('pictures: which moments', () => {
  let r: TestRoot, f: Film;
  before(async () => { r = await makeRoot(); f = filmFor(film(r), 'de'); });
  after(() => r.done());
  const at = (o: Partial<LookOptions>, x = f) => secondsOf(x, { format: 'tall', lang: 'de', ...o }).map(t => +t.toFixed(2));

  it('a scene from its first picture to the last one before the next scene', () => {
    assert.deepEqual(at({ scene: 's01', sheet: true }), [0, .33, .67, 1, 1.33, 1.63, 1.97, 2.3, 2.63, 2.97]);
    const wide = at({ scene: 's02', sheet: true, format: 'wide' });
    assert.equal(wide.length, 12); assert.equal(wide[0], 3); assert.equal(wide.at(-1), 5.97);
    const gaps = wide.slice(1).map((t, i) => t - wide[i]!); assert.ok(Math.max(...gaps) - Math.min(...gaps) < .05, `${gaps}`);
  });
  it('the whole film, one picture for every half second', () => {
    assert.deepEqual(at({ sheet: true }), Array.from({ length: 12 }, (_, i) => i / 2)); assert.deepEqual(at({}), at({ sheet: true }));
  });
  it('the last picture before and the first one after every change', () => {
    assert.deepEqual(at({ cuts: true }), [2.97, 3]); assert.deepEqual(at({ cuts: true, scene: 's02' }), [2.97, 3]);
    const one = { ...f, scenes: [{ ...f.scenes[0]!, to: 6 }] }; assert.throws(() => at({ cuts: true }, one), says('no-cut', /one scene/));
  });
  it('a change between two pictures belongs to the next picture, as in the film', () => {
    const x = { ...f, scenes: [{ ...f.scenes[0]!, to: 2.8125 }, { ...f.scenes[1]!, from: 2.8125 }] };     // 128 beats a minute
    const [a, b] = secondsOf(x, { format: 'tall', lang: 'de', cuts: true }); assert.equal(momentAt(x, a!).scene.id, 's01'); assert.equal(momentAt(x, b!).scene.id, 's02'); assert.ok(Math.abs(b! - a! - 1 / 30) < 1e-9);
  });
  it('a second is the picture that stands on the screen then', () => {
    assert.deepEqual(at({ at: [2.99, 2.3, 0, 6] }), [2.97, 2.3, 0, 5.97]); assert.deepEqual(at({ scene: 's02' }), [5.5]);
  });
  it('the second under a picture leads back to this picture', () => {
    for (let n = 0; n < 180; n++) assert.equal(secondsOf(f, { format: 'tall', lang: 'de', at: [+(n / 30).toFixed(2)] })[0], n / 30, `picture ${n}`);
    const x = { ...f, scenes: [{ ...f.scenes[0]!, to: 85 / 30 }, { ...f.scenes[1]!, from: 85 / 30 }] };              // s02 starts at 2.8333 s, and under its first picture stands 2.83 s
    const [t] = secondsOf(x, { format: 'tall', lang: 'de', scene: 's02', at: [2.83] }); assert.equal(momentAt(x, t!).scene.id, 's02');
    assert.throws(() => at({ scene: 's02', at: [1] }, x), says('no-second', /from 2\.83 to 6 s/));
  });
  it('says which seconds and scenes there are', () => {
    assert.throws(() => at({ at: [6.5] }), says('no-second', /6\.5/, /6 s/)); assert.throws(() => at({ at: [-1] }), says('no-second')); assert.throws(() => at({ at: [NaN] }), says('no-second'));
    assert.throws(() => at({ scene: 's09' }), says('no-scene', /s09/, /s01, s02/));
    assert.throws(() => at({ scene: 's02', at: [.5] }), says('no-second', /s02/, /3 to 6 s/, /start of the film/));
  });
  it('names what is spoken and what starts', () => {
    const m = (t: number) => { const { scene, word, starts } = momentAt(f, t); return [scene.id, word, starts]; };
    assert.deepEqual(m(.3), ['s01', 'Alles', ['Alles an einem Ort.']]); assert.deepEqual(m(1.6), ['s01', 'Ort.', ['Verträge']]); assert.deepEqual(m(1.7), ['s01', '', []]);
    assert.deepEqual(m(89 / 30), ['s01', '', []], 'the search field starts at 3.1 s, but in the next scene'); assert.deepEqual(m(3), ['s02', '', ['Suchfeld']]);
    const fast = { ...f, lines: [{ ...f.lines[0]!, words: [{ text: 'eins', a: 0, b: .5 }, { text: 'zwei', a: .5, b: 1 }] }] }; assert.deepEqual([.4, .5, .9].map(t => momentAt(fast, t).word), ['eins', 'zwei', 'zwei'], 'spoken without a pause');
  });
});

describe('pictures: the sheet', () => {
  const cell = { head: 's01 0.00 s', word: '"Ort."', starts: 'starts: Karte' };
  for (const [kind, format, cols, rows, least] of [['sheet', 'tall', 5, 2, 370], ['sheet', 'wide', 3, 4, 620], ['cuts', 'tall', 4, 2, 440], ['cuts', 'wide', 2, 3, 900]] as const) {
    it(`${kind}, ${format}: ${cols} in a row, nothing overlaps, nothing is cut off`, () => {
      const g = grid(kind, format), s = layout(kind, g, 'Title', Array.from({ length: cols * rows }, () => cell));
      assert.equal(g.cols, cols); assert.equal(g.rows, rows); assert.ok(g.w >= least, `${g.w}`); assert.ok(s.w <= LIMIT.edge && s.h <= LIMIT.edge && s.w * s.h <= LIMIT.pixels, `${s.w} x ${s.h}`);
      const boxes = s.places.map(({ at: [x, y, w, h] }) => [x, y, x + w, y + h] as const);
      boxes.forEach((a, i) => {
        assert.ok(a[0] >= 0 && a[1] >= 0 && a[2] <= s.w && a[3] <= s.h);
        for (const b of boxes.slice(i + 1)) assert.ok(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1], `${a} lies on ${b}`);
        for (const t of s.texts) { const x = t.right ? t.x - t.w : t.x; assert.ok(x >= a[2] || x + t.w <= a[0] || t.y - t.size >= a[3] || t.y + ((t.rows ?? 1) - 1) * t.size * 1.25 + t.size * .3 <= a[1], `${t.text} lies on ${a}`); }
      });
      assert.equal(s.texts.filter(t => t.text === cell.head).length, cols * rows); assert.equal(s.texts.filter(t => t.text === cell.starts).length, cols * rows);
    });
  }
  it('few pictures make a small sheet', () => { const g = grid('sheet', 'tall'), s = layout('sheet', g, 'T', [cell, cell]); assert.ok(s.w < 2.2 * g.w && s.h < 1.4 * g.h); });
});

describe('pictures: look', { concurrency: 3 }, () => {
  let r: TestRoot;
  before(async () => { r = await makeRoot(); });
  after(() => r.done());

  it('looks at a second', async t => {
    const q = await own(t); scene(q, 's01', "k.bg(k.color.paper); k.type('place', { x: k.W / 2, y: k.H * .2 }, { size: 90, color: k.color.ink });");
    for (const [format, w, h] of [['tall', 1080, 1920], ['wide', 1920, 1080]] as const) {
      const [one, two] = await see(q, { format, at: [.5, 2.99] });
      assert.deepEqual(names([one!, two!]), [`s01-${format}-0.50s.png`, `s01-${format}-2.97s.png`]); assert.equal(dirname(one!.path), join(q.dir, 'out', 'look'));
      const p = open(one!.path); assert.deepEqual([p.w, p.h], [w, h]); assert.equal(hex(p.at(w / 2, h / 2)), PAPER); assert.ok(p.box(c => c[0] < 60), 'the headline is there');
      const own = readPng(await withStage(film(q), { lang: 'de', format }, ([s]) => s!.png(.5))); for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x++) if (hex(p.at(x, y)) !== hex(own.at(x, y))) assert.fail(`another colour at ${x}, ${y}`);
      assert.match(one!.caption, new RegExp(`mini, s01 "der Ort", ${format}, de, 0\\.50 s`)); assert.match(one!.caption, /spoken: "Alles"/);
    }
  });

  it('a sheet shows many seconds at once, each with its time under it', async t => {
    const q = await flat(t);
    for (const format of ['tall', 'wide'] as Format[]) {
      const list = await see(q, { format, scene: 's01', sheet: true }), g = grid('sheet', format), n = g.cols * g.rows;
      assert.deepEqual(names(list), [`s01-${format}-sheet.png`]); assert.ok(n >= 8); assert.match(list[0]!.caption, /0\.00 to 2\.97 s/);
      const p = open(list[0]!.path), s = layout('sheet', g, '', Array.from({ length: n }, () => ({ head: 'x', word: '', starts: '' })));
      assert.deepEqual([p.w, p.h], [s.w, s.h]); assert.ok(statSync(list[0]!.path).size <= LIMIT.bytes);
      const times = secondsOf(filmFor(film(q), 'de'), { format, lang: 'de', scene: 's01', sheet: true });
      s.places.forEach(({ at: [x, y, w, h] }, i) => {
        assert.equal(hex(p.at(x + w / 2 | 0, y + h / 2 | 0)), times[i]! < 1.5 ? ACCENT : NIGHT, `picture ${i + 1}`);
        let white = 0; for (let a = x; a < x + w / 2; a++) for (let b = y + h + 4; b < y + h + 40; b++) if (p.at(a, b)[0] > 240) white++;
        assert.ok(white > 100, `the second under picture ${i + 1}`);
      });
    }
  });

  it('the whole film comes in several sheets, and old ones do not stay', async t => {
    const q = await flat(t), dir = join(q.dir, 'out', 'look'); mkdirSync(dir, { recursive: true });
    for (const f of ['film-tall-sheet-3.jpg', 'film-tall-sheet.png', 'film-wide-sheet-2.jpg', 'film-tall-sheet-1.txt']) writeFileSync(join(dir, f), 'old');
    const list = await see(q, {}); assert.deepEqual(names(list), ['film-tall-sheet-1.png', 'film-tall-sheet-2.png']); assert.match(list[1]!.caption, /5\.00 to 5\.50 s \(2 of 2\)/);
    assert.deepEqual(readdirSync(dir).sort(), ['film-tall-sheet-1.png', 'film-tall-sheet-1.txt', 'film-tall-sheet-2.png', 'film-wide-sheet-2.jpg']);
    assert.deepEqual(names(await see(q, { format: 'wide', sheet: true })), ['film-wide-sheet.png']);
  });

  it('a sheet of chosen seconds, and long names stay under their picture', async t => {
    const q = await flat(t); change<Edit>(join(q.dir, 'edit.json'), e => { for (const m of e.moves) m.name = `${m.name} mit einem sehr langen Namen `.repeat(6); });
    assert.deepEqual(names(await see(q, { sheet: true, at: [1, 4] })), ['film-tall-sheet-1.00s-4.00s.png']); assert.deepEqual(names(await see(q, { at: [], scene: 's02' })), ['s02-tall-5.50s.png']);
    const pairs = [[[0, 1, 4], [0, 2, 4]], [0, 1].map(more => Array.from({ length: 9 }, (_, i) => i / 2 + (i === 4 ? more : 0)))], files = new Set<string>();         // the same first and last second, but other pictures
    for (const pair of pairs) for (const [x] of await Promise.all(pair.map(at => see(q, { sheet: true, at })))) files.add(basename(x!.path));
    assert.equal(files.size, 4, [...files].join()); assert.ok(files.has('film-tall-sheet-0.00s-2.00s-4.00s.png')); for (const x of files) assert.ok(x.length < 60, x);
    assert.match((await see(q, { sheet: true, at: [4, 1] }))[0]!.caption, /4\.00, 1\.00 s/);
    const [one] = await see(q, { sheet: true, at: [1.5] }), p = open(one!.path), [x, y, w, h] = layout('sheet', grid('sheet', 'tall'), '', [{ head: '', word: '', starts: '' }]).places[0]!.at, ground = hex(p.at(2, 2));
    const letters = (a: number, b: number) => { let n = 0; for (let i = a; i < b; i++) for (let j = y + h; j < p.h; j++) if (hex(p.at(i, j)) !== ground) n++; return n; };
    assert.ok(letters(x, x + w) > 800, 'the name is there'); assert.equal(letters(x + w, p.w), 0, 'nothing to the right of the picture'); assert.equal(letters(0, x), 0);
  });

  it('shows every scene change side by side', async t => {
    const q = await flat(t);
    for (const format of ['tall', 'wide'] as Format[]) {
      const [one] = await see(q, { format, cuts: true }), p = open(one!.path), s = layout('cuts', grid('cuts', format), '', [0, 1].map(() => ({ head: '', word: '', starts: '' })));
      assert.equal(basename(one!.path), `film-${format}-cuts.png`);
      assert.deepEqual(s.places.map(({ at: [x, y, w, h] }) => hex(p.at(x + w / 2 | 0, y + h / 2 | 0))), [NIGHT, WHITE]); assert.equal(s.places[0]!.at[1], s.places[1]!.at[1]);
    }
  });

  it('shows a part at full size, pixel by pixel', async t => {
    const q = await own(t); scene(q, 's01', "k.bg(k.color.paper); k.type('place', { x: 540, y: 400 }, { size: 92, color: k.color.ink });");
    const [whole] = await see(q, { at: [2] }), [part] = await see(q, { at: [2], zoom: [100, 350, 400, 120] }), a = open(whole!.path), b = open(part!.path);
    assert.equal(basename(part!.path), 's01-tall-2.00s-x100y350w400h120.png'); assert.deepEqual([b.w, b.h], [400, 120]); assert.match(part!.caption, /part/);
    for (let y = 0; y < 120; y++) for (let x = 0; x < 400; x++) assert.deepEqual(b.at(x, y), a.at(100 + x, 350 + y));
    const [edge] = await see(q, { at: [2], zoom: [1000, 1900, 400, 400] }); assert.deepEqual([open(edge!.path).w, open(edge!.path).h], [80, 20]);
    for (const zoom of [[2000, 0, 10, 10], [0, 0, 0, 10], [0, 0, 10, NaN]] as [number, number, number, number][]) await assert.rejects(see(q, { at: [2], zoom }), says('bad-part', /1080 x 1920/));
    const [sheet] = await see(q, { scene: 's01', sheet: true, zoom: [100, 350, 400, 120] }), s = open(sheet!.path); assert.ok(s.w <= 2000 && s.h < 1400, 'a sheet of a flat part is flat'); assert.match(basename(sheet!.path), /^s01-tall-sheet-x100y350w400h120\./);
  });

  it('keeps every file small enough to be looked at', async t => {
    const q = await own(t), noise = (n: number) => scene(q, 's01', `const c = k.ctx, n = ${n}; for (let y = 0; y < k.H; y += n) for (let x = 0; x < k.W; x += n) { c.fillStyle = '#' + (Math.abs(Math.sin(x * 12.9898 + y * 78.233 + t) * 43758.5453) % 1 * 16777216 | 0).toString(16).padStart(6, '0'); c.fillRect(x, y, n, n); }`);
    for (const [n, o, full] of [[4, { at: [.5] }, true], [2, { at: [.5] }, false], [9, { format: 'wide', scene: 's01', sheet: true }, false]] as [number, Partial<LookOptions>, boolean][]) {
      noise(n); const [x] = await see(q, o), b = readFileSync(x!.path), { w, h } = readJpeg(b);
      assert.match(x!.path, /\.jpg$/); assert.ok(b.length <= LIMIT.bytes, `${b.length} bytes`); assert.ok(w > 700 && h > 700 && w <= LIMIT.edge && h <= LIMIT.edge, `${w} x ${h}`); if (full) assert.deepEqual([w, h], [1080, 1920]);
    }
    scene(q, 's01', 'k.bg(k.color.paper);'); await see(q, { at: [.5] }); assert.deepEqual(readdirSync(join(q.dir, 'out', 'look')).filter(f => /0\.50s/.test(f)), ['s01-tall-0.50s.png'], 'the old JPEG is gone');
  });

  it('real pictures stay sharp', async () => {
    const [one] = await see(r, { at: [5.5] }), b = readFileSync(one!.path), { w, h, coarse } = readJpeg(b);     // glows make the PNG larger than the limit
    assert.match(one!.path, /s02-tall-5\.50s\.jpg$/); assert.deepEqual([w, h], [1080, 1920]); assert.ok(coarse <= 3, `coarseness ${coarse}`); assert.ok(b.length <= LIMIT.bytes);
  });

  it('shows a scene as part of a page, and another language', async () => {
    const zoom = [100, 330, 880, 140] as [number, number, number, number], dark = async (o: Partial<LookOptions>) => { const [x] = await see(r, { at: [2.5], zoom, ...o }); return [basename(x!.path).split('-2.50s')[0], open(x!.path).box(c => c[0] < 60) !== null]; };
    assert.deepEqual(await dark({}), ['s01-tall', true]); assert.deepEqual(await dark({ mode: 'page' }), ['s01-tall-page', false]); assert.deepEqual(await dark({ lang: 'en' }), ['s01-tall-en', true]);
  });

  it('fonts are loaded before the first picture', async () => {
    const [a, b] = await withStage(film(r), { lang: 'de', format: 'tall', width: 540 }, async ([s]) => [await s!.png(2.5), await s!.png(2.5)]); assert.ok(a!.equals(b!));
    const [x] = await see(r, { scene: 's01', sheet: true }), first = readFileSync(x!.path), [y] = await see(r, { scene: 's01', sheet: true }); assert.ok(first.equals(readFileSync(y!.path)));
  });

  it('names a picture file that is broken', async t => {
    const q = await own(t), file = join(q.dir, 'assets', 'screen.png'); writeFileSync(file, readFileSync(file).subarray(0, 60));
    await assert.rejects(see(q, { at: [1] }), says('load', /The picture \S*assets\/screen\.png is broken/));
  });

  it('names the broken scene, and still shows the others', async t => {
    const q = await own(t); scene(q, 's02', '\n\nk.nothing.here();');
    for (const o of [{ at: [4] }, { scene: 's02', sheet: true }, { cuts: true }] as Partial<LookOptions>[]) await assert.rejects(see(q, o), says('scene-error', /s02\.js, line 4, at second (3|4)/));
    assert.equal((await see(q, { at: [1] })).length, 1);
    writeFileSync(join(q.dir, 'scenes', 's02.js'), 'export default {'); assert.equal((await see(q, { scene: 's01' })).length, 1); await assert.rejects(see(q, { scene: 's02' }), says('scene-syntax', /s02\.js/));
    unlinkSync(join(q.dir, 'scenes', 's02.js')); assert.match((await see(q, { at: [4] }))[0]!.caption, /scenes\/s02\.js does not exist yet/);
  });

  it('says when the seconds of the words are only estimated', async t => {
    const q = await own(t); assert.doesNotMatch((await see(q, { at: [.5] }))[0]!.caption, /estimated/);
    unlinkSync(join(q.dir, 'timing.de.json')); assert.match((await see(q, { at: [.5] }))[0]!.caption, /not recorded yet.*estimated/);
  });
});

describe('pictures: stills', { concurrency: 3 }, () => {
  const changed = (list: Awaited<ReturnType<typeof drawStills>>) => list.filter(s => s.changed).map(s => `${s.scene}.${s.format}`);

  it('a still changes only when the scene changes', async t => {
    const r = await own(t), files = () => readdirSync(join(r.dir, 'stills')).sort().map(f => readFileSync(join(r.dir, 'stills', f)));
    const first = await drawStills(film(r), {}), old = files();
    assert.deepEqual(first.map(s => basename(s.file)), ['s01.tall.png', 's02.tall.png', 's01.wide.png', 's02.wide.png']); assert.ok(first.every(s => s.changed && existsSync(s.file)));
    assert.deepEqual(first.map(s => { const p = open(s.file); return [p.w, p.h]; }), [[1080, 1920], [1080, 1920], [1920, 1080], [1920, 1080]]);
    assert.deepEqual(changed(await drawStills(film(r), {})), []); files().forEach((f, i) => assert.ok(f.equals(old[i]!)));
    change<Edit>(join(r.dir, 'edit.json'), e => { e.moves[3]!.tall.x += 40; });
    assert.deepEqual(changed(await drawStills(film(r), {})), ['s02.tall']);
    assert.deepEqual((await drawStills(film(r), { format: 'wide', scene: 's01' })).map(s => [s.scene, s.format, s.changed]), [['s01', 'wide', false]]);
  });

  it('small real changes count, and another way of saving the same picture does not', async t => {
    const r = await own(t), tall = () => drawStills(film(r), { format: 'tall' }), s01 = stillFile(film(r), 's01', 'tall'); await tall();
    const put = (by?: (raw: Buffer) => void) => { const b = repack(readFileSync(s01), by); writeFileSync(s01, b); return b; };
    const other = put(); assert.deepEqual(changed(await tall()), []); assert.ok(readFileSync(s01).equals(other), 'the approved file stays byte for byte');
    const noisy = put(raw => { for (let i = 0; i < raw.length; i += 7) if (i % 3241 && raw[i]! > 2) raw[i]!--; }); assert.deepEqual(changed(await tall()), []); assert.ok(readFileSync(s01).equals(noisy), 'one step of 255 is nothing anybody sees');
    const mistakes: [string, string, (d: never) => void][] = [
      ['one letter', 'script.json', (d: Script) => { d.texts[2]!.text.de = 'Vertröge'; }],
      ['one pixel', 'edit.json', (d: Edit) => { d.moves[1]!.tall.x += 1; }],
      ['another shade', 'edit.json', (d: Edit) => { d.colors.paper = 'surface'; }],
    ];
    for (const [name, file, by] of mistakes) { change(join(r.dir, file), by as (d: unknown) => void); assert.deepEqual(changed(await tall()), ['s01.tall'], name); }
    writeFileSync(s01, 'no picture'); assert.deepEqual(changed(await tall()), ['s01.tall']); assert.equal(open(s01).w, 1080);
  });

  it('a thin line that moves by a few pixels counts too', async t => {
    const r = await own(t), line = (y: number) => scene(r, 's01', `k.bg(k.color.paper); k.fill(100, ${y}, 880, 2, 0, k.color.ink);`), tall = () => drawStills(film(r), { format: 'tall', scene: 's01' });
    line(801); await tall(); line(804); assert.equal((await compareStill(film(r), 's01', 'tall')).same, false); assert.deepEqual(changed(await tall()), ['s01.tall']);
    const dots = (x: number) => scene(r, 's01', `k.bg('#f5f7fa'); for (let i = ${x}; i < k.W; i += 8) for (let j = 0; j < k.H; j += 8) k.fill(i, j, 1, 1, 0, '#d8dadd');`);          // hardly visible, but everywhere
    dots(2); await tall(); dots(4); const { share, same } = await compareStill(film(r), 's01', 'tall'); assert.ok(share > .03, `${share}`); assert.equal(same, false, 'the check of the stills finds a difference here, so drawing again has to help'); assert.deepEqual(changed(await tall()), ['s01.tall']);
  });

  it('compares a scene with its approved picture', async t => {
    const r = await own(t); await assert.rejects(compareStill(film(r), 's01', 'tall'), says('no-still', /s01/, /tall/, /npx studio stills mini/));
    await drawStills(film(r), { scene: 's01' }); assert.deepEqual(await compareStill(film(r), 's01', 'tall'), { share: 0, most: 0, same: true });
    change<Edit>(join(r.dir, 'edit.json'), e => { e.moves[0]!.tall.y += 60; }); const moved = await compareStill(film(r), 's01', 'tall');
    assert.ok(moved.share > .01 && moved.share < .3 && moved.most > 200 && !moved.same, JSON.stringify(moved)); assert.equal((await compareStill(film(r), 's01', 'wide')).share, 0);
    writeFileSync(stillFile(film(r), 's01', 'tall'), readFileSync(join(r.dir, 'assets', 'screen.png'))); assert.deepEqual(await compareStill(film(r), 's01', 'tall'), { share: 1, most: 255, same: false }, 'another size');
  });

  it('draws what is there, and names what is missing', async t => {
    const r = await own(t); scene(r, 's02', 'k.nothing.here();');
    await assert.rejects(drawStills(film(r), {}), says('scene-error', /s02\.js/)); assert.ok(!existsSync(join(r.dir, 'stills')), 'all or nothing'); assert.equal((await drawStills(film(r), { scene: 's01', format: 'tall' })).length, 1);
    unlinkSync(join(r.dir, 'scenes', 's02.js')); assert.deepEqual((await drawStills(film(r), { format: 'tall' })).map(s => s.scene), ['s01']);
    await assert.rejects(drawStills(film(r), { scene: 's02' }), says('scene-no-file', /s02\.js/)); await assert.rejects(drawStills(film(r), { scene: 's09' }), says('no-scene', /s01, s02/));
  });
});

describe('pictures: photos of the product', { concurrency: 3 }, () => {
  const PAGE = `<!doctype html><html lang="de"><meta charset="utf-8"><title>Kleiner Laden</title>
<style>@font-face { font-family: Kit; src: url(/brand/fonts/Inter-Variable-latin.woff2) } body { margin: 0; font: 20px Kit; background: #fff; height: 3000px }
#panel { position: absolute; left: 40px; top: 60px; width: 300px; height: 200px; background: #1450e5; opacity: 0; transition: opacity 3s } #panel.open { opacity: 1 }</style>
<button onclick="panel.className = 'open'">Öffnen</button><input id="name"><input id="secret" type="Password"><p id="said"></p><div id="panel"></div>
<script>document.querySelector('#name').oninput = e => { said.textContent = e.target.value; }; onkeydown = e => { if (e.key === 'Escape') panel.className = ''; };</script></html>`;
  const texts = (a: Asset): string[] => a.words!.map(w => w.text);
  /** A film, and a small shop beside it that can be photographed. */
  const shop = async (t: TestContext) => {
    const r = await own(t), dir = join(r.root, 'shop'); mkdirSync(dir); writeFileSync(join(dir, 'index.html'), PAGE);
    return {
      r, photo: (id: string) => open(join(r.dir, 'assets', `${id}.png`)),
      page: (name: string, html: string) => writeFileSync(join(dir, name), `<!doctype html><title>Seite</title><style>body { margin: 0 } * { box-sizing: border-box }</style>${html}`),
      list: (shots: (Partial<Shot> & { id: string })[], more: object = {}) => writeFileSync(join(r.dir, 'assets', 'shots.json'), JSON.stringify({ version: 1, ...more, shots: shots.map(s => ({ url: 'shop/index.html', size: [800, 600], scale: 1, ...s })) })),
    };
  };

  it('photographs a real screen', async t => {
    const { r, list, photo } = await shop(t);
    list([{ id: 'panel', url: 'shop/index.html?view=1', scale: 2, steps: [{ click: 'button' }], select: '#panel', product: true }]);
    change<{ assets: (Asset & { note?: string })[] }>(join(r.dir, 'assets', 'assets.json'), a => { a.assets.push({ id: 'panel', file: 'old.webp', frames: 3, w: 1, h: 1, source: 'before', note: 'bleibt' }); });
    const [a] = await shoot(film(r)), p = photo('panel'), today = new Date().toLocaleDateString('sv');
    assert.deepEqual([p.w, p.h], [600, 400]); assert.equal(hex(p.at(300, 200)), ACCENT, 'the fading in is finished');
    assert.deepEqual(a, { id: 'panel', file: 'panel.png', w: 600, h: 400, source: `shop/index.html?view=1, ${today}`, product: true, note: 'bleibt', words: [], boxes: [[0, 0, 600, 400, 0]] });
    const { version, assets } = JSON.parse(readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8')) as { version: number; assets: Asset[] }; assert.equal(version, 1); assert.deepEqual(assets, [{ id: 'screen', file: 'screen.png', w: 900, h: 560, source: 'made by studio/test/helpers.ts', product: true, fact: 'none' }, { ...a, words: undefined, boxes: undefined }].map(x => JSON.parse(JSON.stringify(x)) as Asset));
    assert.deepEqual(problems(film(r)), []);
    list([{ id: 'panel', clip: [40, 60, 30, 20], scale: 3, steps: [{ type: 'Größe 42', into: '#name' }, { press: 'Tab' }, { wait: 'text=Größe 42' }, { click: 'button' }, { wait: .1 }] }]);
    const [b] = await shoot(film(r), ['panel']); assert.deepEqual([b!.w, b!.h, 'product' in b!, (b as { note?: string }).note], [90, 60, false, 'bleibt'], 'the list says nothing about the product any more, and a note is not its business'); assert.equal(hex(photo('panel').at(45, 30)), ACCENT);
  });

  it('a photo ends exactly at the edge of the element', async t => {
    const { r, page, list, photo } = await shop(t);
    page('edge.html', `<style>body { background: red } div { position: absolute; background: #1450e5 }</style><div id="a" style="left:40.3px;top:20.6px;width:100.4px;height:50.2px"></div><div id="b" style="left:10.5px;top:1200.4px;width:33.3%;height:50.2px"></div><div id="c" style="left:3.7px;top:2000.6px;width:350.5px;height:900px"></div>`);
    list(['a', 'b', 'c'].map(id => ({ id, url: 'shop/edge.html', size: [300, 400], scale: 3, select: `#${id}` }))); const made = await shoot(film(r));
    assert.deepEqual(made.map(a => [a.w, a.h]), [[101 * 3, 50 * 3], [99 * 3, 51 * 3], [350 * 3, 900 * 3]]);
    for (const { id, w, h } of made) { const p = photo(id); for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1], [w >> 1, h >> 1]] as const) assert.equal(hex(p.at(x, y)), ACCENT, `${id} at ${x}, ${y}`); }
  });

  it('a photo keeps the size of the element, also where the page cuts it off', async t => {
    const { r, page, list, photo } = await shop(t);           // a scene places its marks by shares of the picture, so the size must not depend on the window
    page('cut.html', `<style>body { background: red } #box { position: fixed; left: 0; top: 340px; width: 90px; height: 50px; overflow: hidden } #d { width: 80px; height: 99.6px; margin-top: .3px; background: #1450e5 }</style><div id="box"><div id="d"></div></div>`);
    list([{ id: 'd', url: 'shop/cut.html', size: [300, 400], scale: 2, select: '#d' }]); const [a] = await shoot(film(r)), p = photo('d');
    assert.deepEqual([a!.w, a!.h, p.w, p.h], [160, 200, 160, 200]); assert.equal(hex(p.at(0, 0)), ACCENT); assert.equal(hex(p.at(159, 90)), ACCENT); assert.equal(hex(p.at(80, 110)), '#ff0000');
  });

  it('leaves the file alone if the screen still looks the same', async t => {
    const { r, page, list } = await shop(t);
    page('same.html', '<div id="a" style="height:60px;background:#1450e5">Preis 40</div>'); list([{ id: 'same', url: 'shop/same.html', select: '#a' }]); await shoot(film(r));
    const file = join(r.dir, 'assets', 'same.png'), other = repack(readFileSync(file)); writeFileSync(file, other); await shoot(film(r)); assert.ok(readFileSync(file).equals(other));
    page('same.html', '<div id="a" style="height:60px;background:#1450e5">Preis 48</div>'); await shoot(film(r)); assert.ok(!readFileSync(file).equals(other));
  });

  it('waits for late content and the end of every movement, and hides scroll bars and the text cursor', async t => {
    const { r, page, list, photo } = await shop(t);
    page('late.html', `<style>#a { width: 100px; height: 100px; background: red } #b { width: 100px; height: 60px; overflow-y: scroll; background: #fff } #c { border: 0; outline: 0; width: 100px; height: 40px; background: #fff } #d { height: 40px; width: 100px; background: blue; animation: go 1s infinite } @keyframes go { from { width: 100px } to { width: 0 } }</style>
<div id="a"></div><div id="b"><div style="height:500px"></div></div><input id="c" autofocus><div id="d"></div><div style="height:3000px"></div>
<script>let n = 0; const i = setInterval(() => { a.style.background = ++n < 9 ? 'rgb(' + n * 20 + ',0,0)' : '#22c55e'; if (n === 9) clearInterval(i); }, 130);</script>`);
    list([{ id: 'late', url: 'shop/late.html', size: [100, 240] }]); await shoot(film(r)); const p = photo('late');
    assert.deepEqual([p.w, p.h], [100, 240]); assert.equal(hex(p.at(50, 50)), '#22c55e'); assert.equal(hex(p.at(50, 220)), '#0000ff');
    for (let y = 101; y < 199; y++) for (let x = 0; x < 100; x++) assert.equal(hex(p.at(x, y)), WHITE, `something is drawn at ${x}, ${y}`);
  });

  it('a page that never rests is photographed after five seconds', async t => {
    const { r, page, list, photo } = await shop(t);
    page('busy.html', "<div id=a style='height:100px'></div><script>let n = 0; setInterval(() => { a.style.background = `rgb(${n % 256},${(n >> 8) % 256},0)`; n++; }, 30);</script>");
    list([{ id: 'busy', url: 'shop/busy.html', size: [100, 100] }]); const from = Date.now(); await shoot(film(r)); assert.ok(Date.now() - from > 5000 && Date.now() - from < 15_000); assert.equal(photo('busy').w, 100);
  });

  it('an element that never rests holds still for its photo', async t => {
    const { r, page, list, photo } = await shop(t);
    page('float.html', `<style>body { background: red } div { position: absolute; height: 60px; background: #1450e5 }</style><section><noscript>Bitte JavaScript einschalten</noscript><div id="a" style="top:40px;width:80px"></div><div id="b" style="top:120px"></div></section>
<script>const go = t => { a.style.left = 60 + 50 * Math.sin(t / 200) + 'px'; b.style.width = 160 + 100 * Math.sin(t / 300) + 'px'; a.parentNode.style.display = Math.floor(t / 20) % 2 ? 'block' : 'flow-root'; requestAnimationFrame(go); }; requestAnimationFrame(go);</script>`);
    list(['a', 'b'].map(id => ({ id, url: 'shop/float.html', size: [300, 200], scale: 2, select: `#${id}` }))); const made = await shoot(film(r), [], SOON); assert.equal(made[0]!.w, 160);
    for (const { id, w, h } of made) { const p = photo(id); assert.deepEqual([p.w, p.h], [w, h]); assert.equal(h, 120); for (let x = 0; x < w; x++) for (const y of [0, h >> 1, h - 1]) assert.equal(hex(p.at(x, y)), ACCENT, `${id} at ${x}, ${y}`); }
  });

  it('what CSS moves without end can be clicked and photographed', async t => {
    const { r, page, list, photo } = await shop(t);
    page('pulse.html', `<style>@keyframes go { to { translate: 90px } } button, div { position: absolute; animation: go 1s infinite alternate } div { top: 60px; color: red }</style><button onclick="this.nextElementSibling.style.color = '#1450e5'">Los</button>
<div><template shadowrootmode="open"><style>@keyframes in { to { scale: 1.4 } } @keyframes late { from { width: 10px } } p { margin: 0; width: 80px; height: 60px; background: currentColor; animation: in 1s infinite alternate, late 20s }</style><p id="card"></p></template></div>`);
    list([{ id: 'card', url: 'shop/pulse.html', size: [300, 200], scale: 2, steps: [{ click: 'button' }], select: '#card' }]); const [made] = await shoot(film(r)), p = photo('card');
    assert.deepEqual([made!.w, made!.h, p.w, p.h], [160, 120, 160, 120]); for (let x = 0; x < p.w; x++) for (const y of [0, 60, 119]) assert.equal(hex(p.at(x, y)), ACCENT, `at ${x}, ${y}`);
  });

  it('a long element is complete, also where the page waits until somebody scrolls there', async t => {
    const { r, page, list, photo } = await shop(t); writeFileSync(join(r.root, 'shop', 'far.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="${ACCENT}"/></svg>`);
    page('long.html', `<style>html { scroll-behavior: smooth } main { position: relative; height: 8000px; background: #fff } img, div { position: absolute; width: 100px; height: 100px } div { top: 3000px; background: ${ACCENT}; opacity: 0; transition: opacity 1s }</style><main><div></div><img src="far.svg" loading="lazy" style="top:7000px"></main>
<script>new IntersectionObserver(list => { for (const x of list) if (x.isIntersecting) x.target.style.opacity = 1; }, { threshold: 1 }).observe(document.querySelector('div'));</script>`);
    list([{ id: 'long', url: 'shop/long.html', size: [100, 260], select: 'main' }]); await shoot(film(r)); const p = photo('long');
    assert.deepEqual([p.w, p.h], [100, 8000]); assert.deepEqual([50, 3050, 7050].map(y => hex(p.at(50, y))), [WHITE, ACCENT, ACCENT]);
  });

  it('works in an embedded page as well, as questions about cookies often are', async t => {
    const { r, page, list, photo } = await shop(t);
    page('cookies.html', `<body style="background:#fff"><button onclick="parent.document.querySelector('iframe').style.height = '50px'">Einverstanden</button><div id="card" style="position:absolute;left:10.4px;top:5px;width:40px;height:30px;background:#0a1020"></div>`);
    page('outer.html', '<title>Start</title><body style="background:#1450e5"><iframe src="cookies.html" style="position:fixed;left:0;top:0;width:100%;height:100%;border:0"></iframe>');
    list([{ id: 'after', url: 'shop/outer.html', size: [200, 100], steps: [{ click: 'text=Einverstanden' }] }, { id: 'card', url: 'shop/outer.html', size: [200, 100], scale: 2, select: '#card' }]); const made = await shoot(film(r), [], SOON);
    assert.equal(hex(photo('after').at(100, 90)), ACCENT, 'the question is gone'); assert.deepEqual([made[1]!.w, made[1]!.h, hex(photo('card').at(40, 30))], [80, 60, NIGHT]);
    list([{ id: 'none', url: 'shop/outer.html', select: '#nope' }]); await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /#nope/, /not on the page/, /Seite/));
  });

  it('gives up on a page that does not go on, and says what it waits for', { timeout: 60_000 }, async t => {
    const { r, page, list } = await shop(t), never = createServer(() => { /* no answer */ }); await new Promise<void>(ok => { never.listen(0, '127.0.0.1', ok); });
    const url = `http://127.0.0.1:${(never.address() as AddressInfo).port}`, wait = { page: 4000, rest: 2000, stuck: 8000 };
    page('image.html', `<title>Bild</title><p>Da</p><img src="${url}/x.png">`); page('loop.html', '<button onclick="while (true) {}">Los</button>');
    try {
      for (const [shot, ...parts] of [[{ url: `${url}/` }, /4 seconds/, /running/], [{ url: 'shop/image.html' }, /image\.html/, /x\.png does not arrive/], [{ url: 'shop/loop.html', steps: [{ click: 'button' }] }, /does not answer any more/, /step 1/]] as [Partial<Shot>, ...RegExp[]][]) {
        list([{ id: 'answer', ...shot }]); await assert.rejects(shoot(film(r), [], wait), says('shot-page', /"answer"/, ...parts));
      }
    } finally { never.closeAllConnections(); never.close(); }
  });

  it('two calls at the same time lose nothing', async t => {
    const { r, page, list } = await shop(t), wide = (w: number) => page('two.html', `<div id="a" style="height:20px;width:${w}px;background:#1450e5"></div>`), widths = () => film(r).assets.map(a => [a.id, a.w]);
    list(['one', 'two'].map(id => ({ id, url: 'shop/two.html', select: '#a' }))); wide(40); await shoot(film(r)); wide(60); await Promise.all([shoot(film(r), ['one']), shoot(film(r), ['two'])]);
    assert.deepEqual(widths(), [['screen', 900], ['one', 60], ['two', 60]]); assert.deepEqual(readdirSync(r.dir).filter(f => /^\./.test(f)), [], 'no lock and no half file stays');
  });

  it('builds the program first', async t => {
    const { r, list, photo } = await shop(t);
    const dir = join(r.root, 'shop', 'app'); mkdirSync(join(dir, 'src'), { recursive: true }); mkdirSync(join(dir, 'dist')); mkdirSync(join(r.root, 'public'), { recursive: true });
    writeFileSync(join(dir, 'dist', 'keep.txt'), 'x'); writeFileSync(join(r.root, 'public', 'other.txt'), 'x');
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>App</title><body style="margin:0"><div id="root" style="height:50px"></div><script type="module" src="./dist/app.js"></script></body>');
    writeFileSync(join(dir, 'src', 'main.ts'), "'use strict';\nimport { color } from './color';\nconst later = async (): Promise<string> => (await import('./later')).size;\nconst el = document.getElementById('root') as HTMLElement;\nel.style.background = process.env.NODE_ENV === 'production' && location.pathname === '/' && location.search === '?view=1' ? color : 'red';\nvoid later().then(s => { el.style.width = s; });\n");
    writeFileSync(join(dir, 'src', 'color.ts'), "export const color: string = '#1450e5';\n"); writeFileSync(join(dir, 'src', 'later.ts'), "export const size = '70px';\n");
    list([{ id: 'app', url: 'shop/app/index.html', size: [100, 50] }]);
    await assert.rejects(shoot(film(r)), says('shot-file', /"app"/, /shop\/app\/dist\/app\.js/, /"build"/));
    list([{ id: 'app', url: 'shop/app?view=1', size: [100, 50] }], { build: { entry: 'shop/app/src/main.ts', out: 'shop/app/dist/app.js' } });
    assert.equal((await shoot(film(r)))[0]!.source.split(',')[0], 'shop/app?view=1'); assert.deepEqual([hex(photo('app').at(20, 20)), hex(photo('app').at(90, 20))], [ACCENT, WHITE]); assert.deepEqual(readdirSync(join(dir, 'dist')).sort(), ['app.js', 'keep.txt']);
    writeFileSync(join(dir, 'src', 'color.ts'), 'export const color = ;\n'); await assert.rejects(shoot(film(r)), says('shot-build', /shop\/app\/src\/color\.ts, line 1/));
    for (const build of [{ entry: 'shop/app/src/main.ts', out: 'shop/app/src/main.ts' }, { entry: 'shop/app/src/main.ts', out: '../app.js' }, { entry: 'shop/nix.ts', out: 'shop/app/dist/app.js' }, { entry: 'shop/app/src/main.ts', out: 'shop/app/dist' }]) {
      list([{ id: 'app', url: 'shop/app' }], { build }); await assert.rejects(shoot(film(r)), says('bad-shots', /build/));
    }
    // It replaces only built files: what lies in a folder called dist, and what says in its first line that the studio has made it.
    const built = readFileSync(join(dir, 'dist', 'app.js'), 'utf8'), hand = join(dir, 'hand.js'); assert.match(built, /^\/\/ Made by the video studio/);
    writeFileSync(join(dir, 'src', 'color.ts'), "export const color: string = '#1450e5';\n"); writeFileSync(hand, '// My own work\n'); const to = (out: string) => list([{ id: 'app', url: 'shop/app?view=1', size: [100, 50] }], { build: { entry: 'shop/app/src/main.ts', out } });
    to('shop/app/new.js'); await shoot(film(r)); await shoot(film(r)); assert.equal(readFileSync(join(dir, 'new.js'), 'utf8'), built, 'a new name is taken, and its file is replaced the next time');
    to('shop/app/hand.js'); await assert.rejects(shoot(film(r)), says('bad-shots', /"build"/, /would replace shop\/app\/hand\.js, and that file does not say that the studio has made it/, /[Dd]elete it yourself/, /another name/)); assert.equal(readFileSync(hand, 'utf8'), '// My own work\n');
    writeFileSync(join(dir, 'dist', 'app.js'), '// from an older studio, or from npm run build\n'); to('shop/app/dist/app.js'); await shoot(film(r)); assert.equal(readFileSync(join(dir, 'dist', 'app.js'), 'utf8'), built, 'what lies in dist is built, so it can be built again');
    writeFileSync(join(dir, 'src', 'run.ts'), "#!/usr/bin/env node\nimport './main';\n"); list([{ id: 'app', url: 'shop/app' }], { build: { entry: 'shop/app/src/run.ts', out: 'shop/app/run.js' } }); await shoot(film(r)); await shoot(film(r)); assert.match(readFileSync(join(dir, 'run.js'), 'utf8'), /^#!.*\n\/\/ Made by the video studio/, 'only this line has to stand before it');
    const other = join(await mkdtemp(join(tmpdir(), 'studio-other-')), 'dist'); mkdirSync(other); t.after(() => rm(dirname(other), { recursive: true, force: true })); for (const x of ['studio/dist', 'node_modules/vite/dist']) mkdirSync(join(r.root, x), { recursive: true });
    const links: [string, string][] = [[join(r.root, 'studio'), join(r.root, 'shop', 'tool')], [join(r.root, 'node_modules', 'vite'), join(r.root, 'shop', 'lib')], [dirname(other), join(r.root, 'shop', 'away')]]; let linked = true; try { for (const [to, from] of links) symlinkSync(to, from); } catch { linked = false; /* Windows allows links only to administrators */ }
    for (const out of ['studio/engine/kit.js', 'studio/dist/app.js', 'Studio/dist/app.js', 'node_modules/vite/dist/app.js', 'shop/node_modules/x/dist/app.js', ...(linked ? ['shop/tool/dist/app.js', 'shop/lib/dist/new/app.js', 'shop/away/dist/app.js'] : [])]) {
      list([{ id: 'app', url: 'shop/app' }], { build: { entry: 'shop/app/src/main.ts', out } }); await assert.rejects(shoot(film(r)), says('bad-shots', /"build"/, /not in studio or node_modules/, new RegExp(out.replaceAll('.', '\\.'))), out);
    }
    assert.deepEqual([readdirSync(other), readdirSync(join(r.root, 'studio', 'dist')), readdirSync(join(r.root, 'node_modules', 'vite', 'dist'))], [[], [], []]);
  });

  it('photographs an address, each time in a fresh browser', async t => {
    const { r, list, photo } = await shop(t);
    const web = createServer((q, a) => { if (q.url === '/away') { a.writeHead(404, { 'content-type': 'text/html' }).end('<title>Nicht da</title>'); return; } a.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'seen=1' }).end(`<title>x</title><body style="margin:0;background:${q.headers.cookie ? 'red' : ACCENT}"><p>${q.headers['accept-language']}`); });
    await new Promise<void>(f => { web.listen(0, '127.0.0.1', f); }); const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/`;
    try {
      list(['one', 'two'].map(id => ({ id, url, size: [50, 100] as [number, number] }))); const made = await shoot(film(r)); assert.deepEqual(made.map(a => a.id), ['one', 'two']); assert.ok(made[0]!.source.startsWith(`${url}, 2`));
      for (const id of ['one', 'two']) assert.equal(hex(photo(id).at(25, 99)), ACCENT);
      list([{ id: 'one', url: `${url}away` }]); await assert.rejects(shoot(film(r)), says('shot-page', /"one"/, /404/, /Nicht da/));
    } finally { web.close(); }
    list([{ id: 'one', url }]); await assert.rejects(shoot(film(r)), says('shot-page', /"one"/, /nothing answers there/, /running/));
  });

  it('follows a page that goes on to another one, and notices what goes wrong only then', async t => {
    const { r, page, list, photo } = await shop(t);
    page('first.html', '<title>Erst</title><button onclick="location.href = \'then.html\'">Weiter</button>'); page('jump.html', '<script>location.replace("then.html")</script>');
    page('then.html', `<title>Dann</title><style>body { margin: 0; background: #1450e5 }</style><div id="none" style="display: contents"><p>Preis 40</p></div><button onclick="document.body.append(Object.assign(document.createElement('script'), { src: 'late.js' }))">Mehr</button>`);
    list([{ id: 'click', url: 'shop/first.html', size: [200, 100], steps: [{ click: 'text=Weiter' }] }, { id: 'jump', url: 'shop/jump.html', size: [200, 100] }]);
    for (const { id } of await shoot(film(r))) assert.equal(hex(photo(id).at(190, 90)), ACCENT, id);
    list([{ id: 'late', url: 'shop/then.html', steps: [{ click: 'button' }] }]); await assert.rejects(shoot(film(r)), says('shot-file', /late/, /shop\/late\.js/, /"build"/));
    page('odd.html', '<script>document.title = ""</script><p>Bitte anmelden</p><button onclick="document.body.append(Object.assign(new Image(), { src: \'100%.png\' }))">Bild</button>');
    list([{ id: 'odd', url: 'shop/odd.html', steps: [{ press: 'Entr' }] }]); await assert.rejects(shoot(film(r)), says('shot-step', /Entr"\. The page shows "Bitte anmelden Bild"\./));
    list([{ id: 'odd', url: 'shop/odd.html', steps: [{ click: 'button' }] }]); await assert.rejects(shoot(film(r)), says('shot-file', /shop\/100%\.png/));
    page('dead.html', '<a href="nix.html">Weiter</a>'); list([{ id: 'dead', url: 'shop/dead.html', steps: [{ click: 'a' }] }]); await assert.rejects(shoot(film(r)), says('shot-file', /dead/, /shop\/nix\.html/));
    writeFileSync(join(r.root, 'shop', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>'); list([{ id: 'logo', url: 'shop/logo.svg', select: '#nope' }]); await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /logo/, /#nope/, /not on the page/));
    list([{ id: 'none', url: 'shop/then.html', select: '#none' }]); await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /none/, /#none/, /size/));
  });

  it('reads what stands in a photo, because the film says that too', async t => {
    const { r, page, list } = await shop(t);
    page('inner.html', '<p>Im Rahmen</p><p style="margin-top:900px">Weit unten im Rahmen</p>');
    page('words.html', `<style>#card { position: relative; width: 300px; height: 300px; overflow: hidden } .dot::before { content: "·" }</style><h1>Daneben</h1>
<div id="card"><p>Preis <b>40</b> Euro<br>im   Monat</p><div style="display:flex"><svg width="10" height="10"></svg>Offenes Sprachmodell</div><p>Links <span style="display:inline-flex">Neu</span> rechts</p>
<input value="Halle 3"><input placeholder="Suchen …"><input type="password" value="geheim"><select><option>Eins</option><option selected>Zwei</option></select><section><template shadowrootmode="open"><i>Im Schatten</i> <slot></slot></template><u>und im Licht</u></section>
<p>→</p><p>Neu</p><p style="visibility:hidden">Unsichtbar</p><p style="opacity:0">Durchsichtig</p><p hidden>Weg</p><span style="position:absolute;width:1px;height:1px;overflow:hidden">Nur zum Vorlesen</span><p style="position:absolute;top:320px">Abgeschnitten</p></div>
<iframe src="inner.html" style="width:200px;height:60px;border:0"></iframe><p style="margin-top:2000px">Ganz unten</p>`);
    const card = ['Preis 40 Euro im Monat', 'Offenes Sprachmodell', 'Links rechts', 'Neu', 'Halle 3', 'Suchen …', 'Zwei', 'Im Schatten und im Licht', 'Neu'], one = { url: 'shop/words.html', size: [500, 700] as [number, number] };
    list([{ ...one, id: 'card', select: '#card', fact: 'F1' }, { ...one, id: 'all', fact: ['F1', 'F2'] }, { ...one, id: 'top', clip: [0, 0, 400, 60] }]); const made = await shoot(film(r));
    assert.deepEqual(made.map(a => texts(a)), [card, ['Daneben', ...card, 'Im Rahmen'], ['Daneben']]); assert.deepEqual(made.map(a => a.fact), ['F1', ['F1', 'F2'], undefined]);
    assert.deepEqual(film(r).assets.find(a => a.id === 'card')!.words, made[0]!.words); assert.deepEqual(problems(film(r)), []); assert.ok(!readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8').includes('Halle'), 'the list stays short, words have a file of their own');
    page('words.html', `<div id="card" style="width:90px;height:50px;background:#1450e5"></div>`); list([{ ...one, id: 'card', select: '#card' }]); const [none] = await shoot(film(r)); assert.deepEqual(none!.words, [], 'nothing stands there any more'); assert.ok(!('fact' in none!), 'what shots.json does not say any more counts no more');
    assert.deepEqual(texts(film(r).assets.find(a => a.id === 'top')!), ['Daneben'], 'the other photos keep theirs');
    page('words.html', `<p>Neu</p><p>Neu</p><p>${'Ein sehr langer Satz '.repeat(20)}</p>${Array.from({ length: 200 }, (_, i) => `<b style="display:block">Zeile ${i}</b>`).join('')}`); list([{ ...one, id: 'long', select: 'body' }]); const [long] = await shoot(film(r));
    assert.equal(long!.words!.length, 203); assert.match(wordsOf(long!, 3), /^"Neu", "Ein sehr langer .{20,50} …", "Zeile 0" and 199 more$/);
  });

  it('measures where each word stands', async t => {
    const { r, page, list, photo } = await shop(t), BLUE = 'color:#1450e5;background:#1450e5', deep = '<div style="height:120px"></div>';
    page('inner.html', `<p style="margin:0;font:30px Kit;padding-left:50px"><mark style="${BLUE}">Rahmen</mark></p>`);
    page('spots.html', `<style>* { font-family: Arial, sans-serif } mark { ${BLUE} } input, textarea, select { appearance: none; border: 3px solid #ddd; border-radius: 0; background: #fff; color: #1450e5; font-size: 34px; font-weight: 700; outline: 0; resize: none }</style>
<div id="card" style="position:absolute;left:20.4px;top:31.7px;width:500px;height:900px;background:#fff">${deep}<p style="margin:0 0 0 37px;font-size:28px">Vor <mark>Handbücher</mark> danach</p>
<p style="margin:10px 30px;font-size:26px;width:130px">Zwei <mark>lang<b>same</b></mark> <mark>Zeilen</mark></p><div style="width:60px;overflow:hidden;white-space:nowrap;font-size:24px;margin:10px"><mark>Abgeschnitten</mark></div></div>`);
    page('field.html', `<style>* { font-family: Arial, sans-serif } body { background: #fff } .f { position: absolute; left: 30px; top: 40px; box-sizing: border-box; border: 0; padding: 20px 24px; appearance: none; background: #fff; color: #1450e5; font-size: 34px; font-weight: 700; outline: 0; resize: none }</style>
<div id="zoom"><input class="f" style="width:420px;height:110px" value="Halle"></div>`);
    page('frame.html', `<iframe src="inner.html" style="position:absolute;left:40px;top:50px;width:300px;height:100px;border:7px solid #eee;padding:9px"></iframe>`);
    const fields = { area: '<textarea class="f" style="width:300px;height:200px;letter-spacing:2px">ein zwei drei Halle</textarea>', right: '<input class="f" style="width:420px;height:110px;text-align:right" value="Halle">', large: '<div style="transform:scale(1.5);transform-origin:0 0"><input class="f" style="width:300px;height:80px" placeholder="Halle"></div>', select: '<select class="f" style="width:300px;height:90px"><option>Halle</option></select>' };
    for (const [name, html] of Object.entries(fields)) page(`${name}.html`, readFileSync(join(r.root, 'shop', 'field.html'), 'utf8').replace(/<div id="zoom">.*<\/div>/, html).replace('</style>', 'input::placeholder { color: #1450e5; opacity: 1 }</style>'));
    const one = { size: [600, 700] as [number, number], scale: 2 }, names = ['field', ...Object.keys(fields)];
    list([{ ...one, id: 'spots', url: 'shop/spots.html', select: '#card' }, { ...one, id: 'clip', url: 'shop/spots.html', clip: [10, 100, 400, 80] }, { ...one, id: 'frame', url: 'shop/frame.html' }, ...names.map(id => ({ ...one, id, url: `shop/${id}.html` }))]);
    const made = await shoot(film(r)), at = (id: string, word: string) => { const [l, t, w, h] = made.find(a => a.id === id)!.words!.flatMap(x => x.text.split(' ').map((y, i) => ({ y, at: x.at[i]! }))).find(x => x.y === word)!.at; return [l, t, l + w, t + h]; };
    const near = (a: number[], b: number[], much: number, what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) <= much, `${what}: ${a} is not ${b}`)), blue = (id: string, [l, t, r, b]: number[] = [0, 0, 1e4, 1e4]) => { const p = photo(id); let box = [1e4, 1e4, 0, 0]; for (let y = t!; y < Math.min(b!, p.h); y++) for (let x = l!; x < Math.min(r!, p.w); x++) if (hex(p.at(x, y)) === ACCENT) box = [Math.min(box[0]!, x), Math.min(box[1]!, y), Math.max(box[2]!, x + 1), Math.max(box[3]!, y + 1)]; return box; };
    near(at('spots', 'Handbücher'), blue('spots', [0, 240, 1000, 310]), 2, 'in an element'); near(at('clip', 'Handbücher'), blue('clip'), 2, 'in a part of the window'); near(at('frame', 'Rahmen'), blue('frame'), 2, 'in an embedded page');
    assert.deepEqual(texts(made[0]!), ['Vor Handbücher danach', 'Zwei langsame Zeilen', 'Abgeschnitten']); const cut = at('spots', 'Abgeschnitten'); assert.equal(cut[2]! - cut[0]!, 120, 'only what is left of it');
    for (const id of names) { const [l, t, r, b] = at(id, 'Halle'), [x, y, u, v] = blue(id, id === 'area' ? [l! - 20, t! - 10, r! + 20, b! + 10] : undefined); assert.ok(Math.abs(l! - x!) <= 12 && Math.abs(r! - u!) <= 12 && t! <= y! && b! >= v! && b! - t! < (v! - y!) * 2.2, `${id}: ${[l, t, r, b]} is not around ${[x, y, u, v]}`); }
  });

  it('photographs a whole part of the page, found by the words in it', async t => {
    const { r, page, list, photo } = await shop(t), one = { url: 'shop/parts.html', size: [900, 700] as [number, number], scale: 2 };
    page('parts.html', `<style>* { font-family: Arial, sans-serif } body { background: #f0f3f8 } #card { position: absolute; left: 50px; top: 40px; width: 600px; height: 300px; padding: 20px; background: #fff; border-radius: 18px }
#field { width: 500px; height: 60px; padding: 10px; border: 2px solid #1450e5; border-radius: 12px; display: flex } input { flex: 1; border: 0; background: none } button { width: 120px; height: 36px; border: 0; border-radius: 8px; background: #1450e5; color: #fff }</style>
<h1>Suche</h1><div id="card"><div><p>Was möchten Sie wissen?</p></div><div id="field"><input value="Halle 3" placeholder="Frage stellen"><button>Fragen</button></div></div>`);
    list([{ ...one, id: 'button', around: 'Fragen' }, { ...one, id: 'field', around: ['Halle 3', 'Fragen'] }, { ...one, id: 'card', around: ['Was möchten  Sie wissen?', 'Fragen'] }, { ...one, id: 'text', around: 'Was möchten' }]);
    const made = await shoot(film(r)); assert.deepEqual(made.map(a => [a.id, a.w, a.h, a.round]), [['button', 240, 72, 16], ['field', 1000, 120, 24], ['card', 1200, 600, 36], ['text', 1200, 600, 36]], 'the smallest box that one can see and that holds all the words, with its corners');
    assert.equal(hex(photo('button').at(20, 36)), ACCENT); assert.deepEqual(problems(film(r)), []);
    for (const [around, lost] of [['Warenkorb', /no "Warenkorb"/], [['Fragen', 'Warenkorb'], /no "Warenkorb" that one can see, or not together/]] as const) { list([{ ...one, id: 'button', around: around as string }]); await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /button/, lost)); }
    page('loose.html', '<body style="margin:0"><p style="position:absolute;top:40px">Links</p><p style="position:absolute;top:90px">Rechts</p>'); list([{ ...one, url: 'shop/loose.html', id: 'button', around: ['Links', 'Rechts'] }]);
    await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /the smallest box around "Links" and "Rechts" has no size of its own on the page/, /Take fewer words, or "clip"/));          // only the page itself holds both, and it has no height
    for (const [shot, ...parts] of [[{ around: [] }, /"around"/, /list of words/], [{ around: 'x', select: 'p' }, /"around" cannot be used together/], [{ around: 'x', width: 9 }, /"width"/, /40 to 4000/], [{ width: 300 }, /"width" belongs to/, /change "size"/]] as [Partial<Shot>, ...RegExp[]][]) { list([{ ...one, id: 'button', ...shot }]); await assert.rejects(shoot(film(r)), says('bad-shots', ...parts)); }
  });

  it('photographs a part as narrow as on a phone, and says what does not fit there', async t => {
    const { r, page, list } = await shop(t), one = { url: 'shop/narrow.html', size: [1200, 700] as [number, number], scale: 2 };
    page('narrow.html', `<style>* { font: 20px/30px Arial, sans-serif } p { margin: 0 } .c { width: 900px; min-width: 700px; padding: 0 20px; background: #dfe7f5 } .row { display: flex; gap: 20px; white-space: nowrap } .row b { flex: none } input { width: 100%; border: 0 }</style>
<div class="c"><p>Die Kündigung muss schriftlich erfolgen, mit drei Monaten Frist zum Quartal.</p></div><div class="c row" style="background:#fff3c4"><b>Wartungsvertrag Halle 3</b><button>Öffnen</button></div><div class="c" style="background:#ffe0e0"><input value="Welche Frist hat der Vertrag für Halle 3?"></div>`);
    list([{ ...one, id: 'text', around: 'Die Kündigung', width: 300 }, { ...one, id: 'whole', around: 'Die Kündigung' }]); const [text, whole] = await shoot(film(r));
    assert.deepEqual([text!.w, whole!.w, whole!.h], [600, 1800, 60]); assert.equal(text!.h, 3 * 60, 'its text runs over three lines'); assert.deepEqual(texts(text!), texts(whole!));
    const was = readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8');
    for (const [around, what] of [[['Wartungsvertrag', 'Öffnen'], 'Wartungsvertrag Halle 3'], ['Welche Frist', 'Welche Frist hat der Vertrag für Halle 3?']] as const) {
      list([{ ...one, id: 'text', around: around as string, width: 200 }]); let from = 0;
      await assert.rejects(shoot(film(r)), (e: StudioError) => { assert.equal(e.code, 'shot-narrow', e.message); assert.ok(e.message.includes(`at a width of 200 "${what}" does not fit any more. From `), e.message); from = +/From (\d+) on everything fits/.exec(e.message)![1]!; return true; });
      list([{ ...one, id: 'text', around: around as string, width: from - 10 }]); await assert.rejects(shoot(film(r)), says('shot-narrow')); assert.equal(readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8'), was, 'nothing has changed');
      list([{ ...one, id: 'text', around: around as string, width: from }]); const [fits] = await shoot(film(r)); assert.equal(fits!.w, from * 2, 'and from there on it does fit'); writeFileSync(join(r.dir, 'assets', 'assets.json'), was);
    }
  });

  it('measures the outlines of the buttons, fields and pictures in a photo', async t => {
    const { r, page, list } = await shop(t);
    page('boxes.html', `<style>body { background: #f0f3f8 } div, button, input { position: absolute; border: 0; padding: 0 }</style><div id="card" style="left:30.4px;top:20px;width:400px;height:200px;background:#fff;border-radius:20px"><div style="left:0;top:0;width:300px;height:100px">Kein Kasten</div>
<div style="left:20px;top:100px;width:360px;height:60px;border:1px solid #1450e5;border-radius:12px"><svg style="position:absolute;left:10px;top:19px" width="20" height="20"><rect width="9" height="9"/></svg><button style="left:259px;top:9px;width:90px;height:40px;border-radius:99px;background:#1450e5;color:#fff">Fragen</button></div>
<div style="left:20px;top:10px;width:50px;height:20px;background:#fff">Wie der Grund</div><div style="left:200px;top:10px;width:50px;height:20px;background:#ddd;visibility:hidden">Weg</div><i style="background:#ffe27a">Markiert</i></div>`);
    const one = { url: 'shop/boxes.html', size: [500, 300] as [number, number], scale: 2 }; list([{ ...one, id: 'card', select: '#card' }, { ...one, id: 'part', clip: [40, 110, 200, 100] }]);
    const [card, part] = await shoot(film(r)), field = [40, 200, 720, 120, 24], icon = [62, 240, 40, 40, 0], button = [560, 220, 180, 80, 40];
    assert.deepEqual(card!.boxes, [[0, 0, 800, 400, 40], field, icon, button], 'what one sees as a thing of its own: not what has no ground or edge, is hidden, or is only a marked word');
    assert.deepEqual(part!.boxes!.map(b => b.slice(1)), [[-180, 800, 400, 40], [20, 720, 120, 24], [60, 40, 40, 0]], 'also what the photo cuts off, but not what lies outside of it');
    assert.deepEqual(film(r).assets.find(a => a.id === 'card')!.boxes, card!.boxes); assert.ok(!readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8').includes('"boxes"'));
  });

  it('measures the colour of the letters, and that of the ground behind them', async t => {
    const { r, page, list } = await shop(t), INK = '#101828', GREY = '#8a97a8', YELLOW = '#ffe27a';
    page('pale.html', `<style>@font-face { font-family: Kit; font-weight: 100 900; src: url(/brand/fonts/Inter-Variable-latin.woff2) } body { background: #fff; color: ${INK}; font: 14px Kit } p { margin: 0; padding: 5px 9px } mark { background: ${YELLOW}; color: inherit } button { border: 0; padding: 6px 12px; background: ${ACCENT}; color: #fff; font: 600 13px Kit } input { border: 1px solid #ccd3dd; padding: 6px; font: 13px Kit } ::placeholder { color: ${GREY}; opacity: 1 }</style>
<div id="all" style="width:700px"><p style="color:${GREY};font:300 12px Kit">Seite 4 · § 7 Abs. 2, il1</p><p style="font:800 34px Kit">Fristen im Blick</p><p style="background:#dcfce7;color:#16a34a;font-size:12px">Bezahlt am 3. Mai</p>
<p>Der Vertrag <mark>endet mit</mark> dem Monat.</p><p>Preis <b style="color:${ACCENT}">40 Euro</b></p><button>Frage senden</button><p style="background:${INK};color:#5b6780">Nur für Admins</p><p style="background:#f0f3f8;color:#546378;font-size:9px">Sehr klein</p><input placeholder="Suchen …"><p style="color:#fff">Weiß auf weiß</p></div>`);
    const one = { url: 'shop/pale.html', size: [800, 700] as [number, number], scale: 2 }; list([{ ...one, id: 'all', select: '#all' }, { ...one, id: 'large', scale: 3 }, { ...one, id: 'part', clip: [0, 30, 700, 60] }]);
    const want: Record<string, [string, string][]> = { 'Seite 4 · § 7 Abs. 2, il1': [[GREY, WHITE]], 'Fristen im Blick': [[INK, WHITE]], 'Bezahlt am 3. Mai': [['#16a34a', '#dcfce7']], 'Der Vertrag endet mit dem Monat.': [[INK, WHITE], [INK, WHITE], [INK, YELLOW], [INK, YELLOW], [INK, WHITE], [INK, WHITE]], 'Preis 40 Euro': [[INK, WHITE], [ACCENT, WHITE], [ACCENT, WHITE]],
      'Frage senden': [[WHITE, ACCENT]], 'Nur für Admins': [['#5b6780', INK]], 'Sehr klein': [['#546378', '#f0f3f8']], 'Suchen …': [[GREY, WHITE]], 'Weiß auf weiß': [[WHITE, WHITE]] };
    for (const { id, words } of await shoot(film(r))) {
      assert.deepEqual(words!.map(w => w.text), id === 'part' ? ['Fristen im Blick', 'Bezahlt am 3. Mai'] : Object.keys(want));
      for (const w of words!) {
        const pairs = want[w.text]!; assert.equal(w.colors!.length, pairs.length, `${id}: ${w.text} has ${JSON.stringify(w.colors)}`); w.at.forEach((_, i) => { const [ink, ground] = colorsOf(w, i)!; assert.equal(ground, pairs[i % pairs.length]![1], `${id}: ${w.text}, word ${i}`); const [a, b] = [ink, pairs[i % pairs.length]![0]].map(c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16))); assert.ok(a!.every((v, k) => Math.abs(v - b![k]!) <= 3), `${id}: ${w.text}, word ${i}: ${ink} is not ${pairs[i % pairs.length]![0]}`); });
      }
    }
    assert.match(readFileSync(join(r.dir, 'assets', 'words.json'), 'utf8'), /"Fristen im Blick", "at": .*, "colors": \[\["#101828", "#ffffff"\]\] }/, 'a person can read it');
  });

  it('gives one colour to what is written in one go, also to a dot and to letters so thin that they never show it', async t => {
    const { r, page, list } = await shop(t); page('thin.html', `<style>@font-face { font-family: Kit; font-weight: 100 900; src: url(/brand/fonts/Inter-Variable-latin.woff2) } body { margin: 0; background: #fff } p { margin: 0; padding: 10px 30px; font: 200 13px Kit; color: #667085 }</style><p>MM il · 1 , WM <b style="color:#1450e5">il 40</b></p>`);
    list([1, 2].map(scale => ({ id: `s${scale}`, url: 'shop/thin.html', size: [500, 100] as [number, number], scale })));
    for (const { id, words } of await shoot(film(r))) { const inks = words![0]!.at.map((_, i) => colorsOf(words![0]!, i)![0]); assert.equal(words![0]!.text, 'MM il · 1 , WM il 40'); assert.equal(new Set(inks.slice(0, 6)).size, 1, `${id}: ${inks}`); assert.equal(new Set(inks.slice(6)).size, 1, `${id}: ${inks}`); assert.notEqual(inks[0], inks[6]); }
  });

  it('takes heavy letters for letters, also where no other colour comes as often as theirs', async t => {
    const { r, page, list } = await shop(t);
    page('heavy.html', `<style>@font-face { font-family: Kit; font-weight: 100 900; src: url(/brand/fonts/Inter-Variable-latin.woff2) } body { margin: 0; background: #fff } p { margin: 0; padding: 10px 30px; font: 800 40px Kit } .sky { background: linear-gradient(#0000, #0008), linear-gradient(90deg, #2b6cb0, #5a7d3a) }</style>
<p class="sky" style="color:#fff">SOMMER</p><p class="sky" style="color:#fff;font-size:20px">Sommer</p><p style="background:linear-gradient(#0000, #0002), linear-gradient(90deg, #bfe0ff, #fff6c0);color:#101828">Winter</p><p style="font-weight:900;color:#101828">MWMWM</p><p style="font-weight:900;color:#fff;background:#1450e5">WMWMW</p>`);
    list([1, 2, 3].map(scale => ({ id: `s${scale}`, url: 'shop/heavy.html', size: [500, 400] as [number, number], scale })));
    for (const { id, words } of await shoot(film(r))) {
      const pairs = words!.map(w => colorsOf(w, 0)!), dark = (c: string) => [1, 3, 5].reduce((n, i) => n + parseInt(c.slice(i, i + 2), 16), 0) / 3; assert.deepEqual(words!.map(w => w.text), ['SOMMER', 'Sommer', 'Winter', 'MWMWM', 'WMWMW']);
      assert.deepEqual(pairs.map(p => p[0]), [WHITE, WHITE, '#101828', '#101828', WHITE], id); assert.deepEqual(pairs.slice(3).map(p => p[1]), [WHITE, '#1450e5'], id);
      for (const [i, from, to] of [[0, 40, 110], [1, 40, 110], [2, 160, 240]] as const) assert.ok(dark(pairs[i]![1]) > from && dark(pairs[i]![1]) < to, `${id}: the ground of ${words![i]!.text} is ${pairs[i]![1]}`);
    }
  });

  it('says when a page is wider than its window, because the photo then ends in the middle of something', async t => {
    const { r, list, page } = await shop(t); page('wide.html', '<div style="width:1100px;height:300px;background:#1450e5"></div>');
    list([{ id: 'whole', url: 'shop/wide.html' }, { id: 'part', url: 'shop/wide.html', select: 'div' }, { id: 'clip', url: 'shop/wide.html', clip: [0, 0, 200, 100] }, { id: 'fits', url: 'shop/wide.html', size: [1100, 400] }]);
    assert.deepEqual((await shoot(film(r))).map(a => a.cut), [{ page: 1100, window: 800 }, undefined, undefined, undefined]);
    assert.ok(!readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8').includes('"cut"'), 'this is only said, not kept');
  });

  it('leaves out what nobody may see', async t => {
    const { r, page, list, photo } = await shop(t);
    page('names.html', `<style>body { background: #fff } div { position: absolute; left: 0; width: 100px; height: 20px; background: red; transition: opacity 9s } @keyframes in { from { opacity: .5 } to { opacity: 1 } }</style>
<div class="name">Eva Beispiel</div><div class="name" style="top:20px;animation:in 1s infinite">Max Beispiel</div><div id="badge" style="top:40px"><b style="visibility:visible">Neu</b></div><p style="position:absolute;top:80px;margin:0">Preis 40</p>
<script>setTimeout(() => document.body.append(Object.assign(document.createElement('div'), { className: 'name', textContent: 'Spät Beispiel', style: 'top:60px' })), 700);</script>`);
    list([{ id: 'names', url: 'shop/names.html', size: [100, 110], hide: ['.name', 'text=Neu >> xpath=..'] }]); const [a] = await shoot(film(r)), p = photo('names');
    assert.deepEqual(texts(a!), ['Preis 40']); for (let y = 0; y < 80; y++) for (const x of [0, 50, 99]) assert.equal(hex(p.at(x, y)), WHITE, `something is left at ${x}, ${y}`);
    const was = readFileSync(join(r.dir, 'assets', 'names.png')); list([{ id: 'names', url: 'shop/names.html', size: [100, 110], hide: ['.name', '.nmae'] }]);
    await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /"names"/, /\.nmae/, /not on the page/)); assert.ok(readFileSync(join(r.dir, 'assets', 'names.png')).equals(was));
  });

  it('waits for data and fonts that a click asks for, and says what lies on top of a button', async t => {
    const { r, page, list, photo } = await shop(t), font = readFileSync(join(r.root, 'brand', 'fonts', 'SpaceGrotesk-Variable-latin.woff2'));
    const slow = createServer((q, a) => { setTimeout(() => { a.writeHead(200, { 'access-control-allow-origin': '*' }).end(q.url === '/font' ? font : ACCENT); }, 1200); }); await new Promise<void>(ok => { slow.listen(0, '127.0.0.1', ok); });
    const url = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`, text = (src: string, family: string) => `<style>@font-face { font-family: Kit; src: url(${src}) } p { margin: 0; font: 40px ${family}, serif }</style><button onclick="document.querySelector('p').style.fontFamily = 'Kit, serif'">Schrift</button><p>Größe 42</p>`;
    page('data.html', `<body style="background:red"><button id="load" onclick="fetch('${url}').then(x => x.text()).then(c => document.body.style.background = c)">Laden</button><button id="buy">Kaufen</button><div class="cookies" style="position:fixed;left:60px;right:0;top:0;background:#fff"><p style="margin:0;height:60px">Cookies?</p></div>`);
    page('late.html', text(`${url}/font`, 'none')); page('ready.html', text('/brand/fonts/SpaceGrotesk-Variable-latin.woff2', 'Kit'));
    try {
      list([{ id: 'data', url: 'shop/data.html', size: [300, 200], steps: [{ click: '#load' }] }, { id: 'late', url: 'shop/late.html', select: 'p', steps: [{ click: 'button' }] }, { id: 'ready', url: 'shop/ready.html', select: 'p' }, { id: 'without', url: 'shop/late.html', select: 'p' }]);
      await shoot(film(r)); const bytes = (id: string) => readFileSync(join(r.dir, 'assets', `${id}.png`));
      assert.equal(hex(photo('data').at(290, 190)), ACCENT); assert.ok(bytes('late').equals(bytes('ready')), 'the late font is there'); assert.ok(!bytes('late').equals(bytes('without')));
      list([{ id: 'buy', url: 'shop/data.html', steps: [{ click: '#buy' }] }]); await assert.rejects(shoot(film(r), [], SOON), says('shot-step', /buy/, /step 1/, /cookies/, /on top/));
    } finally { slow.closeAllConnections(); slow.close(); }
  });

  it('says what is wrong, and then changes nothing', async t => {
    const { r, list } = await shop(t);
    const was = readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8'), files = readdirSync(join(r.dir, 'assets')).filter(f => f !== 'shots.json');
    const good = { id: 'good' }, wrong = (shot: object, code: string, ...parts: RegExp[]) => { list([good, { id: 'answer', ...shot }]); return assert.rejects(shoot(film(r), [], SOON), says(code, /answer/, ...parts)); };
    await wrong({ select: '#nope' }, 'shot-selector', /#nope/, /Kleiner Laden/); await wrong({ select: ':::' }, 'shot-selector', /:::/);
    await wrong({ steps: [{ type: 'geheim', into: '#secret' }] }, 'shot-secret', /password/i); await wrong({ steps: [{ type: 'x', into: 'button' }] }, 'shot-step', /button/); await wrong({ steps: [{ press: 'Entr' }] }, 'shot-step', /Entr/);
    await wrong({ url: 'shop/nix.html' }, 'shot-url', /shop\/nix\.html/); await wrong({ url: '../shop' }, 'shot-url'); await wrong({ url: '/etc/hosts' }, 'shot-url'); await wrong({ url: 'file:///etc/hosts' }, 'shot-url'); await wrong({ url: 'https://eva:geheim@example.org/' }, 'shot-secret', /password/i);
    await wrong({ clip: [700, 500, 200, 200] }, 'bad-shots', /clip/, /800 x 600/); await wrong({ clip: [0, 0, 10, 10], select: 'p' }, 'bad-shots', /select.*clip/); await wrong({ clip: [0, 0, 10.5, 10] }, 'bad-shots', /clip/, /whole pixels/); await wrong({ size: [0, 600] }, 'bad-shots', /size/); await wrong({ scale: 9 }, 'bad-shots', /scale/); await wrong({ scale: 1.5 }, 'bad-shots', /whole number/);
    await wrong({ selector: 'p' }, 'bad-shots', /selector/, /select/); await wrong({ steps: [{ klick: 'p' }] }, 'bad-shots', /klick/, /click/); await wrong({ steps: [{ wait: 500 }] }, 'bad-shots', /wait/, /seconds/);
    await wrong({ steps: { click: 'p' } }, 'bad-shots', /"steps"/, /list/); await wrong({ steps: [null] }, 'bad-shots', /step 1 is null/); await wrong({ select: 5 }, 'bad-shots', /"select"/); await wrong({ select: '' }, 'bad-shots', /"select"/); await wrong({ clip: null }, 'bad-shots', /"clip"/); await wrong({ product: 'yes' }, 'bad-shots', /"product"/, /true or false/);
    for (const fact of [5, '', [], ['F1', ''], null]) await wrong({ fact }, 'bad-shots', /"fact"/, /"none"/); for (const hide of ['p', [], [''], [5]]) await wrong({ hide }, 'bad-shots', /"hide"/, /list/);
    for (const [text, ...parts] of [['null', /"shots"/], ['[]', /no list/], ['{ "shots": [] }', /is empty/, /"url"/], ['{ "shots": ["x"] }', /shot 1/, /"url"/], ['{ "shots": [{ "id": 5 }] }', /"id"/], ['{ "biuld": {}, "shots": [{ "id": "x" }] }', /"biuld"/, /build/]] as [string, ...RegExp[]][]) {
      writeFileSync(join(r.dir, 'assets', 'shots.json'), text); await assert.rejects(shoot(film(r)), says('bad-shots', ...parts), text);
    }
    await wrong({ size: [4000, 3000], scale: 6 }, 'shot-size', /24000 x 18000/, /"scale"/);         // the browser hands out an empty picture then
    list([good, { ...good }]); await assert.rejects(shoot(film(r)), says('bad-shots', /good/, /twice/)); list([{ id: '../x' }]); await assert.rejects(shoot(film(r)), says('bad-shots', /\.\.\/x/));
    list([good]); await assert.rejects(shoot(film(r), ['nope']), says('no-shot', /nope/, /good/));
    unlinkSync(join(r.dir, 'assets', 'shots.json')); await assert.rejects(shoot(film(r)), (e: StudioError) => e.code === 'no-shots' && /shots\.json/.test(e.message) && /make-film\/photos\.md/.test(e.fix!));
    assert.equal(readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8'), was); assert.deepEqual(readdirSync(join(r.dir, 'assets')), files);
  });

  it('hands out only the folder of the page and the brand kit', async t => {
    const { r } = await shop(t);
    writeFileSync(join(r.root, 'shop', '.env'), 'x'); try { symlinkSync(join(r.dir, 'script.json'), join(r.root, 'shop', 'link.json')); } catch { /* Windows allows links only to administrators */ }
    const web = await serveFolder(r.root, join(r.root, 'shop')), get = (path: string, host = '127.0.0.1') => new Promise<[number, string]>((ok, bad) => { request(`${web.url}/`, { path, headers: { host } }, a => { a.resume(); ok([a.statusCode!, a.headers['content-type'] ?? '']); }).on('error', bad).end(); });
    try {
      for (const path of ['/index.html?a=1', '/', '/?view=1']) assert.deepEqual(await get(path), [200, 'text/html; charset=utf-8'], path);
      assert.deepEqual(await get('/brand/fonts/Inter-Variable-latin.woff2'), [200, 'font/woff2']);
      for (const path of ['/projects/mini/script.json', '/../projects/mini/script.json', '/%2e%2e/projects/mini/script.json', '/..%2fprojects/mini/script.json', '/..%5cprojects/mini/script.json', '/brand/../projects/mini/script.json', '/brand/%2e%2e/projects/mini/script.json', '/brand', '/.env', '/link.json', '/nix.js', '/%', '/index.html%00']) assert.equal((await get(path))[0], 404, path);
      assert.equal((await get('/index.html', 'localhost:4400'))[0], 200); for (const name of ['evil.example', '192.168.1.20', '127.0.0.1.evil.example']) assert.equal((await get('/index.html', name))[0], 403, name);   // a page from the web can give this computer a name of its own
      assert.match(web.url, /^http:\/\/127\.0\.0\.1:/);
    } finally { await web.close(); }
  });
});

describe('pictures: a page from the web', () => {
  it('is opened with the sandbox of the browser, and where there is none the studio says so', async t => {
    const r = await own(t), launch = chromium.launch.bind(chromium), asked: (boolean | undefined)[] = []; let allowed = true, missing = false;
    t.mock.method(chromium, 'launch', (o: LaunchOptions) => {
      asked.push(o.chromiumSandbox); if (missing) throw new Error("browserType.launch: Executable doesn't exist at /nowhere"); if (o.chromiumSandbox && !allowed) throw new Error('browserType.launch: Running as root without --no-sandbox is not supported.');
      return launch({ ...o, chromiumSandbox: false });                               // the computer that runs this test may not allow one
    });
    const web = createServer((_, a) => { a.writeHead(200, { 'content-type': 'text/html' }).end('<title>x</title><p>Preis 40'); }); await new Promise<void>(f => { web.listen(0, '127.0.0.1', f); }); t.after(() => { web.close(); });
    mkdirSync(join(r.root, 'shop')); writeFileSync(join(r.root, 'shop', 'index.html'), '<title>x</title><p>Kaufen'); const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/`;
    let n = 0; const run = async (...urls: string[]) => { asked.length = 0; writeFileSync(join(r.dir, 'assets', 'shots.json'), JSON.stringify({ version: 1, shots: urls.map(url => ({ id: `s${++n}`, url, size: [200, 100], scale: 1 })) })); return (await shoot(film(r))).map(a => a.warn); };        // each photo is new, because comparing it with an old one takes a browser as well
    assert.deepEqual(await run('shop'), [undefined]); assert.deepEqual(asked, [false], 'own files as before'); assert.deepEqual(await run(url, 'shop', url), [undefined, undefined, undefined]); assert.deepEqual(asked, [true, false], 'one browser of each kind is enough');
    allowed = false; const [first, own_, last] = await run(url, 'shop', url); assert.match(first!, /^[^.]*sandbox[^.]*\.$/, 'one sentence'); assert.deepEqual([own_, last], [undefined, first]); assert.ok(existsSync(join(r.dir, 'assets', `s${n}.png`))); assert.ok(!readFileSync(join(r.dir, 'assets', 'assets.json'), 'utf8').includes('sandbox'), 'that is no part of the photo');
    missing = true; await assert.rejects(run(url), says('no-browser', /missing/, /npx studio setup/));
  });
});

describe('pictures: afterwards', () => {
  it('leaves no browser and no server behind', async t => {
    const r = await own(t), running = () => process.getActiveResourcesInfo().filter(x => /^(ProcessWrap|TCPServerWrap|TCPSocketWrap)$/.test(x)).length;
    const nothing = async (when: string) => { for (let i = 0; running() && i < 40; i++) await new Promise(f => setTimeout(f, 50)); assert.equal(running(), 0, when); }; await nothing('from the tests before');          // a server that was closed is gone a moment later
    await withStage(film(r), { lang: 'de', format: 'tall', width: 100 }, async () => { assert.ok(running() >= 1, 'this test can see a browser'); });
    await see(r, { scene: 's01', sheet: true }); await drawStills(film(r), { format: 'tall' }); change<Edit>(join(r.dir, 'edit.json'), e => { e.moves[0]!.tall.x += 9; }); await drawStills(film(r), { format: 'tall' }); await nothing('after success');
    scene(r, 's02', 'k.nothing.here();'); await assert.rejects(see(r, { sheet: true })); await assert.rejects(drawStills(film(r), {})); await nothing('after an error');
    mkdirSync(join(r.root, 'shop')); writeFileSync(join(r.root, 'shop', 'index.html'), '<title>x</title>'); writeFileSync(join(r.dir, 'assets', 'shots.json'), JSON.stringify({ version: 1, shots: [{ id: 'a', url: 'shop', size: [200, 200], scale: 1, steps: [{ click: 'text=Kaufen' }] }] }));
    await assert.rejects(shoot(film(r), [], SOON), says('shot-selector', /text=Kaufen/, /shows "x"/)); await nothing('after a photo that failed');
    writeFileSync(join(r.root, 'shop', 'index.html'), '<title>x</title><p>Kaufen</p><script>setTimeout(() => { while (true) {} }, 700)</script>'); await assert.rejects(shoot(film(r), [], { ...SOON, page: 5000, stuck: 8000 }), says('shot-page', /answer any more/)); await nothing('after a page that hangs');
  });
});
