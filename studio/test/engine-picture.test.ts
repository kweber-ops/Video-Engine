// The engine in a real browser.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { framed } from '../checks/frames.ts';
import { ICONS } from '../engine/icons.ts';
import { lerp, ratio, rgb } from '../engine/math.ts';
import { whereIs, type Box, type Seen, type SeenThing } from '../engine/seen.ts';
import type { Asset, Edit, Film, Format, Kit, Mode, Scene, Script, Words } from '../engine/types.ts';
import { filmFor, sceneUrls } from '../project/film.ts';
import { STUDIO_DIR, type StudioError } from '../project/paths.ts';
import { readProject } from '../project/read.ts';
import { openBrowser, withStage, type StagePage } from '../render/browser.ts';
import { startVite } from '../server/vite.ts';
import { change, hex, makeRoot, readPng, type TestRoot } from './helpers.ts';

let r: TestRoot;
before(async () => { r = await makeRoot(); });
after(() => r.done());
const stage = <T>(format: Format, use: (s: StagePage) => Promise<T>, o: { mode?: Mode; root?: string; width?: number; wait?: number } = {}) =>
  withStage(readProject(o.root ?? r.root, 'mini'), { lang: 'de', format, mode: o.mode ?? 'film', width: o.width ?? 540, ...(o.wait ? { wait: o.wait } : {}) }, ([s]) => use(s!));
const scene = (t: TestRoot, id: string, code: string) => writeFileSync(join(t.dir, 'scenes', `${id}.js`), `export default { id: '${id}', draw(t, k) {\n${code}\n} };\n`);
/** Puts another photo of 900 x 560 px in the place of "screen": this page. Its paragraphs are the words, and they know their colours. Every paragraph and every div with a colour of its own is a button, a field or a card. */
async function photo(t: TestRoot, html: string): Promise<void> {
  const browser = await openBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 560 } }); await page.setContent(`<style>*{margin:0}p{position:absolute;padding:20px;white-space:nowrap}</style>${html}`);
    const words = await page.evaluate(() => [...document.querySelectorAll('p')].map((p): Words => {
      const hex = (c: string) => `#${c.match(/\d+/g)!.slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('')}`, ground = (e: Element): string => { const c = getComputedStyle(e).backgroundColor; return c === 'rgba(0, 0, 0, 0)' && e !== p ? ground(e.parentElement!) : c; }, all: { text: string; at: [number, number, number, number]; colors: [string, string] }[] = [];
      for (const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); walk.nextNode();) { const x = walk.currentNode as Text, e = x.parentElement!; for (const m of x.data.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(x, m.index); r.setEnd(x, m.index + m[0].length); const b = r.getBoundingClientRect(); all.push({ text: m[0], at: [Math.floor(b.left), Math.floor(b.top), Math.ceil(b.width) + 1, Math.ceil(b.height)], colors: [hex(getComputedStyle(e).color), hex(ground(e))] }); } }
      const same = all.every(w => `${w.colors}` === `${all[0]?.colors}`); return { text: all.map(w => w.text).join(' '), at: all.map(w => w.at), colors: same ? all.slice(0, 1).map(w => w.colors) : all.map(w => w.colors) };
    }));
    const boxes = await page.evaluate(() => [...document.querySelectorAll('p, div')].filter(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height, parseFloat(getComputedStyle(e).borderTopLeftRadius)]; }));
    writeFileSync(join(t.dir, 'assets', 'screen.png'), await page.screenshot()); writeFileSync(join(t.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: words }, boxes: { screen: boxes } }));
  } finally { await browser.close(); }
}

