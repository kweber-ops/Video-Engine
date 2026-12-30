// Looking at a film: which differences between two pictures count, a stretch of a film picture by picture, and the pictures of a file that is finished.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join, parse } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';
import type { Page } from 'playwright-core';
import { parseArgs } from '../cli/args.ts';
import { checked } from '../commands/fields.ts';
import { runCommand } from '../commands/index.ts';
import { look as command } from '../commands/picture.ts';
import type { Script } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import type { StudioError } from '../project/paths.ts';
import { readProject } from '../project/read.ts';
import { openBrowser } from '../render/browser.ts';
import { exportFilm, framesOf } from '../render/export.ts';
import { look, secondsOf, type LookOptions } from '../render/look.ts';
import { compare, grid, layout, type Difference, type Kind } from '../render/sheet.ts';
import { compareStill, drawStills, stillFile } from '../render/stills.ts';
import { run as program, tool } from '../setup/tools.ts';
import { change, hex, makeRoot, readPng, type TestRoot } from './helpers.ts';

const FONT = readFileSync(join(import.meta.dirname, 'fixtures/brand/fonts/Inter-Variable-latin.woff2'), 'base64');
const film = (r: TestRoot) => readProject(r.root, 'mini');
/** A film for one test. It goes away again, also when the test fails. */
const own = async (t: TestContext): Promise<TestRoot> => { const r = await makeRoot(); t.after(() => r.done()); return r; };
const says = (code: string, ...parts: RegExp[]) => (e: StudioError) => { assert.equal(e.code, code, e.message); for (const x of parts) assert.match(`${e.message}\n${e.fix ?? ''}`, x); return true; };
const run = (r: TestRoot, o: Record<string, unknown>) => runCommand('look', { film: 'mini', ...o }, { root: r.root, who: 'claude-code', say: () => {} });
const onPage = async <T>(use: (page: Page) => Promise<T>): Promise<T> => { const b = await openBrowser(); try { return await use(await b.newPage()); } finally { await b.close(); } };

