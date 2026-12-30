// The engine in a real browser.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { framed } from '../checks/frames.ts';
import { ratio, rgb } from '../engine/math.ts';
import type { Seen } from '../engine/seen.ts';
import type { Edit, Film, Format, Kit, Mode, Scene, Script, Words } from '../engine/types.ts';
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
/** Puts another photo of 900 x 560 px in the place of "screen": this page. Its paragraphs are the words, and they know their colours. */
async function photo(t: TestRoot, html: string): Promise<void> {
  const browser = await openBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 560 } }); await page.setContent(`<style>*{margin:0}p{position:absolute;padding:20px;white-space:nowrap}</style>${html}`);
    const words = await page.evaluate(() => [...document.querySelectorAll('p')].map((p): Words => {
      const x = p.firstChild as Text, s = getComputedStyle(p), hex = (c: string) => `#${c.match(/\d+/g)!.slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('')}`;
      return { text: x.data, at: [...x.data.matchAll(/\S+/g)].map(m => { const r = document.createRange(); r.setStart(x, m.index); r.setEnd(x, m.index + m[0].length); const b = r.getBoundingClientRect(); return [Math.floor(b.left), Math.floor(b.top), Math.ceil(b.width) + 1, Math.ceil(b.height)]; }), colors: [[hex(s.color), hex(s.backgroundColor)]] };
    }));
    writeFileSync(join(t.dir, 'assets', 'screen.png'), await page.screenshot()); writeFileSync(join(t.dir, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: words } }));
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
    const turned = await at(`${put}, soft: 90, r: 30 });`); for (const [d, want] of [[-223, 0], [-180, 0.5], [-130, 1], [0, 1], [180, 0.5]] as const) about(left(turned.p, Math.round(540 + d * Math.cos(Math.PI / 6)), Math.round(800 + d * Math.sin(Math.PI / 6))), want); assert.equal(turned.soft, undefined);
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

  it('see() tells how much of a card or a photo is empty', async () => {
    const q = await makeRoot(); await photo(q, '<body style="background:#fff"><p style="left:0;top:200px;color:#667085;font:500 24px sans-serif">Seite 4</p>');
    const empty = async (code: string, ...want: number[]) => { scene(q, 's01', `k.bg(k.color.paper); ${code}`); const [up, down] = await stage('tall', async s => (await s.see(1)).things.at(-1)!.empty!, { root: q.root }); assert.ok(Math.abs(up - want[0]!) <= 20 && Math.abs(down - want[1]!) <= 20, `${code}: ${up}, ${down}`); };
    const card = (fill: string, draw = '') => `k.card({ x: 540, y: 900 }, { w: 900, h: 1000, fill: k.color.${fill}, shadow: true }, () => { ${draw} });`;
    await empty(card('card', 'k.fill(-300, -300, 600, 40, 0, k.color.ink);'), 200, 760); await empty(card('card'), 1000, 1000); await empty(card('accent'), 0, 0);          // white on a pale paper is no picture, a strong colour is one
    await empty("k.card({ x: 540, y: 1700 }, { w: 900, h: 1000, fill: k.color.card }, () => k.type('place', { x: 0, y: -300 }, { size: 80, color: k.color.ink }));", 170, 490);          // only what is inside of the picture
    await empty("k.put('screen', 540, 900, 900);", 220, 310);
    await q.done();
  });

  it('see() tells where the corners of a turned card are, because the box around it is larger', async () => {
    const q = await makeRoot(); scene(q, 's01', `k.bg(k.color.paper); k.card({ x: 540, y: 900, s: 2, r: 30 }, { w: 200, h: 100, fill: k.color.card }, () => k.put('screen', 0, 0, 100)); k.card({ x: 540, y: 1500 }, { w: 200, h: 100, fill: k.color.card }); k.put('screen', 540, 300, 100, { r: 90 });`);
    const [turned, on, level, photo] = await stage('tall', async s => (await s.see(1)).things, { root: q.root }), round = (list?: number[][]) => list?.map(p => p.map(Math.round));
    assert.deepEqual([round(turned!.corners), turned!.box.map(Math.round)], [[[417, 713], [763, 913], [663, 1087], [317, 887]], [317, 713, 763, 1087]]);
    assert.equal(on!.corners?.length, 4, 'what lies on it is turned too'); assert.equal(level!.corners, undefined); assert.equal(photo!.corners?.length, 4, 'a photo that is turned on its own');
    await q.done();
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

  it('says in plain words which way of moving it does not know', async () => {
    const q = await makeRoot(); change<{ moves: { id: string; preset: string }[] }>(join(q.dir, 'edit.json'), e => { e.moves.find(m => m.id === 's01.place')!.preset = 'drop-in'; });
    await assert.rejects(stage('tall', s => s.png(3), { root: q.root }), (e: StudioError) => e.code === 'preset-unknown' && /"s01\.place"/.test(e.message) && /"drop-in"/.test(e.message) && /pop, rise, spring, calm/.test(e.message));
    await q.done();
  });

  it('names the scene that throws, whatever it throws', async () => {
    for (const [what, said] of [["'Oh'", 'Oh'], ['null', 'null'], ["new Error('nein')", 'nein']]) {
      const q = await makeRoot(); scene(q, 's02', `if (t > 5) throw ${what};`);
      await assert.rejects(stage('tall', s => s.png(5.5), { root: q.root }), (e: StudioError) => e.code === 'scene-error' && new RegExp(`^scenes/s02\\.js.*, at second 5\\.5: ${said}$`).test(e.message) || assert.fail(e.message));
      await q.done();
    }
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
    await q.done();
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

  it('the engine is small', async () => {
    const out = await build({ configFile: false, logLevel: 'error', root: STUDIO_DIR, build: { write: false, minify: true, lib: { entry: join(STUDIO_DIR, 'engine/index.ts'), formats: ['es'] } } });
    const code = (Array.isArray(out) ? out[0]! : out as { output: { type: string; code?: string }[] }).output.map(x => ('code' in x ? x.code ?? '' : '')).join(''), size = gzipSync(code).length;
    assert.ok(size < 15 * 1024, `${size} bytes`); assert.ok(!/node:/.test(code));                 // every visitor of a product page loads it. The number moves by some bytes with the folder the test is started in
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
});