describe('engine in the browser', { concurrency: 3 }, () => {
  for (const format of ['tall', 'wide'] as const) for (const mode of ['film', 'page'] as const) {
    it(`any order gives the same picture (${format}, ${mode})`, async () => {
      const o = await stage(format, s => s.order(40), { mode });
      assert.deepEqual(o, { same: 40, of: 40 });
    });
  }

  it('nothing leaks into the next picture', async () => {
    const q = await makeRoot(), draw = (extra: string) => scene(q, 's01', `k.bg(k.color.paper); k.type('place', { x: 540, y: 500 }, { size: 90, color: k.color.ink }); k.fill(100, 900, 300, 300, 20, k.color.accent); ${extra}`);
    draw(''); const clean = await stage('tall', s => s.png(1), { root: q.root });
    draw("const c = k.ctx; if (t < 1) { c.save(); c.lineCap = 'round'; c.letterSpacing = '9px'; c.globalAlpha = .3; c.filter = 'blur(4px)'; c.shadowBlur = 30; c.shadowColor = 'black'; c.textAlign = 'right'; c.translate(50, 50); c.beginPath(); c.rect(0, 0, 9, 9); c.clip(); c.globalCompositeOperation = 'xor'; }");
    const dirty = await stage('tall', async s => { await s.png(.5); return s.png(1); }, { root: q.root });
    assert.ok(clean.equals(dirty));
    await q.done();
  });

  it('what was drawn first does not move a later text', async () => {
    const q = await makeRoot(); scene(q, 's01', "k.bg(k.color.paper); if (t > .2) k.type('place', { x: 540, y: 500 }, { size: t < 1 ? 12 : 124, color: k.color.ink });");
    const alone = await stage('tall', s => s.png(2), { root: q.root, width: 1080 }), after = await stage('tall', async s => { await s.png(.5); return s.png(2); }, { root: q.root, width: 1080 });
    assert.ok(alone.equals(after), 'the export draws with several browsers, and each one begins somewhere else');
    await q.done();
  });

  it('draws text, card, picture and logo with the colours of the kit', async () => {
    const p = readPng(await stage('tall', s => s.png(2.9), { width: 1080 }));
    assert.equal(p.w, 1080); assert.equal(p.h, 1920); assert.equal(hex(p.at(10, 1900)), '#f5f7fa');
    assert.equal(hex(p.at(400, 1130)), '#1450e5');                                              // the button-like card "Verträge"
    const wide = readPng(await stage('wide', s => s.png(5.9), { width: 1920 }));
    assert.equal(wide.w, 1920); assert.equal(wide.h, 1080); assert.ok(wide.box(c => hex(c) === '#ffffff'), 'the white search field is there');
  });

  it('a group or a card that fades is one picture: its parts and its shadow do not shine through', async () => {
    const q = await makeRoot(), parts = "k.fill(-300, -200, 500, 400, 30, k.color.night); k.fill(-100, -100, 500, 300, 30, k.color.card); k.type('place', { x: 100, y: 0 }, { size: 60, color: k.color.ink });", card = '{ w: 700, h: 500, fill: k.color.card, r: 60, shadow: true }';
    const kinds: [string, (o: number) => string][] = [
      ['a group', o => `k.group({ x: 540, y: 900, r: 8, s: 1.2, o: ${o} }, () => { ${parts} });`],
      ['a card', o => `k.card({ x: 540, y: 900, r: -5, s: 1.1, o: ${o} }, ${card}, () => k.put('screen', 0, 0, 640, { crop: [0.1, 0.1, 0.8, 0.8], soft: 60 }));`],
      ['one inside of the other', o => `k.card({ x: 540, y: 900, r: 0, s: 1, o: ${o} }, ${card}, () => k.group({ x: 0, y: 0, r: 0, s: 1, o: 0.6 }, () => { ${parts} }));`],
      ['past the kit, with the canvas from outside', o => `const c = k.ctx; k.group({ x: 540, y: 900, r: 0, s: 1, o: ${o} }, () => { ${parts} c.globalCompositeOperation = 'multiply'; c.fillStyle = k.color.accent2; c.fillRect(-350, -300, 300, 600); });`],
      ['in what a scene has made pale itself', o => `k.ctx.globalAlpha = ${o || 0.001}; k.group({ x: 540, y: 900, r: 0, s: 1, o: 1 }, () => { ${parts} });`],
    ];
    for (const [what, code] of kinds) for (const mode of ['film', 'page'] as const) {
      const at = async (o: number) => { scene(q, 's01', `k.bg(k.color.paper); k.fill(0, 700, k.W, 420, 0, k.color.accent2); ${mode === 'page' ? "k.card({ x: 540, y: 900, r: 0, s: 1, o: 1 }, { w: 1080, h: 1920, fill: k.color.paper, r: 0 }, () => { k.ctx.translate(-540, -900);" : '{'} ${code(o)} }${mode === 'page' ? ');' : ''}`); return readPng(await stage('tall', s => s.png(1), { root: q.root, mode, width: 360 })); };
      const [none, full, some] = [await at(0), await at(1), await at(0.4)]; let worst = 0, where = '', changed = 0;
      for (let y = 0; y < 640; y += 2) for (let x = 0; x < 360; x += 2) none.at(x, y).slice(0, 3).forEach((v, i) => { const want = lerp(v, full.at(x, y)[i]!, 0.4), off = Math.abs(some.at(x, y)[i]! - want); if (Math.abs(want - v) > 8) changed++; if (off > worst) { worst = off; where = `${x}, ${y}: ${some.at(x, y)} instead of ${want}`; } });
      assert.ok(changed > 2000, `${what}: ${changed}`); assert.ok(worst <= 4, `${what} (${mode}), at ${where}`);
    }
    // How opaque something is in the end stays known, however it is drawn.
    scene(q, 's01', `k.bg(k.color.paper); k.card({ x: 540, y: 900, o: 0.5 }, ${card}, () => { k.put('screen', 0, 0, 400, { o: 0.8 }); k.group({ x: 0, y: 0, o: 0.5 }, () => k.type('place', { x: 0, y: 0, o: 0.6 }, { size: 60, color: k.color.ink })); });`);
    const { things, texts } = await stage('tall', s => s.see(1), { root: q.root }); assert.deepEqual([...things, ...texts].map(x => x.o), [0.5, 0.4, 0.15]);
    // The last rest of a spring: what nobody can see any more leaves no line at the round corners of the card around it.
    const rest = async (o: number) => { scene(q, 's01', `k.bg(k.color.paper); k.card({ x: 540, y: 900, r: 3 }, ${card}, () => k.group({ x: 0, y: 0, o: ${o} }, () => k.fill(-350, -250, 700, 500, 0, k.color.night)));`); return stage('tall', s => s.png(1), { root: q.root, width: 1080 }); };
    assert.ok((await rest(0.004)).equals(await rest(0))); assert.ok(!(await rest(0.02)).equals(await rest(0)));
    await q.done();
  });

  it('the light around a shape only adds light, and grows and turns with the picture', async () => {
    const q = await makeRoot(), at = async (light: string, width = 540) => { scene(q, 's01', `k.bg(k.color.night); k.fill(300, 700, 480, 90, 0, k.color.accent2); ${light}`); return readPng(await stage('tall', s => s.png(1), { root: q.root, width })); };
    const same = (a: Awaited<ReturnType<typeof at>>, b: typeof a, by: number, what: string, times = 1) => { for (let y = 200; y < 700; y += 4) for (let x = 0; x < 540; x += 4) assert.ok(a.at(x, y).every((v, i) => Math.abs(v - b.at(x * times, y * times)[i]!) <= by), `${what}, at ${x}, ${y}: ${a.at(x, y)} and ${b.at(x * times, y * times)}`); };
    const dark = await at(''), lit = await at('k.glow(540, 900, 120, k.color.accent, 0.8, [400, 200, 40]);'), more = (x: number, y: number) => lit.at(x / 2, y / 2)[2] - dark.at(x / 2, y / 2)[2];
    for (let y = 0; y < 960; y += 3) for (let x = 0; x < 540; x += 3) assert.ok(lit.at(x, y).every((v, i) => v >= dark.at(x, y)[i]!), `darker at ${x}, ${y}`);
    assert.ok(more(540, 900) > 120 && more(540, 1010) > 60 && more(750, 900) > 60, 'bright on the shape and just beside it'); assert.ok(more(540, 1000 + 170) < 4 && more(740 + 170, 900) < 4, 'about 120 px beyond the shape it ends');
    same(lit, await at('k.group({ x: 540, y: 900, s: 2 }, () => k.glow(0, 0, 60, k.color.accent, 0.8, [200, 100, 20]));'), 3, 'twice as large'); same(lit, await at('k.group({ x: 540, y: 900, r: 90 }, () => k.glow(0, 0, 120, k.color.accent, 0.8, [200, 400, 40]));'), 3, 'turned');
    same(lit, await at('k.glow(540, 900, 120, k.color.accent, 0.8, [400, 200, 40]);', 1080), 4, 'on a canvas twice as large', 2);
    await q.done();
  });

  it('an outline can draw itself, clockwise from the top left', async () => {
    const q = await makeRoot(), at = (extra: string) => { scene(q, 's01', `k.bg(k.color.paper); k.outline(200, 400, 600, 300, 60, k.color.accent, 20${extra});`); return stage('tall', s => s.png(1), { root: q.root, width: 1080 }); };
    const blue = (png: Buffer) => { const p = readPng(png); return [[500, 400], [800, 550], [500, 700], [200, 550]].map(([x, y]) => hex(p.at(x!, y!)) === '#1450e5'); };   // top, right, bottom, left
    const whole = await at('');
    assert.deepEqual(blue(whole), [true, true, true, true]); assert.ok(whole.equals(await at(', 1')));
    assert.deepEqual(blue(await at(', 0')), [false, false, false, false]); assert.deepEqual(blue(await at(', .45')), [true, true, false, false]); assert.deepEqual(blue(await at(', .97')), [true, true, true, true]);
    await q.done();
  });

  // The blue button of the test picture (900 x 560) goes from 681 to 860 and from 91 to 150.
  const photos = { screen: [{ text: 'Neue Anfrage →', at: [[681, 91, 60, 59], [741, 91, 119, 59], [840, 91, 10, 59]] }, { text: 'Liste aller Verträge', at: [[240, 190, 50, 20], [300, 190, 50, 20], [240, 215, 90, 20]] }, { text: 'Anfrage', at: [[10, 10, 50, 20]] }] };
  const read = (q: TestRoot) => writeFileSync(join(q.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos }));

  it('a photo knows where its words stand, no matter how it lies in the picture', async () => {
    const q = await makeRoot(); read(q); const near = (a: number[], b: number[], much = 4) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) <= much, `${a} is not ${b}`));
    for (const [put, box] of [
      ['540, 800, 900', [771, 611, 950, 670]], ['540, 800, 450', [655.5, 705.5, 745, 735]], ['400, 300, 900, { crop: [0.5, 0, 0.5, 0.5] }', [412, 202, 770, 320]], ['540, 800, 900, { s: 0.5, radius: 40 }', [655.5, 705.5, 745, 735]],
    ] as [string, number[]][]) {
      scene(q, 's01', `k.bg(k.color.paper); const photo = k.put('screen', ${put}); if (t > 1) k.fill(...photo.box('neue anfrage'), 0, k.color.ink); if (t > 2) k.fill(...photo.box(['Neue', 'Anfrage#1'], 12), 0, k.color.accent2); if (t > 3) k.fill(...photo.box('Anfrage#2'), 0, k.color.accent);`);
      await stage('tall', async s => {
        const [bare, filled, wide] = [readPng(await s.png(.5)), readPng(await s.png(1.5)), readPng(await s.png(2.5))], button = bare.box(c => hex(c) === '#1450e5')!;
        near(button, box); assert.ok(!filled.box(c => hex(c) === '#1450e5'), `${put}: something of the button is left`);
        near(wide.box(c => hex(c) === '#5c8dff')!, [box[0]! - 12, box[1]! - 12, box[2]! + 12, box[3]! + 12]);
      }, { root: q.root, width: 1080 });
    }
    scene(q, 's01', "k.bg(k.color.paper); k.group({ x: 540, y: 800, s: 1 }, () => { const photo = k.put('screen', 0, 0, 900, { r: 90 }); if (t > 1) k.fill(...photo.box('Neue Anfrage'), 0, k.color.ink); });");
    await stage('tall', async s => { const button = readPng(await s.png(.5)).box(c => hex(c) === '#1450e5')!; near(button, [670, 1031, 729, 1210]); assert.ok(!readPng(await s.png(1.5)).box(c => hex(c) === '#1450e5')); }, { root: q.root, width: 1080 });
    await q.done();
  });

  it('a sign that is asked for at the beginning or the end comes along, if it stands right beside these words', async () => {
    const q = await makeRoot(), a = readProject(q.root, 'mini').assets.find(x => x.id === 'screen')!, text = (text: string, ...at: number[][]) => ({ text, at });
    writeFileSync(join(q.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: [
      text('siehe – § 8 Vergütung → ·', [20, 100, 50, 20], [76, 100, 10, 20], [100, 100, 12, 20], [118, 100, 10, 20], [134, 100, 90, 20], [230, 100, 20, 20], [300, 100, 8, 20]),
      text('siehe § 9 Haftung', [600, 100, 50, 20], [656, 100, 12, 20], [600, 130, 10, 20], [616, 130, 80, 20]),
    ] } }));
    const at = async (words: string) => { scene(q, 's01', `k.bg(k.color.paper); const photo = k.put('screen', ${a.w / 2}, ${a.h / 2}, ${a.w}); k.fill(...photo.box(${JSON.stringify(words)}), 0, k.color.accent2);`); return stage('tall', async s => readPng(await s.png(1)).box(c => hex(c) === '#5c8dff'), { root: q.root, width: 1080 }); };
    for (const [words, box] of [
      ['§ 8 Vergütung', [100, 100, 224, 120]], ['8 Vergütung →', [118, 100, 250, 120]], ['– § 8', [76, 100, 128, 120]], ['8 Vergütung', [118, 100, 224, 120]], ['• 8 Vergütung', [118, 100, 224, 120]], ['Vergütung → ·', [134, 100, 250, 120]],          // another sign, and one that stands somewhere else
      ['§ 9 Haftung', [600, 130, 696, 150]],                                       // it stands at the end of the row above
    ] as [string, number[]][]) assert.deepEqual(await at(words), box, words);
    scene(q, 's01', "k.bg(k.color.paper); k.rows('screen', '§ 8 Vergütung', 540, 700, 248, 400);"); assert.deepEqual((await stage('tall', s => s.see(1), { root: q.root })).things[0]!.box.map(Math.round), [416, 680, 664, 720]);
    await q.done();
  });

  it('cuts out the part of a photo that holds these words', async () => {
    const q = await makeRoot(); read(q); let at: number[] = [];
    const crop = async (words: string, w = 600, h = 400, margin = '') => {
      scene(q, 's01', `k.bg(k.color.paper); const c = k.crop('screen', ${words}, ${w}, ${h}${margin && `, ${margin}`}); k.put('screen', ${w / 2}, ${h / 2}, ${w}, { crop: c });`);
      return stage('tall', async s => { const seen = await s.see(1), x = seen.things.find(y => y.kind === 'picture')!; at = x.whole!; return x.box.map(Math.round); }, { root: q.root, width: 1080 });
    };
    /** How large the photo is drawn, and where the words of the button come to lie. */
    const words = () => { const z = (at[2]! - at[0]!) / 900; return { z: +z.toFixed(3), box: [at[0]! + 681 * z, at[1]! + 91 * z, at[0]! + 860 * z, at[1]! + 150 * z].map(Math.round) }; };
    assert.deepEqual(await crop("['Neue Anfrage', 'Verträge']"), [0, 0, 600, 400], 'it fills the shape that was asked for');
    const both = words(); assert.ok(both.z > 0.8 && both.z < 1 && both.box[0]! >= 40 && both.box[2]! <= 570, JSON.stringify(both));
    assert.deepEqual(await crop("'Neue Anfrage'", 600, 400), [0, 0, 600, 400]); assert.equal(words().z, 1, 'never larger than the photo is, or it gets soft'); assert.ok(words().box[0]! >= 0 && words().box[2]! <= 600);
    await crop("'Neue Anfrage'", 150, 100, '10'); assert.equal(words().z, +(130 / 179).toFixed(3)); assert.deepEqual([words().box[0], words().box[2]], [10, 140]);
    await crop('[]', 600, 400); assert.equal(words().z, +(400 / 560).toFixed(3), 'without words as much as fits into the shape'); assert.equal(Math.round(at[1]!), 0);
    await q.done();
  });

  // The search field of a program is one long row. In a tall film nobody can read that, so its real words come in several rows, and can be typed.
  it('draws words of a photo in rows, as large as they fit, and types them', async () => {
    const q = await makeRoot(); read(q); const blue = (x: { png: ReturnType<typeof readPng> }) => x.png.box(c => hex(c) === '#1450e5'), near = (x: number[] | null, y: number[], much = 4) => assert.ok(x?.every((v, i) => Math.abs(v - y[i]!) <= much), `${x} is not ${y}`);
    const at = async (s: StagePage, t: number) => { const seen = await s.see(t); return { png: readPng(await s.png(t)), seen, boxes: seen.things.map(x => x.box.map(Math.round)) }; };
    // "Neue Anfrage" is 179 x 59 px in the photo. An area of 358 x 400 px around 540, 700 lets it become twice as large, and it stands in the middle.
    scene(q, 's01', "k.bg(k.color.paper); k.rows('screen', 'neue Anfrage', 540, 700, 358, 400, t < 1 ? 0 : t < 2 ? 0.5 : 1);");
    await stage('tall', async s => {
      const [none, half, all] = [await at(s, 0.5), await at(s, 1.5), await at(s, 2.5)];
      near(blue(all), [361, 641, 719, 759]); assert.deepEqual(all.boxes, [[361, 641, 719, 759]]); assert.deepEqual(all.seen.news, []); assert.equal(blue(none), null);
      assert.equal(half.boxes.length, 1); const to = half.boxes[0]![2]!; assert.ok(to > 500 && to < 570, `${to}`); assert.ok(half.seen.news.some(n => n.steady), 'typing is something new all the time'); assert.ok(blue(half)![2]! > to && blue(half)![2]! < to + 20, 'the mark where the next letter comes');
    }, { root: q.root, width: 1080 });
    // Narrow letters take less room than wide ones: no letter is cut in half while the row is typed.
    writeFileSync(join(q.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: [{ text: 'iiiii MMMMM', at: [[681, 91, 40, 59], [735, 91, 125, 59]] }] } }));
    scene(q, 's01', "k.bg(k.color.paper); k.rows('screen', 'iiiii MMMMM', 540, 700, 358, 400, t < 1 ? 5 / 11 : 8 / 11);");
    await stage('tall', async s => { const [narrow, wide] = [(await at(s, 0.5)).boxes[0]![2]!, (await at(s, 1.5)).boxes[0]![2]!]; assert.ok(narrow > 400 && narrow < 460, `${narrow}`); assert.ok(wide > 535 && wide < 580, `${wide}`); }, { root: q.root, width: 1080 }); read(q);
    // Two rows have the same size and begin at the same edge. The higher and wider one decides, 12 % of a row lies between them, and the first one is typed first.
    scene(q, 's01', "k.bg(k.color.paper); k.rows('screen', ['Neue', 'Anfrage#1'], 540, 700, 1000, 250, t < 1 ? 0.2 : 1);");
    await stage('tall', async s => {
      const [begin, all] = [await at(s, 0.5), await at(s, 1.5)]; assert.equal(all.boxes.length, 2); const [one, two] = all.boxes as [number[], number[]];
      assert.equal(one[0], 40); assert.equal(two[0], 40); assert.equal(two[1]! - one[1]!, Math.round((one[3]! - one[1]!) * 1.12)); assert.ok(Math.abs(one[1]! + two[3]! - 1400) <= 2 && two[3]! - one[1]! <= 250); assert.equal(begin.boxes.length, 1); assert.ok(begin.boxes[0]![2]! < one[2]!);
    }, { root: q.root, width: 1080 });
    scene(q, 's01', "k.bg(k.color.paper); k.rows('screen', 'Neue Aufträge', 540, 700, 400, 100, 0);"); await assert.rejects(stage('tall', s => s.png(1), { root: q.root }), (e: StudioError) => e.code === 'words-unknown' && /"Neue Aufträge"/.test(e.message));
    await q.done();
  });

  it('the air around words does not reach into the words beside them', async () => {
    const q = await makeRoot(), a = readProject(q.root, 'mini').assets.find(x => x.id === 'screen')!, words = { screen: [{ text: 'Vertrag Seite 4 von 9', at: [[100, 100, 80, 20], [190, 100, 50, 20], [246, 100, 10, 20], [276, 100, 30, 20], [312, 100, 10, 20]] }, { text: 'Halle 3', at: [[150, 74, 100, 20], [260, 74, 20, 20]] }, { text: 'weit weg', at: [[600, 126, 40, 20], [650, 126, 40, 20]] }, { text: 'Name.pdf', at: [[600, 180, 90, 40]] }, { text: 'Seite 7', at: [[600, 236, 50, 40], [660, 236, 20, 40]] }] };
    writeFileSync(join(q.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: words }));
    // The photo is drawn as large as it is, with its left upper corner at 100, 400.
    scene(q, 's01', `k.bg(k.color.paper); const photo = k.put('screen', ${100 + a.w / 2}, ${400 + a.h / 2}, ${a.w}); k.fill(...photo.box('Seite 4', 14), 0, k.color.accent2);`);
    await stage('tall', async s => assert.deepEqual(readPng(await s.png(1)).box(c => hex(c) === '#5c8dff'), [285, 497, 365, 534], 'half of what is free to the left (10) and above (6), all but 11 px of what is free to the right (20), and everything below'), { root: q.root, width: 1080 });
    // Where there is room for a frame check 8 has nothing against it. Between the boxes of these two lines are only 16 px, but the letters of the lower one begin 6 px further down.
    scene(q, 's01', `k.bg(k.color.paper); const photo = k.put('screen', ${100 + a.w / 2}, ${400 + a.h / 2}, ${a.w}); k.outline(...photo.box('Seite 7', 14), 14, k.color.accent, 8, 1);`);
    const seen: Seen[] = []; await stage('tall', async s => { for (const t of [1, 1.1, 1.2, 1.3]) seen.push(await s.see(t)); }, { root: q.root, width: 1080 });
    assert.deepEqual(seen[0]!.frames[0]!.box.map(Math.round), [686, 631, 794, 690]); assert.deepEqual(framed(filmFor(readProject(q.root, 'mini'), 'de'), seen, 'tall').filter(x => x.key.startsWith('touch')), []);
    await q.done();
  });

  // The photo is one dark area, so that every pixel says how much of it is left there.
  it('a photo fades out where the crop cuts it off, and nowhere else', async () => {
    const q = await makeRoot(); await photo(q, '<body style="background:#101828">');
    const left = (p: ReturnType<typeof readPng>, x: number, y: number) => (245 - p.at(x, y)[0]) / (245 - 16), about = (a: number, b: number, by = 0.03) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);        // the paper is #f5f7fa
    const at = async (code: string, mode: Mode = 'film') => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', async s => { const png = await s.png(1), seen = await s.see(1); return { png, p: readPng(png), soft: seen.things.find(x => x.kind === 'picture')?.soft }; }, { root: q.root, width: 1080, mode }); };
    // Half of its width, as large as it is: from 315 to 765 and from 520 to 1080. Left and right are cut off, above and below the photo itself ends.
    const put = "k.put('screen', 540, 800, 450, { crop: [0.25, 0, 0.5, 1]", hard = await at(`${put} });`), { png, p, soft } = await at(`${put}, soft: 90 });`);
    assert.deepEqual(soft, [90, 0, 90, 0]); assert.equal(hard.soft, undefined);
    about(left(p, 315, 800), 0, 0.01); about(left(p, 337, 800), 0.16); about(left(p, 359, 800), 0.5); about(left(p, 382, 800), 0.84); about(left(p, 764, 800), 0, 0.01); about(left(p, 720, 800), 0.5);
    for (let x = 300; x < 780; x++) assert.ok(Math.abs(p.at(x, 800)[0] - p.at(x + 1, 800)[0]) <= 5, `an edge at ${x}`);
    for (let x = 405; x < 675; x++) for (const y of [519, 520, 521, 800, 1079, 1080]) assert.deepEqual(p.at(x, y), hard.p.at(x, y), `${x}, ${y}: only the edges change`);
    assert.deepEqual([p.at(540, 519), p.at(540, 520)].map(hex), ['#f5f7fa', '#101828']);
    assert.ok(png.equals((await at(`${put}, soft: 90 });`, 'page')).png), 'the page draws the same');
    // It turns and grows with the photo, its opacity counts once, and two edges never meet beyond the middle.
    const turned = await at(`${put}, soft: 90, r: 30 });`); for (const [d, want] of [[-223, 0], [-180, 0.5], [-130, 1], [0, 1], [180, 0.5]] as const) about(left(turned.p, Math.round(540 + d * Math.cos(Math.PI / 6)), Math.round(800 + d * Math.sin(Math.PI / 6))), want); assert.deepEqual(turned.soft, [90, 0, 90, 0]);
    const large = await at(`k.group({ x: 540, y: 800, s: 2 }, () => k.put('screen', 0, 0, 450, { crop: [0.25, 0, 0.5, 1], soft: 60, s: 1.5, o: 0.5 }));`); assert.deepEqual(large.soft, [180, 0, 180, 0]); about(left(large.p, 540, 800), 0.5); about(left((await at(`${put}, soft: 90, s: 0.5 });`)).p, 540 - 112 + 22, 800), 0.5);
    const narrow = await at(`${put}, soft: 900 });`); assert.deepEqual(narrow.soft, [225, 0, 225, 0]); about(left(narrow.p, 540, 800), 1);
    // A card may cut into the edge. What is left of it is what one sees.
    assert.deepEqual((await at("k.card({ x: 540, y: 800, s: 1, r: 0, o: 1, age: 1 }, { w: 400, h: 700, fill: k.color.card }, () => k.put('screen', 0, 0, 450, { crop: [0.25, 0, 0.5, 1], soft: 90 }));")).soft, [65, 0, 65, 0]);
    // On the way out of the whole photo the edge grows with what is cut off, so that nothing jumps.
    assert.deepEqual((await at("k.put('screen', 540, 800, 880, { crop: [10 / 900, 0, 880 / 900, 1], soft: 90 });")).soft!.map(Math.round), [30, 0, 30, 0]);
    // On a ground of the same colour nobody sees an edge at all.
    await photo(q, '<body style="background:#f5f7fa">'); const same = (await at(`${put}, soft: 90, r: 7 });`)).p; assert.equal(same.box(c => c.some((v, i) => Math.abs(v - [245, 247, 250][i]!) > 1)), null);
    await q.done();
  });

  // Type as programs show it: pale or coloured, on a white, a grey, a coloured and a dark ground, also where a channel of the ground is empty or full. The last two are as readable as they can be.
  const TYPE = [['Seite 4 · § 7', '#8a97a8', '#ffffff'], ['Seite 5 · hell', '#a9b2bd', '#e7ecf3'], ['Seite 6 · gelb', '#a08a3c', '#ffe27a'], ['Seite 7 · Nacht', '#5b6780', '#101828'], ['Seite 8 · blau', '#7d9df0', '#1450e5'], ['Seite 1 · Himmel', '#0068a8', '#00c0ff'],
    ['Seite 2 · Orange', '#f97316', '#ffffff'], ['Seite 3 · Knopf', '#ffc98a', '#ff7a00'], ['Seite 10 · rot', '#ef4444', '#101828'], ['Seite 11 · blass', '#eeeeee', '#ffffff'], ['Seite 9 · fett', '#101828', '#ffffff'], ['Seite 0 · weiß', '#ffffff', '#1450e5']] as const;
  const typeAt = (i: number) => [i < 6 ? 40 : 480, 10 + i % 6 * 90] as const, typeHtml = TYPE.map(([text, ink, ground], i) => `<p style="left:${typeAt(i)[0]}px;top:${typeAt(i)[1]}px;color:${ink};background:${ground};font:600 34px sans-serif">${text}</p>`).join('');

  it('makes pale words of a photo readable and leaves their ground as it is', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#dfe5ee">${typeHtml}`);
    const words = JSON.stringify(TYPE.map(x => x[0])), at = (code: string, mode: Mode = 'film') => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', async s => { const png = await s.png(1); return { png, p: readPng(png), seen: await s.see(1) }; }, { root: q.root, width: 1080, mode }); };
    // The photo stands as large as it is, from 90, 520.
    const plain = await at("k.put('screen', 540, 800, 900);"), strong = await at(`k.put('screen', 540, 800, 900).strong(${words});`), some = await at(`k.put('screen', 540, 800, 900).strong(${words}, 0.4);`);
    for (const [i, [text, ink, ground]] of TYPE.entries()) {
      const left = 90 + typeAt(i)[0], top = 520 + typeAt(i)[1], black = [0, 0, 0], dark = ratio(rgb(ink), black) < ratio(rgb(ground), black), most = ratio(dark ? black : [255, 255, 255], rgb(ground)), done = i > 9; let same = 0, best = 1, before = 1;
      for (let y = top; y < top + 75; y++) for (let x = left; x < left + 210; x++) {
        const [a, b, c] = [plain.p.at(x, y), strong.p.at(x, y), some.p.at(x, y)];
        if (hex(a) === ground || done) { same++; assert.equal(hex(b), hex(a), `${text}: ${x}, ${y}`); assert.equal(hex(c), hex(a), `${text}, on the way: ${x}, ${y}`); }
        else { before = Math.max(before, ratio(a, rgb(ground))); best = Math.max(best, ratio(b, rgb(ground))); assert.ok(a.every((v, i) => (dark ? b[i]! <= v : b[i]! >= v)), `${text}: ${a} became ${b}`); }
      }
      assert.ok(same > 8000, `${text}: ${same}`); if (!done) { assert.ok(before < 5, `${text}: ${before}`); assert.ok(best >= Math.min(7, most - 0.1) && best < 8, `${text}: ${best.toFixed(2)}:1 of ${most.toFixed(2)}:1`); }        // white is the most there is on orange and on this blue
    }
    assert.deepEqual(strong.seen.colors, plain.seen.colors, 'what it mixes with is no colour of the picture'); assert.ok(plain.png.equals((await at(`k.put('screen', 540, 800, 900).strong(${words}, 0);`)).png)); assert.ok(strong.png.equals((await at(`k.put('screen', 540, 800, 900).strong(${words}, 1);`, 'page')).png), 'the page draws the same');
    const row = async (code: string) => { const { p, seen } = await at(code); let most = 255; for (let y = 535; y < 615; y++) for (let x = 130; x < 420; x++) most = Math.min(most, p.at(x, y)[0]); return { most, boxes: seen.things[0]!.strong }; }, [half, whole] = [await row("k.put('screen', 540, 800, 900).strong('Seite 4', 0.5);"), await row("k.put('screen', 540, 800, 900).strong('Seite 4');")];
    assert.ok(half.most > whole.most + 20 && half.most < 138 - 20, `half of the way from 138 to ${whole.most}: ${half.most}`); assert.equal(half.boxes, undefined, 'not yet'); assert.equal(whole.boxes!.length, 2); assert.ok(whole.boxes!.every(([l, t, r, b]) => l > 140 && r < 300 && t >= 535 && b <= 615 && r > l), `${whole.boxes}`);
    // Only these words: the signs between them belong to them, the words beside them do not.
    const one = (await at("k.put('screen', 540, 800, 900).strong('4 § 7');")).p, box = [Infinity, -Infinity]; for (let y = 520; y < 1080; y++) for (let x = 90; x < 990; x++) if (hex(one.at(x, y)) !== hex(plain.p.at(x, y))) { box[0] = Math.min(box[0]!, x); box[1] = Math.max(box[1]!, x); }
    const [, four, , , seven] = JSON.parse(readFileSync(join(q.dir, 'assets', 'words.json'), 'utf8')).photos.screen[0].at as number[][]; assert.ok(box[0]! >= 90 + four![0]! - 4 && box[0]! < 90 + four![0]! + 6 && box[1]! <= 90 + seven![0]! + seven![2]! + 4 && box[1]! > 90 + seven![0]!, `${box}`);
    await q.done();
  });

  it('a ground that is not quite even stays as it is behind strong words', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#fff"><p style="left:40px;top:10px;color:#8a97a8;background:repeating-linear-gradient(90deg, #ffffff 0 6px, #fbfcfb 6px 8px, #fafafa 8px 10px) #ffffff;font:600 34px sans-serif">Seite 4</p>`);
    const at = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); k.put('screen', 540, 800, 900)${code};`); return readPng(await stage('tall', s => s.png(1), { root: q.root, width: 1080 })); }, plain = await at(''), strong = await at(".strong('Seite 4')"); let ground = 0, letters = 0;
    for (let y = 530; y < 605; y++) for (let x = 130; x < 340; x++) { const a = plain.at(x, y), b = strong.at(x, y); if (a.every(v => v >= 250)) { ground++; assert.equal(hex(b), hex(a), `${x}, ${y}`); } else if (b[0] < a[0] - 40) letters++; }
    assert.ok(ground > 8000 && letters > 300, `${ground}, ${letters}`); await q.done();
  });

  it('of a picture behind strong words only what is nearer to the letters changes, and not much', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#fff"><p style="left:40px;top:10px;color:#c9d2e2;background:repeating-linear-gradient(90deg, #7f9e64 0 20px, #5f7e44 20px 40px, #8cab71 40px 60px) #7f9e64;font:600 34px sans-serif">Anlage 2</p>`);
    const at = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); k.put('screen', 540, 800, 900)${code};`); return readPng(await stage('tall', s => s.png(1), { root: q.root, width: 1080 })); }, plain = await at(''), strong = await at(".strong('Anlage 2')"), most = new Map<string, number>(); let letters = 0;
    for (let y = 540; y < 600; y++) for (let x = 130; x < 340; x++) { const a = plain.at(x, y), b = strong.at(x, y); most.set(hex(a), Math.max(most.get(hex(a)) ?? 0, ...a.map((v, i) => Math.abs(b[i]! - v)))); if (hex(a) === '#c9d2e2' && b.every(v => v > 245)) letters++; }
    assert.deepEqual([most.get('#7f9e64'), most.get('#5f7e44')], [0, 0]); assert.ok(most.get('#8cab71')! < 25, `${most.get('#8cab71')}`); assert.ok(letters > 300, `${letters}`); await q.done();
  });

  it('strong words stay where they are: cut, scaled, turned, faded out and inside a card', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#ffffff">${typeHtml}`); const at = (code: string) => { scene(q, 's01', `k.bg('#ffffff'); ${code}`); return stage('tall', async s => { const png = await s.png(1); return { p: readPng(png), things: (await s.see(1)).things }; }, { root: q.root, width: 1080 }); };
    for (const [name, code, pale = 138] of [
      ['cut and larger', "P('screen', 540, 800, 900, { crop: [0, 0, 0.5, 0.5] })"], ['scaled', "P('screen', 540, 800, 900, { s: 0.7 })"], ['turned', "P('screen', 540, 800, 900, { r: -20, radius: 30 })"], ['faded out', "P('screen', 540, 800, 700, { crop: [0, 0, 0.7, 0.7], soft: 90 })"],
      ['inside a card', "k.card({ x: 540, y: 800, s: 1.1, r: 3, o: 1, age: 1 }, { w: 800, h: 500, fill: '#ffffff' }, () => P('screen', 60, 30, 900))"], ['half transparent', "P('screen', 540, 800, 900, { o: 0.5 })", 196],
    ] as [string, string, number?][]) {
      const [plain, strong] = [await at(code.replace('P(', 'k.put(')), await at(code.replace(/P\((.*?\}|[^()]*)\)/, "k.put($1).strong('Seite 4 § 7')"))]; let changed = 0, darkest = 255, lightest = 255;
      for (let y = 0; y < 1920; y += 1) for (let x = 0; x < 1080; x += 1) { const a = plain.p.at(x, y), b = strong.p.at(x, y); if (hex(a) === '#ffffff') assert.equal(hex(b), '#ffffff', `${name}: ${x}, ${y}`); else if (hex(a) !== hex(b)) { changed++; assert.ok(a[0] >= pale - 8 && b[0] <= a[0], `${name}: ${a} became ${b} at ${x}, ${y}`); darkest = Math.min(darkest, b[0]); lightest = Math.min(lightest, a[0]); } }
      assert.ok(changed > 300, `${name}: ${changed}`); assert.ok(darkest < lightest - 40, `${name}: ${lightest} became ${darkest}`);
    }
    await q.done();
  });

  it('words that are already strong do not get any stronger', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#dfe5ee">${typeHtml}`); const at = (code: string) => { scene(q, 's01', `k.bg(k.color.paper); const photo = k.put('screen', 540, 800, 900); ${code}`); return stage('tall', s => s.png(1), { root: q.root, width: 1080 }); };
    const [once, both, more] = [await at("photo.strong(['Seite 4', 'Seite 5'], 0.8);"), await at("photo.strong('Seite 4', 0.8); photo.strong('Seite 4', 0); photo.strong(['Seite 4', 'Seite 5'], 0.8); photo.strong('Seite 5', 0.5);"), await at("photo.strong(['Seite 4', 'Seite 5'], 0.8); photo.strong('Seite 4');")];
    assert.ok(once.equals(both)); assert.ok(!once.equals(more), 'who asks for more gets it'); await q.done();
  });

  it('words in rows can be found and made strong like those of a whole photo', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#ffffff">${typeHtml}`); const rows = "k.rows('screen', ['Seite 4', 'Seite 8 · blau', 'Seite 10'], 540, 800, 900, 700, t < 1 ? 0.4 : 1)";
    const at = async (code: string, t: number) => { scene(q, 's01', `k.bg('#ffffff'); ${code}`); return stage('tall', async s => ({ p: readPng(await s.png(t)), seen: await s.see(t) }), { root: q.root, width: 1080 }); }, dark = (p: ReturnType<typeof readPng>, [l, u, r, b]: number[]) => { let v = 255; for (let y = Math.ceil(u!); y < b!; y++) for (let x = Math.ceil(l!); x < r!; x++) v = Math.min(v, p.at(x, y)[0]); return v; };
    const plain = await at(`${rows};`, 1.5), strong = await at(`${rows}.strong('Seite 4');`, 1.5), [one, two, three] = plain.seen.things.map(x => x.box) as [Box, Box, Box];
    assert.ok(dark(plain.p, one) > 120 && dark(strong.p, one) < 100, `${dark(plain.p, one)} became ${dark(strong.p, one)}`); assert.deepEqual(strong.seen.things.map(x => x.strong?.length), [2, undefined, undefined]); assert.equal(dark(strong.p, three), dark(plain.p, three), 'the other rows stay');
    const some = [await at(`${rows};`, 0.5), await at(`${rows}.strong(['Seite 4', 'Seite 8', 'Seite 10']);`, 0.5)] as const, end = some[0].seen.things[1]!.box[2]; assert.equal(some[0].seen.things.length, 2, 'the last row has not begun');
    for (let y = 400; y < 1200; y++) for (let x = 0; x < 1080; x++) if (y > two[3]! || (y > two[1]! + 1 && x > end + 60)) assert.equal(hex(some[1].p.at(x, y)), '#ffffff', `${x}, ${y} is not typed yet`);
    // Where words of a row stand: in the photo "blau" lies 480 px further to the right than "Seite 4", here it is in the row below.
    const word = await at(`k.fill(...${rows}.box('blau'), 0, k.color.accent2);`, 1.5), [l, u, r, b] = word.p.box(c => hex(c) === '#5c8dff')!; assert.ok(l > two[0]! + (two[2]! - two[0]!) * 0.55 && Math.abs(r - two[2]!) <= 3 && u >= two[1]! - 1 && b <= two[3]! + 1, `${[l, u, r, b]} in ${two}`);
    const all = await at(`k.fill(...${rows}.box(['Seite 4', '10']), 0, k.color.accent2);`, 1.5), around = all.p.box(c => hex(c) === '#5c8dff')!; assert.ok(Math.abs(around[1] - one[1]!) <= 2 && Math.abs(around[3] - three[3]!) <= 2, `${around}`);
    for (const code of [".box('Seite 7')", ".strong('Seite 7')", ".box('4 · § 7')"]) await assert.rejects(at(`${rows}${code};`, 1.5), (e: StudioError) => e.code === 'words-unknown' && /none of these rows/.test(e.message) && /"screen"/.test(e.message), code);
    await q.done();
  });

  it('nothing stays behind from soft edges and strong words', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#dfe5ee">${typeHtml}`);
    scene(q, 's01', "k.bg(k.color.paper); const photo = k.put('screen', 540, 700, 600 + 200 * k.pr(t, 0, 3), { crop: k.zoom([0, 0, 1, 1], [0.02, 0.04, 0.5, 0.6], k.pr(t, 0.5, 2)), soft: 80, r: t > 2.5 ? 4 : 0 }); photo.strong('Seite 4', k.pr(t, 1, 2)); photo.strong(['Seite 7', 'Seite 5'], k.pr(t, 1.5, 2));");
    for (const mode of ['film', 'page'] as const) assert.deepEqual(await stage('tall', s => s.order(40), { root: q.root, mode }), { same: 40, of: 40 });
    await q.done();
  });

  it('goes from one part of a photo to another, equally fast all the way', async () => {
    const q = await makeRoot(); read(q); scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 300, 200, 600, { crop: k.zoom(k.crop('screen', [], 600, 400), k.crop('screen', 'Neue Anfrage', 150, 100, 10), k.pr(t, 1, 2)) });");
    await stage('tall', async s => {
      const wide = async (t: number) => { const [a, , b] = (await s.see(t)).things.find(x => x.kind === 'picture')!.whole!; return b - a; }, all = [1, 1.25, 1.5, 1.75, 2.1]; const seen: number[] = []; for (const t of all) seen.push(await wide(t));
      const steps = seen.slice(1).map((v, i) => v / seen[i]!); assert.ok(steps[0]! > 1.2 && steps.every(v => Math.abs(v - steps[0]!) < 0.002), `${steps}`);
    }, { root: q.root });
    await q.done();
  });

  it('says which words a photo has, if it does not have these', async () => {
    const q = await makeRoot(), draw = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', s => s.png(1), { root: q.root }); }, says = (code: string, ...parts: RegExp[]) => (e: StudioError) => (e.code === code && parts.every(x => x.test(e.message))) || assert.fail(`${e.code}: ${e.message}`);
    await assert.rejects(draw("k.put('screen', 540, 800, 900).box('Neue Anfrage');"), says('words-unknown', /"screen"/, /npx studio shoot/)); await draw("k.put('screen', 540, 800, 900);");
    read(q); await assert.rejects(draw("k.put('screen', 540, 800, 900).box('Neue Aufträge');"), says('words-unknown', /"Neue Aufträge"/, /"Neue Anfrage →", "Liste aller Verträge"/));
    await assert.rejects(draw("k.put('screen', 540, 800, 900).strong('Neue Aufträge');"), says('words-unknown', /"Neue Aufträge"/)); await assert.rejects(draw("k.put('screen', 540, 800, 900).strong('Neue Anfrage', 0);"), says('words-unknown', /colou?rs/, /"screen"/, /npx studio shoot mini screen/));      // an old photo
    await assert.rejects(draw("k.crop('screen', 'Neue Aufträge', 100, 100);"), says('words-unknown', /"Neue Aufträge"/)); await assert.rejects(draw("k.crop('screen', 'Verträge#2', 100, 100);"), says('words-unknown', /"Verträge" stands only once/)); await assert.rejects(draw("k.crop('nix', 'Neue', 100, 100);"), says('asset-unknown', /"nix"/));
    await q.done();
  });

  // A field of 700 x 120 px with 24 px round corners. In it stand a question and, at 540 to 780, a button with 16 px round corners.
  const FIELD = '<body style="background:#e2e8f0"><div style="position:absolute;left:100px;top:200px;width:700px;height:120px;border-radius:24px;background:#fff"></div><p style="left:120px;top:226px;color:#101418;font:500 26px sans-serif">Welche Frist gilt?</p><p style="left:540px;top:216px;box-sizing:border-box;width:240px;height:88px;border-radius:16px;background:#1450e5;color:#fff;font:600 26px sans-serif;text-align:center;line-height:48px">Fragen</p>';
  const says = async (q: TestRoot, value: string, format: Format = 'tall'): Promise<unknown> => { scene(q, 's01', `k.bg(k.color.paper); throw new Error(JSON.stringify((() => { ${value} })()));`); return stage(format, s => s.png(1), { root: q.root }).then(() => assert.fail('it did not throw'), (e: StudioError) => { const found = /[[{].*[\]}]/.exec(e.message); assert.ok(found, e.message); return JSON.parse(found[0]) as unknown; }); };

  it('a photo knows the button, the field or the card in which words stand', async () => {
    const q = await makeRoot(); await photo(q, FIELD); const at = async (put: string, words: string) => (await says(q, `const photo = k.put('screen', ${put}); return photo.around(${words});`) as number[]).map(v => +v.toFixed(1));
    assert.deepEqual(await at('450, 280, 900', "'Fragen'"), [540, 216, 240, 88, 16]);
    assert.deepEqual(await at('450, 280, 900', "'Welche Frist'"), [100, 200, 700, 120, 24], 'words without a box of their own belong to the smallest one around them'); assert.deepEqual(await at('450, 280, 900', "['Welche Frist', 'Fragen']"), [100, 200, 700, 120, 24], 'and so do words that stand in two');
    assert.deepEqual(await at('540, 960, 450', "'Fragen'"), [585, 928, 120, 44, 8], 'in half the size'); assert.deepEqual(await at('0, 0, 450, { crop: [0.5, 0.25, 0.5, 0.5] }', "'fragen'"), [-135, -64, 240, 88, 16], 'in a part of the photo');
    await photo(q, '<body style="background:#fff"><p style="left:100px;top:100px;color:#101418">Frei</p>'); assert.deepEqual(await at('450, 280, 900', "'Frei'"), [0, 0, 900, 560, 0], 'in nothing at all: the photo itself');
    read(q); scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 450, 280, 900).around('Neue Anfrage');"); await assert.rejects(stage('tall', s => s.png(1), { root: q.root }), (e: StudioError) => e.code === 'words-unknown' && /Nobody knows the buttons and fields in the picture "screen".*npx studio shoot mini screen/.test(e.message), 'a photo from before says what to do');
    await q.done();
  });

  it('a press darkens the whole button, and its ring stays away from what stands beside it', async () => {
    const q = await makeRoot(); await photo(q, FIELD); scene(q, 's01', "k.bg(k.color.paper); const photo = k.put('screen', 450, 280, 900); photo.tap('Fragen', t - 1);");
    await stage('tall', async s => {
      const [before, begin, down, ring, end] = [readPng(await s.png(0.5)), readPng(await s.png(1)), readPng(await s.png(1.4)), readPng(await s.png(1.7)), readPng(await s.png(2))], same = (x: ReturnType<typeof readPng>, l: number, t: number, r: number, b: number) => { for (let y = t; y < b; y++) for (let x0 = l; x0 < r; x0++) if (hex(x.at(x0, y)) !== hex(before.at(x0, y))) return false; return true; };
      for (const x of [begin, end]) assert.ok(same(x, 0, 0, 900, 560), 'before and after it there is nothing');
      for (const [x, y] of [[560, 260], [760, 230], [660, 296]] as const) assert.ok(down.at(x, y)[2] < before.at(x, y)[2] - 40, `${x}, ${y} is not darker`);
      assert.equal(hex(down.at(541, 217)), hex(before.at(541, 217)), 'the corner of the photo stays free, because the button is round');
      const ringed = [...Array(36).keys()].filter(i => hex(ring.at(520 + i - 20, 260)) !== hex(before.at(520 + i - 20, 260))); assert.ok(ringed.length > 3, 'the ring'); assert.ok(same(ring, 0, 0, 400, 560), 'not over the question'); assert.ok(same(ring, 0, 0, 900, 200) && same(ring, 0, 320, 900, 560) && same(ring, 800, 0, 900, 560), 'not beyond the field');
    }, { root: q.root, width: 1080 });
    await q.done();
  });

  it('a thing that was photographed whole keeps its height and its round corners, also as a card', async () => {
    const q = await makeRoot(); await photo(q, '<body style="background:#1450e5">'); change<{ assets: Asset[] }>(join(q.dir, 'assets', 'assets.json'), x => { x.assets[0]!.round = 90; });
    assert.deepEqual(await says(q, "return [k.high('screen', 450), k.put('screen', 100, 200, 450).at];"), [280, [-125, 60, 450, 280]]);
    const corner = async (draw: string) => { scene(q, 's01', `k.bg(k.color.paper); ${draw}`); return stage('tall', async s => { const p = readPng(await s.png(1)); return [p.at(92, 402), p.at(120, 430), p.at(540, 410)].map(c => (hex(c) === '#1450e5' ? 'photo' : 'paper')); }, { root: q.root, width: 1080 }); };
    assert.deepEqual(await corner("k.put('screen', 540, 680, 900);"), ['paper', 'photo', 'photo']); assert.deepEqual(await corner("k.put('screen', 540, 680, 900, { radius: 0 });"), ['photo', 'photo', 'photo'], 'unless the scene says it');
    assert.deepEqual(await corner("k.card({ x: 540, y: 680 }, { w: 900, photo: 'screen' });"), ['paper', 'photo', 'photo']); assert.deepEqual(await corner("k.card({ x: 540, y: 400 }, { w: 900, photo: 'screen', from: 'top' }, photo => k.fill(...photo.at, 0, k.color.accent, 1));"), ['paper', 'photo', 'photo'], 'y is its upper edge, and what is drawn on it is cut off at its corners');
    scene(q, 's01', "k.bg(k.color.paper); k.card({ x: 540, y: 400 }, { w: 900, photo: 'screen', from: 'top' });"); const { things } = await stage('tall', s => s.see(1), { root: q.root }); assert.deepEqual(things.map(x => [x.kind, x.box.map(Math.round)]), [['card', [90, 400, 990, 960]], ['picture', [90, 400, 990, 960]]]);
    await q.done();
  });

  // The same page is photographed with a marker and without one. Where the marker has not been yet, the first photo has to look like the second.
  it('a marker runs over words, also over those that are marked in the photo already', async () => {
    const q = await makeRoot(), html = (mark: string, paper = '#fff', ink = '#273142') => `<body style="background:${paper}"><p style="left:60px;top:120px;width:760px;white-space:normal;font:400 40px/64px serif;color:${ink};background:${paper}">Der Vertrag kann <span style="background:${mark};padding:4px 0">mit einer Frist von drei Monaten zum Ende eines Quartals</span> schriftlich gekündigt werden.</p>`, SAID = 'mit einer Frist von drei Monaten zum Ende eines Quartals';
    const shows = async (page: string, scene1: string, ...at: number[]) => { await photo(q, page); scene(q, 's01', `k.bg(k.color.paper); ${scene1}`); return stage('tall', async s => { const out = []; for (const t of at) out.push(readPng(await s.png(t))); return out; }, { root: q.root, width: 1080 }); }, apart = (a: ReturnType<typeof readPng>, b: ReturnType<typeof readPng>, x: number, y: number) => Math.max(...a.at(x, y).slice(0, 3).map((v, i) => Math.abs(v - b.at(x, y)[i]!)));
    for (const [yellow, paper, ink] of [['#ffe27a', '#ffffff', '#273142'], ['#14532d', '#101828', '#f5f7fa']] as const) for (const put of ['540, 700, 900', '540, 700, 1000, { crop: [0.05, 0.1, 0.9, 0.7], soft: 60 }', '540, 700, 900, { o: 0.6 }']) {
      const [plain] = await shows(html('transparent', paper, ink), `k.put('screen', ${put});`, 1), [marked] = await shows(html(yellow, paper, ink), `k.put('screen', ${put});`, 1), [none, half, all] = await shows(html(yellow, paper, ink), `k.put('screen', ${put}).marker('${SAID}', t < 1 ? 0 : t < 2 ? 0.5 : 1);`, 0.5, 1.5, 2.5);
      let far = 0, many = 0, before = 0, behind = 0, wrong = 0;
      for (let y = 420; y < 980; y++) for (let x0 = 90; x0 < 990; x0++) {
        const off = apart(none!, plain!, x0, y); far = Math.max(far, off); if (off > 6) many++; wrong = Math.max(wrong, apart(all!, marked!, x0, y));
        if (apart(marked!, plain!, x0, y) > 30) { if (apart(half!, marked!, x0, y) < 6) before++; else if (apart(half!, plain!, x0, y) < 6) behind++; }
      }
      assert.ok(far <= 16 && many < 600, `${put}: at 0 the picture is up to ${far} steps away from a page without a marker, ${many} pixels by more than 6`);          // of 504,000: single pixels at the letters of a photo that is drawn larger assert.equal(wrong, 0, `${put}: at 1 it is the photo itself`); assert.ok(Math.abs(before / (before + behind) - 0.5) < 0.06, `${put}: at 0.5 ${before} pixels are marked and ${behind} are not`);
    }
    // A photo without a marker gets one, in the colour of the brand, and every letter stays as dark as it was.
    const [plain] = await shows(html('transparent'), "k.put('screen', 540, 700, 900);", 1), [none, all] = await shows(html('transparent'), `k.put('screen', 540, 700, 900).marker('${SAID}', t < 1 ? 0 : 1);`, 0.5, 1.5); let painted = 0, edge = 0, darker = 0;
    for (let y = 420; y < 980; y++) for (let x0 = 90; x0 < 990; x0++) { assert.equal(apart(none!, plain!, x0, y), 0); const [a, b] = [all!.at(x0, y), plain!.at(x0, y)]; if (hex(b) === '#ffffff' && hex(a) !== '#ffffff') { if (hex(a) === '#b6ccff') painted++; else edge++; } if (hex(b) === '#273142' && a[0] > b[0]) darker++; }
    assert.ok(painted > 30_000 && edge < painted / 20, `${painted} pixels, ${edge} at its edge`); assert.equal(darker, 0);
    const { things } = await stage('tall', s => s.see(1.5), { root: q.root }); assert.equal(things[0]!.strong!.length, 2, 'its rows are told like words that `strong` has made readable');
    await q.done();
  });

  it('the sign of the logo can stand alone', async () => {
    const q = await makeRoot(), at = async (rest: string) => { scene(q, 's01', `k.bg(k.color.paper); k.logo({ x: 300, y: 500 }, 120${rest});`); return stage('tall', async s => ({ seen: await s.see(1), p: readPng(await s.png(1)) }), { root: q.root, width: 1080 }); }, [whole, sign] = [await at(''), await at(', false, true')];
    assert.deepEqual([sign.seen.things[0]!.box, sign.seen.fonts], [[240, 440, 360, 560], []]); assert.ok(whole.seen.things[0]!.box[2] - whole.seen.things[0]!.box[0] > 300 && whole.seen.fonts.includes('Poppins'));
    let blue = 0; for (let y = 440; y < 560; y++) for (let x = 240; x < 360; x++) if (hex(sign.p.at(x, y)) === '#1450e5') blue++; assert.ok(blue > 500, `${blue} blue pixels`); await q.done();
  });

  it('a mark of any shape stands whole in the middle of its square', async () => {
    const q = await makeRoot(), file = join(q.root, 'brand', 'logo', 'mark.svg'), drawn = async (w: number, h: number): Promise<number[]> => {
      writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#1450e5"/></svg>`); scene(q, 's01', 'k.bg(k.color.paper); k.logo({ x: 300, y: 500 }, 120);');
      const { seen, p } = await stage('tall', async s => ({ seen: await s.see(1), p: readPng(await s.png(1)) }), { root: q.root, width: 1080 }), left = Math.round(seen.things[0]!.box[0]); let l = 999, u = 999, r = 0, b = 0;
      for (let y = 400; y < 600; y++) for (let x = left - 40; x < left + 130; x++) if (hex(p.at(x, y)) === '#1450e5') { l = Math.min(l, x); u = Math.min(u, y); r = Math.max(r, x + 1); b = Math.max(b, y + 1); }
      return [l - left, u - 440, r - left, b - 440].map(Math.round);
    };
    const near = (a: number[], b: number[], what: string) => { assert.ok(a.every((x, i) => Math.abs(x - b[i]!) <= 1), `${what}: ${a.join(' ')} instead of ${b.join(' ')}`); };
    near(await drawn(100, 100), [0, 0, 120, 120], 'square'); near(await drawn(60, 120), [30, 0, 90, 120], 'tall'); near(await drawn(200, 100), [0, 30, 120, 90], 'wide'); await q.done();
  });

  it('a logo that has the name in it is drawn alone and large enough', async () => {
    const q = await makeRoot(), box = async (w: number, h: number): Promise<number[]> => {
      writeFileSync(join(q.root, 'brand', 'logo', 'mark.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#1450e5"/></svg>`); scene(q, 's01', 'k.bg(k.color.paper); k.logo({ x: 500, y: 500 }, 120);');
      const { seen, p } = await stage('tall', async s => ({ seen: await s.see(1), p: readPng(await s.png(1)) }), { root: q.root, width: 1080 }), b = seen.things[0]!.box; assert.deepEqual(seen.fonts, [], 'no name is written beside it'); assert.equal(hex(p.at(Math.round(b[0]) + 3, 500)), '#1450e5'); assert.equal(hex(p.at(Math.round(b[2]) - 3, 500)), '#1450e5'); return b.map(Math.round);
    };
    change<{ logo: { wordmark: object } }>(join(q.root, 'brand', 'brand.json'), b => { b.logo.wordmark = { primary: '', secondary: '' }; });
    assert.deepEqual([await box(600, 120), await box(100, 100)], [[308, 462, 692, 538], [440, 440, 560, 560]]); await q.done();
  });

  it('a scene can ask how wide the logo is before it draws it', async () => {
    const q = await makeRoot(), same = async (primary: string, secondary: string) => {
      change<{ logo: { wordmark: object } }>(join(q.root, 'brand', 'brand.json'), b => { b.logo.wordmark = { primary, secondary }; }); const [wide, high] = await says(q, "return k.size('brand.logo', { size: 120 });") as number[];
      scene(q, 's01', 'k.bg(k.color.paper); k.logo({ x: 540, y: 500 }, 120);'); const [l, , r] = (await stage('tall', s => s.see(1), { root: q.root })).things[0]!.box; assert.ok(Math.abs(wide! - (r - l)) < 1 && high === 120, `${primary}: ${wide} instead of ${r - l}`); return wide!;
    };
    const [short, long, alone] = [await same('Muster', 'Marke'), await same('Nordwerk', 'Instandhaltung'), await same('', '')]; assert.ok(short > 300 && long > short * 1.4 && Math.abs(alone - 120) < 1, `${short} ${long} ${alone}`); await q.done();
  });

  it('a note without a size is as small as the brand allows', async () => {
    const q = await makeRoot(), size = async () => (await says(q, "return [k.size('hint', { face: 'body' })[2], k.size('place', { face: 'body' })[2]];")) as number[]; change<Script>(join(q.dir, 'script.json'), p => { p.texts.push({ id: 'hint', role: 'note', fact: 'none', text: { de: 'Beispieldaten', en: 'Sample data' } }); });
    assert.deepEqual(await size(), [56, 100]); change<{ rules: Record<string, number> }>(join(q.root, 'brand', 'brand.json'), b => { b.rules.minNotePxAt1080p = 34; }); assert.deepEqual(await size(), [34, 100]); await q.done();
  });

  it('the same marker runs over a text of the film', async () => {
    const q = await makeRoot(), SAID = 'mit einer Frist', page = (mark: string) => `<body style="background:#fff"><p style="left:60px;top:120px;font:400 40px/64px serif;color:#273142;background:#fff">Für beide Seiten kündbar <span style="background:${mark};padding:4px 0">${SAID}</span> schriftlich.</p>`;
    const draw = (color: string, on: string) => `k.bg(k.color.accent); if (t > 90) k.put('screen', 540, 1500, 900); k.type('place', { x: 100, y: 600 }, { size: 120, align: 'left', from: 'top', color: k.color.onAccent, marker: [${on}, ${color}] });`;
    const look = async (code: string) => { scene(q, 's01', code); return stage('tall', async s => ({ at: await Promise.all([0, 0.5, 1].map(async v => readPng(await s.png(v)))), seen: await s.see(1) }), { root: q.root, width: 1080 }); };
    await photo(q, page('#ffe27a')); assert.deepEqual(await says(q, `return [k.dye('screen', '${SAID}'), k.dye('screen', 'schriftlich.')];`), ['#ffe27a', '#b6ccff'], 'nothing is marked at the second one: a light tint of accent2');
    const { at, seen } = await look(draw(`k.dye('screen', '${SAID}')`, 't')), text = seen.texts.find(x => x.id === 'place')!, [l, u, r] = text.box, count = (p: ReturnType<typeof readPng>, color: string, a: number, b: number) => { let n = 0; for (let y = Math.round(u) - 10; y < text.box[3] + 20; y++) for (let x = Math.round(a); x < b; x++) if (hex(p.at(x, y)) === color) n++; return n; }, mid = (l + r) / 2;
    assert.equal(count(at[0]!, '#ffe27a', l - 30, r + 30), 0); assert.ok(count(at[2]!, '#ffe27a', l, r) > 20_000); assert.equal(count(at[2]!, '#ffffff', l, r), 0, 'every letter on the marker has changed its colour');
    assert.ok(count(at[1]!, '#ffe27a', l, mid) > 5 * count(at[1]!, '#ffe27a', mid, r) && count(at[1]!, '#ffffff', mid, r) > 1000, 'half of it is marked at 0.5');
    assert.ok(text.ratio! > 12, `dark letters on yellow: ${text.ratio}`); assert.ok(!seen.colors.includes('#ffe27a'), 'the marker of the product is no colour that the scene has chosen');
    assert.ok((await look(draw("'#ff2200'", 't'))).seen.colors.includes('#ff2200'), 'any other colour is told to the checks'); assert.equal(hex((await look(draw("undefined", '1'))).at[2]!.at(Math.round(l) - 8, Math.round(u) + 30)), '#b6ccff'); await q.done();
  });

  it('a text can be measured before it is drawn, and can hang from a line', async () => {
    const q = await makeRoot(); change<Script>(join(q.dir, 'script.json'), s => { s.texts[0]!.text.de = 'HALLE\nHEUTE'; });
    for (const style of ["{ size: 100, color: k.color.ink, from: 'top' }", "{ size: 300, w: 500, color: k.color.ink, from: 'top', align: 'left' }", "{ size: 100, color: k.color.ink, from: 'top', face: 'body', leading: 1.5 }"]) {
      const [w, h, size] = await says(q, `return k.size('place', ${style});`) as [number, number, number]; scene(q, 's01', `k.bg(k.color.paper); k.type('place', { x: 540, y: 600 }, ${style});`);
      const [text] = (await stage('tall', s => s.see(1), { root: q.root })).texts, [l, t, r, b] = text!.box; assert.ok(Math.abs(text!.size - size) < 0.01); assert.ok(Math.abs(t - 600) <= 3, `it begins at ${t}`); assert.ok(Math.abs(b - 600 - h) <= 3, `it ends at ${b}, not at ${600 + h}`); assert.ok(r - l <= w && r - l > w - size * 0.2, `${r - l} and ${w}`);
    }
    await q.done();
  });

  it('a text breaks by itself so that it gets as large as it can in an area', async () => {
    const q = await makeRoot(), long = 'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?', put = (de: string) => change<Script>(join(q.dir, 'script.json'), s => { s.texts[0]!.text.de = de; });
    const sees = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', s => s.see(1.9), { root: q.root }); };
    for (const [de, w, h, face] of [[long, 900, 600, 'display'], [long, 900, 200, 'body'], ['Ja', 900, 200, 'display'], ['Halle 3', 300, 900, 'display'], ['Eine Antwort.\nMit Fundstelle.', 700, 500, 'display']] as const) {
      put(de); const style = `{ w: ${w}, h: ${h}, face: '${face}', from: 'top', color: k.color.ink }`, [wide, high, size, last] = await says(q, `return k.size('place', ${style});`) as [number, number, number, number];
      assert.ok(wide <= w + 0.01 && high <= h + 0.01 && last <= wide + 0.01, `${de}: ${wide} x ${high}, ${last}`);
      // the slow way: every size, each time as many words in a row as fit
      const { family, track } = filmFor(readProject(q.root, 'mini'), 'de').brand.fonts[face], lead = face === 'body' ? 1.36 : 1.08, best = await says(q, `const c = k.ctx, w = ${w}, h = ${h};
        for (let size = 900; size > 5; size--) {
          c.font = '${face === 'body' ? 500 : 700} ' + size + 'px "${family}"'; c.letterSpacing = ${track} * size + 'px'; const long = s => c.measureText(s).width - ${track} * size, one = c.measureText('H').actualBoundingBoxAscent; let n = 0, wide = 0;
          for (const line of ${JSON.stringify(de)}.split('\\n')) { let row = ''; for (const word of line.split(' ')) { const next = row ? row + ' ' + word : word; if (row && long(next) > w) { n++; row = word; } else row = next; wide = Math.max(wide, long(row)); } n++; }
          if (wide <= w && (n - 1) * ${lead} * size + one <= h) return [size, n];
        } return [0, 0];`) as [number, number];
      assert.ok(size >= best[0] - 0.5 && size <= best[0] + 1.5, `${de}: ${size}, the slow way finds ${best[0]}`);
      const { texts: [text] } = await sees(`k.type('place', { x: 540, y: 300 }, ${style});`), [l, t, r, b] = text!.box; assert.ok(Math.abs(text!.size - size) < 0.01); assert.ok(l >= 540 - w / 2 - 3 && r <= 540 + w / 2 + 3 && t >= 297 && b <= 300 + h + size * 0.3, `${de}: ${text!.box}`);
      const one = (await says(q, `return k.size('place', { size: 100, face: '${face}', flat: true, color: k.color.ink });`) as number[])[1]! / 100; assert.equal(Math.round((high / size - one) / lead) + 1, best[1], `${de}: rows`);
    }
    put(long); const typed = "k.typed('place', t < 1 ? 0.5 : 1, 100, 300, 880, { h: 400, from: 'top', color: k.color.ink });", [w, h, size] = await says(q, "return k.size('place', { w: 880, h: 400, face: 'body', color: k.color.ink });") as [number, number, number];
    const all = (await sees(typed)).texts[0]!; assert.ok(Math.abs(all.size - size) < 0.01 && Math.abs(all.box[0] - 100) < 8 && Math.abs(all.box[2] - 100 - w) < 12 && Math.abs(all.box[1] - 300) < size * 0.15 && all.box[3] <= 300 + h + size * 0.3, `typed: ${all.box}, ${all.size}, ${size}`);
    const half = await stage('tall', s => s.see(0.5), { root: q.root }); assert.equal(half.texts[0]!.size, all.size, 'while it is typed the letters keep their size'); assert.ok(Math.abs(half.texts[0]!.box[0] - all.box[0]) < 1 && Math.abs(half.texts[0]!.box[1] - all.box[1]) < 3, 'and their place');
    // Two texts of one headline: the same size, and each breaks as it needs.
    change<Script>(join(q.dir, 'script.json'), s => { s.texts[0]!.text.de = 'Ja'; s.texts[2]!.text.de = long; }); const [, , one] = await says(q, "return k.size('contracts', { w: 700, h: 400, color: k.color.ink });") as number[], pair = (await sees("for (const id of ['place', 'contracts']) k.type(id, { x: 540, y: 500 }, { w: 700, h: 400, with: ['place', 'contracts'], color: k.color.ink });")).texts; assert.deepEqual(pair.map(x => +x.size.toFixed(2)), [+one!.toFixed(2), +one!.toFixed(2)]);
    await q.done();
  });

  it('see() tells what is in the picture', async () => {
    await stage('tall', async s => {
      const early = await s.see(.4), late = await s.see(2.6), place = late.texts.find(t => t.id === 'place')!, label = late.texts.find(t => t.id === 'contracts')!;
      assert.equal(early.texts.find(t => t.id === 'place')!.settled, false); assert.equal(place.settled, true); assert.equal(place.size, 92); assert.equal(place.words, 4); assert.equal(place.card, null); assert.equal(place.move, 's01.place');
      assert.ok(label.card && label.box[0] > label.card[0] && label.box[2] < label.card[2]);
      assert.deepEqual(late.things.map(x => [x.id, x.kind, x.product]), [['s01.screen', 'card', false], ['screen', 'picture', true], ['s01.contracts', 'card', false]]);
      assert.deepEqual(late.raw, []); assert.deepEqual(late.fonts, ['Space Grotesk']);
      assert.deepEqual(late.colors.toSorted(), ['#101828', '#1450e5', '#5c8dff', '#f5f7fa', '#ffffff'].toSorted());
      assert.ok(early.change > .02, `much moves at 0.4 s: ${early.change}`); assert.ok(late.change < .002, `nothing moves at 2.6 s: ${late.change}`);
      assert.ok(late.news.some(n => n.id === 's01.contracts' && n.a === 1.5));
      const typing = await s.see(3.9), rest = await s.see(4.6);
      assert.ok(typing.news.some(n => n.steady)); assert.ok(typing.texts.find(t => t.id === 'question')!.text.length < 13); assert.equal(typing.texts.find(t => t.id === 'question')!.settled, false);
      assert.equal(rest.texts.find(t => t.id === 'question')!.text, 'Wo steht das?'); assert.equal(rest.texts.find(t => t.id === 'ask')!.words, 2);
    });
  });

  it('see() tells which frames and lines are being drawn, however the scene works out their time', async () => {
    const q = await makeRoot();
    scene(q, 's01', "k.bg(k.color.paper); k.outline(100, 400, 600, 200, 20, k.color.accent, 8, k.clamp((t - 1) / 0.5)); k.line([[100, 900], [900, 900]], k.clamp((t - 1.4) / 0.6), 8, k.color.accent); k.outline(100, 1000, 600, 200, 20, k.color.accent, 8);");
    await stage('tall', async s => {
      const at = async (t: number) => (await s.see(t)).news.filter(n => n.steady).map(n => n.id);
      assert.deepEqual([await at(0.5), await at(1.2), await at(1.45), await at(1.8), await at(2.4)], [[], ['line 1'], ['line 1', 'line 2'], ['line 2'], []]);
    }, { root: q.root });
    await q.done();
  });

  it('see() tells where a frame stands, once it is drawn all the way round', async () => {
    const q = await makeRoot();
    scene(q, 's01', `k.bg(k.color.paper); k.outline(100, 400, 600, 200, 20, k.color.accent, 8); k.outline(100, 400 + 100 * k.pr(t, 1, 2), 200, 50, 20, k.color.accent, 4, k.clamp(t / 0.5));
      k.card({ x: 540, y: 1000, s: 2, r: 0, o: 0.5, age: 9, id: 's01.place' }, { w: 200, h: 100, fill: k.color.card, r: 24 }, () => { k.outline(-90, -20, 180, 40, 6, k.color.accent, 3); k.outline(-150, -20, 100, 40, 6, k.color.accent, 3, 0.99); });
      k.group({ x: 540, y: 1500, r: 10 }, () => k.outline(-90, -20, 180, 40, 6, k.color.accent, 3)); k.outline(1, 1, 5, 5, 0, k.color.accent, 0); k.group({ x: 0, y: 0, o: 0 }, () => k.outline(1, 1, 5, 5, 0, k.color.accent, 1));`);
    await stage('tall', async s => {
      const [early, going, rest] = [await s.see(0.3), await s.see(1.5), await s.see(2.5)], whole = (x: number[]) => x.map(Math.round);
      assert.deepEqual(rest.frames.map(f => [whole(f.box), f.line, f.card && whole(f.card), f.o, f.settled, f.move, f.after]), [[[100, 400, 700, 600], 8, null, 1, true, undefined, 0], [[100, 500, 300, 550], 4, null, 1, true, undefined, 0], [[360, 960, 720, 1040], 6, [340, 900, 740, 1100], 0.5, true, 's01.place', 1]]);
      assert.deepEqual(early.frames.map(f => f.settled), [true, true]); assert.equal(early.frames.length, 2, 'the second one is still being drawn'); assert.deepEqual(going.frames.map(f => f.settled), [true, false, true]);
    }, { root: q.root });
    await q.done();
  });

  it('a frame that a spring draws is closed, and words that it makes readable are, although a spring never quite gets to its end', async () => {
    const q = await makeRoot(); await photo(q, `<body style="background:#fff">${typeHtml}`); scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 540, 1300, 900).strong('Seite 4', k.spring(t - 1)); k.outline(100, 400, 600, 200, 20, k.color.accent, 8, k.spring(t - 1));");
    await stage('tall', async s => {
      const at = async (t: number) => { const x = await s.see(t); return [x.news.filter(n => n.steady).length, x.frames.filter(f => f.settled).length, x.things[0]!.strong?.length ?? 0]; };
      assert.deepEqual(await at(1.1), [1, 0, 0]); for (const t of [2, 2.2, 2.5, 2.7]) assert.deepEqual(await at(t), [0, 1, 2], `${t}`);
    }, { root: q.root });
    await q.done();
  });

  it('see() tells how uneven it is behind a text', async () => {
    const q = await makeRoot(), words = '<body style="background:#fff"><p style="left:0;top:200px;color:#101828;font:600 60px sans-serif">Ende eines Kalenderquartals</p>'; await photo(q, words);
    const rough = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); ${code} k.type('place', { x: 540, y: 775 }, { size: 60, color: k.color.accent });`); return stage('tall', async s => (await s.see(1)).texts[0]!, { root: q.root }); }, put = "const photo = k.put('screen', 540, 800, 900);";
    const on = await rough(put); assert.ok(on.rough! > 0.25, `${on.rough}`); assert.ok(on.contrast > 0.1);
    for (const code of ['', `${put} k.fill(...photo.box('Ende eines Kalenderquartals', 20), 0, k.color.card);`, "k.put('screen', 540, 400, 900);", 'k.fill(538, 0, 4, k.H, 0, k.color.ink);']) assert.ok((await rough(code)).rough! < 0.02, code);
    const dim = (await rough(`${put} k.fill(0, 0, k.W, k.H, 0, k.color.card, 0.5);`)).rough!; assert.ok(dim > 0.1 && dim < on.rough! * 0.7, `${dim}`);
    await q.done();
  });

  // Films with these colours came out green: words on a white card, and a button that nobody can read.
  it('see() tells how well the letters can be read, by the colour that was set', async () => {
    const q = await makeRoot(), ink = '#101828', on = (a: string, b: string, o = 1) => ratio(rgb(a).map((v, i) => lerp(rgb(b)[i]!, v, o)), rgb(b)), near = (a: number | undefined, b: number, what: string) => assert.ok(Math.abs(a! - b) <= b * 0.03, `${what}: ${a} is not ${b}`);
    const at = (code: string, width = 540) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', async s => (await s.see(1)).texts, { root: q.root, width }); }, say = (color: string, more = '', pose = '') => `k.type('place', { x: 540, y: 500${pose} }, { size: 90, color: ${color}${more} });`;
    for (const [color, ground, more] of [['#d9dfe8', '#ffffff', ''], ['#9ebbff', '#ffffff', ', size: 30'], ['#5c8dff', '#1450e5', ', size: 44'], [ink, '#ffffff', ", size: 20, face: 'body', weight: 400"], ['#ffffff', '#101828', ', size: 140']] as const)
      for (const width of [540, 1080]) near((await at(`k.fill(0, 300, 1080, 400, 0, '${ground}'); ${say(`'${color}'`, more)}`, width))[0]!.ratio, on(color, ground), `${color} on ${ground}${more}`);
    // Its opacity counts, wherever that comes from.
    for (const code of [say(`'${ink}'`, '', ', o: 0.5'), say(`k.alpha('${ink}', 0.5)`), `k.group({ x: 0, y: 0, o: 0.5 }, () => { ${say(`'${ink}'`)} });`]) near((await at(code))[0]!.ratio, on(ink, '#f5f7fa', 0.5), code);
    // A text over two grounds: the best spot does not count, but what most of the letters reach.
    const box = (await at(say(`'${ink}'`)))[0]!.box, dark = (share: number) => at(`k.fill(0, 300, ${lerp(box[0], box[2], share)}, 400, 0, '#1d2a44'); ${say(`'${ink}'`)}`);
    near((await dark(0.15))[0]!.ratio, on(ink, '#f5f7fa'), 'nearly all of it stands on the paper'); near((await dark(0.45))[0]!.ratio, on(ink, '#1d2a44'), 'nearly half of it cannot be read');
    assert.equal((await at(say(`'${ink}'`, '', ', x: 3000')))[0]!.ratio, undefined, 'outside of the picture there is nothing to measure');
    // Who follows the advice "draw the text after it" may leave the first one where it was. Its letters, right below the others, do not count again.
    const small = say('k.color.muted', ", size: 56, face: 'body'"), once = (await at(small))[0]!.ratio;
    for (const between of ['k.bg(k.color.paper);', 'k.fill(0, 0, k.W, k.H, 0, k.color.paper, 0.9);', '']) { const two = await at(`${small} ${between} ${small}`); assert.equal(two.length, 2); for (const x of two) near(x.ratio, once!, `twice, between them ${between || 'nothing'}`); }
    await q.done();
  });

  it('see() tells which part of a text is drawn while it is wiped away', async () => {
    const q = await makeRoot(), at = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', async s => (await s.see(1)).texts, { root: q.root }); };
    const say = (id = 'place') => `k.type('${id}', { x: 540, y: 500 }, { size: 90, color: k.color.ink });`, wipe = (left: number, right: number, what: string) => `k.ctx.save(); k.ctx.beginPath(); k.ctx.rect(${left}, 0, ${right - left}, k.H); k.ctx.clip(); ${what} k.ctx.restore();`;
    const [whole] = await at(say()); assert.equal(whole!.part, undefined); const [l, , r] = whole!.box, mid = (l + r) / 2, near = (a: number | undefined, b: number, what: string) => assert.ok(Math.abs(a! - b) <= 25, `${what}: ${a} is not ${b}`);
    const [left] = await at(wipe(0, mid, say())); assert.deepEqual(left!.box, whole!.box); near(left!.part?.[0], l, 'it begins where the text does'); near(left!.part?.[1], mid, 'and ends at the edge');
    const [right] = await at(wipe(mid, 1080, say())); near(right!.part?.[0], mid, 'the other half'); near(right!.part?.[1], r, 'up to its end'); assert.ok(right!.lost! < 0.05, 'nothing lies on it');
    const [card] = await at(`k.card({ x: ${mid}, y: 500 }, { w: 300, h: 300, fill: k.color.card }, () => k.type('place', { x: 0, y: 0 }, { size: 90, color: k.color.ink }));`); assert.equal(card!.part, undefined, 'its card says already where it is cut off');
    await q.done();
  });

  it('see() tells how much of a text lies under something', async () => {
    const q = await makeRoot(); let box = [0, 0, 0, 0];
    const at = async (code: string, more = '') => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); const [x] = await stage('tall', async s => (await s.see(1)).texts, { root: q.root }); box = x!.box; return { lost: +x!.lost!.toFixed(2), ratio: x!.ratio, more }; };
    const say = (color = 'k.color.ink', more = '', y = 500) => `k.type('place', { x: 540, y: ${y} }, { size: 90, color: ${color}${more} });`, about = (a: number, b: number, what: string, by = 0.05) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
    assert.deepEqual((await at(say())).lost, 0); const [l, t, r, b] = box as [number, number, number, number], half = `${(l + r) / 2}, 0, 1080, 1920`;
    for (const [what, over] of [['an area', `k.fill(${half}, 0, k.color.accent);`], ['one in the colour of the letters', `k.fill(${half}, 0, k.color.ink);`], ['a photo', `k.put('screen', ${(l + r) / 2 + 450}, 500, 900);`], ['a card', `k.card({ x: ${(l + r) / 2 + 200}, y: 500 }, { w: 400, h: 300, fill: k.color.card, r: 0 });`], ['past the kit', `k.ctx.fillStyle = k.color.card; k.ctx.fillRect(${half});`]]) about((await at(say() + over)).lost, 0.5, what!);
    about((await at(`${say()} k.fill(0, 0, k.W, ${(t + b) / 2}, 0, k.color.card);`)).lost, 0.5, 'its upper half', 0.12); assert.equal((await at(`${say()} k.bg(k.color.paper);`)).lost, 1);
    for (const size of [20, 34]) assert.equal((await at(`${say('k.color.ink', `, size: ${size}, face: 'body', weight: 400`)} k.fill(0, 0, k.W, 900, 0, k.color.card);`)).lost, 1, `${size} px`);
    // What only lies behind it covers nothing, and neither does a pale colour, an odd shape, a fade or the edge of its own card.
    change<Script>(join(q.dir, 'script.json'), s => { s.texts[2]!.text.de = 'Und …'; s.texts[3]!.text.de = 'Fertig 🎉🎉🎉'; });
    for (const [what, code] of [['emoji, which have colours of their own', "k.typed('question', 1, 60, 500, 900, { size: 90, color: k.color.ink });"], ['a photo behind it', `k.put('screen', 540, 500, 900); ${say()}`], ['nearly the colour of the paper', say("'#eef1f6'")], ['small and thin', say('k.color.muted', ", size: 20, face: 'body', weight: 400")], ['mostly air', say().replace('place', 'contracts')], ['half way in', say().replace('y: 500', 'y: 500, o: 0.4')], ['a light over it', `${say()} k.glow(540, 500, 600, k.color.accent2, 0.5);`], ['a veil over it', `${say()} k.fill(0, 0, k.W, k.H, 0, k.color.card, 0.5);`], ['cut off by its card', `k.card({ x: 540, y: 500 }, { w: 400, h: 300, fill: k.color.card }, () => k.type('place', { x: 0, y: 0 }, { size: 90, color: k.color.ink }));`]]) about((await at(code!)).lost, 0, what!, 0.02);
    // Two texts in one picture do not get mixed up.
    scene(q, 's01', `k.bg(k.color.paper); ${say()} k.type('ask', { x: 540, y: 900 }, { size: 90, color: k.color.ink }); k.type('contracts', { x: 540, y: 1300 }, { size: 90, color: k.color.ink }); k.fill(0, 700, k.W, 400, 0, k.color.paper);`);
    assert.deepEqual(await stage('tall', async s => (await s.see(1)).texts.map(x => [x.id, x.lost]), { root: q.root }), [['place', 0], ['ask', 1], ['contracts', 0]]);
    // The same words once more on top, as when they get strong one after the other, cover nothing: people still read them.
    scene(q, 's01', "k.bg(k.color.paper); k.typed('question', 1, 60, 500, 900, { size: 90, color: k.alpha(k.color.ink, 0.5) }); k.typed('question', 0.6, 60, 500, 900, { size: 90, color: k.color.ink });");
    assert.deepEqual(await stage('tall', async s => (await s.see(1)).texts.map(x => [x.lost, Math.round(x.ratio!)]), { root: q.root }), [[0, 3], [0, 17]]);
    // A button beside the short last row of a text stands in its box, but covers none of its letters. The first and the third text of a picture have the same colour in the small one.
    change<Script>(join(q.dir, 'script.json'), s => { for (const x of s.texts) if (x.id === 'place') x.text.de = 'Alles an einem\nOrt.'; else if (x.id === 'contracts') x.text.de = 'Suchen'; });
    const button = (x: number) => `k.card({ x: ${x}, y: 555 }, { w: 320, h: 90, fill: k.color.accent }, () => k.type('contracts', { x: 0, y: 0 }, { size: 60, color: k.color.onAccent }));`;
    for (const [x, least, most] of [[700, 0, 0], [280, 0.15, 0.3]] as const) {
      scene(q, 's01', `k.bg(k.color.paper); ${say('k.color.ink', ", align: 'left'").replace('x: 540', 'x: 120')} k.type('ask', { x: 540, y: 1300 }, { size: 90, color: k.color.ink }); ${button(x)}`);
      const { box: [, , r], lost } = await stage('tall', async s => (await s.see(1)).texts[0]!, { root: q.root }); assert.ok(r > 700, 'the button is not beside the text'); assert.ok(lost! >= least && lost! <= most, `${x}: ${lost}`);
    }
    await q.done();
  });

  it('see() tells how much of the product lies under something', async () => {
    const q = await makeRoot(); change<{ assets: Asset[] }>(join(q.dir, 'assets', 'assets.json'), a => { a.assets.push({ ...a.assets[0]!, id: 'other', product: false }); });
    const at = (code: string, format: Format = 'tall') => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage(format, async s => (await s.see(1)).things.filter(x => x.kind === 'picture').map(x => x.lost), { root: q.root }); }, put = "k.put('screen', 540, 800, 900);", about = (a: number | undefined, b: number, what: string, by = 0.04) => assert.ok(Math.abs(a! - b) <= by, `${what}: ${a} is not ${b}`);
    assert.deepEqual(await at(put), [0]); assert.deepEqual(await at(put.replace('screen', 'other')), [undefined], 'only for the product');
    for (const [what, over] of [['the ground, drawn later', 'k.bg(k.color.paper);'], ['a white area', 'k.fill(0, 0, k.W, k.H, 0, k.color.card);'], ['a card', "k.card({ x: 540, y: 800 }, { w: 1000, h: 800, fill: k.color.card, r: 0 });"], ['another picture', "k.put('other', 540, 800, 900);"], ['past the kit', "k.ctx.fillStyle = '#ffffff'; k.ctx.fillRect(0, 0, 1080, 1920);"], ['nearly opaque', 'k.fill(0, 0, k.W, k.H, 0, k.color.night, 0.93);']]) about((await at(put + over))[0], 1, what!, 0.01);
    for (const [what, code, want] of [['the left half', `${put} k.fill(0, 0, 540, 1920, 0, k.color.card);`, 0.5], ['half of what is inside of the picture', "k.put('screen', 1080, 800, 900); k.fill(0, 0, k.W, 800, 0, k.color.card);", 0.5], ['a dark veil', `${put} k.fill(0, 0, k.W, k.H, 0, k.color.night, 0.55);`, 0], ['one that leaves only a ghost of it', `${put} k.fill(0, 0, k.W, k.H, 0, k.color.paper, 0.65);`, 1], ['a shade over most of it', `${put} k.fill(0, 0, k.W, 960, 0, k.color.night, 0.7);`, 0], ['words over it', `${put} k.type('place', { x: 540, y: 800 }, { size: 90, color: k.color.ink });`, 0], ['half way in', "k.put('screen', 540, 800, 900, { o: 0.3 });", 0], ['soft edges', "k.put('screen', 540, 800, 700, { crop: [0.1, 0.1, 0.8, 0.8], soft: 60 });", 0.06], ['turned, and half of it covered', "k.group({ x: 540, y: 800, r: 20 }, () => { k.put('screen', 0, 0, 900); k.fill(0, -400, 500, 800, 0, k.color.card); });", 0.5]] as const) about((await at(code))[0], want, what, 0.06);
    await photo(q, '<body style="background:#fff">'); about((await at("k.card({ x: 540, y: 800 }, { w: 960, h: 620, fill: k.color.card }, () => k.put('screen', 0, 0, 900));"))[0], 0, 'a white photo on a white card', 0.01);
    // One photo of the product over another one. The lower one is lost, the upper one is not.
    const two = await at("k.put('screen', 540, 800, 900); k.put('screen', 540, 800 + 280, 900);"); about(two[0], 0.5, 'the lower one'); about(two[1], 0, 'the upper one');
    for (const y of [800, 803, 806]) about((await at(`k.put('screen', 540, 800, 900); k.put('screen', 540, ${y}, 600, { crop: [0.1, 0.1, 0.8, 0.06] });`))[1], 0, `a single line on it, at ${y}`);
    await q.done();
  });

  it('see() tells how fast something is typed', async () => {
    const q = await makeRoot(); read(q); change<Script>(join(q.dir, 'script.json'), s => { s.texts[3]!.text.de = 'Welche Frist hat der Wartungsvertrag heute?'; });          // 43 letters
    scene(q, 's01', "k.bg(k.color.paper); if (t < 1) k.typed('question', k.pr(t, 0, 1), 60, 500, 960, { size: 40, color: k.color.ink }); else if (t < 2) k.rows('screen', 'Neue Anfrage', 540, 700, 358, 400, k.pr(t, 1, 2)); else { k.typed('question', k.pr(t, 2, 12), 60, 500, 960, { size: 40, color: k.color.ink }); k.line([[1, 1], [900, 1]], k.pr(t, 2, 12), 5, k.color.accent); }");
    const rate = (seen: Seen) => seen.news.filter(n => n.steady).map(n => [n.id, n.rate === undefined ? n.rate : Math.round(n.rate)]);
    await stage('tall', async s => assert.deepEqual([rate(await s.see(0.5)), rate(await s.see(1.5)), rate(await s.see(2.5))], [[['typed question', 43]], [['rows screen', 12]], [['typed question', 4], ['line 1', undefined]]]), { root: q.root });
    await q.done();
  });

  it('words that come with the voice have no line where the next letter is typed', async () => {
    const q = await makeRoot(), at = async (more: string) => { scene(q, 's01', `k.bg(k.color.paper); k.typed('question', 0.5, 60, 500, 960, { size: 120, color: k.color.ink${more} });`); return stage('tall', async s => ({ seen: (await s.see(1)).texts[0]!, p: readPng(await s.png(1)) }), { root: q.root, width: 1080 }); };
    const blue = (p: { at(x: number, y: number): number[] }) => { let n = 0; for (let y = 440; y < 700; y++) for (let x = 60; x < 1080; x++) if (hex(p.at(x, y) as [number, number, number]) === '#1450e5') n++; return n; }, [typed, said] = [await at(''), await at(', caret: false')];
    assert.ok(blue(typed.p) > 500, `${blue(typed.p)} blue pixels`); assert.equal(blue(said.p), 0); assert.deepEqual([said.seen.text, said.seen.size, said.seen.box], [typed.seen.text, typed.seen.size, typed.seen.box]); await q.done();
  });

  // One visible sign can be many characters: a family is seven, a flag two, a skin tone and an accent are characters of their own.
  it('what is typed is cut between two signs, never inside of one', async () => {
    const q = await makeRoot(), text = 'Für 👩‍👩‍👧 in 🇩🇪🇫🇷: 👍🏽 é ❤️', signs = [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(text)].map(x => x.segment); assert.equal(signs.length, 18);
    change<Script>(join(q.dir, 'script.json'), s => { s.texts[3]!.text.de = text; }); scene(q, 's01', `k.bg(k.color.paper); k.typed('question', (Math.floor((t + 1e-6) * 10) + 1) / ${signs.length}, 60, 500, 960, { size: 40, color: k.color.ink });`);
    await stage('tall', async s => { for (let n = 1; n <= signs.length; n++) assert.equal((await s.see((n - 1) / 10 + 0.05)).texts[0]!.text, signs.slice(0, n).join(''), `${n} signs`); }, { root: q.root });
    await q.done();
  });

  it('see() tells how much of a card or a photo is empty', async () => {
    const q = await makeRoot(); await photo(q, '<body style="background:#fff"><p style="left:0;top:200px;color:#667085;font:500 24px sans-serif">Seite 4</p>');
    const empty = async (code: string, ...want: number[]) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); const [up, down] = await stage('tall', async s => (await s.see(1)).things.at(-1)!.empty!, { root: q.root }); assert.ok(Math.abs(up - want[0]!) <= 20 && Math.abs(down - want[1]!) <= 20, `${code}: ${up}, ${down}`); };
    const card = (fill: string, draw = '') => `k.card({ x: 540, y: 900 }, { w: 900, h: 1000, fill: k.color.${fill}, shadow: true }, () => { ${draw} });`;
    await empty(card('card', 'k.fill(-300, -300, 600, 40, 0, k.color.ink);'), 200, 760); await empty(card('card'), 1000, 1000); await empty(card('accent'), 0, 0);          // white on a pale paper is no picture, a strong colour is one
    await empty("k.card({ x: 540, y: 1700 }, { w: 900, h: 1000, fill: k.color.card }, () => k.type('place', { x: 0, y: -300 }, { size: 80, color: k.color.ink }));", 170, 490);          // only what is inside of the picture
    await empty("k.put('screen', 540, 900, 900);", 220, 310);
    await q.done();
  });

  it('see() tells which cards nobody can see, and what stands on them', async () => {
    const q = await makeRoot(), flat = async (ground: string, card: string, draw = '', at = '{ x: 540, y: 900 }', more = '') => { scene(q, 's01', `k.bg(k.color.${ground}); k.card(${at}, { w: 900, h: 1000, ${card} }, () => { ${draw} }); ${more}`); return stage('tall', async s => (await s.see(1)).things.find(x => x.kind === 'card')!.flat, { root: q.root }); };
    const near = (a: number[] | undefined, b: number[]) => assert.ok(a?.every((v, i) => Math.abs(v - b[i]!) <= 10), JSON.stringify(a)), bar = 'k.fill(-300, -300, 600, 40, 0, k.color.ink);';
    near(await flat('paper', 'fill: k.color.paper', bar), [240, 600, 840, 640]); near(await flat('night', 'fill: k.color.night, r: 0', 'k.fill(-300, -300, 600, 40, 0, k.color.onNight);'), [240, 600, 840, 640]);
    near(await flat('paper', 'fill: k.color.paper', bar, '{ x: 540, y: 1700 }'), [240, 1400, 840, 1440]); assert.deepEqual(await flat('paper', 'fill: k.color.paper'), [90, 400, 90, 400], 'nothing stands on it');
    for (const [ground, card] of [['paper', 'fill: k.color.card'], ['paper', 'fill: k.color.paper, shadow: true'], ['night', 'fill: k.color.nightCard'], ['card', 'fill: k.color.accent, r: 500']]) assert.equal(await flat(ground!, card!, bar), undefined, `${card} on ${ground}`);
    for (const [x, width] of [[90, 3], [90, 4], [94, 3]]) assert.equal(await flat('paper', 'fill: k.color.paper', bar, `{ x: ${x! + 450}, y: 900 }`, `k.outline(${x}, 400, 900, 1000, 24, '#D9DFE8', ${width}, 1);`), undefined, 'a thin line around it shows where it is');
    assert.equal(await flat('paper', 'fill: k.color.paper', bar, '{ x: 540, y: 900, r: 4 }'), undefined, 'of something turned nobody measures it');
    await q.done();
  });
  it('see() tells where the corners of a turned card are, because the box around it is larger', async () => {
    const q = await makeRoot(); scene(q, 's01', `k.bg(k.color.paper); k.card({ x: 540, y: 900, s: 2, r: 30 }, { w: 200, h: 100, fill: k.color.card }, () => k.put('screen', 0, 0, 100)); k.card({ x: 540, y: 1500 }, { w: 200, h: 100, fill: k.color.card }); k.put('screen', 540, 300, 100, { r: 90 });`);
    const [turned, on, level, photo] = await stage('tall', async s => (await s.see(1)).things, { root: q.root }), round = (list?: number[][]) => list?.map(p => p.map(Math.round));
    assert.deepEqual([round(turned!.corners), turned!.box.map(Math.round)], [[[417, 713], [763, 913], [663, 1087], [317, 887]], [317, 713, 763, 1087]]);
    assert.equal(on!.corners?.length, 4, 'what lies on it is turned too'); assert.equal(level!.corners, undefined); assert.equal(photo!.corners?.length, 4, 'a photo that is turned on its own');
    await q.done();
  });
  it('the words of a turned photo can be found as well', async () => {
    const q = await makeRoot(); read(q); const a = readProject(q.root, 'mini').assets.find(x => x.id === 'screen')!, at = photos.screen[0]!.at as unknown as [number, number, number, number][];
    // The kit paints over the word inside of the same turned group, so that is where it stands.
    for (const deg of [0.2, 3, -40, 90, 200]) {
      scene(q, 's01', `k.bg(k.color.paper); k.group({ x: 540, y: 900, r: ${deg}, s: 1.1 }, () => { const photo = k.put('screen', 30, -20, 800, { crop: [0.2, 0, 0.8, 1] }); k.fill(...photo.box('Neue'), 0, k.color.accent2); });`);
      const { p, x } = await stage('tall', async s => ({ p: readPng(await s.png(1)), x: (await s.see(1)).things[0]! }), { root: q.root, width: 1080 }), spot = whereIs(x, a, at[0]!)!;
      assert.equal(x.whole, undefined); assert.equal(x.turned?.length, 4); p.box(c => hex(c) === '#5c8dff')!.forEach((v, i) => assert.ok(Math.abs(v - spot.box[i]!) <= 2, `${deg} degrees: ${spot.box}`));
      const mid = [0, 1].map(i => spot.corners.reduce((n, c) => n + c[i as 0 | 1], 0) / 4); for (const c of spot.corners) for (const [far, blue] of [[0.9, true], [1.12, false]] as const) { const [u, v] = [0, 1].map(i => Math.round(lerp(mid[i]!, c[i as 0 | 1], far))); assert.equal(hex(p.at(u!, v!)) === '#5c8dff', blue, `${deg} degrees: ${u}, ${v}`); }
    }
    scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 540, 500, 900, { r: 7 }); k.group({ x: 540, y: 500, r: 7 }, () => k.put('screen', 0, 0, 900)); k.put('screen', 540, 1400, 900); k.group({ x: 540, y: 500, r: 7 }, () => k.put('screen', 0, 0, 500, { crop: k.zoom([0, 0, 1, 1], [0.2, 0.2, 0.5, 0.5], k.pr(t, 0, 2)) }));");
    const [own, group, level, near] = await stage('tall', async s => (await s.see(1)).things, { root: q.root }); own!.turned!.flat().forEach((v, i) => assert.ok(Math.abs(v - group!.turned!.flat()[i]!) < 0.01)); assert.equal(own!.settled, true); assert.equal(near!.settled, false, 'what one sees of it moves, although its place stays');
    scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 540, 500, 900, { r: 0.05 * (1 - k.pr(t, 0, 1.05)) });"); assert.equal((await stage('tall', s => s.see(1), { root: q.root })).things[0]!.settled, true, 'the moment in which it gets straight is no movement');
    assert.equal(level!.turned, undefined); assert.deepEqual(whereIs(level!, a, at[0]!)!.box.map(Math.round), [90 + at[0]![0], 1120 + at[0]![1], 90 + at[0]![0] + at[0]![2], 1120 + at[0]![1] + at[0]![3]]); assert.equal(whereIs({ ...level!, whole: undefined } as SeenThing, a, at[0]!), null);
    await q.done();
  });

  it('see() tells how far a photo is drawn beyond its own pixels', async () => {
    const q = await makeRoot(); read(q); scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 540, 300, 900); k.put('screen', 540, 800, 630, { crop: [0, 0, 0.5, 0.5] }); k.group({ x: 540, y: 1300, s: 2, r: 10 }, () => k.put('screen', 0, 0, 540)); k.rows('screen', 'neue Anfrage', 540, 1700, 358, 400);");
    assert.deepEqual((await stage('tall', s => s.see(1), { root: q.root })).things.map(x => x.blown), [undefined, 1.4, 1.2, 2]);
    writeFileSync(join(q.dir, 'assets', 'screen.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="56"><rect width="90" height="56" fill="#1450e5"/></svg>'); change<{ assets: Asset[] }>(join(q.dir, 'assets', 'assets.json'), x => { Object.assign(x.assets[0]!, { file: 'screen.svg', w: 90, h: 56 }); });
    scene(q, 's01', "k.bg(k.color.paper); k.put('screen', 540, 300, 900);"); assert.equal((await stage('tall', s => s.see(1), { root: q.root })).things[0]!.blown, undefined, 'a drawing has no pixels'); await q.done();
  });

  it('a sequence between two of its pictures rests like a photo, although it is measured on a small canvas', async () => {
    const q = await makeRoot(), dir = join(q.dir, 'assets'); mkdirSync(join(dir, 'turn')); for (const i of [0, 1]) cpSync(join(dir, 'screen.png'), join(dir, 'turn', `00${i}.png`));
    change<{ assets: Asset[] }>(join(dir, 'assets.json'), x => { x.assets.push({ id: 'turn', file: 'turn/%03d.png', frames: 2, w: 900, h: 560, source: 'test' }); });
    scene(q, 's01', "k.bg(k.color.paper); k.frame('turn', t / 3, 540, 960, k.lerp(1000, 1030, k.pr(t, 0, 3)));");
    assert.deepEqual(await stage('tall', async s => { const out = []; for (let i = 1; i < 9; i++) out.push((await s.see(i * 0.3)).things[0]!.settled); return out; }, { root: q.root }), Array(8).fill(true)); await q.done();
  });

  it('see() tells which cards have round ends', async () => {
    const q = await makeRoot(), card = (y: number, h: number, r: string) => `k.card({ x: 540, y: ${y}, s: 1, r: 0, o: 1, age: 1 }, { w: 400, h: ${h}, fill: k.color.accent${r} });`;
    scene(q, 's01', `k.bg(k.color.paper); ${card(200, 100, ', r: 50')} ${card(400, 100, ', r: 48')} ${card(600, 100, ', r: 47')} ${card(800, 52, '')} ${card(1000, 53, '')}`);
    await stage('tall', async s => assert.deepEqual((await s.see(1)).things.map(x => x.round), [true, true, undefined, true, undefined]), { root: q.root });
    await q.done();
  });

  it('see() measures text as it is painted, also turned and scaled', async () => {
    const q = await makeRoot();
    scene(q, 's01', "k.bg(k.color.paper); k.group({ x: 540, y: 800, s: 1.3, r: t < 1 ? 0 : 20, o: 1, age: 9 }, () => k.type('ask', { x: 20, y: 30 }, { size: 80, align: 'center', color: k.color.accent }));");
    await stage('tall', async s => {
      for (const t of [.5, 2]) {
        const [seen] = (await s.see(t)).texts, real = readPng(await s.png(t)).box(c => c[0] < 150)!;
        assert.ok(Math.abs(seen!.size - 104) < .01);
        if (t < 1) seen!.box.forEach((v, i) => assert.ok(Math.abs(v - real[i]!) <= 3, `${t}: ${seen!.box} is not ${real}`));
        else assert.ok(seen!.box[0] <= real[0] + 3 && seen!.box[1] <= real[1] + 3 && seen!.box[2] >= real[2] - 3 && seen!.box[3] >= real[3] - 3);
      }
    }, { root: q.root, width: 1080 });
    await q.done();
  });

  it('see() notices what goes past the kit', async () => {
    const q = await makeRoot();
    scene(q, 's01', "k.bg('#ff0000'); const c = k.ctx; c.fillStyle = 'rgb(1 2 3 / 50%)'; c.fillRect(0, 0, 9, 9); c.font = '40px Arial'; c.fillText('Hallo', 100, 100); const g = c.createLinearGradient(0, 0, 9, 9); g.addColorStop(0, 'lime'); c.strokeStyle = g; c.strokeRect(0, 0, 5, 5); c.fillStyle = 'gold';");
    await stage('tall', async s => { const seen = await s.see(1); assert.deepEqual(seen.colors.toSorted(), ['#00ff00', '#010203', '#ff0000']); assert.deepEqual(seen.raw, ['Hallo']); assert.deepEqual(seen.fonts, ['Arial']); }, { root: q.root });
    await q.done();
  });

  it('see() tells how opaque an icon is, with that of its colour', async () => {
    const q = await makeRoot(), icons = async (code: string) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', async s => (await s.see(1)).things.map(x => [x.id, x.o]), { root: q.root }); };
    assert.deepEqual(await icons("k.icon('search', 300, 300, 200, k.color.accent); k.icon('mail', 600, 300, 200, k.alpha(k.color.accent, 0.15)); k.group({ x: 0, y: 0, o: 0.5 }, () => k.icon('check', 900, 300, 200, k.alpha(k.color.accent, 0.5)));"), [['icon search', 1], ['icon mail', 0.15], ['icon check', 0.25]]);
    await q.done();
  });

  it('a page has no free headlines', async () => {
    const [film, page] = await Promise.all((['film', 'page'] as const).map(mode => stage('tall', async s => [await s.see(2.6), await s.see(5.8)], { mode })));
    assert.deepEqual(film!.flatMap(x => x.texts.map(t => t.id)), ['contracts', 'place', 'question', 'ask']);
    assert.deepEqual(page!.flatMap(x => x.texts.map(t => t.id)), ['contracts', 'question']);
    assert.ok(film![1]!.things.some(x => x.id === 'brand.logo') && !page![1]!.things.some(x => x.id === 'brand.logo'));
  });

  it('text has to be in the plan', async () => {
    const q = await makeRoot(); scene(q, 's02', "\n\nk.type('Hallo Welt', { x: 540, y: 900 }, { color: k.color.ink });");
    await assert.rejects(stage('tall', s => s.png(4), { root: q.root }), (e: StudioError) => e.code === 'text-unknown' && /script\.json/.test(e.message) && /s02\.js, line 4, at second 4/.test(e.message));
    await q.done();
  });

  it('what drops is there from its first picture on, comes from above and lands without a bounce', async () => {
    const q = await makeRoot(), at = { x: 540, y: 900, s: 1, r: -3, o: 0.9 }; change<Edit>(join(q.dir, 'edit.json'), e => { e.moves = e.moves.map(m => (m.id === 's01.screen' ? { id: m.id, name: m.name, preset: 'drop', t: 0, tall: at, wide: at } : m)); });
    scene(q, 's01', "k.bg(k.color.paper); k.card(k.mo('s01.screen', t), { w: 600, h: 400, fill: k.color.accent, r: 0 });");
    const way = await stage('tall', async s => { const all = []; for (let i = 0; i < 12; i++) all.push((await s.see(i / 30)).things[0]!); return all.map(({ o, corners: [a, b, c] = [] }) => ({ o, y: (a![1] + c![1]) / 2, w: Math.hypot(b![0] - a![0], b![1] - a![1]), r: Math.atan2(b![1] - a![1], b![0] - a![0]) * 180 / Math.PI })); }, { root: q.root });
    const first = way[0]!, last = way.at(-1)!; assert.ok(way.every(x => x.o === 0.9), 'nothing fades in, so a film can begin with it');
    assert.ok(first.y < 860 && first.w > 660 && first.r < -6, `above, larger and turned a little more: ${JSON.stringify(first)}`); assert.ok(Math.abs(last.y - 900) < 0.1 && Math.abs(last.w - 600) < 0.1 && Math.abs(last.r + 3) < 0.01, JSON.stringify(last));
    way.slice(1).forEach((x, i) => assert.ok(x.y >= way[i]!.y - 0.01 && x.w <= way[i]!.w + 0.01 && x.r >= way[i]!.r - 0.001, `picture ${i + 1} goes back: ${JSON.stringify([way[i], x])}`));
    const steps = way.slice(1).map((x, i) => x.y - way[i]!.y).filter(y => y > 0.01); assert.ok(steps.length >= 4 && steps.every((y, i) => !i || y > steps[i - 1]!), `faster and faster: ${steps}`);
    await q.done();
  });

  it('says in plain words which way of moving it does not know', async () => {
    const q = await makeRoot(); change<{ moves: { id: string; preset: string }[] }>(join(q.dir, 'edit.json'), e => { e.moves.find(m => m.id === 's01.place')!.preset = 'drop-in'; });
    await assert.rejects(stage('tall', s => s.png(3), { root: q.root }), (e: StudioError) => e.code === 'preset-unknown' && /"s01\.place"/.test(e.message) && /"drop-in"/.test(e.message) && /pop, rise, spring, calm, drop/.test(e.message));
    await q.done();
  });

  it('names the scene that throws, whatever it throws', async () => {
    for (const [what, said] of [["'Oh'", 'Oh'], ['null', 'null'], ["new Error('nein')", 'nein']]) {
      const q = await makeRoot(); scene(q, 's02', `if (t > 5) throw ${what};`);
      await assert.rejects(stage('tall', s => s.png(5.5), { root: q.root }), (e: StudioError) => e.code === 'scene-error' && new RegExp(`^scenes/s02\\.js.*, at second 5\\.5: ${said}$`).test(e.message) || assert.fail(e.message));
      await q.done();
    }
  });

  it('what shared.js gives back is k.shared in every scene', async () => {
    const q = await makeRoot(), file = join(q.dir, 'scenes', 'shared.js'), write = (code: string) => writeFileSync(file, `const SIZE = 100;\nexport default { id: 'shared', draw(t, k) {\n${code}\n} };\n`);
    const at = (seconds: number[], mode: Mode = 'film') => { const p = readProject(q.root, 'mini'); return withStage({ ...p, scenes: { ...p.scenes, shared: file } }, { lang: 'de', format: 'tall', mode, width: 540 }, async ([s]) => { const out = []; for (const t of seconds) out.push(readPng(await s!.png(t)).box(c => hex(c) === '#1450e5')); return out; }); };
    scene(q, 's01', 'k.bg(k.color.paper); k.shared.sign(100);'); scene(q, 's02', 'k.bg(k.color.paper); k.shared.sign(500); k.shared.sign = null;');
    write('return { sign: x => k.fill(x, 200 * t, SIZE, SIZE, 0, k.color.accent) };');
    for (const mode of ['film', 'page'] as const) assert.deepEqual(await at([1, 4, 4.5, 1], mode), [[50, 100, 100, 150], [250, 400, 300, 450], [250, 450, 300, 500], [50, 100, 100, 150]], 'made anew for every picture');
    write('return { sign: x => {\n  if (t > 3.5) k.icon("nothing", x, 0, 50, k.color.accent);\n} };'); await assert.rejects(at([4]), (e: StudioError) => e.code === 'icon-unknown' && /^scenes\/shared\.js, line 4, at second 4: There is no icon/.test(e.message));
    write(''); await assert.rejects(at([1]), /scenes\/s01\.js, line 2, at second 0: .*k\.shared\.sign is not a function/); await q.done();
  });

  it('gives up on a scene that never ends, and says which one', { timeout: 60_000 }, async () => {
    const q = await makeRoot(), slow = (use: (s: StagePage) => Promise<unknown>) => stage('tall', use, { root: q.root, wait: 1500 });
    scene(q, 's02', 'if (t > 5) for (;;);');
    for (const use of [(s: StagePage) => s.png(5.5), (s: StagePage) => s.see(5.5)]) await assert.rejects(slow(use), (e: StudioError) => e.code === 'scene-slow' && /^scenes\/s02\.js, at second 5\.5: .*1\.5 seconds.*loop/.test(e.message) || assert.fail(e.message));
    await assert.rejects(slow(s => s.order(12)), (e: StudioError) => e.code === 'scene-slow' && /loop in one of the scenes/.test(e.message) || assert.fail(e.message));
    scene(q, 's01', 'for (;;);'); await assert.rejects(slow(s => s.png(4)), (e: StudioError) => e.code === 'scene-slow' && /loop in one of the scenes/.test(e.message) || assert.fail(e.message));
    await q.done();
  });

  it('words fit into the width, captions stand still, long texts wrap', async () => {
    const q = await makeRoot();
    change<Script>(join(q.dir, 'script.json'), s => { s.texts[0]!.text.de = 'Donaudampfschifffahrtsgesellschaft'; s.texts[3]!.text.de = 'Welche Kündigungsfrist hat der Wartungsvertrag in Halle 3?'; });
    scene(q, 's01', "k.bg(k.color.paper); k.type('place', { x: 540, y: 400 }, { size: 120, w: 900, align: 'center', color: k.color.ink }); k.type('contracts', { x: 60, y: 600 }, { size: 80, w: 900, color: k.color.ink }); k.typed('question', 1, 100, 800, 700, { size: 60, color: k.color.ink }); k.caption(t, 540, 1500, { size: 70, color: k.color.ink });");
    await stage('tall', async s => {
      const seen = await s.see(1), by = (id: string) => seen.texts.find(t => t.id === id)!, [a, b, c] = [by('place'), by('contracts'), by('question')];
      assert.ok(a.box[2] - a.box[0] <= 902 && a.box[2] - a.box[0] > 880, `${a.box}`); assert.equal(b.size, 80);
      assert.ok(c.box[2] <= 802, `${c.box}`); assert.ok(c.box[3] - c.box[1] > 200, 'three or more lines');
      const words = await Promise.all([.35, .75, 1.1].map(t => s.see(t).then(x => x.texts.find(y => y.id === 'caption l1')!)));
      assert.deepEqual(words.map(w => w.text), ['Alles', 'Alles an', 'Alles an einem']); assert.ok(Math.abs(words[0]!.box[0] - words[2]!.box[0]) < 1);
    }, { root: q.root });
    await q.done();
  });

  // Two lines of one headline arrive one after the other, so each is a text of its own.
  it('texts that belong together get the same size', async () => {
    const q = await makeRoot(); change<Script>(join(q.dir, 'script.json'), s => { s.texts[0]!.text.de = 'Die Antwort'; s.texts[2]!.text.de = 'mit genauer\nFundstelle im Vertrag'; });
    const sizes = (code: string) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); return stage('tall', async s => (await s.see(1)).texts.map(t => [t.id, +t.size.toFixed(2)]), { root: q.root }); }, type = (id: string, more: string) => `k.type('${id}', { x: 540, y: 400 }, { size: 124, w: 700, color: k.color.ink${more} });`;
    const [[, a], [, b]] = await sizes(type('place', '') + type('contracts', '')) as [[string, number], [string, number]]; assert.equal(a, 124); assert.ok(b < 80, `${b}`);
    assert.deepEqual(await sizes(type('place', ", with: 'contracts'") + type('contracts', ", with: ['place', 'ask']")), [['place', b], ['contracts', b]]);
    assert.deepEqual(await sizes(type('place', ", with: ['place', 'contracts']") + type('contracts', ", with: ['place', 'contracts']")), [['place', b], ['contracts', b]], 'both share one style');
    const [[, flat]] = await sizes(type('place', ", with: 'contracts', flat: true")) as [[string, number]]; assert.ok(flat < b * 0.8, `${flat}`);
    for (const mode of ['film', 'page'] as const) { scene(q, 's01', `k.bg(k.color.paper); ${type('place', ", with: 'contract'")}`); await assert.rejects(stage('tall', s => s.png(1), { root: q.root, mode }), (e: StudioError) => e.code === 'text-unknown' && /"contract"/.test(e.message)); }
    await q.done();
  });

  // Every object has a "constructor". From there a scene would reach the page around the picture, and the PIN that somebody types there.
  it('a name that every object has is as unknown as any other', async () => {
    const q = await makeRoot(), asks = { "k.at('constructor')": 'cue', "k.at('__proto__')": 'cue', "k.mo('constructor', t)": 'move', "k.type('constructor', { x: 1, y: 1 }, { color: k.color.ink })": 'text', "k.put('toString', 1, 1, 9)": 'asset', "k.icon('constructor', 1, 1, 9, k.color.ink)": 'icon' };
    for (const [ask, what] of Object.entries(asks)) { scene(q, 's01', `k.bg(k.color.paper); ${ask};`); await assert.rejects(stage('tall', s => s.png(1), { root: q.root }), (e: StudioError) => e.code === `${what}-unknown`, ask); }
    await q.done();
  });

  it('shows real shapes for all icons and names the wrong one', async () => {
    const q = await makeRoot();
    scene(q, 's01', "k.bg(k.color.paper); k.icon('unicorn', 1, 1, 9, k.color.ink);");
    await assert.rejects(stage('tall', s => s.png(1), { root: q.root }), (e: StudioError) => e.code === 'icon-unknown' && /mail, doc/.test(e.message));
    const names = Object.keys(ICONS); assert.ok(names.includes('building'));
    scene(q, 's01', `k.bg(k.color.card); ${JSON.stringify(names)}.forEach((n, i) => k.icon(n, 100 + i % 5 * 200, 100 + Math.floor(i / 5) * 200, 160, k.color.ink));`); const p = readPng(await stage('tall', s => s.png(1), { root: q.root }));
    names.forEach((n, i) => {
      let drawn = 0; const mx = 50 + i % 5 * 100, my = 50 + Math.floor(i / 5) * 100;
      for (let y = -50; y < 50; y++) for (let x = -50; x < 50; x++) if (p.at(mx + x, my + y)[0] < 200) { drawn++; assert.ok(Math.abs(x) <= 40 && Math.abs(y) <= 40, `${n} leaves its field at ${x}, ${y}`); }
      assert.ok(drawn > 200 && drawn < 3200, `${n}: ${drawn} px`);
    });
    await q.done();
  });

  it('on a page the scene runs from its first to its last moment', async () => {
    const p = readProject(r.root, 'mini'), web = await startVite(r.root), browser = await openBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 2 }), errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(`${web.url}/render/stage.html`);
      const out = await page.evaluate(async ([film, urls]) => {
        const at = (path: string) => import(/* @vite-ignore */ path), { mountFilm, createPlayer } = await at('/engine/index.ts') as typeof import('../engine/index.ts'), { loadScenes } = await at('/render/scenes.ts') as typeof import('../render/scenes.ts');
        const { scenes } = await loadScenes(urls), old = document.querySelector('canvas')!; old.width = old.height = 0;
        const cv = document.createElement('canvas'); cv.style.cssText = 'width:300px;height:600px'; document.body.append(cv);
        const m = mountFilm(cv, { film, scenes }, { scenes: ['s02'], place: { zoom: 1.2, at: [540, 900], to: [.5, .4] } }); await m.ready;
        const shot = () => cv.toDataURL(), size = [cv.width, cv.height]; m.seek(0); const a = shot(); m.seek(1); const b = shot();
        const p2 = createPlayer(cv, film, scenes, { format: 'tall', mode: 'page', zoom: 1.2, at: [540, 900], to: [.5, .4] }); await p2.load(); p2.seek(3); const a2 = shot(); p2.seek(5.999); const b2 = shot();
        cv.style.width = '200px'; await new Promise(f => setTimeout(f, 100)); const smaller = cv.width; m.destroy(); m.seek(.5); p2.destroy();
        const read = { ...film, assets: { screen: { ...film.assets.screen!, words: [{ text: 'Vorgang 7', at: [[10, 10, 80, 20]] as [number, number, number, number][], colors: [['#8a97a8', '#ffffff']] as [string, string][] }] } } }, looks: Scene = { id: 's01', draw: (_, k: Kit) => { k.put('screen', 540, 960, 500).box('Vorgang'); } }, says: Scene = { id: 's01', draw: (_, k: Kit) => { k.put('screen', 540, 960, 500).strong('Vorgang'); } };
        const needs = (of: Film, s: Scene, what?: 'words') => createPlayer(cv, of, [s, scenes[1]!], { format: 'tall', mode: 'page' }).needs(['s01'], what);
        return { size, smaller, same: [a === a2, b === b2, a !== b], needs: needs(film, scenes[0]!), words: [needs(film, scenes[0]!, 'words'), needs(read, looks, 'words'), needs(read, says, 'words')] };
      }, [filmFor(p, 'de'), sceneUrls(p)] as const);
      assert.deepEqual(out, { size: [600, 1200], smaller: 400, same: [true, true, true], needs: ['screen'], words: [[], ['screen'], ['screen']] }); assert.deepEqual(errors, []);
    } finally { await browser.close(); await web.close(); }
  });

  it('on a page a photo gets as many pixels as its largest part needs, and never more than it has', async () => {
    const q = await makeRoot(), web = await startVite(q.root), browser = await openBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 800 } }); await page.goto(`${web.url}/render/stage.html`);
      // The photo is 3000 px wide, and every line in it counts.
      const wide = await page.evaluate(() => { const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 3000; c.height = 1500; for (let i = 0; i < 3000; i += 3) { x.fillStyle = i % 2 ? '#101828' : '#5c8dff'; x.fillRect(i, 0, 3, 1500); } return c.toDataURL().split(',')[1]!; });
      writeFileSync(join(q.dir, 'assets', 'screen.png'), Buffer.from(wide, 'base64')); change<{ assets: Asset[] }>(join(q.dir, 'assets', 'assets.json'), x => { Object.assign(x.assets[0]!, { w: 3000, h: 1500 }); });
      const out = await page.evaluate(async film => {
        const { mountFilm, createPlayer } = await (import(/* @vite-ignore */ '/engine/index.ts' as string)) as typeof import('../engine/index.ts'), make = window.createImageBitmap.bind(window), sizes: (number | undefined)[] = [];
        window.createImageBitmap = ((x: ImageBitmap, o?: ImageBitmapOptions) => { if (o) sizes.push(o.resizeWidth); return make(x, o); }) as typeof make;
        const old = document.querySelector('canvas')!; old.width = old.height = 0; const cv = document.createElement('canvas'); cv.style.cssText = 'width:300px;height:533px'; document.body.append(cv);
        const show = async (code: (t: number, k: Kit) => void) => {
          const scenes: Scene[] = [{ id: 's01', draw: (t, k) => { k.bg(k.color.paper); code(t, k); } }], m = mountFilm(cv, { film, scenes }, { scenes: ['s01'] }); sizes.length = 0; await m.ready; m.seek(1); const a = cv.toDataURL(), size = [...sizes]; m.destroy();
          const full = createPlayer(cv, film, scenes, { format: 'tall', mode: 'page' }); await full.load(); full.seek(film.scenes[0]!.to - 1e-3); const same = a === cv.toDataURL(); full.destroy(); return { size: size.at(-1), same };
        };
        return [await show((_, k) => k.put('screen', 540, 500, 1000)), await show((t, k) => k.put('screen', 540, 500, 900, { crop: k.zoom([0, 0, 1, 1], [.2, .2, .45, .45], k.pr(t, k.from, k.to - .1)) })), await show((_, k) => k.put('screen', 540, 500, 1000, { crop: [.4, .4, .1, .1] }))];
      }, filmFor(readProject(q.root, 'mini'), 'de'));
      assert.deepEqual(out.map(x => x.size), [800, Math.ceil(900 / .45 * 800 / 1080), undefined]); assert.equal(out[2]!.same, true, 'it is as sharp as the file');
    } finally { await browser.close(); await web.close(); await q.done(); }
  });

  it('a changed film goes on without loading its pictures again', async () => {
    const p = readProject(r.root, 'mini'), film = filmFor(p, 'de'), web = await startVite(r.root), browser = await openBrowser();
    try {
      const page = await browser.newPage(), asked: string[] = [];
      page.on('request', q => { if (q.url().includes('/assets/')) asked.push(q.url()); });
      await page.goto(`${web.url}/render/stage.html`);
      const next = structuredClone(film); next.moves['s01.screen']!.tall.x += 60; next.colors.accent = next.brand.colors.success ?? '#101828'; next.texts.contracts!.text = 'Anderes'; next.duration = 5;
      const other = structuredClone(next); other.assets.screen!.url += '&new=1';
      const out = await page.evaluate(async ([a, b, c, urls]) => {
        const at = (path: string) => import(/* @vite-ignore */ path), { createPlayer } = await at('/engine/index.ts') as typeof import('../engine/index.ts'), { loadScenes } = await at('/render/scenes.ts') as typeof import('../render/scenes.ts');
        const { scenes } = await loadScenes(urls), cv = document.querySelector('canvas')!, view = { format: 'tall', mode: 'film' } as const; cv.width = 540; cv.height = 960;
        const drawn = (p: ReturnType<typeof createPlayer>, t: number) => { p.seek(t); return cv.toDataURL(); };
        const one = createPlayer(cv, a, scenes, view); await one.load(); const before = drawn(one, 2.6);
        one.update(b); const changed = drawn(one, 2.6), length = one.duration, same = one.film === b; one.update(a); const back = drawn(one, 2.6);
        one.update(c); const missing = drawn(one, 2.6); await one.load(); const loaded = drawn(one, 2.6);
        const two = createPlayer(cv, b, scenes, view); await two.load(); const fresh = drawn(two, 2.6);
        one.update(b, []); return { changed: changed === fresh && changed !== before, back: back === before, missing: missing !== fresh, loaded: loaded === fresh, length, same, empty: drawn(one, 2.6) !== fresh };
      }, [film, next, other, sceneUrls(p)] as const);
      assert.deepEqual(out, { changed: true, back: true, missing: true, loaded: true, length: 5, same: true, empty: true });
      assert.deepEqual(asked.map(u => u.includes('new=1')), [false, true, false], 'the first film loads its picture once, the new address once, the second player once');
    } finally { await browser.close(); await web.close(); }
  });

  it('a font or a picture that could not be loaded is tried again the next time', async () => {
    const p = readProject(r.root, 'mini'), film = filmFor(p, 'de'), web = await startVite(r.root), browser = await openBrowser();
    try {
      const page = await browser.newPage(), font = film.brand.fonts.display.files[0]!.url.split('?')[0]!, bad = new Set([font, film.assets.screen!.url.split('?')[0]!]), asked: string[] = [];
      await page.route(u => bad.has(u.pathname), async q => { const { pathname } = new URL(q.request().url()); asked.push(pathname); if (asked.filter(x => x === pathname).length === 1) await q.fulfill({ status: 503 }); else await q.continue(); });
      await page.goto(`${web.url}/render/stage.html`);
      const out = await page.evaluate(async ([film, urls, families]) => {
        const at = (path: string) => import(/* @vite-ignore */ path), { createPlayer } = await at('/engine/index.ts') as typeof import('../engine/index.ts'), { loadScenes } = await at('/render/scenes.ts') as typeof import('../render/scenes.ts');
        const { scenes } = await loadScenes(urls), cv = document.querySelector('canvas')!, player = createPlayer(cv, film, scenes, { format: 'tall', mode: 'film' }), all = () => [...document.fonts].filter(f => families.includes(f.family.replaceAll('"', ''))).length;
        const tries: string[] = []; for (let i = 0; i < 4; i++) tries.push(await player.load(i ? undefined : []).then(() => 'loaded', (e: Error) => e.message)); return { tries, fonts: all() };
      }, [film, sceneUrls(p), [film.brand.fonts.display.family]] as const);
      const files = new Set([film.brand.fonts.display, film.brand.fonts.body, film.brand.fonts.logo].filter(f => f.family === film.brand.fonts.display.family).flatMap(f => f.files.map(x => `${x.weight}|${x.url}`)));
      assert.match(out.tries[0]!, new RegExp(`The file ${font.replace(/[.\\]/g, '\\$&')} cannot be loaded \\(503\\)`)); assert.match(out.tries[1]!, /screen\.png cannot be loaded \(503\)/); assert.deepEqual(out.tries.slice(2), ['loaded', 'loaded']);
      assert.equal(out.fonts, files.size, 'each font once'); assert.deepEqual(asked.sort(), [...bad].flatMap(x => [x, x]).sort(), 'what is there is not asked for again');
    } finally { await browser.close(); await web.close(); }
  });

  it('letters and markers can keep up with the voice', async () => {
    const q = await makeRoot(), at = async (value: string) => (await says(q, value) as number[]).map(v => +v.toFixed(3));
    const list = await at("const all = []; for (let s = 0; s <= 80; s++) all.push(k.spoken('l1', s / 20)); return all;"); assert.equal(list[0], 0); assert.equal(list.at(-1), 1); assert.ok(list.every((v, i) => !i || v >= list[i - 1]!), 'it never goes back');
    const [all, one, two] = [await at("const all = []; for (let s = 0; s <= 80; s++) all.push(k.spoken('l1', s / 20)); return all;"), await at("const all = []; for (let s = 0; s <= 80; s++) all.push(k.spoken('l1', s / 20, 'einem')); return all;"), await at("const all = []; for (let s = 0; s <= 80; s++) all.push(k.spoken('l1', s / 20, 'an einem Ort')); return all;")];
    const from = (v: number[]) => v.findIndex(x => x > 0), to = (v: number[]) => v.findIndex(x => x === 1); assert.ok(from(all) < from(two) && from(two) < from(one) && to(one) < to(two) && to(two) === to(all), `${from(all)} ${from(two)} ${from(one)} ${to(one)} ${to(two)} ${to(all)}`);
    const fails = async (code: string, more: RegExp) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); await assert.rejects(stage('tall', s => s.png(1), { root: q.root }), (e: StudioError) => (e.code === 'line-unknown' && more.test(e.message)) || assert.fail(`${e.code}: ${e.message}`)); };
    await fails("k.spoken('l9', t)", /no line "l9"/); await fails("k.spoken('l1', t, 'zwei Orten')", /does not say "zwei Orten"\. It says: "Alles an einem Ort\."/); await q.done();
  });

  it('the engine is small', async () => {
    const out = await build({ configFile: false, logLevel: 'error', root: STUDIO_DIR, build: { write: false, minify: true, lib: { entry: join(STUDIO_DIR, 'engine/mount.ts'), formats: ['es'] } } });
    const code = (Array.isArray(out) ? out[0]! : out as { output: { type: string; code?: string }[] }).output.map(x => ('code' in x ? x.code ?? '' : '')).join('').replace(/^\s*\/\/ .*$/gm, ''), size = gzipSync(code).length;          // without the comments that name the files: they would make the number depend on the folder the test is started in
    assert.ok(size < 20 * 1024, `${size} bytes`); assert.ok(!/node:/.test(code));                 // every visitor of a product page loads it: less than one photo
  });
});

describe('scene code', () => {
  it('finds what would make a picture depend on more than the second', async () => {
    const { sceneIssues } = await import('../project/scene-code.ts'), q = await makeRoot();
    scene(q, 's01', 'const a = Math.random(), b = Date.now(); k.Date; k.pick({ window: 1 }, 2);'); writeFileSync(join(q.dir, 'scenes', 's02.js'), "import x from './y.js';\nlet n = 0;\nexport default { id: 's02', draw(t, k) { n++; } };\n");
    assert.deepEqual(sceneIssues(readProject(q.root, 'mini')).map(i => `${i.where} ${i.code}`), ['s01.js:2 scene-impure', 's01.js:2 scene-impure', 's02.js:1 scene-import', 's02.js:2 scene-memory']);
    writeFileSync(join(q.dir, 'scenes', 's01.js'), 'export default {\n  id: "s01",\n  draw(t, k) { k.bg( }\n};\n'); writeFileSync(join(q.dir, 'scenes', 's02.js'), "export default { id: 's01', draw() {} };");
    const [a, b] = sceneIssues(readProject(q.root, 'mini')); assert.equal(a!.code, 'scene-syntax'); assert.match(a!.text, /s01\.js, line 3/); assert.equal(b!.code, 'scene-shape');
    await assert.rejects(stage('tall', s => s.png(0), { root: q.root }), (e: StudioError) => e.code === 'scene-syntax');
    assert.deepEqual(sceneIssues(readProject(r.root, 'mini')), []);
    change<Edit>(join(q.dir, 'edit.json'), () => {}); await q.done();
  });

  it('holds shared.js to the same rules', async () => {
    const { sceneIssues } = await import('../project/scene-code.ts'), q = await makeRoot(), file = join(q.dir, 'scenes', 'shared.js'), found = (code: string) => { writeFileSync(file, code); return sceneIssues({ ...readProject(q.root, 'mini'), scenes: { shared: file } }); };
    assert.deepEqual(found("import x from './y.js';\nlet n = 0;\nexport default { id: 'shared', draw: (t, k) => ({ now: Date.now() }) };\n").map(i => `${i.where} ${i.code}`), ['shared.js:1 scene-import', 'shared.js:2 scene-memory', 'shared.js:3 scene-impure']);
    assert.deepEqual(found("const SIZE = 9;\nexport default { id: 'shared', draw: (t, k) => ({ sign: x => k.fill(x, 0, SIZE, SIZE, 0, k.color.accent) }) };\n"), []);
    const [wrong] = found('export const sign = k => k.bar();\n'); assert.equal(wrong!.code, 'scene-shape'); assert.match(wrong!.text, /export default \{ id: 'shared', draw\(t, k\) \{ return \{ … \}; \} \}$/); await q.done();
  });
});