describe('look: is it still the same picture', { concurrency: 2 }, () => {
  /** How a system draws the edges of its letters: spread to both sides, and darker or paler. */
  interface Edges { wide?: number; bold?: number }

  /** A still with letters, lines, cards and an icon, and one thing in it that is different. Runs in the browser, so it uses nothing from outside. */
  const draw = async ({ font, is, wide = 0, bold = 0 }: { font: string; is?: string } & Edges): Promise<string> => {
    if (!document.fonts.size) document.fonts.add(await new FontFace('Kit', `url(data:font/woff2;base64,${font})`, { weight: '100 900' }).load());
    const canvas = (w: number, h: number) => { const el = document.createElement('canvas'); el.width = w; el.height = h; return el.getContext('2d', { willReadFrequently: true })!; };
    const c = canvas(1080, 1920), on = (name: string, n: number) => (is === name ? n : 0);
    const box = (x: number, y: number, w: number, h: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
    const type = (text: string, x: number, y: number, size: number, weight: number, ink: number[]) => {
      const m = canvas(1080, size * 2); m.font = `${weight} ${size}px Kit`; m.fillText(text, x, size * 1.5);
      const img = m.getImageData(0, 0, 1080, size * 2), a = img.data.filter((_, i) => i % 4 === 3);
      a.forEach((v, i) => { const s = ((1 - 2 * wide) * v + wide * ((a[i - 1] ?? 0) + (a[i + 1] ?? 0))) / 255; img.data.set([...ink, Math.round(255 * (s + bold * s * (1 - s)))], i * 4); });
      m.putImageData(img, 0, 0); c.drawImage(m.canvas, 0, y - size * 1.5);
    };

    c.fillStyle = '#f5f7fa'; c.fillRect(0, 0, 1080, 1920);
    type(is === 'one letter' ? 'Durchsuchbor.' : is === 'another word' ? 'Auffindbar.' : 'Durchsuchbar.', 65, 300 + on('the headline 1 pixel lower', 1) + on('the headline 6 pixels lower', 6), 120, 600, [0, 26, 58]);
    type(is === 'a comma' ? 'Verträge Handbücher und Listen' : 'Verträge, Handbücher und Listen', 65, 400, 40, 500, [51, 65, 85]);
    if (is !== 'a line gone') box(65 + on('half a pixel', 0.5), 440 + on('a line 1 pixel lower', 1), 700, 2, 0, '#64748b');
    const x = on('half a pixel', 0.5) + on('a card 1 pixel to the right', 1) + on('a card 3 pixels to the right', 3);
    box(90 + x, 510, 900, 500, 28, is === 'another shade' ? '#fbfbfb' : '#ffffff'); if (is !== 'a hairline gone') box(140 + x, 640, 800, 1, 0, '#e2e8f0');
    box(140, 743, 120, 2, 0, is === 'a short line in another colour' ? '#1450e5' : '#94a3b8'); if (is !== 'a short pale line gone') box(300, 743, 120, 2, 0, '#d9dfe8');   // half of each lies above a multiple of 8, half below
    type('3 Monate zum Quartalsende', 140 + x, 720, 56, 600, [0, 26, 58]); box(160 + x, 870, 360, 100, 50, '#1450e5'); type('Fragen', 264 + x, 936, 46, 600, [255, 255, 255]);
    c.save(); c.translate(870, 900); c.rotate(on('an icon turned by 3 degrees', 3) * Math.PI / 180); c.scale(3, 3); c.translate(-12, -12); c.lineWidth = 1.7; c.strokeStyle = '#1450e5'; c.stroke(new Path2D('M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM3.5 6.5 12 13l8.5-6.5')); c.restore();
    box(0, 1100, 1080, 560, 0, '#0a1020'); type('Lokale KI.', 65, 1300, 160, 600, [255, 255, 255]); type('Auf eigenem Server in Deutschland', 65, 1420, 48, 500, [148, 163, 184]);
    if (is !== 'a footnote gone') type('Demo mit Beispieldaten', 65, 1790, 34, 500, [100, 116, 139]);
    if (is === 'noise') { const img = c.getImageData(0, 0, 1080, 1920); for (let i = 0; i < img.data.length; i++) if (i % 4 < 3) img.data[i]! += i % 7 % 3 - 1; c.putImageData(img, 0, 0); }
    return c.canvas.toDataURL('image/png').split(',')[1]!;
  };
  const drawn = (list: ({ is?: string } & Edges)[]): Promise<Buffer[]> => onPage(async page => { const out: Buffer[] = []; for (const x of list) out.push(Buffer.from(await page.evaluate(draw, { font: FONT, ...x }), 'base64')); return out; });
  const against = async (list: ({ is?: string } & Edges)[]): Promise<Difference[]> => { const [plain, ...rest] = await drawn([{}, ...list]); return compare(rest.map(x => [plain!, x])); };

  // The widest filter of Windows, the table that makes white letters bolder there, and the one that makes dark letters paler on a Mac.
  const SYSTEMS: Record<string, Edges> = { 'spread to the sides': { wide: 0.15 }, 'spread and bolder': { wide: 0.15, bold: 0.8 }, bolder: { bold: 0.8 }, paler: { bold: -0.8 } };

  it('letters that another system has drawn, and what nobody sees', async () => {
    const found = await against([...Object.values(SYSTEMS), { is: 'half a pixel' }, { is: 'noise' }]);
    [...Object.keys(SYSTEMS).map(x => `letters ${x}`), 'half a pixel', 'noise of one step'].forEach((name, i) => { const { share, same } = found[i]!; assert.ok(same && share < 0.0001, `${name}: ${JSON.stringify(found[i])}`); });
  });

  it('small changes that a person sees are another picture, on another system too', async () => {
    const large = ['another word', 'the headline 6 pixels lower', 'a card 3 pixels to the right'], there = ['a hairline gone', 'another shade', 'the headline 1 pixel lower'];
    const here = ['one letter', 'a comma', 'a line gone', 'a line 1 pixel lower', 'a short line in another colour', 'a short pale line gone', 'a card 1 pixel to the right', 'an icon turned by 3 degrees', 'a footnote gone', ...there, ...large], list = [...here, ...there];
    const found = await against(list.map((is, i) => ({ is, ...(i < here.length ? {} : SYSTEMS['spread and bolder']) })));
    found.forEach((x, i) => {
      const name = list[i]!; assert.equal(x.same, false, `${name}: ${JSON.stringify(x)}`);
      if (large.includes(name)) assert.ok(x.share > 0.005, `the check of the stills has to find this: ${name}: ${JSON.stringify(x)}`);
    });
  });

  it('an approved still stays when only another computer has drawn it', async t => {
    const r = await own(t), file = stillFile(film(r), 's01', 'tall'), draw = () => drawStills(film(r), { scene: 's01', format: 'tall' }); await draw();
    const other = Buffer.from(await onPage(page => page.evaluate(async data => {
      const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode(); const el = document.createElement('canvas'); el.width = img.width; el.height = img.height; const c = el.getContext('2d')!; c.drawImage(img, 0, 0);
      const to = c.getImageData(0, 0, el.width, el.height), from = to.data.slice(); to.data.forEach((v, i) => { to.data[i] = 0.7 * v + 0.15 * ((from[i - 4] ?? v) + (from[i + 4] ?? v)); });
      c.putImageData(to, 0, 0); return el.toDataURL('image/png').split(',')[1]!;
    }, readFileSync(file, 'base64'))), 'base64');
    writeFileSync(file, other); assert.ok((await compareStill(film(r), 's01', 'tall')).share < 0.0001); assert.deepEqual((await draw()).map(s => s.changed), [false]); assert.ok(readFileSync(file).equals(other), 'the approved file stays byte for byte');
  });
});

describe('look: a span of seconds', { concurrency: 2 }, () => {
  let r: TestRoot; before(async () => { r = await makeRoot(); }); after(() => r.done());
  const at = (list: LookOptions['at'], o: Partial<LookOptions> = {}) => secondsOf(filmFor(film(r), 'de'), { format: 'tall', lang: 'de', at: list, ...o }).map(t => +t.toFixed(2));

  it('shows every picture in between, or as many as fit, evenly chosen', () => {
    assert.deepEqual(at([[1, 1.2]]), [1, 1.03, 1.07, 1.1, 1.13, 1.17, 1.2]); assert.deepEqual(at([[0, 0]]), [0]); assert.deepEqual(at([[5.9, 6]]), [5.9, 5.93, 5.97], 'the last picture stands until the end');
    for (const [format, fit] of [['tall', 10], ['wide', 12]] as const) { const x = at([[0, 6]], { format }), gaps = x.slice(1).map((t, i) => t - x[i]!); assert.deepEqual([x.length, x[0], x.at(-1)], [fit, 0, 5.97]); assert.ok(Math.max(...gaps) - Math.min(...gaps) < .05, `${gaps}`); }
    const both = at([1.5, [4, 5]]); assert.deepEqual([both.length, both[0], both[1], both.at(-1)], [10, 1.5, 4, 5], 'all of it on one sheet'); assert.deepEqual(at([[0, 1], [4, 5]]).filter(t => t <= 1).length, 5);
  });
  // A finger is there for 0.4 s. Pictures at regular seconds miss it, and then nobody looks whether one sees the press.
  it('has a picture of every press, on the sheet of the film and of its scene', () => {
    const made = filmFor(film(r), 'de'), film2 = { ...made, effects: [...made.effects, { ...made.effects[0]!, id: 's01.tap', kind: 'clack' as const, at: 1.63 }] }, at = (o: Partial<LookOptions>) => secondsOf(film2, { format: 'tall', lang: 'de', ...o }).map(t => +t.toFixed(2));
    assert.deepEqual(at({}).filter(t => t > 1.4 && t < 2.1), [1.5, 1.78, 2]); const one = at({ scene: 's01', sheet: true }); assert.equal(one.length, 10); assert.ok(one.includes(1.77) || one.includes(1.8), `${one}`); assert.deepEqual([...one].sort((a, b) => a - b), one);
    assert.equal(at({ scene: 's02', sheet: true }).length, 10); assert.deepEqual(at({ scene: 's01' }), secondsOf(made, { format: 'tall', lang: 'de', scene: 's01' }).map(t => +t.toFixed(2)), 'the still stays the still');
  });
  it('says what is wrong with a span', () => {
    assert.throws(() => at([4, [6, 5], 2]), says('no-second', /6-5 runs backwards/, /a point and not a comma, for example 4\.6-5\.2/)); assert.throws(() => at([[5, 7]]), says('no-second', /no second 7/, /0 to 6 s/)); assert.throws(() => at([[2.5, 3.5]], { scene: 's02' }), says('no-second', /Second 2\.5 is not in scene s02/));
  });
  it('is one sheet, and it says how many pictures were left out', async t => {
    const q = await own(t), [one, ...more] = await look(film(q), { format: 'tall', lang: 'de', at: [[1, 2]] }), [all] = await look(film(q), { format: 'wide', lang: 'de', at: [[1, 1.2]] });
    assert.equal(more.length, 0); assert.match(basename(one!.path), /^film-tall-sheet-1\.00s-2\.00s-10-\w+\.(png|jpg)$/); assert.match(one!.caption, /10 of the 31 pictures from 1\.00 to 2\.00 s/); assert.match(all!.caption, /all 7 pictures from 1\.00 to 1\.20 s/);
  });
  it('can be typed and can be sent', async t => {
    const read = (...words: string[]) => checked(command, parseArgs(command, ['mini', ...words], r.root), r.root).at;
    for (const words of [['--at', '1.5,4.6-5.2'], ['--at', '1.5', '4.6-5.2'], ['--at=1.5,4.6-5.2']]) assert.deepEqual(read(...words), [1.5, '4.6-5.2'], words.join(' '));                       // PowerShell makes two words of it
    assert.deepEqual(read('--at', '4.6–5.2'), ['4.6–5.2'], 'a long dash, as some programs make it'); for (const bad of ['eins', '4-', '1-2-3', '-1-2']) assert.throws(() => read('--at', bad), says('invalid', /"at" is a list of numbers/));
    const tool = command.input['~standard'].jsonSchema.input({ target: 'draft-2020-12' }) as { properties: { at: { items: unknown } } }; assert.deepEqual(tool.properties.at.items, { type: ['number', 'string'] }, 'a tool may send both');
    const q = await own(t), sent = await run(q, { at: ['1-1.2'] }); assert.ok(sent.ok, sent.text); assert.equal(sent.pictures?.length, 1); assert.match(sent.text, /npx studio look mini --at 1-1\.2 --format wide/);
  });
});

// The guide sends people to the changes of scene to see whether something jumps. So the pictures say it as well.
it('at a change of scene it names what jumps, and in one scene what the checks name', async t => {
  const q = await own(t), code = (id: string) => join(q.dir, 'scenes', `${id}.js`), scene = (id: string, body: string) => writeFileSync(code(id), `export default { id: '${id}', draw(t, k) {\n    k.bg(k.color.paper); ${body}\n} };\n`);
  const card = (x: number, w = 880) => `k.card({ x: ${x}, y: 900, s: 1, r: 0, o: 1, age: 9 }, { w: ${w}, h: 500, fill: k.color.card }, () => k.put('screen', 0, 0, ${w}));`;
  scene('s01', card(540)); scene('s02', card(540)); const cuts = () => run(q, { cuts: true }), still = await cuts(); assert.ok(still.ok, still.text); assert.doesNotMatch(still.text, /Red in check/);
  scene('s02', card(556)); const jump = (await cuts()).text; assert.match(jump, /^Red in check 2: 3\.0 s: at the change to "[^"]+" .* jumps: 16 px to the right\.$/m); assert.match(jump, /^Fix: Let it begin in scenes\/s02\.js where scenes\/s01\.js ends/m);
  // What flies through the change is on its way and does not jump.
  scene('s01', card(540).replace('x: 540', 'x: 540 + 900 * (t - 3)')); scene('s02', card(540).replace('x: 540', 'x: 540 + 900 * (t - 3)')); assert.doesNotMatch((await cuts()).text, /Red in check/);
  // The headline stands too close to the card, once for a while and once for a moment, exactly in one of the pictures of the sheet. Only the first one is a mistake, for the checks as well.
  const near = async (from: number, to: number) => { scene('s01', card(540)); scene('s02', `${card(540)} k.type('ask', { x: 540, y: t > ${from} && t < ${to} ? 612 : 300, s: 1, r: 0, o: 1, age: 9 }, { size: 60, flat: true, color: k.color.ink });`); return (await run(q, { scene: 's02', sheet: true })).text; };
  assert.match(await near(4.05, 4.95), /^(Red in check 8|Not red, but look): .* px between "Per Frage durchsuchbar\."/m); assert.doesNotMatch(await near(4.25, 4.35), /px between "Per Frage/);
});

it('what the scenes share goes along with every one of them', async t => {
  const q = await own(t), write = (id: string, code: string) => { const file = join(q.dir, 'scenes', `${id}.js`); writeFileSync(file, `export default { id: '${id}', draw(t, k) {\n${code}\n} };\n`); return file; };
  const shared = write('shared', "return { ground: () => k.bg(k.color.accent), line: () =>\n  k.pointer([[100, 200], [500, 200]], 1, 6, k.color.accent2) };"); write('s01', 'k.shared.ground(); k.shared.line();'); write('s02', 'k.nothing();');
  const p = { ...film(q), scenes: { ...film(q).scenes, shared } }, [still] = await drawStills(p, { scene: 's01', format: 'tall' }); assert.equal(hex(readPng(readFileSync(still!.file)).at(5, 5)), '#1450e5', 'and the broken scene hides nothing');
  const [one] = await look(p, { format: 'tall', lang: 'de', at: [1], mode: 'page' }); assert.deepEqual(one!.left, ['scenes/shared.js (line 3)']);
});

describe('look: out of the exported MP4', () => {
  // Every colour is another one: blue until 1.5 s, then dark, and white in the second scene.
  const COLORS = "k.bg(t < 1.5 ? k.color.accent : k.color.night);", ACCENT = '#1450e5', NIGHT = '#0a1020', WHITE = '#ffffff';
  const scene = (id: string, code: string) => writeFileSync(join(r.dir, 'scenes', `${id}.js`), `export default { id: '${id}', draw(t, k) { ${code} } };\n`);
  /** The mean colour around a point, whatever kind of file it is. */
  const near = async (file: string, x: number, y: number, want: string, what: string) => { const { out } = await program(tool('ffmpeg'), ['-loglevel', 'error', '-i', file, '-vf', `format=rgb24,crop=16:16:${x - 8}:${y - 8},scale=1:1:flags=area`, '-f', 'rawvideo', '-']); assert.equal(out.length, 3); assert.ok([1, 3, 5].every((at, i) => Math.abs(out[i]! - parseInt(want.slice(at, at + 2), 16)) <= 3), `${what}: ${hex([out[0]!, out[1]!, out[2]!])} and not ${want}`); };
  /** Where the pictures stand on a sheet, and what belongs there. */
  const onSheet = async (file: string, kind: Kind, want: string[]) => { const { places } = layout(kind, grid(kind, 'tall'), '', want.map(() => ({ head: '', word: '', starts: '' }))); for (const [i, { at: [x, y, w, h] }] of places.entries()) await near(file, Math.round(x + w / 2), Math.round(y + h / 2), want[i]!, `picture ${i + 1}`); };
  const ask = (o: Record<string, unknown> = {}) => run(r, { draft: true, ...o });
  let r: TestRoot; before(async () => { r = await makeRoot(); scene('s01', COLORS); scene('s02', 'k.bg(k.color.card);'); }); after(() => r.done());

  it('says when there is none, and which command makes one', async () => {
    const no = await ask(); assert.equal(no.ok, false); assert.match(no.text, /There is no draft of "mini" yet \(tall, de\)\.[^]*Fix: npx studio export mini --format tall --lang de$/);
    await exportFilm(film(r), { format: 'tall', lang: 'de', ahead: true, say: () => {} });
    const other = await ask({ format: 'wide', lang: 'en' }); assert.equal(other.ok, false); assert.match(other.text, /no draft of "mini" yet \(wide, en\)\. There is one of tall, de\./); assert.match((await ask({ mode: 'page' })).text, /"draft" and "mode" do not go together/);
  });

  it('shows the picture that stands in the file at this second, in every way to look', async () => {
    const two = await ask({ at: [1.5, 1.47, 4] }); assert.ok(two.ok, two.text); assert.deepEqual(two.pictures!.map(x => parse(x.path).name), ['s01-tall-draft-1.50s', 's01-tall-draft-1.47s', 's02-tall-draft-4.00s']);
    for (const [i, c] of [NIGHT, ACCENT, WHITE].entries()) await near(two.pictures![i]!.path, 540, 960, c, `picture ${i + 1}`); assert.match(two.pictures![0]!.caption, /s01 "der Ort", tall, de, 1\.50 s, out of mini-tall-de-draft\.mp4/);
    assert.match(two.text, /^3 pictures of "mini", tall\.\nTaken from projects\/mini\/out\/mini-tall-de-draft\.mp4, exported on \d{4}-\d\d-\d\d \d\d:\d\d\.\n/); assert.doesNotMatch(two.text, /has changed/); assert.match(two.text, /npx studio look mini --at 1\.5,1\.47,4 --draft --format wide/);
    await onSheet((await ask({ cuts: true })).pictures![0]!.path, 'cuts', [NIGHT, WHITE]); await onSheet((await ask({ scene: 's01', sheet: true })).pictures![0]!.path, 'sheet', Array.from({ length: 10 }, (_, i) => (i < 5 ? ACCENT : NIGHT)));
    await onSheet((await ask({ at: ['1.47-1.5'] })).pictures![0]!.path, 'sheet', [ACCENT, NIGHT]);
    assert.equal((await ask()).pictures!.length, 2); const part = readPng(readFileSync((await ask({ at: [1], zoom: [100, 200, 300, 150] })).pictures![0]!.path)); assert.deepEqual([part.w, part.h], [300, 150], 'a part is a PNG, pixel by pixel');
  });

  it('takes as many pictures out of a film of three minutes as its sheets need, and each one is the right one', async () => {
    const file = join(r.root, 'long.mp4'), numbers = Array.from({ length: 360 }, (_, i) => i * 15);                  // every picture is one step lighter than the one before it, and after 200 it starts again
    await program(tool('ffmpeg'), ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=64x64:r=30:d=180,geq=lum=20+mod(N\\,200):cb=128:cr=128', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', file]);
    const light = (await framesOf(file, numbers)).map(x => readPng(x).at(32, 32)[0]);
    assert.deepEqual(numbers.filter((n, i) => Math.abs(light[i]! - (4 + n % 200) * 255 / 219) > 1), []);
  });

  it('stays with the file when the film goes on, and says so', async () => {
    scene('s01', 'k.bg(k.color.paper);'); change<Script>(join(r.dir, 'script.json'), s => { s.duration = 7; s.scenes[1]!.to = 7; });
    const old = await ask({ at: [1] }), now = await run(r, { at: [1] });
    await near(old.pictures![0]!.path, 540, 960, ACCENT, 'the file'); await near(now.pictures![0]!.path, 540, 960, '#f5f7fa', 'the film'); assert.notEqual(old.pictures![0]!.path, now.pictures![0]!.path);
    assert.match(old.text, /The film has changed since then[^]*npx studio export mini --format tall --lang de/); assert.doesNotMatch(now.text, /has changed/);
    assert.match((await ask({ at: [6.5] })).text, /There is no second 6\.5 in mini-tall-de-draft\.mp4\. It runs from 0 to 6 s\.\nFix: npx studio look mini --draft shows all of it/); assert.ok((await ask()).ok, 'the whole file, as long as it is');
    change<Script>(join(r.dir, 'script.json'), s => { s.duration = 9; s.scenes[1]!.to = 7; s.scenes.push({ id: 's03', name: 'neu', from: 7, to: 9, still: 1 }); }); assert.match((await ask({ scene: 's03' })).text, /mini-tall-de-draft\.mp4 has no picture at second 7\.00, it ends before/, 'a scene that came later');
  });

  it('shows nothing out of a file that is damaged or is another one', async () => {
    const file = join(r.dir, 'out', 'mini-tall-de-draft.mp4'), whole = readFileSync(file);
    for (const other of [whole.subarray(0, whole.length / 2), Buffer.alloc(0)]) { writeFileSync(file, other); const a = await ask({ at: [1] }); assert.equal(a.ok, false); assert.equal(a.text, 'mini-tall-de-draft.mp4 is not the file that was exported. It is damaged, or somebody has changed it.\nFix: npx studio export mini --format tall --lang de'); }
    writeFileSync(file, whole); assert.ok((await ask({ at: [1] })).ok);
  });
});
