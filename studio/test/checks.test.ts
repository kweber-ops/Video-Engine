// The ten checks: a good film passes, and each kind of mistake is found, with its second, its name and what helps.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { facts } from '../checks/facts.ts';
import { loud } from '../checks/file.ts';
import { kit, safe, unshown } from '../checks/kit.ts';
import { hops, used } from '../checks/layout.ts';
import { numbersIn } from '../checks/numbers.ts';
import { beat, blank, ending, life, pace, quote, read, says, start, titled } from '../checks/pace.ts';
import { order, still } from '../checks/picture.ts';
import { framed } from '../checks/frames.ts';
import { sender } from '../checks/craft.ts';
import { faults } from '../checks/hints.ts';
import { resting } from '../checks/words.ts';
import { gather, runChecks, type Check, type Finding, type Result } from '../checks/run.ts';
import type { Box, News, Seen, SeenFrame, SeenText, SeenThing } from '../engine/seen.ts';
import type { Edit, Film, Format, Lang, Script } from '../engine/types.ts';
import { checkRows } from '../commands/checks.ts';
import { approve, createKey, draftReady } from '../project/approve.ts';
import { filmFor } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject } from '../project/read.ts';
import type { Draft } from '../render/export.ts';
import { drawStills } from '../render/stills.ts';
import { tool } from '../setup/tools.ts';
import { change, makeRoot, readFile, tones, type TestRoot } from './helpers.ts';

const IDS = ['start', 'beat', 'pace', 'read', 'kit', 'loud', 'order', 'safe', 'still', 'facts'] as const;
const PIN = '246810';
type Checks = Record<Check['id'], Check>;

const file = (r: TestRoot, ...names: string[]) => join(r.dir, ...names), p = (r: TestRoot) => readProject(r.root, 'mini');
const scene = (r: TestRoot, id: string, code: string, before = '') => writeFileSync(file(r, 'scenes', `${id}.js`), `${before}export default { id: '${id}', draw(t, k) {\n${code}\n} };\n`);
const script = (r: TestRoot, edit: (s: Script) => void) => change<Script>(file(r, 'script.json'), edit);
const decide = (r: TestRoot, edit: (e: Edit) => void) => change<Edit>(file(r, 'edit.json'), edit);
const move = (e: Edit, id: string) => e.moves.find(m => m.id === id)!;
const said = (r: TestRoot, id: string, de: string) => script(r, s => { s.texts.find(t => t.id === id)!.text.de = de; });
async function check(r: TestRoot, format: Format = 'tall', lang: Lang = 'de', draft?: Draft): Promise<Checks> {
  return Object.fromEntries((await runChecks(p(r), { format, lang, ...(draft ? { draft } : {}) })).map(c => [c.id, c])) as Checks;
}
/** Something is wrong, and one entry says all of this: in its sentence or in what helps. */
function names(c: Pick<Check, 'items'> & { state?: string }, ...parts: RegExp[]) {
  if (c.state) assert.equal(c.state, 'bad', JSON.stringify(c, null, 1));
  const item = c.items.find(i => parts.every(x => x.test(`${i.text} ${i.fix}`)));
  assert.ok(item, `no entry says ${parts.join(' and ')}: ${JSON.stringify(c.items, null, 1)}`);
  return item;
}
const fine = (c: Pick<Check, 'items' | 'found'>) => assert.deepEqual(c.items, [], c.found);

/** A film in a folder of its own, with these changes. Its picture was put in by hand and shows no words. */
const films: TestRoot[] = [];
async function film(...changes: ((r: TestRoot) => void)[]): Promise<TestRoot> { const r = await makeRoot(); films.push(r); change<{ assets: { fact?: string }[] }>(file(r, 'assets', 'assets.json'), a => { a.assets[0]!.fact = 'none'; }); for (const f of changes) f(r); return r; }
after(async () => { for (const r of films) await r.done(); });

describe('checks: the good film', () => {
  it('passes in the other format and language, without a draft', async () => {
    const r = await film(), c = await check(r, 'wide', 'en');
    assert.deepEqual(Object.values(c).map(x => [x.n, x.id]), IDS.map((id, i) => [i + 1, id]));
    for (const x of Object.values(c)) {
      assert.equal(x.state, x.id === 'loud' || x.id === 'still' ? 'open' : 'ok', JSON.stringify(x, null, 1));
      assert.ok(x.name && x.found && !/\.$|undefined|NaN/.test(x.found), `${x.id}: ${x.found}`);
    }
    assert.match(c.loud.items[0]!.fix, /npx studio export mini --format wide --lang en/);
    assert.deepEqual(['start', 'beat', 'pace', 'read', 'kit', 'order', 'safe', 'facts'].flatMap(id => c[id as 'start'].items), []);
    assert.equal(existsSync(file(r, 'out')), false, 'without a draft nothing is written');
  });
});

describe('checks: one change is found', () => {
  it('no picture at the start, a change beside the beat, and what is not from the brand kit', async () => {
    const r = await film(r => {
      script(r, s => { s.scenes[0]!.to = s.scenes[1]!.from = 3.25; s.texts.push({ id: 'nine', role: 'label', fact: 'none', text: { de: 'Ein zwei – drei vier fünf sechs sieben acht neun', en: 'one' } }, { id: 'tiny', role: 'label', fact: 'none', text: { de: 'Klein', en: 'Tiny' } }); });
      scene(r, 's01', "k.bg(k.color.paper); k.type('place', k.mo('s01.place', t), { size: 92, color: k.color.ink });");
      scene(r, 's02', `k.bg(k.color.night); k.type('ask', k.mo('s02.ask', t), { size: 104, color: k.color.onNight });
        k.fill(100, 700, 300, 100, 0, '#ff0000');
        k.type('tiny', { x: 540, y: 900, s: 0.5, r: 0, o: 1, age: 9 }, { size: 80, color: k.color.onNight });
        k.type('nine', { x: 540, y: 1000, s: 1, r: 0, o: 1, age: 9 }, { size: 60, w: 780, color: k.color.onNight });
        k.ctx.font = '60px "Comic Sans MS"'; k.ctx.fillStyle = k.color.onNight; k.ctx.fillText('Von Hand', 200, 1100);`);
    }), c = await check(r);
    names(c.start, /0\.0 to 2\.0 s/, /0 % of the picture/, /at least 8 %/);
    names(c.start, /1\.0 s/, /product/, /never/);
    names(c.beat, /3\.25 s/, /"die Frage"/, /3\.0 s and 3\.5 s/, /scenes\/s01\/to and scenes\/s02\/from with op/);
    names(c.kit, /3\.3 to 5\.9 s/, /#ff0000/, /scenes\/s02\.js/);
    names(c.kit, /"Klein"/, /40 px/, /56 px/);
    names(c.kit, /"Ein zwei – drei vier/, /9 words/, /at most 8/);          // a dash is not a word
    names(c.kit, /"Von Hand"/, /ctx\.fillText/, /k\.type/);
    names(c.kit, /Comic Sans MS/, /Space Grotesk/);
  });

  it('a late product, a still picture and a headline that is gone too soon', async () => {
    const r = await film(r => {
      script(r, s => { s.texts.push({ id: 'long', role: 'headline', fact: 'none', text: { de: 'Vierunddreißig Zeichen sind viele.', en: 'one' } }); });
      decide(r, e => { move(e, 's01.screen').t = 1.92; move(e, 's01.contracts').t = 0.9; });
      const s01 = readFile(file(r, 'scenes', 's01.js'));
      writeFileSync(file(r, 'scenes', 's01.js'), s01.replace("k.type('place'", "k.type('long', { x: 540, y: 1200, s: 1, r: 0, o: t >= 1.5 && t < 2.7 ? 1 : 0, age: 9 }, { size: 56, w: 780, color: k.color.ink });\n    k.type('place'"));
      decide(r, e => { e.moves.push({ ...move(e, 's01.contracts'), id: 's02.late', name: 'Nachzügler', t: 2.8 }); });
      const s02 = readFile(file(r, 'scenes', 's02.js'));
      writeFileSync(file(r, 'scenes', 's02.js'), s02.replace(/^\s*k\.(outline|pointer)\(.*$/gm, '').replace('at + 1.3', 'at + 1.2').replace("k.type('ask'", "k.card(k.mo('s02.late', t), { w: 200, h: 100, fill: k.color.accent });\n    k.type('ask'"));
    }), c = await check(r);
    assert.equal('Vierunddreißig Zeichen sind viele.'.length, 34);
    names(c.start, /1\.0 s/, /"Bildschirm"/, /2\.0 s/, /1\.0 s earlier/, /s01\.screen/);
    assert.equal(c.start.items.length, 1, 'the picture itself is there at second 2');
    names(c.pace, /4\.2 to 5\.8 s/, /1\.6 s/, /at most 1\.2 s/, /"Nachzügler" start 0\.4 s earlier/);
    names(c.read, /"Vierunddreißig Zeichen sind viele\."/, /1\.2 s/, /34 characters/, /2\.3 s/, /shorten it to 15 characters \(texts\/long with op\)/);
    assert.equal(c.read.items.length, 1);
  });

  it('texts that are covered or too wide, and a spoken word that nobody can read', async () => {
    const good = await film(), seen = await import('../render/browser.ts').then(b => b.withStage(p(good), { lang: 'de', format: 'tall', width: 540 }, ([s]) => s!.see(2.5)));
    const word = seen.texts.find(t => t.id === 'contracts')!, wide = word.box[2] - word.box[0];
    const r = await film(r => {
      decide(r, e => { move(e, 's01.place').tall.y = 120; });
      writeFileSync(file(r, 'scenes', 's01.js'), readFile(file(r, 'scenes', 's01.js')).replace('{ w: 400, h: 130, fill: k.color.accent, r: 65', `{ w: ${wide + 40 - 60}, h: 130, fill: k.color.accent, r: 20`));
      said(r, 'ask', 'Per Frage\nfinden.');
    }), c = await check(r);
    names(c.safe, /"Alles an einem Ort\."/, /instagram-reel/, /269 px/, /Move it \d+ px down/, /s01\.place/);
    names(c.safe, /"Verträge"/, /60 px too wide for its card/);
    const spoken = names(c.safe, /spoken/, /"durchsuchbar\."/, /4\.0/);
    assert.equal(c.safe.items.length, 3, JSON.stringify(c.safe.items, null, 1));
    assert.doesNotMatch(spoken.text, /Frage/);
  });

  it('texts in the colour of what is behind them, and under something else', async () => {
    const r = await film(r => {
      script(r, s => { for (const [id, de] of [['same', 'Fragen'], ['under', 'Darunter'], ['pale', 'Blass']] as const) s.texts.push({ id, role: 'ui', fact: 'none', text: { de, en: de } }); });
      scene(r, 's02', `k.bg(k.color.night); k.type('ask', k.mo('s02.ask', t), { size: 104, color: k.color.onNight });
        k.card({ x: 540, y: 900 + 60 * t, s: 1, r: 0, o: 1, age: 9 }, { w: 400, h: 130, fill: k.color.accent }, () => k.type('same', { x: 0, y: 0 }, { size: 60, color: k.color.accent }));
        k.type('under', { x: 300, y: 700 }, { size: 60, color: k.color.onNight }); k.fill(80, 600, 500, 200, 0, k.color.card);
        k.card({ x: 540, y: 500, id: 'white' }, { w: 400, h: 120, fill: k.color.card }, () => k.type('pale', { x: 0, y: 0 }, { size: 56, face: 'body', color: k.color.muted }));`);
    }), c = await check(r), unseen = c.safe.items.filter(i => /nobody can see/.test(i.text)).map(i => /"(.*?)"/.exec(i.text)![1]);
    assert.deepEqual(unseen.sort(), ['Darunter', 'Fragen'], JSON.stringify(c.safe.items, null, 1));
  });

  it('what a careless film does with its places, its times and its photos', async () => {
    const r = await film(r => {
      script(r, s => { s.texts.push({ id: 'more', role: 'headline', fact: 'F1', text: { de: 'Und zwar sofort.', en: 'At once.' } }, { id: 'demo', role: 'note', fact: 'none', text: { de: 'Demo', en: 'Demo' } }, { id: 'trial', role: 'note', fact: 'none', text: { de: 'Probe', en: 'Trial' } }); });
      writeFileSync(file(r, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: [{ text: 'Neue Anfrage', at: [[690, 100, 70, 34], [765, 100, 90, 34]] }] } }));
      scene(r, 's01', `const m = k.mo('s01.screen', t), z = k.lerp(1, 1.04, k.pr(t, k.from, k.to)); k.bg(k.color.paper);
        k.card({ ...m, s: m.s * z }, { w: 700, h: 500, fill: k.color.card }, () => { const [x, y, w, h] = k.put('screen', -120, 0, 1200).box('Neue'); if (t > 0.5) k.type('trial', { x: x + w / 2, y: y + h / 2 }, { size: 56, color: k.color.ink }); });
        k.type('place', k.mo('s01.place', t), { size: 92, color: k.color.ink }); if (t > 0.5) { k.type('more', { x: 540, y: 494 }, { size: 80, color: k.color.ink }); k.type('demo', { x: 540, y: 1084 }, { size: 56, color: k.color.ink }); }`);
      scene(r, 's02', `k.bg(k.color.paper); k.card(k.mo('s01.screen', t), { w: 700, h: 500, fill: k.color.card }); if (t >= 4.7) k.type('brand.url', { x: 540, y: 400 }, { size: 60, color: k.color.ink });`);
    }), c = await check(r);
    names(c.start, /0\.0 to 0\.4 s/, /"Alles an einem Ort\." can be read only from 0\.4 s on/, /0\.3 s earlier \(moves\/s01\.place with op\)/);
    names(c.beat, /3\.0 s/, /"Bildschirm" jumps: 3\.8 % smaller/, /728 px wide/); assert.equal(c.beat.found, '1 of 1 changes, 1 thing jumps');
    names(c.pace, /Nothing moves at all for 2\.9 s of 6\.0 s/); names(c.pace, /3\.0 to 4\.6 s: nothing moves for 1\.6 s/, /scenes\/s02\.js/); assert.match(c.pace.found, /^longest wait .*, 48 % without any movement$/);
    names(c.read, /4\.8 to 6\.0 s: "mustermarke\.example" rests for only 1\.2 s/, /at least 2 s/); names(c.kit, /"Alles an einem Ort\." and "Und zwar sofort\." are two lines of one headline, but 92 and 80 px high/);
    names(c.safe, /the right edge of its card cuts off "Neue Anfrage" in the photo "screen"/, /k\.crop\('screen', 'Neue Anfrage', width, height\)/); names(c.safe, /only 6 px between "Und zwar sofort\." and "Bildschirm"/); names(c.safe, /only \d\d % of the width and \d\d % of the height/, /above y 1248/);
    assert.match(c.safe.found, /, lines cut off, a text on words of a photo, things that touch, picture used on \d\d x \d\d %$/); names(c.safe, /"Probe" lies on "Neue Anfrage" in the photo "screen"\. Nobody can read them\./); names({ items: c.safe.hints! }, /only 14 px between "Demo" and "Bildschirm"/); names({ items: c.safe.hints! }, /1\.4 times as large as it is/);
  });

  it('texts that nobody gets to see, and a headline by another name', async () => {
    const ids = ['out', 'never', 'other', 'page', 'copied'], r = await film(r => {
      script(r, s => { for (const id of [...ids, 'big']) s.texts.push({ id, role: 'label', fact: 'none', text: { de: `Das Wort ${id}`, en: `The word ${id}` } }); }); writeFileSync(file(r, 'page.json'), JSON.stringify({ sections: [{ text: 'Das Wort copied' }] }));
      const s01 = file(r, 'scenes', 's01.js'); writeFileSync(s01, readFile(s01).replace("k.type('place'", `k.type('out', { x: -900, y: 300 }, { size: 60, color: k.color.ink });
        if (k.format === 'wide') k.type('other', { x: 300, y: 1000 }, { size: 60, color: k.color.ink }); if (k.mode === 'page') k.card({ x: 540, y: 200 }, { w: 800, h: 100, fill: k.color.card }, () => k.type('page', { x: 0, y: 0 }, { size: 60, color: k.color.ink }));
        if (t > 1 && t < 1.35) k.type('big', { x: 540, y: 300 }, { size: 92, color: k.color.ink });
        k.type('place'`));
    }), c = await check(r), hints = { items: (c.safe.hints ?? []).filter(x => !/the logo/.test(x.text)) };
    names(hints, /^No scene shows the text "Das Wort never", not even for 0\.1 s\./, /k\.type\('never', …\)/); names(hints, /^0\.0 to 2\.9 s: "Das Wort out" is in the film, but nobody can read it: it lies outside of the picture\./); assert.equal(hints.items.length, 2, JSON.stringify(hints.items, null, 1));
    names(c.read, /"Das Wort big" can be read for 0\.3 s, its 12 characters need 1\.0 s\./, /It is a label, but so large that people take it for a headline, so it counts as one\./);
  });
  it('a frame, words that fade out and a round button, as the kit draws them', async () => {
    const one = async (style: string, inside: string, size: number) => (await check(await film(r => {
      writeFileSync(file(r, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: [{ text: 'Neue Anfrage', at: [[20, 100, 70, 34], [130, 100, 105, 34]], colors: [['#999999', '#ffffff'], ['#999999', '#ffffff']] }] } }));
      scene(r, 's01', `const m = k.mo('s01.screen', t), more = k.pick(440, 0); k.bg(k.color.paper);
        k.card({ ...m, y: m.y + more }, { w: 880, h: 560 + 2 * more, fill: k.color.card, r: 28 }, () => { const photo = k.put('screen', 0, -more, 880, { crop: [0.05, 0, 0.9, 1]${style} }); ${inside} k.fill(-440, 310 - more, 880, 2 * more, 0, k.color.accent2); });
        k.card(k.mo('s01.contracts', t), { w: 400, h: 130, fill: k.color.accent, r: 65 }, () => { k.type('contracts', { x: 0, y: 0 }, { size: ${size}, color: k.color.onAccent }); }); k.type('place', { ...k.mo('s01.place', t), o: 1 }, { size: 80, color: k.color.ink });`);
    }))).safe, line = (margin: number) => `k.outline(...photo.box('Anfrage', ${margin}), 8, k.color.accent, 6, k.pr(t, 0.4, 0.8));`;
    const bad = await one('', line(2), 84); assert.equal(bad.items.length, 4, JSON.stringify(bad.items, null, 1)); assert.match(bad.found, /1 text too large for the card, a frame over words or around words that nobody can read, lines cut off,/);
    names(bad, /"Verträge" is \d+ px too wide/, /at round ends 46 px/); names(bad, /0\.9 to 2\.9 s: the frame around "Anfrage" runs through the words inside of it/); names(bad, /points at "Anfrage", but these words are too pale: 2\.8 to 1/, /Make them stronger: .*photo\.strong\('Anfrage'\)/); names(bad, /the left edge of its card cuts off "Neue Anfrage"/, /soft: 90/);
    fine(await one(', soft: 90', `photo.strong('Anfrage'); ${line(14)}`, 60));
  });

  it('a scene that remembers how often it was drawn', async () => {
    const r = await film(r => scene(r, 's02', 'k.bg(k.color.night); k.fill(0, 0, 40 + 20 * (count.n++ % 9), 40, 0, k.color.accent);', 'const count = { n: 0 };\n')), c = await check(r);
    const item = names(c.order, /another order/, /scenes\/s02\.js/);
    assert.ok(item.at! >= 3 && item.at! < 6, `${item.at}`);
    assert.match(c.order.found, /^film \d+ of 48, page \d+ of 48$/);
  });
});

describe('checks: with a draft', () => {
  let r: TestRoot;
  const base = () => file(r, 'out', 'mini-tall-de-draft');
  /** An MP4 with this loudness, and what the export writes beside it. */
  async function draft(lufs: number): Promise<Draft> {
    const mp4 = `${base()}.mp4`, made = await sourcePrint(p(r), 'de', 'tall'); mkdirSync(file(r, 'out'), { recursive: true });
    execFileSync(tool('ffmpeg'), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=4', '-af', `volume=${lufs + 21.8}dB`, '-ac', '2', '-c:a', 'aac', '-b:a', '192k', mp4]);
    const now: Draft = { file: mp4, print: await printFile(mp4), made, format: 'tall', lang: 'de', frames: 180, seconds: 6, lufs, peak: -10, ahead: [], at: new Date().toISOString() };
    writeFileSync(`${base()}.json`, JSON.stringify(now)); return now;
  }
  before(async () => {
    r = await film(); await createKey(r.home, r.root, PIN, 'Büro-PC');
    await drawStills(p(r), { format: 'tall' }); await approve(p(r), [{ what: 'still', item: 's01.tall' }], PIN, r.home);
  });

  it('stills that nobody has approved are open, never green', async () => {
    const x = await still(p(r), 'tall', 'de');
    assert.equal(x.state, 'open'); assert.match(x.found, /1 of 2/);
    assert.match(x.items[0]!.text, /"die Frage"/); assert.match(x.items[0]!.fix, /[Aa]pprove/);
    const none = await still(p(await film()), 'tall', 'de'); assert.match(none.found, /0 of 2/); assert.match(none.items[0]!.text, /no still of "der Ort"/);
    assert.equal(none.items[0]!.fix, 'Draw it, then look at it in the studio and approve it: npx studio stills mini --scene s01');
    const en = await still(p(r), 'tall', 'en');
    assert.equal(en.state, 'open'); assert.match(`${en.found} ${en.items[0]?.text}`, /"de"/);
    await approve(p(r), [{ what: 'still', item: 's02.tall' }], PIN, r.home);
  });

  it('the good film is green everywhere, and can be approved', async () => {
    const c = await check(r, 'tall', 'de', await draft(-14));
    assert.deepEqual(Object.values(c).filter(x => x.state !== 'ok'), []);
    const saved = JSON.parse(readFile(`${base()}.checks.json`)) as { print: string; checks: Check[] };
    assert.equal(saved.print, await printFile(`${base()}.mp4`)); assert.deepEqual(saved.checks, Object.values(c));
    assert.equal(await draftReady(p(r), 'de.tall'), `${base()}.mp4`);
  });

  it('one other letter in an approved picture', async () => {
    const text = file(r, 'script.json'), before = readFile(text);
    for (const other of ['Alles an einem Art.', 'Alles an einem Ort,']) { script(r, s => { s.texts.find(x => x.id === 'place')!.text.de = other; }); names(await still(p(r), 'tall', 'de'), /"der Ort" looks different from its approved still/, /npx studio stills mini --scene s01/); }
    writeFileSync(text, before); fine(await still(p(r), 'tall', 'de'));
  });

  it('a moved layer and a sound that is too loud', async () => {
    decide(r, e => { move(e, 's01.screen').tall.x += 40; });
    const c = await check(r, 'tall', 'de', await draft(-12));
    names(c.still, /2\.5 s/, /"der Ort"/, /in \d+(\.\d)? % of the picture/);
    assert.equal(c.still.items.length, 1, 'the other scene still looks like its picture');
    names(c.loud, /-1[12]\.\d LUFS/, /-14/, /npx studio export mini --format tall --lang de/);
    await assert.rejects(draftReady(p(r), 'de.tall'), (e: StudioError) => { assert.equal(e.code, 'check-failed'); assert.match(e.message, /2 checks.*LUFS.*"der Ort"/s); assert.doesNotMatch(e.message, /\.\)|undefined/); return true; });
  });

  it('a draft from before the last change stays open, and the checks are not kept with it', async () => {
    const old = await draft(-14), kept = readFile(`${base()}.checks.json`);
    decide(r, e => { move(e, 's01.screen').tall.x -= 40; });
    const c = await check(r, 'tall', 'de', old);
    assert.equal(c.loud.state, 'open'); assert.match(c.loud.items[0]!.text, /changed since the draft/); assert.equal(c.still.state, 'ok');
    assert.equal(readFile(`${base()}.checks.json`), kept, 'green checks beside this file would allow a film that nobody has checked');
  });

  it('checks of another file than the exported one are not kept either', async () => {
    const now = await draft(-12), mp4 = readFileSync(now.file); await check(r, 'tall', 'de', now);
    const kept = readFile(`${base()}.checks.json`); await assert.rejects(draftReady(p(r), 'de.tall'), { code: 'check-failed' });
    await draft(-14); writeFileSync(`${base()}.json`, JSON.stringify(now));           // somebody puts a quieter film into its place
    const c = await check(r, 'tall', 'de', now);
    assert.equal(c.loud.state, 'open'); assert.match(c.loud.items[0]!.text, /^The file mini-tall-de-draft\.mp4 is gone or was changed after the export/); assert.match(c.loud.items[0]!.fix, /npx studio export mini/);
    assert.equal(readFile(`${base()}.checks.json`), kept); await assert.rejects(draftReady(p(r), 'de.tall'), { code: 'draft-changed' });
    writeFileSync(now.file, mp4); await assert.rejects(draftReady(p(r), 'de.tall'), { code: 'check-failed' }, 'the film that is too loud stays red');
    rmSync(now.file); assert.equal((await check(r, 'tall', 'de', now)).loud.state, 'open');
  });

  it('half a LUFS and one dB of room are the limits', async () => {
    const at = async (lufs: number) => loud(p(r), 'tall', 'de', (await draft(lufs)).file); for (const n of [-13.6, -14.4]) { const x = await at(n); fine(x); assert.ok(x.found.startsWith(`${n} LUFS`), x.found); }
    names(await at(-13.4), /too loud: -13\.4 LUFS, it has to be -14 \(0\.5 more or less\)/); names(await at(-14.6), /too quiet: -14\.6 LUFS/);
    const top = async (a: number) => { const wave = `if(between(t,1,1.025),${a},0.21)*sin(2*PI*440*t)`, wav = file(r, 'out', 'top.wav'); execFileSync(tool('ffmpeg'), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc='${wave}|${wave}':s=48000:d=4`, wav]); return loud(p(r), 'tall', 'de', wav); };
    const x = await top(0.881); fine(x); assert.match(x.found, /peak -1\.1 dBTP$/); names(await top(0.9016), /the loudest peak is at -0\.9 dBTP, at most -1 is allowed/);
  });

  it('a voice that is turned off or quieter than the music in every line is red, a covered line is a hint', async () => {
    const q = await film(), at = (voice: number, music = 0.6, file?: string) => { decide(q, e => { e.volume.voice = voice; e.volume.music = music; }); return loud(p(q), 'tall', 'de', file); };
    for (const file of [undefined, 'nowhere.mp4']) { const x = await at(0, 0.6, file); names(x, /^the voice is off: volume\/voice is 0, but the film has 2 recorded lines\./, /Turn it on: npx studio op mini set volume\/voice 1\. If this film is meant to have no voice, take its lines out of the script with op\.$/); assert.deepEqual([x.items.length, x.state, x.found], [1, undefined, 'the voice is off']); }
    assert.equal((await at(0.05)).state, 'open', 'there is nothing to measure yet'); const mp4 = (await draft(-14)).file, hint = async (voice: number, music: number, ...parts: RegExp[]) => { const x = await at(voice, music, mp4), all = gather(x.hints ?? []); fine(x); assert.match(x.found, /^-14\.0 LUFS/); assert.equal(all.length, parts.length ? 1 : 0, JSON.stringify(all)); if (parts.length) names({ items: all }, ...parts); };
    await hint(1, 0.6); await hint(0.5, 0.6);                                       // 11 dB louder than the music
    await hint(0.2, 0.6, /^3\.3 to 4\.35 s: the music covers "Per Frage durchsuchbar\." \(l2\): the voice is only 6\.\d dB louder there, from 10 dB on one understands it easily\. The same goes for l1\./, /Turn the voice up from 0\.2 to 1: npx studio op mini set volume\/voice 1\. Then export the film again\.$/);
    const lost = await at(0.05, 0.6, mp4); assert.equal(lost.hints, undefined); names({ items: gather(lost.items) }, /^3\.3 to 4\.35 s: nobody can follow the voice, because the music is louder in every line, in "Per Frage durchsuchbar\." \(l2\) by [45]\.\d dB\. One understands it easily if it is at least 10 dB louder than the music\./, /Turn the voice up from 0\.05 to 1: npx studio op mini set volume\/voice 1\. Then export the film again\.$/); await hint(0.12, 0.6, /the voice is only [12]\.\d dB louder there/);
    writeFileSync(file(q, 'voice', 'de', 'l1.wav'), tones([[0, 1]], 1.05, 20)); await hint(1, 1.5, /\(l1\)/, /easily\. Turn the music down from 1\.5 to 0\.6: npx studio op mini set volume\/music 0\.6\./); await hint(1, 0.6, /\(l1\)/, /music down from 0\.6 to 0\.42: /);          // so deep that the words have no strength of their own
    rmSync(file(q, 'timing.de.json')); assert.equal((await at(0)).state, 'open', 'nothing is recorded, so there is nothing to turn on');
  });

  it('peaks, and files without sound', async () => {
    const wave = '0.217*sin(2*PI*440*t)+if(between(t,1,1.0005),0.75,0)', peak = file(r, 'out', 'peak.wav'), mute = file(r, 'out', 'mute.mp4'); mkdirSync(file(r, 'out'), { recursive: true });
    execFileSync(tool('ffmpeg'), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc='${wave}|${wave}':s=48000:d=4`, peak]);
    execFileSync(tool('ffmpeg'), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1', '-an', mute]);
    const x = await loud(p(r), 'tall', 'de', peak); names(x, /0\.\d dBTP/, /at most -1/); assert.equal(x.items.length, 1, x.found);
    names(await loud(p(r), 'tall', 'de', mute), /no sound/);
  });

  it('a film with hardly any sound does not get louder by exporting it again', async () => {
    const x = names(await loud(p(r), 'tall', 'de', (await draft(-40)).file), /-40\.\d LUFS/, /too quiet/, /volume\/music or volume\/effects with op/);
    assert.match(x.fix, /then export it again: npx studio export mini/);
  });
});

// ---- the rules one by one, with invented pictures

describe('checks: the rules in detail', () => {
  let r: TestRoot, mini: Film;
  before(async () => { r = await film(); mini = filmFor(p(r), 'de'); });

  const BOX: SeenText['box'] = [100, 400, 900, 500];
  const text = (words: string, o: Partial<SeenText> = {}): SeenText => ({ id: words, text: words, role: 'headline', box: BOX, size: 100, o: 1, words: 3, card: null, settled: true, contrast: 1, ...o });
  const thing = (id: string, o: Partial<SeenThing> = {}): SeenThing => ({ id, kind: 'picture', product: false, box: [100, 500, 980, 1000], o: 1, settled: true, ...o });
  /** A card that is turned around its middle: its corners, and the box around them. */
  const turned = (degrees: number, [l, t, r, b]: SeenThing['box'], o: Partial<SeenThing> = {}): SeenThing => {
    const a = degrees * Math.PI / 180, [mx, my] = [(l + r) / 2, (t + b) / 2], corners = ([[l, t], [r, t], [r, b], [l, b]] as const).map(([x, y]): [number, number] => [mx + (x - mx) * Math.cos(a) - (y - my) * Math.sin(a), my + (x - mx) * Math.sin(a) + (y - my) * Math.cos(a)]), [xs, ys] = [corners.map(p => p[0]), corners.map(p => p[1])];
    return thing('s01.screen', { kind: 'card', move: 's01.screen', corners, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], ...o });
  };
  /** Looks ten times a second, as the checks do. */
  const look = (film: Film, at: (t: number) => Partial<Seen>): Seen[] => Array.from({ length: Math.round(film.duration * 10) }, (_, i) => {
    const t = i / 10; return { t, scene: film.scenes.findLast(s => s.from <= t + 1e-6)!.id, change: 0, colors: [], fonts: [], raw: [], texts: [], things: [], frames: [], news: [], ...at(t) };
  });
  const between = (t: number, a: number, b: number) => t > a - 1e-6 && t < b - 1e-6;
  const item = (x: Result, n = 0) => gather(x.items)[n]!;
  /** The film with a movement that begins at another second. */
  const begins = (id: string, at: number, f: Film = mini): Film => ({ ...f, moves: { ...f.moves, [id]: { ...f.moves[id]!, at } } });

  /** One entry that says all of this, and nothing else. */
  const only = (list: { text: string; fix: string }[], ...parts: RegExp[]) => { assert.equal(list.length, 1, JSON.stringify(list, null, 1)); names({ items: list as Check['items'] }, ...parts); };
  /** What stands at the edge of every scene: the sign of the company, the name of the product and a note. */
  const along: Partial<Seen> = { things: [thing('brand.logo', { box: [98, 278, 162, 342] })], texts: [text('Wissensdatenbank', { role: 'label', box: [180, 280, 620, 340] }), text('Beispieldaten', { role: 'note', box: [69, 1192, 422, 1247] })] };
  type At = [number, number, number, number]; const white = '#ffffff', card = (box: SeenThing['box'], o: Partial<SeenThing> = {}) => thing('card', { kind: 'card', box, ...o });

  describe('photos', () => {
    // 1000 x 500, with one line of 40 px high boxes in the middle, and two lines of 24 px below it
    const words = [{ text: 'Was möchten Sie wissen?', at: [[300, 100, 80, 40], [390, 100, 140, 40], [540, 100, 50, 40], [600, 100, 160, 40]] as At[] }, { text: 'Klein gedruckt', at: [[300, 200, 100, 24], [300, 230, 100, 24]] as At[] }];
    const with_ = (o: object = {}): Film => ({ ...mini, assets: { ...mini.assets, page: { id: 'page', file: 'page.png', url: '', w: 1000, h: 500, source: '', words, ...o } } });
    /** The photo drawn `z` times as large, with its left upper corner at x, y, shown between `box`. */
    const photo = (z: number, x: number, y: number, box?: SeenThing['box'], o: Partial<SeenThing> = {}) => thing('page', { whole: [x, y, x + 1000 * z, y + 500 * z], box: box ?? [x, y, x + 1000 * z, y + 500 * z], ...o });
    const all = (seen: Seen[], format: Format = 'tall', film = with_()) => { const { items, hints } = faults(film, seen, format); return { red: gather(items), hints: gather(hints) }; };
    const said = (things: SeenThing[], format: Format = 'tall', film = with_(), to = 2) => all(look(film, t => (between(t, 1, to) ? { things } : {})), format, film);

    it('words that nobody can read are a hint', () => {
      const x = said([photo(0.8, 100, 300)]); assert.deepEqual(x.red, []); only(x.hints, /^1\.0 to 1\.9 s: nobody can read the words in the photo "page": its largest letters are 26 px high, about 28 px are needed\./, /k\.crop\('page'/, /leave it/);
      const { hints } = { hints: (...a: Parameters<typeof said>) => said(...a).hints };
      assert.deepEqual(hints([photo(0.8, 100, 300)], 'wide'), [], 'a film for a large screen may have smaller ones'); assert.deepEqual(hints([photo(1, 40, 300)]), []);
      assert.deepEqual(hints([photo(0.8, 100, 300), photo(1.2, 100, 300, [300, 350, 700, 550])]), [], 'a lens makes them large enough'); assert.deepEqual(hints([photo(0.3, 100, 300)]), [], 'a small picture is not there to be read');
      assert.deepEqual(all(look(with_(), t => ({ things: [between(t, 0.2, 1) ? photo(0.8, 100, 300) : photo(1.2, -100, 300, [100, 300, 980, 900])] }))).hints.filter(y => /nobody/.test(y.text)), [], 'the scene comes nearer');
      for (const o of [{ settled: false }, { o: 0.5 }, { whole: undefined }]) assert.deepEqual(hints([photo(0.8, 100, 300, undefined, o)]), []); assert.deepEqual(hints([photo(0.8, 100, 300), card([0, 0, 1080, 1920])]), [], 'covered');
      assert.deepEqual(hints([photo(0.8, 100, 300)], 'tall', with_({ words: undefined })), []);
    });

    it('a line that the left or the right edge cuts is red', () => {
      const cut = (box: SeenThing['box'], z = 1.2, o: Partial<SeenThing> = {}, format: Format = 'tall') => said([photo(z, 0, 300, box, o)], format), red = (...a: Parameters<typeof cut>) => cut(...a).red;
      only(red([300, 300, 850, 900]), /^1\.0 to 1\.9 s: the right edge of its card cuts off "Was möchten Sie wissen\?" in the photo "page"\./, /crop: k\.crop\('page', 'Was möchten Sie wissen\?', width, height\)/, /soft: 90 in k\.put \(scenes\/s01\.js\)/);
      only(red([300, 300, 640, 900]), /cuts off "Was möchten Sie wissen\?"/, /In one row it would be too small here: show only the words that matter with k\.crop/, /k\.rows\('page', \['Was möchten', 'Sie wissen\?'\], x, y, width, height\)/, /soft: 90/);
      only(red([400, 300, 1000, 900]), /the left edge of its card cuts off/); assert.deepEqual([red([363, 300, 1000, 900]), red([360, 300, 909, 900])], [[], []], 'three pixels of the first or the last letter'); assert.deepEqual([red([364, 300, 1000, 900]).length, red([360, 300, 908, 900]).length], [1, 1], 'four of them'); only(said([photo(1.2, 300, 300)]).red, /the right edge of the picture cuts off/);
      assert.deepEqual(cut([300, 300, 1000, 900]), { red: [], hints: [] }); assert.deepEqual([red([300, 300, 462, 500]), red([714, 300, 1000, 500])], [[], []], 'of a line that only begins or ends here nobody expects the rest');
      only(red([300, 300, 500, 900]), /^1\.0 to 1\.9 s: the right edge of its card cuts through the word "möchten" in the photo "page"\./, /Let the edge lie before or after this word: take another part of the photo with crop, or move the photo \(scenes\/s01\.js\)\. Or let the edge fade out: soft: 90 in k\.put\./); only(red([800, 300, 1000, 900]), /the left edge of its card cuts through the word "wissen\?"/);
      const [line] = words, twice = with_({ words: [{ ...line!, at: line!.at.map(([x, , w, h]) => [x, 10, w, h] as At) }, line] }); only(said([photo(1.2, 0, 300, [300, 380, 850, 900])], 'tall', twice).red, /k\.crop\('page', 'Was möchten Sie wissen\?#2', width, height\)/); only(said([photo(1.2, 0, 300, [300, 380, 640, 900])], 'tall', twice).red, /k\.rows\('page', \['Was möchten#2', 'Sie wissen\?#2'\], x, y, width, height\)/);
      // 24 px high boxes hold letters of 20 px
      const small = { words: [{ text: 'Quelle', at: [[300, 200, 200, 24]] as At[] }] }, tiny = (z: number, format: Format) => said([photo(z, 0, 300, [0, 300, 440 * z, 800])], format, with_(small)).red.length;
      assert.deepEqual([tiny(1, 'tall'), tiny(0.95, 'tall'), tiny(0.9, 'wide'), tiny(0.8, 'wide')], [1, 0, 1, 0]);
    });

    it('but not if it was done on purpose, or nobody sees it', () => {
      const box: SeenThing['box'] = [300, 300, 850, 900], red = (o: Partial<SeenThing>, before: SeenThing[] = [], to = 2) => said([...before, photo(1.2, 0, 300, box, o)], 'tall', with_(), to).red;
      assert.equal(red({}).length, 1); assert.deepEqual(red({ soft: [0, 0, 40, 0] }), [], 'it fades out'); assert.equal(red({ soft: [40, 40, 30, 40] }).length, 1, 'the other edges do, and this one too little');
      for (const o of [{ settled: false }, { o: 0.5 }, { whole: undefined }]) assert.deepEqual(red(o), []); assert.equal(red({ o: 0.7 }).length, 1, 'a little paler one can still read it');
      assert.deepEqual(red({}, [photo(0.8, 100, 300)]), [], 'a lens cuts everywhere'); assert.deepEqual(red({}, [photo(1.2, 0, 300, [100, 300, 1000, 900], { o: 0.4 })]), [], 'the line goes on below it, only paler');
      const strip = (y0: number, x1: number, y1: number) => said([photo(1.2, 0, 300, [360, y0, x1, y1])]).red; assert.deepEqual([strip(418, 714, 470), strip(400, 714, 492)], [[], []], 'a row that was cut out on purpose'); only(said([card([200, 380, 800, 500]), photo(1.2, 0, 300, [360, 418, 800, 470])]).red, /the right edge of its card cuts off "Was/);
      only(strip(418, 800, 470), /^1\.1 to 1\.9 s: the right end of a row cuts through the word "wissen\?" in the photo "page"\./, /Let k\.rows draw this row, then it holds whole words only: k\.rows\('page', 'Was möchten Sie', x, y, width, height\) \(scenes\/s01\.js\)\.$/); only(strip(418, 420, 470), /cuts through the word "Was"/, /k\.rows\('page', 'Was', x, y/);
      const both = said([photo(1.2, 0, 300, [400, 418, 800, 470])]).red; for (const x of both) assert.match(x.fix, /k\.rows\('page', 'möchten Sie', x, y, width, height\)/); assert.equal(both.length, 2); only(strip(400, 714, 560), /cuts off "Was möchten Sie wissen\?"/); only(strip(540, 440, 597), /the right edge of its card cuts off "Klein"/); assert.deepEqual(all(look(with_(), t => (between(t, 1, 2) ? { things: [photo(1.2, 0, 300, [360, 418, 760 + (t - 1) * 100, 470])] } : {}))).red, [], 'a row that is being typed');
      assert.deepEqual(red({}, [], 1.3), [], 'on its way it rests for a moment'); assert.equal(red({}, [], 1.6).length, 1);
      const one = all(look(with_(), () => ({ things: [photo(1.2, 0, 300, box)] })).filter(s => s.t === 1 || s.t === 1.1)); assert.equal(one.red.length, 1, 'who looks at one moment sees what stands there');
      assert.equal(said([photo(1.2, 300, 300, undefined, { soft: [0, 0, 90, 0] })]).red.length, 1, 'it fades out only beyond the picture');
    });

    it('before and after: a line that goes on in the other photo is not cut', () => {
      const film = { ...with_(), assets: { ...with_().assets, after: { ...with_().assets.page!, id: 'after' } } }, red = (x: number) => said([photo(1.2, 0, 300, [0, 300, 1000, 900]), { ...photo(1.2, x, 300, [600, 300, 1000, 900]), id: 'after' }], 'tall', film).red;
      assert.deepEqual(red(0), []); assert.deepEqual(red(2), []); only(red(12), /the left edge of its card cuts off "Was möchten Sie wissen\?" in the photo "after"/);
    });

    it('a line that the upper or the lower edge cuts is a hint', () => {
      const cut = (box: SeenThing['box'], o: Partial<SeenThing> = {}) => { const x = said([photo(1.2, 0, 300, box, o)]); assert.deepEqual(x.red, []); return x.hints.filter(y => !/nobody/.test(y.text)); };
      only(cut([300, 440, 1000, 900]), /the upper edge of its card cuts through "Was/, /between two lines/, /soft: 90/); only(cut([300, 300, 1000, 450]), /the lower edge of its card/);
      assert.deepEqual(cut([300, 425, 1000, 900]), [], 'only the air above the letters is cut'); assert.deepEqual(cut([300, 300, 1000, 600]), [], 'the edge lies between two lines');
      assert.deepEqual(cut([300, 440, 1000, 900], { soft: [0, 60, 0, 0] }), []);
    });

    it('a photo that is turned a little counts like a straight one, and one that has been thrown there may be cut', () => {
      const turned = (degrees: number, ...a: Parameters<typeof photo>): SeenThing => {
        const { whole, ...x } = photo(...a), [l, t, r, b] = whole!, w = degrees * Math.PI / 180, [m, n] = [(l + r) / 2, (t + b) / 2], turn = ([p, q]: number[]): [number, number] => [m + (p! - m) * Math.cos(w) - (q! - n) * Math.sin(w), n + (p! - m) * Math.sin(w) + (q! - n) * Math.cos(w)];
        return { ...x, turned: [[l, t], [r, t], [r, b], [l, b]].map(turn) };
      };
      const cut = (degrees: number, o: Partial<SeenThing> = {}) => said([turned(degrees, 1.2, 0, 300, [300, 300, 850, 900], o)]).red, small = (degrees: number) => said([turned(degrees, 0.8, 100, 300)]).hints;
      for (const degrees of [0, 0.2, -0.9]) only(cut(degrees), /^1\.0 to 1\.9 s: the right edge of its card cuts off "Was möchten Sie wissen\?" in the photo "page"\./); assert.deepEqual([cut(3), cut(-1.1), cut(0.2, { soft: [0, 0, 40, 0] })], [[], [], []]);
      for (const degrees of [0, 0.2, 8]) only(small(degrees), /nobody can read the words in the photo "page": its largest letters are 26 px high/);
      // It comes nearer so slowly that only its corners outside of the card move.
      const near = all(resting(look(with_(), t => (between(t, 1, 2) ? { things: [turned(0.2, 1.2 * (1 + (t - 1) * 0.015), 0, 300, [300, 300, 850, 900], { settled: false })] } : {})), 'tall')).red; only(near, /the right edge of its card cuts off/);
    });

    it('a photo that is drawn larger than it is', () => {
      const blurred = (blown: number | undefined, o: Partial<SeenThing> = {}, film?: Film) => said([photo(1, -400, 300, [0, 300, 900, 1200], { ...(blown ? { blown } : {}), ...o })], 'tall', film).hints.filter(y => /blurred/.test(y.text));
      only(blurred(1.8), /^1\.0 to 1\.9 s: the photo "page" is drawn 1\.8 times as large as it is, 900 px wide where it has only 500 px of its own\. So it looks blurred\./, /Give it a "scale" that is 1\.8 times as large \(assets\/shots\.json, at most 6\), then: npx studio shoot mini page\. Or draw it smaller\.$/);
      assert.equal(blurred(1.3).length, 1); for (const n of [1.29, undefined]) assert.deepEqual(blurred(n), []); assert.equal(blurred(1.8, { whole: undefined, corners: [[0, 300], [900, 300], [900, 1200], [0, 1200]] }).length, 1, 'turned as well');
      for (const o of [{ settled: false }, { o: 0.5 }]) assert.deepEqual(blurred(1.8, o), []); assert.deepEqual(blurred(1.8, {}, with_({ file: 'page.svg' })), []); only(blurred(1.8, {}, with_({ words: undefined })), /looks blurred/, /Put a larger file in its place, at least 1800 px wide \(assets\/assets\.json\)\. Or draw it smaller\.$/);
      assert.deepEqual(blurred(1.8, { box: [0, 300, 900, 409] }), [], 'a stripe of its colour, the letters begin at 410'); assert.equal(blurred(1.8, { box: [0, 300, 900, 412] }).length, 1); assert.equal(blurred(1.8, { box: [0, 300, 900, 409] }, with_({ words: undefined })).length, 1, 'nobody knows what it shows');
      assert.deepEqual(said([photo(1, -400, 300, [0, 300, 900, 1200], { blown: 1.8 }), card([0, 200, 1000, 1300])]).hints, [], 'a card hides it');
    });

    it('a photo under everything goes beyond the picture on purpose', () => {
      // 4200 x 2100 px, the edges of the picture cut through "möchten" and "wissen?"
      const wall = (o: Partial<Seen> = {}, x: Partial<SeenThing> = {}, below: SeenThing[] = [], at = -2000) => all(look(with_(), t => (between(t, 1, 2) ? { things: [...below, photo(4.2, at, -50, [0, 0, 1080, 1920], x)], texts: [text('Alles an einem Ort.', { box: [100, 1200, 900, 1300] })], ...o } : {}))).red;
      assert.deepEqual(wall(), []); assert.deepEqual(wall({}, {}, [card([0, 0, 1080, 1920])]), [], 'on the colour of the scene'); assert.deepEqual(wall({ texts: [], things: [photo(4.2, -2000, -50, [0, 0, 1080, 1920]), card([200, 1000, 900, 1500])] }), []);
      assert.equal(wall({ texts: [] }).length, 2, 'alone it is what people look at'); assert.equal(wall({}, {}, [card([100, 100, 900, 900])]).length, 2, 'it lies on something'); assert.equal(wall({}, { box: [0, 0, 1080, 1700] }).length, 2, 'it ends in the picture'); assert.equal(wall({}, { whole: [-2000, 0, 2200, 2100] }).length, 2, 'it is not larger on all sides');
      const frame = (box: Box): Partial<Seen> => ({ frames: [{ box, line: 8, card: null, o: 1, settled: true, after: 1 }] }); only(wall(frame([500, 360, 1060, 550])), /^1\.0 to 1\.9 s: the right edge of its card cuts through the word "wissen\?" in the photo "page"\./, /Something points at this word, so it has to be whole: move the photo until it stands in the picture \(scenes\/s01\.js\)\.$/);
      assert.deepEqual(wall(frame([100, 1190, 900, 1310])), [], 'a frame around something else'); assert.deepEqual(wall(frame([260, 360, 480, 550])), [], 'around a word that is whole'); assert.equal(wall({}, { strong: [[500, 360, 1060, 550]] }).length, 1);
    });

    it('pieces of one photo that were pasted together', () => {
      const pair = (z: number, box: SeenThing['box'] = [100, 700, 600, 800], o: Partial<SeenThing> = {}, on: SeenThing[] = [card([50, 250, 1250, 1000])]) => said([...on, photo(1, 100, 300, [100, 300, 600, 420]), photo(z, 100, 500, box, o)]).hints.filter(y => /pasted/.test(y.text));
      only(pair(1.35), /^1\.0 to 1\.9 s: two pieces of the photo "page" stand on one card at different sizes, the letters of one are 1\.35 times as large as those of the other\. That looks pasted together/, /k\.crop\('page', \[/, /same size/);
      assert.deepEqual(pair(1.3), [], 'the head of a window and its page may differ a little'); assert.deepEqual(pair(1.5, [100, 350, 600, 480]), [], 'one lies on the other: a lens'); assert.deepEqual(pair(1.5, undefined, { settled: false }), []);
      assert.deepEqual(pair(1.5, [550, 650, 1240, 710]), [], 'k.rows sets words as large as they fit'); assert.equal(pair(1.5, [550, 640, 1240, 720]).length, 1, 'a row that was cut by hand');
      assert.deepEqual(pair(1.5, undefined, {}, []), [], 'on no card'); assert.deepEqual(pair(1.5, undefined, {}, [card([50, 250, 1000, 450]), card([50, 650, 1000, 850])]), [], 'on a card each');
    });

    it('a text that flies over words', () => {
      const flies = (from: number, to: number, o: Partial<SeenText> = {}, more: Partial<Seen> = {}, film = with_()) => { const seen = look(film, t => ({ things: [photo(1, 0, 300)], ...(between(t, from, to) ? { texts: [text('Welche', { box: [320, 380 + t * 10, 560, 470 + t * 10], settled: false, ...o })] } : {}), ...more })); return all(seen, 'tall', film).hints.filter(y => /flies/.test(y.text)); };
      assert.equal(flies(1, 1.3, {}, {}).length, 1); const turn = all(look(with_(), t => ({ things: [photo(1, 0, 300)], ...(between(t, 1, 1.3) ? { texts: [text(['Welche', 'Frist', 'gilt'][Math.round(t * 10) - 10]!, { box: [320, 390, 560, 480], settled: false })] } : {}) }))).hints.filter(y => /flies/.test(y.text)); only(turn, /^1\.0 to 1\.2 s: "Welche" flies over/);
      only(flies(1, 1.3), /^1\.0 to 1\.2 s: "Welche" flies over "Was möchten Sie wissen\?" in the photo "page"\. Then nobody can read them\./, /fade out/, /scenes\/s01\.js/);
      assert.deepEqual(flies(1, 1.2), [], 'too short to be seen'); assert.deepEqual(flies(1, 2, { o: 0.5 }), []); assert.deepEqual(flies(1, 2, { settled: true }), [], 'it does not fly');
      assert.deepEqual(flies(1, 2, { box: [320, 560, 560, 650] }), [], 'beside the words'); assert.deepEqual(flies(1, 2, { text: 'möchten Sie' }), [], 'these are the words themselves');
      assert.deepEqual(flies(1, 2, {}, { things: [photo(1, 0, 300, undefined, { o: 0.5 })] }), []); assert.deepEqual(flies(1, 2, { card: [300, 300, 700, 700] }, { things: [photo(1, 0, 300), card([300, 300, 700, 700])] }), [], 'on a card that hides them');
      const small = (z: number, box: SeenText['box']) => flies(1, 2, { box }, { things: [photo(z, 0, 300)] }); assert.deepEqual(small(0.8, [200, 440, 440, 520]), [], 'nobody could read them anyway'); only(small(1.2, [340, 530, 600, 620]), /over "Klein"/);          // two lines, one hint
      only(flies(1, 2, { box: [320, 385, 560, 560] }), /over "Was möchten Sie wissen\?"/);                  // the largest one
    assert.deepEqual(flies(1, 2, {}, { things: [photo(1, 0, 300, [0, 300, 310, 1200])] }), [], 'the words stand in the photo, but this piece of it is not drawn'); only(flies(1, 2, {}, { things: [photo(1, 0, 300, [0, 300, 420, 1200])] }), /over "Was möchten Sie wissen\?"/);
      const two = (o: Partial<SeenText> = {}, below: Partial<SeenText> = {}) => all(look(mini, t => (between(t, 1, 2) ? { texts: [text('Alles an einem Ort.', below), text('Welche', { box: [320, 400, 560, 490], settled: false, ...o })] } : {})), 'tall', mini).hints; only(two(), /"Welche" flies over "Alles an einem Ort\."/); assert.deepEqual(two({ text: 'Alles an einem Ort.' }), [], 'a lens'); assert.deepEqual(two({ part: [440, 560] }, { part: [100, 440] }), [], 'one is wiped away, and the other one comes behind the same edge'); only(two({ part: [440, 560] }, { part: [100, 540] }), /flies over/);
      only(two({}, { settled: false }), /flies over/);                              // both fly: said once
      only(two({}, { lost: 0.4 }), /flies over/);                                   // it lies under the other one, that is why nobody can read it
    });

    it('a text that rests on the words of a photo is red', () => {
      // the words stand from 400 to 440 px, and from 500 to 554 px
      const lies = (box: SeenText['box'], o: Partial<SeenText> = {}, things: SeenThing[] = [photo(1, 0, 300)], film = with_()) => all(look(film, t => (between(t, 1, 2) ? { things, texts: [text('Demo', { role: 'note', box, rough: 0.3, ...o })] } : {})), 'tall', film).red, on: SeenText['box'] = [320, 410, 560, 470];
      only(lies(on), /^1\.0 to 1\.9 s: "Demo" lies on "Was möchten Sie wissen\?" in the photo "page"\. Nobody can read them\./, /The nearest place without words is 80 px higher: move it there \(scenes\/s01\.js\), or give it a card of its own\.$/); only(lies([320, 420, 560, 440]), /lies on/, /is 30 px lower: move it there/);
      for (const role of ['headline', 'label', 'ui', 'cta', 'caption'] as const) assert.equal(lies(on, { role }).length, 1, role);
      for (const o of [{ rough: 0.14 }, { rough: undefined }]) assert.deepEqual(lies(on, o), [], 'an area lies between them'); assert.deepEqual(lies(on, { text: 'möchten Sie' }), [], 'these are the words themselves');
      assert.deepEqual(lies(on, { settled: false }), []); assert.deepEqual(lies(on, { contrast: 0 }), []); assert.deepEqual(lies([320, 442, 560, 502]), [], 'between two rows'); assert.equal(lies([320, 428, 560, 488]).length, 1, 'it covers only the foot of these letters'); assert.deepEqual(lies([320, 431, 560, 491]), [], 'nobody measures letters that exactly'); assert.deepEqual(lies(on, {}, [photo(1, 0, 300, undefined, { o: 0.5 })]), []); assert.deepEqual(lies(on, {}, [photo(1, 0, 300), card([300, 390, 600, 480])]), []); assert.ok(!lies(on, {}, [photo(1, 0, 300, [600, 300, 1000, 800])]).some(x => /lies on/.test(x.text)), 'the words stand in the photo, but this piece of it is not drawn');
      assert.equal(lies([90, 355, 330, 415], {}, [photo(0.75, -100, 300)]).length, 1); assert.deepEqual(lies([90, 355, 330, 415], {}, [photo(0.55, -40, 320)]), [], 'these words are too small to be read');
      const full = with_({ words: Array.from({ length: 25 }, (_, i) => ({ text: 'Zeile', at: [[300, i * 20, 150, 18]] as At[] })) }); only(lies([700, 900, 900, 960], {}, [photo(4, -800, 0)], full), /lies on "Zeile"/, /There is no free place above or below it\. Move the photo, or give the text a card of its own \(scenes\/s01\.js\)\.$/);
    });
    it('and it is sent only to a place where nothing else is wrong then', () => {
      const sent = (box: SeenText['box'], things: SeenThing[], others: SeenText[] = [], place?: string) => gather(faults(with_(), look(with_(), t => (between(t, 1, 2) ? { things, texts: [text('Demo', { role: 'note', box, rough: 0.3 }), ...others] } : {})), 'tall', place).items).map(x => /is (\d+ px \w+): move|no free place/.exec(x.fix)?.[1] ?? 'nowhere'), on: SeenText['box'] = [320, 410, 560, 470];
      const low = [photo(1, 0, 1100)], at: SeenText['box'] = [320, 1215, 560, 1245]; assert.deepEqual(sent(at, low), ['35 px lower']); assert.deepEqual(sent(at, low, [], 'nowhere at all'), ['35 px lower']); assert.deepEqual(sent(at, low, [], 'instagram-reel'), ['55 px higher'], 'below y 1248 no text is free');
      assert.deepEqual(sent(on, [photo(1, 0, 300)]), ['80 px higher']); assert.deepEqual(sent(on, [photo(1, 0, 300)], [text('Noch ein Text', { box: [300, 300, 700, 350] })]), ['154 px lower'], 'another text is there'); assert.deepEqual(sent(on, [photo(1, 0, 300), card([300, 335, 600, 380])]), ['154 px lower'], 'the edge of a card would run through it');
      assert.deepEqual(sent([320, 450, 560, 510], [photo(1, 0, 340, [0, 385, 1000, 840])]), ['149 px higher'], 'above the photo and not on its edge'); assert.deepEqual(sent([320, 450, 560, 510], [card([0, 200, 1000, 840]), photo(1, 0, 340, [0, 385, 1000, 840])]), ['80 px higher'], 'nobody sees where a photo ends that lies on a card');
    });

    it('a button that an edge cuts', () => {
      // The question lies on a button of 700 x 60 px, and an icon stands left of it.
      const button = [100, 90, 700, 60, 8], film = (...boxes: number[][]) => with_({ boxes }), cut = (things: SeenThing[], boxes = [button]) => { const x = said(things, 'tall', film(...boxes)), some = (l: typeof x.red) => l.filter(y => /cuts through/.test(y.text)); return { red: some(x.red), hints: some(x.hints) }; };
      const none = { red: [], hints: [] }, at = (x: number, o: Partial<SeenThing> = {}) => photo(1, x, 300, [0, 300, 720, 800], o), bad = at(-280), one = (things: SeenThing[], boxes?: number[][]) => { const x = cut(things, boxes); assert.deepEqual([x.red.length, x.hints.length], [1, 0], JSON.stringify(x)); };
      only(cut([bad]).red, /^1\.0 to 1\.9 s: the left edge of its card cuts through the button, the field or the row with "Was möchten Sie wissen\?" in the photo "page": only 74 % of it can be seen\./, /"around": \["Was möchten Sie wissen\?"\] in assets\/shots\.json/, /k\.card\(m, \{ w, photo: … \}\)/);
      only(cut([photo(1, 400, 300)]).red, /the right edge of the picture cuts/, /only 83 %/); assert.deepEqual(cut([photo(1, 40, 300)]), none); assert.deepEqual(cut([at(-150)]), none, 'nobody notices 7 %'); assert.deepEqual(cut([photo(1, 960, 300)]), none, 'only its beginning');
      assert.deepEqual(cut([at(-280, { soft: [60, 0, 0, 0] })]), none, 'an edge that fades out cuts nothing'); one([at(-280, { soft: [30, 0, 0, 0] })]); for (const o of [{ settled: false }, { o: 0.5 }, { whole: undefined }]) assert.deepEqual(cut([at(-280, o)]), none);
      // what lies below it, beside it and over it
      assert.deepEqual(cut([card([-100, 200, 800, 900]), bad]), none, 'inside of a card nobody sees where a photo ends'); one([card([-4, 296, 724, 804]), bad]); assert.deepEqual(cut([bad, card([-10, 380, 60, 460])]), none, 'something lies over the end'); one([bad, card([-10, 380, 60, 460], { o: 0.5 })]);
      const left = photo(1, -90, 300, [0, 300, 300, 800]), right = (x: number, y = 0) => photo(1, x - 600, 300 + y, [x, 300, x + 210, 800]);
      assert.deepEqual(cut([left, right(300)]), none, 'a field that was made shorter in its middle'); assert.ok(cut([left, right(330)]).red.length, 'there is a gap'); assert.ok(cut([left, right(300, 10)]).red.length, 'it goes on at another height');
      // what may go on beyond the edge
      assert.deepEqual(cut([bad], [[100, 90, 700, 250, 8]]), none, 'a page'); assert.deepEqual(cut([bad], [button, [100, 90, 700, 400, 12]]), none, 'the head of a page'); one([bad], [button, [40, 90, 760, 400, 12]]);
      const row = [100, 90, 700, 120, 8], low = cut([photo(1, 40, 300, [40, 300, 1040, 450])], [row]); assert.deepEqual(low.red, []); only(low.hints, /the lower edge of its card cuts through .*"Was möchten Sie wissen\?".*only 50 %/);
      assert.deepEqual(cut([photo(1, 40, 1770)], [row]), none, 'a list may go on beyond the picture'); assert.deepEqual(cut([photo(1, 40, 300, [40, 300, 1040, 450])], [[850, 130, 40, 40, 0]]), none);
      only(cut([photo(1, -60, 300, [0, 300, 900, 800])], [[40, 100, 40, 40, 0]]).red, /cuts through a button, a field or an icon in the photo "page": only 50 %/, /^.*Move the photo until the edge lies beside it \(scenes\/s01\.js\)\.$/); assert.deepEqual(cut([photo(1, -50, 300, [0, 300, 900, 800])], [[40, 100, 20, 20, 0]]), none);
    });
    it('the words that the film points at have to be large', () => {
      const points = (z: number, format: Format = 'tall', o: Partial<SeenThing> = {}) => { const x = said([photo(z, 40, 300, undefined, { strong: [[40 + 390 * z, 300 + 100 * z, 40 + 590 * z, 300 + 140 * z]], ...o })], format), some = (l: typeof x.red) => l.filter(y => /points at/.test(y.text)); return { red: some(x.red), hints: some(x.hints) }; };
      only(points(0.6).red, /^1\.0 to 1\.9 s: the film points at "möchten Sie" in the photo "page", but its letters are only 20 px high\. From about 36 px on/, /Show them 1\.8 times as large: crop: k\.crop\('page', 'möchten Sie', width, height\)/, /"around" with "width"/);
      const near = points(1); assert.deepEqual(near.red, []); only(near.hints, /only 33 px high/, /1\.1 times/); for (const x of [points(1.1), points(1, 'wide'), points(0.6, 'tall', { strong: [[40, 300, 100, 320]] }), points(0.6, 'tall', { settled: false })]) assert.deepEqual(x, { red: [], hints: [] });
    });
    it('the same words twice in one picture', () => {
      const twice = (texts: SeenText[], things: SeenThing[] = [photo(1, 0, 300)], to = 2) => { const x = all(look(with_(), t => (between(t, 1, to) ? { texts, things } : {}))); assert.deepEqual(x.red.filter(y => /twice/.test(y.text)), []); return x.hints.filter(y => /twice/.test(y.text)); }, title = (words: string, o: Partial<SeenText> = {}) => text(words, { box: [100, 100, 900, 200], ...o });
      only(twice([title('Was möchten Sie wissen?')]), /^1\.0 to 1\.9 s: "Was möchten Sie wissen\?" stands there twice, as a text of the film and in the photo "page"\./, /show a part of the photo that says something new/); assert.equal(twice([title('Möchten Sie wissen')]).length, 1, 'a part of it, however it is written');
      for (const words of ['Klein gedruckt', 'Sie wissen', 'Was möchten wir wissen?']) assert.deepEqual(twice([title(words)]), [], words); assert.deepEqual(twice([title('Was möchten Sie wissen?')], undefined, 1.4), [], 'for a moment one becomes the other');
      assert.deepEqual(twice([title('Was möchten Sie wissen?', { role: 'caption' })]), [], 'words that are spoken may stand there as well'); assert.deepEqual(twice([title('Was möchten Sie wissen?')], [photo(1, 0, 300), card([0, 350, 1000, 600])]), [], 'something hides it'); assert.deepEqual(twice([title('Was möchten Sie wissen?')], [photo(0.6, 0, 300)]), [], 'nobody can read it in the photo');
      const pair = (words: string) => twice([title('Welche Frist hat der Vertrag Halle 3?'), text(words, { id: 'second', box: [100, 700, 900, 760], size: 60 })], []); only(pair('Welche Frist hat der Vertrag Halle 3?'), /"Welche Frist hat der Vertrag Halle 3\?" stands there twice\./, /^.*Take one of them out\. A headline/); assert.deepEqual(pair('Vertrag Halle 3'), [], 'a document has the name that the question says');
    });
    it('rows that break anew while a text changes its size', () => {
      const rows = (at: (t: number) => string, o: Partial<SeenText> = {}) => all(look(mini, t => (between(t, 0, 3) ? { texts: [text(at(t), { id: 'title', ...o })] } : {})), 'tall', mini).hints.filter(x => /breaks its rows/.test(x.text));
      only(rows(t => (t < 1.45 ? 'Welche Frist gilt\nfür Halle 3?' : 'Welche Frist\ngilt für Halle 3?')), /^1\.5 s: .* breaks its rows anew on its way, so its words jump\./, /the same size and w in its style, and let only s in its pose change/);
      assert.deepEqual(rows(() => 'Welche Frist gilt\nfür Halle 3?'), []); assert.deepEqual(rows(t => 'Welche Frist gilt\nfür Halle 3?'.slice(0, 1 + Math.round(t * 10))), [], 'what is typed gets longer'); assert.deepEqual(rows(t => (t < 1.45 ? 'Welche Frist gilt\nfür Halle 3?' : 'Welche Frist\ngilt für Halle 3?'), { o: 0.1 }), []);
    });
    it('whose film it is: at the beginning, and large enough at the end', () => {
      const logo = (w: number) => thing('brand.logo', { kind: 'icon', box: [100, 300, 100 + w, 380] }), end = mini.scenes.at(-1)!, seen = (from: number, w = 320) => look(mini, t => ({ things: t >= from - 1e-6 ? [logo(w)] : [] }));
      assert.deepEqual(sender(mini, seen(0)), { first: [], last: [] }); assert.deepEqual(sender(mini, seen(3)).first, []); only(gather(sender(mini, seen(4)).first), /^0\.0 to 4\.0 s: nobody sees whose film this is before 4\.0 s\./, /k\.logo\(\{ x, y \}, 64, false, true\)/); only(gather(sender(mini, look(mini, () => ({}))).first), /nobody sees whose film this is\./);
      const named = (words: string, product: string) => sender(mini, look(mini, () => ({ texts: [text(words, { role: 'label' })] })), product).first.length; assert.equal(named('Probeland Pro', 'Probeland'), 0, 'the name of the product counts'); assert.equal(named('Probelandung', 'Probeland'), 1); assert.equal(named('Neu', ''), 1);
      only(gather(sender(mini, seen(0, 280)).last), /the logo is only 280 px wide in the last picture\. It should be about 300 px or more/, /1\.1 times as large/, new RegExp(`scenes/${end.id}\\.js`)); assert.deepEqual(sender(mini, look(mini, () => ({}))).last, [], 'whether there is one is not its matter');
    });

    it('red ones belong to check 8, hints stand beside it', async () => {
      const at = (x: number) => film(r => { writeFileSync(file(r, 'assets', 'words.json'), JSON.stringify({ version: 1, photos: { screen: [{ text: 'Offene Vorgänge', at: [[x, 190, 90, 18], [x + 100, 190, 90, 18]] }] } })); }), { read, safe } = await check(await at(240));
      assert.equal(read.hints, undefined); names({ items: safe.hints! }, /nobody can read the words in the photo "screen": its largest letters are 1\d px high/); assert.ok(!safe.items.some(x => /screen/.test(x.text)));
      assert.ok(checkRows({ checks: [safe] }).some(l => /^ +Not red, but look: .*"screen"/.test(l)));
    });
  });

  describe('a photo that comes nearer very slowly', () => {
    // A card of 900 px in the middle of the picture. The photo in it is five times as wide and grows by `by` in a tenth of a second.
    const CARD: SeenThing['box'] = [90, 600, 990, 1300], whole = (z: number): SeenThing['box'] => [540 - 2250 * z, 950 - 1500 * z, 540 + 2250 * z, 950 + 1500 * z];
    const page = (z: number, o: Partial<SeenThing> = {}) => thing('page', { box: CARD, whole: whole(z), settled: false, ...o }), states = (at: (t: number) => SeenThing[], from = 1, to = 4.8) => [...new Set(resting(look(mini, t => ({ things: at(t) })), 'tall').filter(s => between(s.t, from, to)).map(s => s.things.map(x => x.settled).join()))];
    it('rests, although its edges outside of the card are faster than that', () => {
      assert.deepEqual(states(t => [page(1 + 0.03 * t)]), ['true']); assert.deepEqual(states(t => [page(1 + 0.04 * t)]), ['false'], '1.5 px in a tenth of a second is the limit, as for everything else');
      assert.deepEqual(states(t => [page(1, { settled: t < 3, whole: undefined })]), ['true', 'false'], 'of a turned photo nobody knows it');
    });
    it('does not while the camera or the photo itself moves', () => {
      assert.deepEqual(states(t => [page(1, { whole: whole(1).map((v, i) => v + (i % 2 ? 0 : 20 * t)) as SeenThing['box'] })]), ['false'], 'a camera that pans'); assert.deepEqual(states(t => [page(1 + 0.001 * t, { box: CARD.map(v => v + 20 * t) as SeenThing['box'] })]), ['false'], 'a card that flies');
      assert.deepEqual(states(t => [page(1, { o: 0.5 + t * 0.05 })]), ['true']); assert.deepEqual(states(t => [page(1, { o: 0.1 + t * 0.25 })]), ['false'], 'a photo that fades in');
      const stops = resting(look(mini, t => ({ things: [page(t < 2 ? 0.9 + 0.05 * t : 1)] })), 'tall'); assert.deepEqual([1.9, 2, 2.1].map(t => stops[Math.round(t * 10)]!.things[0]!.settled), [false, false, true], 'both sides of a moment count');
    });
    it('is compared with itself, in its own scene', () => {
      assert.deepEqual(states(t => [page(1 + 0.001 * t), page(0.5 + 0.05 * t)]), ['true,false']); assert.deepEqual(states(t => (t < 2.45 ? [page(1), page(0.7)] : [page(1)]), 2, 2.9), ['true,true', 'true,false', 'true'], 'the second one is gone a moment later');
      const change = states(t => [page(t < 3 ? 1 : 0.6)], 2.8, 3.1); assert.deepEqual(change, ['true'], 'the next scene is another picture'); const wide = resting([{ ...look(mini, () => ({ things: [page(1)] }))[10]!, t: 1 }], 'tall'); assert.equal(wide[0]!.things[0]!.settled, false, 'one single moment says nothing');
    });
    it('is judged by all rules, so that a slow approach is no way around them', () => {
      const words = [{ text: 'schriftlich gekündigt werden.', at: [[430, 300, 90, 20], [525, 300, 90, 20], [620, 300, 60, 20]] as At[] }], film: Film = { ...mini, lines: [], assets: { ...mini.assets, page: { id: 'page', file: 'page.png', url: '', w: 1000, h: 667, source: '', words } } };
      const seen = look(film, t => ({ things: t < 2.95 ? [card(CARD), page(1 + 0.02 * t)] : [] })); assert.deepEqual(gather(faults(film, seen, 'tall').items), []); only(gather(faults(film, resting(seen, 'tall'), 'tall').items), /the right edge of its card cuts off "schriftlich gekündigt werden\."/);
    });
  });
  describe('frames', () => {
    // Two lines with letters 33 px high, the ink of the first one from 107 to 140, that of the second from 167 to 200
    const words = (ink: string) => [{ text: 'Vertrag.pdf', at: [[300, 100, 220, 40]] as At[], colors: [['#111111', white]] as [string, string][] }, { text: 'Seite 4 · § 7', at: [[300, 160, 90, 40], [400, 160, 20, 40], [430, 160, 8, 40], [450, 160, 20, 40], [480, 160, 20, 40]] as At[], colors: [[ink, white]] as [string, string][] }];
    const with_ = (ink = '#4b5563', o: object = {}): Film => ({ ...mini, assets: { ...mini.assets, page: { id: 'page', file: 'page.png', url: '', w: 1000, h: 500, source: '', words: words(ink), ...o } } });
    const page = (z = 1, o: Partial<SeenThing> = {}) => thing('page', { whole: [0, 0, 1000 * z, 500 * z], box: [0, 0, Math.min(1080, 1000 * z), 500 * z], ...o }), frame = (box: SeenFrame['box'], o: Partial<SeenFrame> = {}): SeenFrame => ({ box, line: 8, card: null, o: 1, settled: true, after: 1, ...o });
    const said = (frames: SeenFrame[], o: { film?: Film; things?: SeenThing[]; texts?: SeenText[]; format?: Format; to?: number } = {}) => { const film = o.film ?? with_(); return gather(framed(film, look(film, t => (between(t, 1, o.to ?? 2) ? { things: o.things ?? [page()], frames, texts: o.texts ?? [] } : {})), o.format ?? 'tall')); };
    const row: SeenFrame['box'] = [286, 150, 514, 214];                             // around the second line, with 6 px to the first one

    it('a line that runs through words or touches them', () => {
      only(said([frame([286, 146, 434, 214])]), /^1\.0 to 1\.9 s: the frame around "Seite 4" runs through "·" and is only 2 px away from "Vertrag\.pdf" in the photo "page"\. 6 px have to stay free outside of it and 4 px inside\./, /Only 10 px lie between these words and the next ones, a frame needs 18\. Draw a line below them instead: const photo = k\.put\('page', …\), \[x, y, w, h\] = photo\.box\('Seite 4', 4\); k\.line\(\[\[x, y \+ h\], \[x \+ w, y \+ h\]\], p, 6, k\.color\.accent\)\. Or show them 1\.8 times as large: crop: k\.crop\('page', 'Seite 4', width, height\) \(scenes\/s01\.js\)\.$/);
      assert.deepEqual(said([frame(row)]), []); only(said([frame([286, 149, 514, 214])]), /the frame around "Seite 4 · § 7" is only 5 px away from "Vertrag\.pdf" in the photo/);
      assert.deepEqual(said([frame([286, 150, 514, 208])]), [], 'the ends of § reach down to 200'); only(said([frame([286, 150, 514, 207])]), /the frame around "Seite 4 · § 7" is only 3 px away from the words inside of it\./);
      only(said([frame([286, 150, 507, 214])]), /only 3 px away from the words inside/); only(said([frame([400, 60, 700, 120])]), /the frame runs through "Vertrag\.pdf" in the photo "page"\./, /Move it, or make it larger or smaller/); only(said([frame([286, 180, 514, 214])]), /the frame around "Seite 4 · § 7" runs through the words inside of it\. 6 px/);
    });
    it('says by how much the edges of a frame have to move', () => {
      const fix = (box: SeenFrame['box'], film?: Film) => { const x = said([frame(box)], film ? { film } : {}); assert.equal(x.length, 1, JSON.stringify(x)); return x[0]!.fix; };
      assert.equal(fix([286, 149, 514, 214]), 'Move its upper edge 1 px down: k.outline(x, y + 1, w, h - 1, …) with the x, y, w and h that it has now (scenes/s01.js).'); assert.match(fix([286, 150, 514, 206]), /^Move its lower edge 2 px down: k\.outline\(x, y, w, h \+ 2, …\)/);
      assert.match(fix([297, 148, 503, 214]), /^Move its left edge 5 px to the left, its upper edge 2 px down and its right edge 5 px to the right: k\.outline\(x - 5, y \+ 2, w \+ 10, h - 2, …\)/);
      assert.match(fix([286, 180, 514, 214]), /^Let it follow the words: k\.outline\(\.\.\.photo\.box\('Seite 4 · § 7', 14\), 14, k\.color\.accent, 8, p\) \(scenes\/s01\.js\)\.$/, 'so far off nobody has measured anything');
      const near = with_(undefined, { words: [{ text: 'Seite 4', at: [[300, 160, 90, 40], [394, 160, 20, 40]], colors: [['#111111', white]] }] }); assert.match(fix([286, 150, 392, 214], near), /^Only 4 px lie between these words and the next ones, a frame needs 18\. Draw a line below them instead: const photo = .* = photo\.box\('Seite', 4\); k\.line\(.*\)\. Or frame the whole line \(/, 'a frame that ends between two words that stand as close as always');
      const title = text('Antwort', { box: [100, 600, 500, 680] }), at = (box: SeenFrame['box'], o: Partial<SeenText> = {}) => said([frame(box)], { texts: [title, text('Frage', { id: 's01.place', box: [100, 700, 500, 760], ...o })] })[0]!.fix;
      assert.match(at([92, 592, 508, 684]), /^Only 20 px lie|^Move its lower edge 4 px down: k\.outline\(x, y, w, h \+ 4, …\)/); assert.match(at([92, 592, 508, 688], { box: [100, 690, 500, 760] }), /^Only 10 px lie between these words and the next ones, a frame needs 18: move them apart \(/, 'texts of the film have no photo to come nearer to');
      const note = said([frame(row)], { texts: [text('Hinweis', { box: [300, 210, 500, 260] })] }); only(note, /only 0 px away from "Hinweis"|runs through "Hinweis"/, /Only 10 px lie between these words and the next ones, a frame needs 18: move them apart \(/);
    });
    it('and is right with it: where the repair puts the edges, nothing is left to say', () => {
      const by = (fix: string, name: string) => { const m = new RegExp(`[(,] ?${name} ([+-]) (\\d+)`).exec(fix); return m ? Number(m[1]! + m[2]!) : 0; }, off = [-9, -2, 0, 4, 11]; let moved = 0;
      for (const z of [1, 1.35]) for (const a of off) for (const b of off) for (const c of off) for (const d of off) {
        const box = [(286 + a) * z, (150 + b) * z, (514 + c) * z, (214 + d) * z] as SeenFrame['box'], things = [page(z)], [x] = said([frame(box)], { things }), [L, T, R, B] = box; if (!x) continue;
        assert.match(x.fix, /^Move its /); moved++; const left = by(x.fix, 'x'), top = by(x.fix, 'y'); assert.deepEqual(said([frame([L + left, T + top, R + left + by(x.fix, 'w'), B + top + by(x.fix, 'h')])], { things }), [], `${box}: ${x.fix}`);
      }
      assert.ok(moved > 500, `${moved}`);
      // Between "4" and the sign behind it 10 px are free in the photo. A frame needs 18
      const near = (z: number, right: number) => said([frame([286 * z, 146 * z, right, 214 * z])], { things: [page(z)] }); assert.deepEqual(near(1.8, 764), [], 'so much nearer there is room for it');
      only(near(1.8, 770.4), /./, /Move its right edge 6 px to the left/); assert.deepEqual(near(1.8, 764.4), []); only(near(1.79, 766), /./, /Only 17 px lie between these words and the next ones, a frame needs 18\. Draw a line .* Or show them 1\.1 times as large/);
    });
    it('names the words as the kit finds them: each piece on its own, and the number if they stand there more than once', () => {
      const line = (y: number, words: string): object => ({ text: words, at: words.split(' ').map((_, i): At => [300 + i * 90, y, 80, 40]), colors: [['#9ca3af', white]] }), film = (...blocks: object[]) => with_('', { words: blocks });
      const fix = (film: Film, box: SeenFrame['box'] = [340, 270, 700, 345]) => { const x = said([frame(box)], { film, things: [page(1.2)] }); assert.equal(x.length, 1, JSON.stringify(x)); return x[0]!.fix; };
      assert.match(fix(film(line(100, 'Seite 4'), line(230, 'Seite 5'))), /photo\.strong\('Seite 5'\)/); assert.match(fix(film(line(100, 'Seite 4'), line(230, 'Seite 4'))), /photo\.strong\('Seite 4#2'\)/); assert.match(fix(film(line(100, 'Seite 4: Seite 4'), line(230, 'seite 4'))), /photo\.strong\('seite 4#3'\)/);
      assert.match(fix(film(line(230, 'Auftrag #12'))), /photo\.strong\('Auftrag #12#1'\)/, 'a number that belongs to the words'); assert.match(fix(film(line(230, 'Seite 4'), line(300, 'Frist 3')), [340, 270, 700, 425]), /photo\.strong\(\['Seite 4', 'Frist 3'\]\)/);
      const two = { text: 'eins zwei drei vier', at: [[300, 230, 80, 40], [600, 230, 80, 40], [300, 300, 80, 40], [600, 300, 80, 40]], colors: [['#9ca3af', white]] }; assert.match(fix(film(two), [700, 270, 830, 425]), /photo\.strong\(\['zwei', 'vier'\]\)/, 'one column of a text');
    });
    it('words that nobody can read there are no words for it, and those of another photo are named with their photo', () => {
      const bad = [286, 146, 434, 214] as SeenFrame['box'], over = (things: SeenThing[], o: Partial<SeenFrame> = {}) => said([frame(bad, { after: things.length, ...o })], { things });
      assert.equal(over([page()]).length, 1); const touches = (x: { text: string }[]) => x.filter(y => /runs through|px away/.test(y.text)); assert.equal(touches(over([page()])).length, 1); assert.deepEqual(touches(over([page(1, { o: 0.1 })])), [], 'a pale sheet far below is only ground');
      assert.deepEqual(over([page(), card([250, 90, 420, 150]), card([410, 90, 560, 150]), card([388, 150, 560, 230])]), [], 'two cards hide the line above, a third one the sign beside it');
      const below = { ...with_().assets, paper: { id: 'paper', file: 'paper.png', url: '', w: 1000, h: 500, source: '', words: [{ text: 'Rechnung', at: [[380, 170, 120, 24]] as At[], colors: [['#111111', white]] as [string, string][] }] } }, film: Film = { ...mini, assets: below }, real = with_().assets['page']!;
      const two = said([frame([286, 150, 514, 214], { after: 2 })], { film, things: [thing('paper', { whole: [0, 0, 1000, 500], box: [0, 0, 1000, 500] }), page()] }); assert.deepEqual(two, [], 'the page lies on the paper');
      const [side] = said([frame([286, 146, 434, 214], { after: 2 })], { film: { ...film, assets: { ...below, page: { ...real, words: [{ text: 'Seite', at: [[300, 160, 60, 40]] as At[], colors: [['#4b5563', white]] as [string, string][] }] } } }, things: [thing('page', { whole: [0, 0, 1000, 500], box: [0, 0, 370, 500] }), thing('paper', { whole: [0, 0, 1000, 500], box: [374, 0, 1000, 500] })] });
      assert.match(side!.text, /runs through "Rechnung" in the photo "paper"/); assert.doesNotMatch(side!.text, /the words inside of it/);
    });
    it('a text of the film counts too', () => {
      const title = text('Antwort', { box: [100, 600, 500, 680] }), at = (box: SeenFrame['box'], o: Partial<SeenText> = {}) => said([frame(box)], { texts: [{ ...title, ...o }] });
      only(at([80, 640, 520, 760]), /the frame runs through "Antwort"/); only(at([80, 688, 520, 760]), /only 4 px away from "Antwort"\./, /make it larger or smaller/); assert.deepEqual(at([80, 690, 520, 760]), []); assert.deepEqual(at([92, 592, 508, 688]), []); assert.deepEqual(at([80, 640, 520, 760], { o: 0.4 }), []);
      const box: SeenThing['box'] = [60, 560, 700, 800], hidden = (after: number) => said([frame([80, 640, 720, 760], { after })], { things: [page(), card(box)], texts: [{ ...title, card: box }] });
      assert.deepEqual(hidden(1), [], 'the card of the text lies over the frame'); assert.equal(hidden(2).length, 1);
    });
    it('what is no frame around words has nothing to say', () => {
      const bad = [286, 146, 434, 214] as SeenFrame['box']; assert.equal(said([frame(bad)]).length, 1);
      for (const o of [{ settled: false }, { o: 0.5 }, { after: 0 }] as Partial<SeenFrame>[]) assert.deepEqual(said([frame(bad, o)]), []);
      assert.deepEqual(said([frame(bad)], { film: with_('#4b5563', { words: undefined }) }), []); assert.deepEqual(said([frame(bad)], { things: [page(1, { whole: undefined })] }), [], 'of a turned photo nobody knows it');
      assert.deepEqual(said([frame(bad)], { things: [page(), card([200, 90, 700, 300])] }), [], 'covered'); assert.deepEqual(said([frame(bad)], { things: [page(), card([282, 142, 438, 218])] }), [], 'the word beside it can still be seen, the frame cannot'); assert.deepEqual(said([frame(bad)], { to: 1.3 }), [], 'too short to be seen');
      assert.deepEqual(said([frame(bad, { card: [280, 144, 425, 220] })]), [], 'its card cuts it off before it gets there');
      const part = (after: number) => said([frame(bad, { after })], { things: [page(1, { box: [280, 100, 430, 500] })] }); assert.equal(part(1).length, 1); assert.deepEqual(part(0), [], 'the photo lies over most of the frame');
      assert.deepEqual(said([frame([0, 0, 1000, 500])]), [], 'the border of the photo'); assert.deepEqual(said([frame(bad, { after: 2 })], { things: [page(), card(bad)] }), [], 'the border of a card');
    });
    it('the rim of a lens may run through anything, that of a bright piece of the same photo may not', () => {
      const bad = [286, 146, 434, 214] as SeenFrame['box'], over = (z: number) => said([frame(bad, { after: 2 })], { things: [page(1, { o: 0.4 }), page(z, { box: bad, whole: [286 - 300 * z, 146 - 160 * z, 286 + 700 * z, 146 + 340 * z] })] });
      assert.deepEqual(over(1.5), []); assert.deepEqual(said([frame(bad, { after: 2 })], { things: [page(1, { o: 0.65 }), page(1, { box: bad })] }).length, 1);
      const round = [250, 105, 372, 227] as SeenFrame['box']; assert.deepEqual(said([frame(round)]).length, 1, 'a circle around a part of the words');
      assert.deepEqual(said([frame([280, 172, 324, 216])], { film: with_('#4b5563', { words: [{ text: 'a', at: [[322, 212, 20, 24]] }] }) }), [], 'at the corner of a square the line of a circle is far away');
    });
    it('the words inside of it have to be readable', () => {
      const inside = (ink: string, z: number, o: Partial<SeenThing> = {}, format: Format = 'tall') => said([frame(row.map(v => v * z) as SeenFrame['box'])], { film: with_(ink, { words: words(ink).slice(1) }), things: [page(z, o)], format });
      only(inside('#9ca3af', 1.2), /^1\.0 to 1\.9 s: the frame points at "Seite 4 · § 7", but these words are too pale: 2\.5 to 1 against what is behind them, at least 4\.5 to 1 are needed\./, /photo\.strong\('Seite 4 · § 7'\)/, /const photo = k\.put\('page', …\)/, /scenes\/s01\.js/);
      assert.deepEqual(inside('#767676', 1.2), [], '4.54 to 1'); assert.equal(inside('#7a7a7a', 1.2).length, 1, '4.29 to 1'); assert.deepEqual(inside('#9ca3af', 1.2, { strong: [[340, 180, 620, 250]] }), [], 'they have been made readable');
      assert.deepEqual(inside('#8a8a8a', 2), [], 'large letters need 3 to 1'); assert.equal(inside('#9ca3af', 2).length, 1);
      only(inside('#4b5563', 0.8), /the frame points at "Seite 4 · § 7", but its letters are only 26 px high, at least 28 px are needed\./, /k\.crop\('page', 'Seite 4 · § 7', width, height\)/, /^.*Show them 1\.1 times as large: crop: k/); assert.deepEqual(inside('#4b5563', 0.8, {}, 'wide'), []);
      assert.equal(inside('#9ca3af', 0.7).length, 2, 'both');
      assert.deepEqual(inside('#4b5563', 1.2, { o: 0.9 }), []); only(inside('#4b5563', 1.2, { o: 0.5 }), /too pale: 2\.3 to 1/, /The photo is only 50 % opaque there: draw it with o: 1, or these words once more on top of it: k\.put\('page', …\) with k\.crop\('page', 'Seite 4 · § 7', width, height\) \(scenes\/s01\.js\)\.$/); assert.equal(inside('#4b5563', 1.2, { o: 0.5, strong: [[340, 180, 620, 250]] }).length, 1);
    });
    it('nor may they reach into an edge that fades out', () => {
      // The words stand 40 px away from the edge of the photo, which fades out over `n` pixels
      const box = row.map(v => v * 1.2) as SeenFrame['box'], at = (part: SeenThing['box'], soft: SeenThing['box'], ink = '#4b5563', o: Partial<SeenThing> = {}) => said([frame(box)], { film: with_(ink, { words: words(ink).slice(1) }), things: [page(1.2, { box: part, soft, ...o })] }), left = (n: number, ink?: string, o?: Partial<SeenThing>) => at([320, 0, 1080, 600], [n, 0, 0, 0], ink, o);
      only(left(90), /^1\.0 to 1\.9 s: the frame points at "Seite 4 · § 7", but a part of these words fades out at the edge of the photo\./, /^1.*k\.crop\('page', 'Seite 4 · § 7', width, height, 80\), or soft: 40 in k\.put \(scenes\/s01\.js\)\.$/);
      assert.deepEqual(left(50), []); only(left(66), /fades out/); assert.deepEqual(left(66, '#111111'), [], 'black letters can be read a little further out'); only(left(80, '#111111'), /fades out/);
      only(at([0, 0, 640, 600], [0, 0, 80, 0]), /fades out/); only(at([0, 0, 1080, 276], [0, 0, 0, 80]), /fades out/); only(at([0, 163, 1080, 600], [0, 80, 0, 0]), /fades out/, /height, 70\) \(scenes/); assert.deepEqual(at([0, 0, 1000, 600], [80, 0, 80, 80]), []);
      const strong = [[350, 185, 610, 245]] as SeenThing['box'][]; only(left(80, '#9ca3af', { strong }), /fades out/); assert.deepEqual(left(50, '#9ca3af', { strong }), []); only(left(80, '#9ca3af'), /too pale: 2\.5 to 1/);          // one thing at a time
      const mixed = words('').slice(1).map(w => ({ ...w, colors: w.at.map((_, i) => [i < 2 ? '#111111' : '#9ca3af', white] as [string, string]) })); assert.deepEqual(said([frame(box)], { film: with_('', { words: mixed }), things: [page(1.2)] }), [], 'pale words beside dark ones do not fade out');
    });
    it('and words that are marked without a frame may not either', () => {
      const strong = [[350, 185, 610, 245]] as SeenThing['box'][], marked = (n: number, o: Partial<SeenThing> = {}, frames: SeenFrame[] = []) => said(frames, { film: with_('#9ca3af', { words: words('#9ca3af').slice(1) }), things: [page(1.2, { box: [320, 0, 1080, 600], soft: [n, 0, 0, 0], strong, ...o })] });
      only(marked(80), /^1\.0 to 1\.9 s: "Seite 4 · § 7" is marked in the photo "page", but a part of these words fades out at its edge\./, /Keep them out of the edge that fades: k\.crop\('page', 'Seite 4 · § 7', width, height, 70\), or soft: 40 in k\.put \(scenes\/s01\.js\)\.$/);
      assert.deepEqual(marked(50), []); assert.deepEqual(marked(80, { strong: undefined }), [], 'nobody points at them'); assert.deepEqual(marked(80, { strong: [[530, 185, 610, 245]] }), [], 'the marked ones stand far enough from it'); assert.deepEqual(marked(80, { settled: false }), []);
      only(marked(80, {}, [frame(row.map(v => v * 1.2) as SeenFrame['box'])]), /^1\.0 to 1\.9 s: the frame points at/);          // said once
    });
    it('of a whole area its largest line counts, and a text of the film is always readable', () => {
      const both = [286, 80, 540, 214] as SeenFrame['box'], big = (z: number) => said([frame(both.map(v => v * z) as SeenFrame['box'])], { film: with_('#9ca3af', { words: [{ text: 'Vertrag', at: [[300, 100, 220, 40]], colors: [['#111111', white]] }, { text: 'klein', at: [[300, 160, 90, 24]], colors: [['#9ca3af', white]] }] }), things: [page(z)] });
      assert.deepEqual(big(1), []); only(big(0.8), /points at "Vertrag", but its letters are only 26 px high/);
      const pale = (texts: SeenText[]) => said([frame(row.map(v => v * 1.2) as SeenFrame['box'])], { film: with_('#9ca3af', { words: words('#9ca3af').slice(1) }), things: [page(1.2)], texts }); assert.equal(pale([]).length, 1); assert.deepEqual(pale([text('Antwort', { box: [355, 190, 600, 245] })]), []);
    });
    it('words that stand large and dark somewhere else in the picture may be small in the frame', () => {
      // An overview with a frame, and the same line nearer beside it
      const small = [286, 150, 514, 214].map(v => v * 0.6) as SeenFrame['box'], beside = (z: number, o: Partial<SeenThing> = {}) => page(z, { box: [0, 700, 1080, 1200], whole: [-200 * z, 700 - 100 * z, 800 * z, 700 + 400 * z], ...o }), at = (more: SeenThing[], texts: SeenText[] = [], ink?: string) => said([frame(small, { line: 4 })], { film: with_(ink, { words: words(ink ?? '#4b5563').slice(1) }), things: [page(0.6), ...more], texts });
      only(at([]), /its letters are only 20 px high/); assert.deepEqual(at([beside(1.4)]), []); assert.equal(at([beside(0.8)]).length, 1, 'there they are too small as well'); assert.equal(at([beside(1.4, { o: 0.5 })]).length, 1); assert.equal(at([beside(1.4)], [], '#9ca3af').length, 2, 'pale there as well');
      assert.equal(at([beside(1.4, { box: [0, 700, 330, 1200] })]).length, 1, 'only the first of the words'); assert.equal(at([beside(1.4), card([0, 700, 1080, 1200])]).length, 1, 'covered'); assert.equal(at([beside(1.4, { soft: [400, 0, 0, 0] })]).length, 1, 'faded out');
      assert.deepEqual(at([], [text('Es steht auf\nSeite 4, § 7.', { box: [100, 1300, 900, 1500] })]), [], 'or in a text of the film'); assert.equal(at([], [text('Es steht auf Seite 4.', { box: [100, 1300, 900, 1500] })]).length, 1);
    });
    it('photos from before the colours were measured are judged by what the best colours could do', () => {
      const old = (o: Partial<SeenThing> = {}) => said([frame(row.map(v => v * 1.2) as SeenFrame['box'])], { film: with_('', { words: words('#9ca3af').slice(1).map(({ colors, ...w }) => w) }), things: [page(1.2, o)] });
      assert.deepEqual(old(), []); assert.deepEqual(old({ o: 0.5 }), []); only(old({ o: 0.4 }), /too pale: at most 3\.6 to 1/, /only 40 % opaque/);
      only(old({ box: [320, 0, 1080, 600], soft: [90, 0, 0, 0] }), /a part of these words fades out at the edge of the photo/); assert.deepEqual(old({ box: [320, 0, 1080, 600], soft: [60, 0, 0, 0] }), []);
    });
  });

  describe('start', () => {
    const film = () => ({ ...mini, productBy: 1 }), screen = thing('screen', { product: true, move: 's01.screen' });
    it('a product behind a later card is hidden, but not behind an earlier or a transparent one', () => {
      const card = (o: number, box = BOX) => thing('card', { kind: 'card', o, box });
      const all: SeenThing['box'] = [0, 0, 1080, 1920];
      fine(start(film(), look(film(), () => ({ things: [card(1, all), screen] })), 'tall'));
      fine(start(film(), look(film(), () => ({ things: [screen, card(0.5, all)] })), 'tall'));
      fine(start(film(), look(film(), () => ({ things: [screen, card(1, [100, 500, 600, 1000])] })), 'tall'));
      const tilted = (degrees: number, box = screen.box) => start(film(), look(film(), () => ({ things: [{ ...screen, box }, turned(degrees, [90, 450, 990, 1050])] })), 'tall'); assert.equal(tilted(1).items.length, 1, 'a card that is hardly turned covers it as well');
      for (const [degrees, box] of [[12, [400, 500, 980, 800]], [12, [100, 700, 680, 1000]], [-12, [100, 500, 680, 800]], [-12, [400, 700, 980, 1000]]] as [number, Box][]) fine(tilted(degrees, box));          // one corner of it can be seen beside the card, though the box around the card holds it
      const items = gather(start(film(), look(film(), t => ({ things: t < 1.5 ? [screen, card(1, all)] : [screen] })), 'tall').items); assert.equal(items.length, 2);
      names({ items }, /^1\.0 s: the product has to be visible by now, but a card lies on all of "Bildschirm" until 1\.5 s\. Let it go 0\.5 s earlier, or draw the product after it \(scenes\/s01\.js\)\.$/);
      names({ items }, /^0\.0 to 1\.5 s: there is no picture, card or text yet, at most 0\.5 s are allowed\. Let what lies on "Bildschirm" go 1\.5 s earlier \(scenes\/s01\.js\)\.$/);          // it is there, so an earlier start would change nothing
    });
    it('of the product counts what one sees of it, whatever lies on it', () => {
      const under = (lost: number, till = 1.5, o: Partial<SeenThing> = {}) => { const x = start(film(), look(film(), t => ({ things: [{ ...screen, ...(t < till - 0.01 ? { lost } : {}), ...o }] })), 'tall'); return { ...x, items: gather(x.items) }; };          // 21 % of the picture
      fine(under(0.95)); assert.equal(under(0.95).found, 'product from 0.0 s on, largest picture 21.2 %'); assert.equal(under(0.96).found, 'product from 1.5 s on, largest picture 21.2 %');
      only(under(0.96).items, /^1\.0 s: the product has to be visible by now, but something lies on 96 % of "Bildschirm" until 1\.5 s\. Let it go 0\.5 s earlier, or draw the product after it: k\.bg, k\.fill, another picture and what a scene draws itself cover it \(scenes\/s01\.js\)\.$/);
      const never = under(1, 99).items; assert.equal(never.length, 2); names({ items: never }, /something lies on all of "Bildschirm"\. Draw the product after it: k\.bg, k\.fill/); names({ items: never }, /the largest picture, icon or card covers 0 % of the picture/);
      fine(under(0.5, 99, { settled: false })); fine(start(film(), look(film(), () => ({ things: [{ ...screen, lost: 1 }, { ...screen, id: 'pump' }] })), 'tall'));          // half of it is enough, and so is a second picture of it
    });
    it('a card over the whole picture is only its colour, and no large picture', () => {
      const small = thing('screen', { product: true, box: [100, 500, 500, 850] }), ground = (box: Box) => start(film(), look(film(), () => ({ things: [thing('ground', { kind: 'card', box }), small] })), 'tall');
      only(gather(ground([0, 0, 1080, 1920]).items), /the largest picture, icon or card covers 6\.7 % of the picture/); fine(ground([40, 0, 1040, 1920]));
      assert.equal(ground([0, 0, 1080, 1863]).items.length, 1, '97 % of it is all of it'); fine(ground([0, 0, 1080, 1862]));
    });
    it('a large picture covers 8 percent of the picture', () => {
      const wide = (w: number) => start(film(), look(film(), () => ({ things: [thing('screen', { product: true, box: [100, 500, 100 + w, 1000] })] })), 'tall');
      only(gather(wide(331).items), /^0\.0 to 2\.0 s: the largest picture, icon or card covers 7\.9 % of the picture, at least 8 % are needed\./); fine(wide(332));
    });
    it('something outside of the picture, or a small icon, is not a picture at the start', () => {
      const out = start(film(), look(film(), () => ({ things: [thing('screen', { product: true, box: [1080, 0, 2000, 1900] })] })), 'tall');
      assert.equal(out.items.length, 2);
      assert.match(item(start(film(), look(film(), () => ({ things: [thing('icon mail', { kind: 'icon', box: [100, 100, 300, 300] }), screen].slice(0, 1) })), 'tall')).text, /1\.9 % of the picture/);
    });
    it('the first half second may be empty, not more', () => {
      const from = (a: number, o: Partial<SeenThing> = {}, at = a) => start(begins('s01.screen', at, film()), look(film(), t => (t > a - 0.001 ? { things: [{ ...screen, ...o }] } : {})), 'tall');
      fine(from(0)); fine(from(0.5)); names(from(0.8, {}, -0.2), /Draw "Bildschirm" 0\.8 s earlier in scenes\/s01\.js: its movement has begun at 0\.0 s, but the scene shows it only from 0\.8 s on\./);
      names({ items: gather(from(0.6).items) }, /^0\.0 to 0\.6 s: /, /no picture, card or text/, /at most 0\.5 s/, /Let "Bildschirm" start 0\.6 s earlier \(moves\/s01\.screen with op\)/);
      names(from(0.8, { move: undefined }), /scenes\/s01\.js/);
      fine(start(film(), look(film(), t => ({ things: t > 0.75 ? [screen] : [], texts: [text('Wo steht das?')] })), 'tall'));
      assert.equal(start(film(), look(film(), () => ({})), 'tall').items.filter(x => x.key === 'empty').length, 0, 'then the largest picture says enough');
    });
    it('a sign, a name and a note that run through the film are no first picture', () => {
      const from = (a: number, runs: Partial<Seen> = along) => gather(start(begins('s01.screen', a, film()), look(film(), t => ({ ...runs, things: [...(runs.things ?? []), ...(t > a - 0.001 ? [screen] : [])] })), 'tall').items);
      only(from(0.8), /^0\.0 to 0\.8 s: there is no picture, card or text yet, at most 0\.5 s are allowed\. The logo, "Wissensdatenbank" and "Beispieldaten" alone do not fill a picture\./, /Let "Bildschirm" start 0\.8 s earlier/);
      only(from(0.8, { things: [thing('icon mail', { kind: 'icon', box: [500, 900, 580, 980], move: undefined })] }), /no picture, card or text yet, .* The icon "mail" alone does not fill a picture\./); assert.equal(from(0.8, { things: [card([0, 0, 1080, 1920])] }).length, 1, 'a card over everything is only a colour');
      assert.deepEqual(from(0.5), []); assert.deepEqual(from(0.8, { ...along, frames: [], texts: [text('Wo steht das?', { box: [100, 280, 500, 340] })] }), [], 'a headline is what the film says');
    });
    it('in a feed the first picture says something', () => {
      const from = (a: number, o: Partial<SeenText> = {}, place = 'instagram-reel') => { const seen = look(mini, t => ({ things: [screen], texts: t > a - 0.001 ? [text('Alles an einem Ort.', { move: 's01.place', ...o })] : [] })); return says(begins('s01.place', a), seen, place); };
      fine(from(0)); fine(from(0.2)); assert.equal(from(0.2).found, 'first words at 0.2 s');
      names({ items: gather(from(0.3).items) }, /^0\.0 to 0\.3 s: the first picture says nothing, "Alles an einem Ort\." can be read only from 0\.3 s on/, /preview picture/, /Let "Alles an einem Ort\." start 0\.2 s earlier \(moves\/s01\.place with op\)/);
      names(from(0.8, { move: undefined }), /scenes\/s01\.js/); names(from(0, { size: 40 }), /no text of at least 56 px/); names(from(0, { o: 0.5 }), /says nothing/);
      const note = text('Demo mit Beispieldaten', { role: 'note', box: [100, 200, 700, 260], size: 60 }), after = (a: number) => gather(says(begins('s01.place', a), look(mini, t => ({ things: [screen], texts: [note, ...(t > a - 0.001 ? [text('Alles an einem Ort.', { move: 's01.place' })] : [])] })), 'instagram-reel').items);
      assert.deepEqual(after(0), []); only(after(0.6), /"Alles an einem Ort\." can be read only from 0\.6 s on/, /start 0\.5 s earlier/); only(after(99), /no text of at least 56 px that can be read, and a note does not count/);          // a note says something about the film, and not what the film says
      fine(from(0, { role: 'ui' })); fine(from(0.8, {}, 'website')); fine(says(mini, look(mini, () => ({ things: [screen] })), 'instagram-reel'));          // a question that is being typed says something too, a website has time, and a film without any word is meant like that
    });
    it('a headline that stands in the first picture unseen is the one to repair', () => {
      const first = (o: Partial<SeenText>, next = true) => gather(says(mini, look(mini, t => ({ things: [screen], texts: [...(t < 2.95 ? [text('Alles an einem Ort.', { move: 's01.place', ...o })] : next ? [text('Per Frage durchsuchbar.', { move: 's02.ask' })] : [])] })), 'instagram-reel').items);
      only(first({ contrast: 0.02 }), /^0\.0 to 3\.0 s: the first picture says nothing, "Alles an einem Ort\." stands there, but nobody can see it\. People decide/, /Give it another colour than what is behind it \(scenes\/s01\.js\)\.$/); only(first({ lost: 0.5 }), /nobody can see it/, /Draw it after what lies on it, or keep the two apart \(scenes\/s01\.js\)\.$/);
      only(first({ contrast: 0.02 }, false), /^0\.0 s: the first picture says nothing, "Alles an einem Ort\." stands there, but nobody can see it/); only(first({ contrast: 0.02, size: 40 }), /"Per Frage durchsuchbar\." can be read only from 3\.0 s on/); only(first({ contrast: 0.02, role: 'note' }), /"Per Frage durchsuchbar\." can be read only from 3\.0 s on/);
    });
    it('pale letters in the first picture are as good as none', () => {
      const from = (ratio: number, place = 'instagram-reel', until = 0.4) => says(mini, look(mini, t => ({ things: [screen], texts: [text('Alles an einem Ort.', { move: 's01.place', ratio: t < until - 0.001 ? ratio : 12 })] })), place);
      fine(from(3)); fine(from(1.4, 'website')); fine(from(1.4, 'instagram-reel', 0.2)); names({ items: gather(from(1.44).items) }, /^0\.0 to 0\.4 s: the first picture has "Alles an einem Ort\." only in pale letters, 1\.4 to 1 against their ground instead of at least 3 to 1, and people can read it only from 0\.4 s on\./, /Draw it in full colour from the first picture on \(scenes\/s01\.js\)/);
      only(gather(from(1.4, 'instagram-reel', 99).items), /only in pale letters, .* instead of at least 3 to 1\. People decide/);          // and it never gets any darker
    });
    it('a film in which no picture is marked as the product says so', () => {
      const none = { ...film(), assets: {} };
      names(start(none, look(none, () => ({ things: [thing('x')] })), 'tall'), /no picture is marked as the product/i, /"product": true/, /assets\.json/);
    });
  });

  describe('beat', () => {
    it('knows other tempos', () => {
      const film = (bpm: number, at: number): Film => ({ ...mini, bpm, scenes: [{ ...mini.scenes[0]!, to: at }, { ...mini.scenes[1]!, from: at }] });
      fine(beat(film(90, 2 / 3 * 4))); fine(beat(film(120, 3))); fine(beat(film(97, 60 / 97 * 5)));
      names({ items: gather(beat(film(90, 3)).items) }, /3\.0 s/, /2\.67 s and 3\.33 s/);
    });
  });

  describe('hops', () => {
    type Side = Pick<Partial<Seen>, 'things' | 'texts'>;
    /** The last picture before the change at second 3 and the first after it. `rest`: what stands there a tenth of a second further away. */
    const cut = (a: Side, b: Side, rest: [Side, Side] = [a, b], film = mini) => { const seen = look(film, t => (t < 2.95 ? rest[0] : rest[1])); return gather(hops(film, seen, 'tall', [[{ ...seen[29]!, ...a, t: 2.999 }, { ...seen[30]!, ...b }]]).items); };
    const card = (box: SeenThing['box'], o: Partial<SeenThing> = {}): Side => ({ things: [thing('s01.screen', { kind: 'card', move: 's01.screen', box, ...o })] }), PLACE: SeenThing['box'] = [100, 500, 980, 1000];
    const by = (x: number, y = 0): SeenThing['box'] => [100 + x, 500 + y, 980 + x, 1000 + y];
    it('a card that came nearer slowly and starts again from its first size', () => {
      const [x, ...more] = cut(card([82.4, 490, 997.6, 1010]), card(PLACE)); assert.deepEqual(more, []);
      names({ items: [x!] }, /^3\.0 s: at the change to "die Frage" "Bildschirm" jumps: 3\.8 % smaller\./, /Let it begin in scenes\/s02\.js where scenes\/s01\.js ends: its middle at x 540, y 750, and 915 px wide\. Or let it change clearly, by a fifth of its size or more\./);
    });
    it('three pixels are nothing, four are a jump, and from a tenth of its size on it is a change', () => {
      assert.deepEqual(cut(card(PLACE), card(by(3))), []); names({ items: cut(card(PLACE), card(by(4))) }, /jumps: 4 px to the right\./); names({ items: cut(card(PLACE), card(by(-12, 40))) }, /jumps: 12 px to the left and 40 px down\./);
      assert.equal(cut(card(PLACE), card(by(0, 86))).length, 1); assert.deepEqual(cut(card(PLACE), card(by(0, 90))), []); names({ items: cut(card(PLACE), card([100, 480, 980, 1020])) }, /jumps: 40 px higher\./);
      assert.deepEqual(cut(card(PLACE), card([100, 500, 980, 1066])), [], 'a page that only reaches further down');
    });
    it('what flies may be one film picture further, but not more', () => {
      const fly = (step: number) => cut(card(PLACE), card(by(0, step)), [card(by(0, -60)), card(by(0, step + 60))]); assert.deepEqual(fly(20), []); assert.equal(fly(30).length, 1);
    });
    it('a card goes by its place, a photo and a text by their name', () => {
      const other = { id: 's02.field', move: 's02.field' }; names({ items: cut(card(PLACE), card(by(30), other)) }, /"Suchfeld" jumps: 30 px/); assert.deepEqual(cut(card(PLACE), card(by(50), other)), []); assert.equal(cut(card(PLACE), card(by(50))).length, 1);
      const words = (box: SeenText['box'], id = 'Demo'): Side => ({ texts: [text(id, { role: 'note', box, size: 56 })] }); names({ items: cut(words([100, 400, 500, 450]), words([100, 412, 500, 462])) }, /"Demo" jumps: 12 px down/); assert.deepEqual(cut(words([100, 400, 500, 450]), words([100, 412, 500, 462], 'Voice')), []);
      const photo = (whole: SeenThing['box'], box = PLACE): Side => ({ things: [thing('page', { box, whole })] }); names({ items: cut(photo([0, 400, 1000, 900]), photo([-20, 390, 1020, 910])) }, /the photo "page" jumps: 4 % larger/, /^3\.0 s: at the change.*/, /Let it begin in scenes\/s02\.js 3\.8 % smaller, then it stands where scenes\/s01\.js ends\. Or let it change clearly, by a fifth of its size or more\.$/); assert.deepEqual(cut(photo([0, 400, 1000, 900]), photo([-200, 300, 1200, 1000], by(0, 10))), [], 'it shows clearly another part');
      assert.deepEqual(cut({ things: [thing('icon mail', { kind: 'icon' })] }, { things: [thing('icon mail', { kind: 'icon', box: by(10) })] }), []);
    });
    it('a photo that is a seventh larger after the change stumbles, one that is a quarter larger comes nearer', () => {
      const larger = (z: number, x = 0): Side => ({ things: [thing('page', { box: PLACE, whole: [540 - 500 * z + x, 750 - 300 * z, 540 + 500 * z + x, 750 + 300 * z] })] });
      names({ items: cut(larger(1), larger(1.145, 60)) }, /the photo "page" jumps: 60 px to the right and 14\.5 % larger\./, /clearly, by a fifth of its size or more/); names({ items: cut(larger(1.145), larger(1)) }, /jumps: 12\.7 % smaller/);
      assert.deepEqual([cut(larger(1), larger(1.25)), cut(larger(1.25), larger(1)), cut(larger(1), larger(1.145, 130))], [[], [], []], 'also when it stands somewhere else');
      const words = (z: number): Side => ({ texts: [text('Wo steht das?', { box: [100, 400, 100 + 700 * z, 400 + 100 * z], size: 100 * z })] }); names({ items: cut(words(1), words(1.15)) }, /"Wo steht das\?" jumps: .*15 % larger/); assert.deepEqual(cut(words(1), words(1.3)), []);
    });
    it('the same words under another name are the same text', () => {
      const says = (id: string, words: string, y: number): Side => ({ texts: [text(words, { id, box: [100, 400 + y, 900, 500 + y] })] });
      names({ items: cut(says('kopf', 'Alles an einem Ort.', 0), says('titel', 'Alles an einem Ort.', 12)) }, /"Alles an einem Ort\." jumps: 12 px down/); assert.deepEqual(cut(says('kopf', 'Alles an einem Ort.', 0), says('titel', 'Alles?', 12)), []);
    });
    it('what one can hardly see on one side does not jump, it comes or goes', () => { for (const [p, q] of [[0.5, 1], [1, 0.5]]) assert.deepEqual(cut(card(PLACE, { o: p! }), card(by(10), { o: q! })), []); assert.equal(cut(card(PLACE, { o: 0.6 }), card(by(10))).length, 1); });
    it('names a card once, not all that lies on it, and nothing that is covered', () => {
      const all = (x: number): Side => ({ things: [...card(by(x)).things!, thing('page', { box: by(x), whole: by(x) })], texts: [text('Alles', { box: [200 + x, 600, 800 + x, 700] })] }); assert.equal(cut(all(0), all(10)).length, 1);
      const under = (x: number): Side => ({ things: [...card(by(x)).things!, thing('front', { kind: 'card', box: [0, 400, 1080, 1100] })] }); assert.deepEqual(cut(under(0), under(10)), []);
    });
    it('something that is still arriving has to start earlier', () => {
      const film = { ...mini, moves: { ...mini.moves, 's02.note': { ...mini.moves['s01.contracts']!, name: 'Hinweis', preset: 'rise' as const, at: 2.8 } } }, note = (y: number): Side => ({ texts: [text('Demo', { role: 'note', move: 's02.note', box: [100, 400 + y, 500, 450 + y] })] });
      names({ items: cut(note(0), note(12), undefined, film) }, /"Demo" jumps: 12 px down/, /Let "Hinweis" start 0\.4 s earlier \(moves\/s02\.note with op\), then it has arrived when the scene begins\./);
    });
    it('without a change of scene nothing can jump', () => { const x = hops(mini, look(mini, () => ({})), 'tall', []); fine(x); assert.equal(x.found, ''); });
  });

  describe('used', () => {
    // The photo of a screen, with words in it, and one of a product
    const asset = (id: string, words: object[]) => ({ id, file: `${id}.png`, url: '', w: 900, h: 900, source: '', words: words as [] }), quiet = (): Film => ({ ...mini, lines: [], assets: { screen: asset('screen', [{ text: 'Frage', at: [[0, 0, 9, 9]] }]), pump: asset('pump', []) } });
    const big = (box: SeenThing['box'], o: Partial<SeenThing> = {}) => thing('screen', { box, ...o });
    const see = (at: (t: number) => Partial<Seen>, format: Format = 'tall', place: string | undefined = format === 'tall' ? 'instagram-reel' : 'website') => { const film = quiet(), x = used(film, look(film, at), format, place); return { ...x, items: gather(x.items) }; };
    const one = (box: SeenThing['box'], format: Format = 'tall') => see(() => ({ things: [big(box)] }), format);

    it('in a tall film three quarters of the width and 55 percent of the height', () => {
      fine(one([135, 300, 945, 1356])); assert.equal(one([135, 300, 945, 1356]).found, 'picture used on 75 x 55 %');
      only(one([140, 300, 940, 1500]).items, /^What one sees takes only 74 % of the width of the picture, at least 75 % are needed\. Scene by scene: s01 74 x 62 %, s02 74 x 62 %\./, /x 540 and up to 950 px of width/, /run on down to the lower edge: only texts have to stay above y 1248\./); only(one([65, 300, 1015, 1340]).items, /only 54 % of the height of the picture, at least 55 % are needed/);
      only(one([200, 500, 880, 1000]).items, /only 62 % of the width and 26 % of the height of the picture, at least 75 % and 55 % are needed/); only(see(() => ({ things: [big([200, 500, 880, 1000])] }), 'tall', 'tiktok').items, /above y 1260/);
    });
    it('in a wide film two thirds of the width', () => {
      fine(one([336, 200, 1584, 848], 'wide')); only(one([340, 200, 1580, 900], 'wide').items, /only 64 % of the width/, /at least 65 %/, /x 120 to 1800/); only(one([100, 200, 1800, 840], 'wide').items, /only 59 % of the height/);
    });
    it('names the emptiest scenes', () => {
      const x = see(t => ({ things: [big(t < 3 ? [65, 100, 1015, 1800] : [300, 700, 700, 900])] })); only(x.items, /s01 87 x 88 %, s02 37 x 10 %\./, /Begin with scenes\/s02\.js/);
      const end = see(t => ({ things: [big([300, 700, 700, t < 3 ? 1200 : 900], { product: t < 3 })] })); only(end.items, /s01 37 x 26 %, s02 37 x 10 %\./, /let the one with the product run on down to the lower edge: .*Begin with scenes\/s01\.js/);          // where the product is there is something to make larger
    });
    it('one scene may be emptier than the film has to be, but only by half', () => {
      const two = (box: SeenThing['box'], cut = 3, more: Partial<Seen> = {}) => { const all = quiet(), film = { ...all, scenes: [{ ...all.scenes[0]!, to: cut }, { ...all.scenes[1]!, from: cut }] }, x = used(film, look(film, t => (t < cut - 0.01 ? { things: [big([0, 0, 1080, 1920])] } : { things: [big(box)], ...more })), 'tall', 'instagram-reel'); return { ...x, items: gather(x.items) }; };
      const small: SeenThing['box'] = [216, 600, 864, 1176]; assert.equal(two(small).found, 'picture used on 80 x 65 %', 'on average there is enough');
      only(two(small).items, /^3\.0 to 6\.0 s: in "die Frage" what one sees takes only 60 x 30 % of the picture\. The whole film needs 75 x 55 %, and a single scene at least half of that\./, /Let photos, cards and texts in scenes\/s02\.js take 1\.2 times as much of the picture, larger or spread over more of it: only texts have to stay above y 1248\.$/);
      fine(two([216, 600, 864, 1260])); assert.equal(two([216, 600, 864, 1259]).items.length, 1);
      assert.equal(two(small, 4.5).items.length, 1, 'on for 1.5 s'); fine(two(small, 4.6)); fine(two(small, 3, { things: [], texts: [text('Alles an einem Ort.')] }));                                                        // a line alone is a statement
      only(two([400, 900, 680, 1000]).items, /only 62 % of the width and 52 % of the height/, /Begin with scenes\/s02\.js/);                                 // the whole film first, it names the scene as well
    });
    it('everything counts that one sees, together', () => {
      const parts = { texts: [text('Alles an einem Ort.', { box: [65, 300, 700, 400] })], things: [big([400, 1200, 1015, 1500], { kind: 'card' })] }; fine(see(() => parts));
      assert.equal(see(() => ({ ...parts, texts: [{ ...parts.texts[0]!, o: 0.3 }] })).items.length, 2); assert.equal(see(() => ({ ...parts, things: [{ ...parts.things[0]!, kind: 'icon' as const }] })).found, '', 'only text is a statement of its own');
      fine(one([-300, -100, 1400, 2100])); only(one([1200, 100, 4000, 1000], 'wide').items, /only 37 % of the width/); only(see(() => ({ things: [big([200, 500, 880, 1000]), big([0, 0, 1080, 1920], { o: 0.2 })] })).items, /only 62 %/);
      const ground = (box: SeenThing['box']) => see(() => ({ things: [big(box, { kind: 'card' }), big([200, 500, 880, 1000])] })); only(ground([0, 0, 1080, 1920]).items, /only 62 %/); fine(ground([40, 0, 1040, 1920]));          // a card over the whole picture is only its colour
      const inCard = see(() => ({ things: [big([200, 500, 880, 1000], { kind: 'card' })], texts: [text('Alles an einem Ort.', { box: [100, 100, 1000, 1900], card: [200, 500, 880, 1000] })] })); only(inCard.items, /only 62 %/);
    });
    it('the empty end of a card fills nothing', () => {
      const card = (empty: [number, number], o: Partial<SeenThing> = {}) => see(() => ({ things: [big([65, 300, 1015, 1800], { kind: 'card', empty, ...o })] }));
      fine(card([0, 600])); fine(card([600, 0])); only(card([0, 610]).items, /only 46 % of the height/, /^.* Make photos and texts larger, not only the cards around them: an empty card fills nothing\. Give cards and photos x 540/); only(card([610, 0]).items, /only 46 % of the height/);
      only(card([0, 610], { kind: 'picture' }).items, /only 46 %/); fine(card([0, 610], { id: 'pump', kind: 'picture' })); fine(card([0, 0], { empty: undefined }));          // nobody knows how much of a photo without words is a quiet ground
      only(see(() => ({ things: [big([65, 300, 1015, 1800], { kind: 'card', empty: [1500, 1500] }), big([65, 300, 1015, 800])] })).items, /only 26 % of the height/); assert.equal(card([1500, 1500]).found, '', 'nothing there at all');
    });
    it('a card that nobody can see fills nothing, only what stands on it', () => {
      const card = (o: Partial<SeenThing>): Partial<Seen> => ({ things: [big([65, 300, 1015, 1800], { kind: 'card', ...o })] }), headline = [300, 960, 780, 1080] as SeenThing['box']; fine(see(() => card({})));
      only(see(() => card({ flat: headline })).items, /only 44 % of the width and 6 % of the height/); fine(see(() => card({ flat: [65, 700, 1015, 1800] }))); assert.equal(see(() => card({ flat: [65, 300, 65, 300] })).found, '', 'nothing stands on it');
      const f: Film = { ...mini, productBy: 0 }, first = (o: Partial<SeenThing>) => start(f, look(f, () => ({ things: [big([0, 0, 1080, 1000]), card(o).things![0]!].slice(1) })), 'tall').items.map(i => i.text); assert.notDeepEqual(first({ flat: headline }), first({}), 'nor is it something large');
      const empty = (o: Partial<SeenThing>) => blank(mini, look(mini, t => (between(t, 1, 2.4) ? card(o) : { things: [big([0, 0, 1080, 1000])] })), 'tall').items; only(empty({ flat: [65, 300, 65, 300] }), /the picture is empty for 1\.4 s/); assert.deepEqual(empty({}), []);
    });
    it('while it flies in it says nothing, a slow approach counts', () => {
      fine(see(t => ({ things: [t < 4 ? big([200, 500, 880, 1000], { settled: false }) : big([65, 100, 1015, 1800])] }))); assert.equal(see(() => ({ things: [big([200, 500, 880, 1000], { settled: false })] })).items.length, 1, 'if nothing ever rests, everything counts');
    });
    it('in a tall film the middle of it is the middle of the picture', () => {
      const left = (x: number, till = 6) => see(t => ({ things: [big(t < till ? [65 - x, 100, 1015 - x, 1800] : [65, 100, 1015, 1800])] })); fine(left(45)); fine(left(46, 1.4));
      only(left(46).items, /^The middle of what one sees is 46 px left of the middle of the picture for 100 % of the time, at most 45 px are allowed for more than a quarter of it\./, /x 540 \(in scenes\/s0[12]\.js, or in the moves with op\): only texts have to stay above y 1248, and left of x 853\./); only(left(-60, 1.6).items, /60 px right of the middle of the picture for 27 % of the time/);
      fine(one([100, 200, 1500, 980], 'wide'));
    });
    it('a film without pictures has nothing to say, and without a place only the place is missing in the sentence', () => {
      assert.deepEqual(see(() => ({})), { found: '', items: [] }); names(used(mini, look(mini, () => ({ things: [big([200, 500, 880, 1000])] })), 'tall', undefined), /lower edge: only texts have to stay in the free part\./);
    });
    it('a product that stands free in the middle is as large as its shape lets it be', () => {
      const alone = (box: SeenThing['box'], format: Format = 'tall', ...more: SeenThing[]) => see(() => ({ things: [...more, thing('pump', { box })] }), format), none = { found: '', items: [] };
      assert.deepEqual(alone([90, 510, 990, 1410]), none, 'a square fills the width of a tall picture and not its height'); assert.deepEqual(alone([510, 90, 1410, 990], 'wide'), none);
      assert.deepEqual(alone([90, 510, 990, 1410], 'tall', card([0, 0, 1080, 1920])), none, 'on a card that is only its colour'); assert.deepEqual(see(() => ({ things: [thing('pump', { box: [90, 700, 990, 1300] })], texts: [text('Pumpe', { box: [90, 520, 700, 640] })] })), none, 'with a headline over it');
      only(alone([200, 620, 880, 1300]).items, /only 62 % of the width and 35 % of the height/); only(alone([90, 300, 990, 1200]).items, /only 46 % of the height/); assert.equal(alone([20, 510, 920, 1410]).items.length, 2, 'beside the middle');
      only(one([90, 510, 990, 1410]).items, /only 46 % of the height/); only(alone([90, 510, 990, 1410], 'tall', card([60, 480, 1020, 1440])).items, /only 50 % of the height/);          // a card and a piece of a screen can have any shape
      const mean = see(t => ({ things: [thing('pump', { box: t < 3 ? [0, 0, 1080, 1920] : [90, 510, 990, 1410] }), ...(t < 1 ? [card([65, 500, 1015, 900])] : [])] })); fine(mean); assert.equal(mean.found, 'picture used on 100 x 100 %', 'what fills all of it counts');
    });
    it('neither a thin line nor the logo uses the picture', () => {
      const line = (high: number) => see(() => ({ things: [big([65, 300, 1015, 900]), card([65, 1900 - high, 1015, 1900])] })); only(line(23).items, /only 31 % of the height/); fine(line(24));
      assert.deepEqual(see(() => ({ things: [thing('brand.logo', { box: [90, 1100, 400, 1160] })], texts: [text('Alles an einem Ort.', { box: [90, 700, 900, 800] })] })), { found: '', items: [] }, 'large type and the logo are a statement');
      const end = see(() => ({ things: [thing('brand.logo', { box: [135, 300, 400, 360] }), card([135, 1300, 945, 1452])] })); fine(end); assert.equal(end.found, 'picture used on 75 x 60 %', 'beside something else it counts');
    });
    it('a photo that fills the whole picture counts, a card that does is only its colour', () => { assert.equal(one([0, 0, 1080, 1920]).found, 'picture used on 100 x 100 %'); assert.equal(see(() => ({ things: [card([0, 0, 1080, 1920])] })).found, ''); });
  });
  describe('things that touch', () => {
    const title = () => text('Alles an einem Ort.', { box: BOX, move: 's01.place' });
    const both = (s: Partial<Seen>, film = mini, to = 2) => { const x = faults(film, look(film, t => (between(t, 1, to) ? s : {})), 'tall'); return { red: gather(x.items), hints: gather(x.hints) }; };
    const known = (): Film => ({ ...mini, assets: { ...mini.assets, screen: { ...mini.assets.screen!, words: [] } } });
    it('less than 10 px are red, up to 24 px a hint, beside large letters up to 48 px', () => {
      const near = (px: number) => both({ texts: [title()], things: [card([100, 500 + px, 900, 900])] });
      only(near(9).red, /^1\.0 to 1\.9 s: there are only 9 px between "Alles an einem Ort\." and a card\./, /31 px away/, /moves\/s01\.place with op/); only(near(0).red, /touch each other/, /40 px away/); only(near(-6).red, /run into each other by 6 px/, /46 px away/);
      assert.deepEqual(near(10).red, []); only(near(10).hints, /there are only 10 px/, /30 px away/); only(near(39).hints, /39 px/, / 1 px away/); assert.deepEqual(near(40), { red: [], hints: [] }, 'letters of 100 px');
      const beside = (size: number, px: number, role: SeenText['role'] = 'headline') => both({ texts: [text('Neu', { box: [100, 500 - size, 500, 500], size, role })], things: [card([100, 500 + px, 900, 900])] }); only(beside(200, 47).hints, /47 px/, / 1 px away/); assert.deepEqual(beside(200, 48), { red: [], hints: [] });
      for (const [size, role] of [[56, 'headline'], [100, 'note']] as const) { only(beside(size, 23, role).hints, /23 px/, /17 px away/); assert.deepEqual(beside(size, 24, role), { red: [], hints: [] }); }
      assert.deepEqual(near(-30), { red: [], hints: [] }, 'what lies half on it is a matter for check 8 itself');
      const small = (id: string, px: number) => both({ texts: [text('mustermarke.example', { id, role: 'label', box: [100, 440, 700, 500], size: 56 })], things: [card([700 + px, 300, 1000, 900])] });
      only(small('brand.url', 7).red, /only 7 px between "mustermarke\.example" and a card/); only(small('brand.url', 23).hints, /23 px/); assert.deepEqual(small('brand.url', 24), { red: [], hints: [] }); assert.deepEqual(small('place', 7), { red: [], hints: [] }, 'a label may stand close, the address is what people have to find');
      const goes = faults(mini, look(mini, t => ({ texts: [title()], things: [card([100, t < 1.5 ? 508 : 514, 900, 900])] })), 'tall'); only(gather(goes.items), /8 px/); assert.deepEqual(goes.hints.filter(h => h.at! < 3), [], 'what is red somewhere in a scene is no hint in the rest of it');
    });
    it('a card, a photo, the logo and another text', () => {
      only(both({ texts: [title()], things: [thing('s01.contracts', { kind: 'card', box: [905, 300, 1000, 600], move: 's01.contracts' })] }).red, /only 5 px between "Alles an einem Ort\." and "Verträge"/, /moves\/s01\.place or moves\/s01\.contracts with op/);
      only(both({ texts: [title()], things: [thing('brand.logo', { box: [100, 505, 500, 600] })] }).red, /5 px between "Alles an einem Ort\." and the logo/); only(both({ texts: [title(), text('Welche Frist gilt?', { box: [100, 503, 700, 560], role: 'note' })] }).red, /3 px between "Alles an einem Ort\." and "Welche Frist gilt\?"/);
      only(both({ texts: [title()], things: [thing('screen', { box: [100, 505, 900, 900] })] }, known()).red, /the photo "screen"/); only(both({ texts: [title()], things: [card([100, 505, 900, 900]), thing('screen', { box: [100, 505, 900, 900] })] }, known()).red, /and a card\./);          // a photo that fills its card
      const hint = both({ texts: [title()], things: [thing('screen', { box: [100, 505, 900, 900] })] }); assert.deepEqual(hint.red, [], 'nobody knows whether its edges can be seen'); only(hint.hints, /the photo "screen"/);
      assert.deepEqual(both({ texts: [title()], things: [thing('screen', { box: [100, 485, 900, 900], soft: [0, 120, 0, 0] })] }, known()), { red: [], hints: [] }, 'where it fades out there is no edge');
    });
    it('the logo under a headline or a note, however deep it lies there', () => {
      const sign = (box: SeenThing['box'], o: Partial<SeenThing> = {}, x: Partial<SeenText> = {}) => both({ texts: [text('Alles an einem Ort.', { box: BOX, move: 's01.place', ...x })], things: [thing('brand.logo', { box, ...o })] }), none = { red: [], hints: [] };
      only(sign([110, 410, 174, 474]).red, /"Alles an einem Ort\." and the logo run into each other by 74 px\./, /114 px away \(moves\/s01\.place with op\)/); only(sign([110, 440, 130, 460], {}, { role: 'note' }).red, /run into each other by 30 px/); only(sign([0, 300, 1080, 700]).red, /run into each other/);
      assert.deepEqual(sign([110, 410, 174, 474], { o: 0.5 }), none, 'a pale one is only a ground'); assert.deepEqual(sign([110, 410, 174, 474], {}, { role: 'label' }), none);
      const rows = (box: SeenThing['box']) => sign(box, {}, { text: 'Alles an einem\nOrt.', box: [100, 300, 900, 500] }); assert.deepEqual(rows([700, 420, 764, 484]), none, 'beside a short row is room for it'); only(rows([700, 320, 764, 384]).red, /run into each other by 84 px/);
      assert.deepEqual(both({ texts: [title()], things: [thing('brand.logo', { box: [110, 410, 174, 474] }), card([90, 390, 910, 510])] }), none, 'what lies under a card is gone');
    });
    it('a card or a photo that lies on a part of the logo', () => {
      const logo = (o: Partial<SeenThing> = {}) => thing('brand.logo', { box: [100, 400, 409, 496], ...o }), on = (left: number, o: Partial<SeenThing> = {}, x: Partial<SeenThing> = {}) => both({ things: [logo(x), card([left, 300, 980, 1200], { move: 's01.screen', ...o })] }), none = { red: [], hints: [] };
      only(on(274).red, /^1\.0 to 1\.9 s: 44 % of the logo cannot be seen, because "Bildschirm" lies on it\./, /Keep the two apart: move one of them 175 px away \(moves\/s01\.screen with op\)\.$/); only(on(274, { move: undefined }).red, /because a card lies on it/, /\(scenes\/s01\.js\)/);
      only(on(399).red, /3 % of the logo/); assert.deepEqual([on(400), on(409)], [none, none], 'less than a tenth of its height is nothing'); assert.deepEqual(on(90), none, 'gone completely: it was wiped away');
      for (const [o, x] of [[{ o: 0.5 }, {}], [{ settled: false }, {}], [{}, { settled: false }], [{}, { o: 0.5 }], [{ kind: 'icon' }, {}]] as Partial<SeenThing>[][]) assert.deepEqual(on(274, o, x), none, JSON.stringify([o, x]));
      assert.deepEqual(both({ things: [card([274, 300, 980, 1200]), logo()] }), none, 'the logo stands on the card'); assert.deepEqual(both({ things: [logo(), card([274, 300, 980, 1200]), card([90, 390, 1000, 1210])] }), none);
      const photo = (film?: Film) => both({ things: [logo(), thing('screen', { box: [274, 300, 980, 1200] })] }, film); only(photo(known()).red, /because the photo "screen" lies on it/); assert.deepEqual(photo().red, [], 'nobody knows whether its edges can be seen'); only(photo().hints, /because the photo "screen" lies on it/);
      const tilted = (y: number) => both({ things: [logo({ box: [100, y, 409, y + 96] }), turned(-8, [190, 512, 1010, 2288])] }); assert.deepEqual(tilted(420), none, 'beside the edge of a turned card'); only(tilted(500).red, /of the logo cannot be seen, because "Bildschirm" lies on it/, /88 px away/); assert.deepEqual(tilted(600), none);
    });
    it('an icon behind the words of a headline is a hint, a pale one is only a ground', () => {
      const behind = (box: SeenThing['box'], o: Partial<SeenThing> = {}, x: Partial<SeenText> = {}) => both({ texts: [text('Alles an einem Ort.', { box: BOX, move: 's01.place', ...x })], things: [thing('icon search', { kind: 'icon', box, ...o })] }), none = { red: [], hints: [] }, { red, hints } = behind([300, 350, 500, 550]);
      assert.deepEqual(red, []); only(hints, /^1\.0 to 1\.9 s: "Alles an einem Ort\." and the icon "search" run into each other by 150 px\./, /Move one of them 190 px away \(moves\/s01\.place with op\), or let the icon be only a ground: k\.alpha\(its colour, 0\.15\) \(scenes\/s01\.js\)\.$/);
      only(behind([300, 350, 500, 550], {}, { role: 'note' }).hints, /the icon "search"/); assert.deepEqual([behind([300, 350, 500, 550], { o: 0.5 }), behind([300, 350, 500, 550], {}, { role: 'label' }), behind([300, 350, 500, 550], { settled: false }), behind([910, 400, 1010, 500])], [none, none, none, none]);
      assert.deepEqual(behind([870, 380, 990, 500]), none, 'an icon may stand close to a word'); assert.deepEqual(behind([700, 420, 820, 540], {}, { text: 'Alles an einem\nOrt.', box: [100, 300, 900, 500] }), none, 'beside a short row is room for it');
    });
    it('beside a turned card its own edge counts, and not the box around it', () => {
      const near = (y: number) => both({ texts: [text('Neu', { box: [100, y - 100, 500, y], move: 's01.place' })], things: [turned(-8, [190, 512, 1010, 2288])] });          // over the end of the word its edge is at y 517, and the box around it begins at y 464
      assert.deepEqual(near(489), { red: [], hints: [] }); only(near(505).hints, /only 10 px between "Neu" and "Bildschirm"/); only(near(512).red, /only 4 px between/, /36 px away/); only(near(530).red, /run into each other by 12 px/); assert.deepEqual(near(570), { red: [], hints: [] });
      assert.deepEqual(both({ texts: [text('Neu', { box: [300, 700, 700, 800] })], things: [{ ...turned(-8, [190, 512, 1010, 2288]), id: 'pump', kind: 'picture' }] }), { red: [], hints: [] }, 'and it may lie on a product');
    });
    it('two texts on one card', () => {
      const on = (y: number, other: SeenThing['box'] = [0, 0, 1080, 900], o: Partial<SeenText> = {}) => both({ texts: [text('Alles an einem Ort.', { box: BOX, card: [0, 0, 1080, 900] }), text('Welche Frist gilt?', { box: [100, 500 + y, 700, 560 + y], role: 'note', card: other, ...o })], things: [card([0, 0, 1080, 900])] });
      only(on(3).red, /only 3 px between "Alles an einem Ort\." and "Welche Frist gilt\?"/, /37 px away/); only(on(15).hints, /15 px/); assert.deepEqual(on(24), { red: [], hints: [] });
      assert.deepEqual(on(3, [0, 503, 1080, 900]), { red: [], hints: [] }, 'on two cards one may lie behind the other'); assert.deepEqual(on(3, undefined, { role: 'label' }), { red: [], hints: [] });
      const tilted = (words: string, y: number) => text(words, { box: [100, y, 700, y + 140], size: 60, role: words === 'Halle' ? 'headline' : 'note', card: [0, 0, 1080, 900] }); assert.deepEqual(both({ texts: [tilted('Halle', 300), tilted('Presse', 435)], things: [card([0, 0, 1080, 900])] }), { red: [], hints: [] }, 'the box around a turned line says too little');
    });
    it('what belongs together, lies on it or is hidden may be as near as it likes', () => {
      const none = (s: Partial<Seen>) => assert.deepEqual(both(s, known()), { red: [], hints: [] });
      none({ texts: [title(), text('Per Frage durchsuchbar.', { box: [100, 503, 800, 600], size: 90 })] });                                                           // two rows of one headline
      none({ texts: [title()], things: [card([50, 300, 1000, 900])] });                                                                                            // it lies on it
      none({ texts: [text('Suchen', { role: 'label', box: BOX })], things: [card([100, 505, 900, 900])] });
      none({ texts: [title()], things: [card([905, 505, 1000, 900])] });                                                                                           // only the corners meet
      none({ texts: [title()], things: [card([100, 505, 900, 900]), card([50, 300, 1000, 1000])] });                                                               // its edge lies under another card
      none({ texts: [{ ...title(), settled: false }], things: [card([100, 505, 900, 900])] });
      assert.deepEqual(both({ texts: [title()], things: [card([100, 505, 900, 900])] }, mini, 1.3), { red: [], hints: [] }, 'on its way');
      none({ texts: [text('Alles an einem Ort.', { box: BOX, card: [0, 0, 1080, 600] })], things: [card([100, 505, 900, 900])] });                                  // it lies on a card, and there nobody sees where another one begins
    });
    it('a photo that lies on words is red like a card', () => {
      const half = (o: Partial<SeenThing>, film = known()) => safe({ ...film, lines: [] }, look(film, () => ({ texts: [title()], things: [thing('screen', { box: [100, 450, 900, 1000], ...o })] })), 'tall', 'instagram-reel');
      names(half({}), /"Alles an einem Ort\." lies half on the photo "screen", on 800 x 50 px/, /Move it 74 px up/); fine(half({ box: [50, 300, 1000, 1000] })); fine(half({}, mini)); fine(half({ soft: [0, 120, 0, 0] })); fine(half({ o: 0.5 }));
    });
  });

  describe('pace', () => {
    let quiet: Film; before(() => { quiet = { ...mini, holds: [] }; });
    /** Movements [start, end] that really change the picture, except in the seconds of `calm`. */
    const moving = (list: (News & { change?: number })[], film = quiet) => look(film, t => ({ news: list.map(({ change: _, ...n }) => n), change: Math.max(0, ...list.filter(n => t > n.a + 1e-6 && t < n.b + 0.1).map(n => n.change ?? 0.05)) }));
    const mo = (a: number, b: number, change?: number, id = 's01.contracts'): News & { change?: number } => ({ id, a, b, steady: false, ...(change === undefined ? {} : { change }) });
    const rest = [mo(3.4, 3.9), mo(4.4, 4.9), mo(5.2, 5.6)];
    it('a movement that nobody can see is not news', () => {
      fine(pace(quiet, moving([mo(0.5, 1), mo(1.9, 2.4), ...rest])));
      names({ items: gather(pace(quiet, moving([mo(0.5, 1), mo(1.9, 2.4, 0), ...rest])).items) }, /1\.0 to 3\.0 s/, /2\.0 s/, /At 1\.9 s "Verträge" begins, but nobody can see a change\./, /Look there first: it is not drawn yet, covered, cut off at the edge of its card, or has the colour of its ground/, /npx studio look mini --at 2\.2\)/, /Otherwise: /);
      names({ items: gather(pace(quiet, moving([mo(0.5, 1), mo(1.9, 2.4, 0), { id: 'pr', a: 2.5, b: 2.8, steady: false, change: 0 }, ...rest])).items) }, /At 1\.9 s "Verträge" and at 2\.5 s a movement begin, but nobody/);
      assert.doesNotMatch(item(pace(quiet, moving([mo(0.5, 1), ...rest]))).text, /nobody/);
    });
    it('a slow zoom is news only where it starts and ends, a real camera move all the time', () => {
      const zoom = (change: number) => moving([{ id: 'pr', a: 0, b: 3, steady: false, change }, ...rest]);
      names({ items: gather(pace(quiet, zoom(0.01)).items) }, /nothing new/); fine(pace(quiet, zoom(0.2)));
    });
    it('a thin line that is being drawn is news, a few pixels are not', () => {
      const line = (change: number) => gather(pace(quiet, moving([mo(0.5, 1), { id: 'pr', a: 1.9, b: 2.4, steady: false, change }, ...rest])).items).length;
      assert.deepEqual([line(0.0004), line(0.0001)], [0, 1]);
    });
    // A scene may work out the time of a frame by itself, without k.pr. People see it all the same.
    it('a frame that draws itself is news where it begins and where it is done, a line that grows all the time is not', () => {
      const drawn = (a: number, b: number, change: number, first = [mo(0.5, 1)]) => pace(quiet, moving([...first, ...rest]).map(s => (between(s.t, a, b) ? { ...s, news: [...s.news, { id: 'line 2', a: s.t, b: s.t, steady: true }], change: Math.max(s.change, change) } : s)));
      fine(drawn(1.8, 2.3, 0.002)); assert.equal(drawn(1.8, 2.3, 0).items.length, 1, 'nobody can see it'); names({ items: gather(drawn(0.1, 2.9, 0.0001).items) }, /1\.0 to 3\.0 s: nothing new/);
      fine(drawn(1.1, 2.1, 0.002)); names({ items: gather(drawn(0.3, 2.9, 0.002, []).items) }, /0\.3 to 2\.8 s: nothing new/);
    });
    it('says once what counts as new', () => {
      const { items } = pace(quiet, moving([mo(0.5, 1), mo(5.4, 5.6)])); assert.equal(items.length, 2);
      assert.deepEqual(items.map(x => /New is/.test(x.fix)), [true, false]); assert.match(items[0]!.fix, /k\.mo.*k\.typed.*k\.outline.*k\.pr.*slow zoom/);
    });
    it('a zoom that ends with the film is not the last news', () => {
      const one = { ...quiet, scenes: [{ ...quiet.scenes[0]!, to: 6 }] }, film = (last: number) => pace(one, moving([{ id: 'pr', a: 0, b: 6, steady: false, change: 0.01 }, mo(0.5, 1), mo(1.8, last)], one));
      fine(film(3.1)); names({ items: gather(film(2.5).items) }, /2\.5 to 6\.0 s/, /last picture/, /3\.5 s/);
    });
    it('what a scene lets come or fly without the kit is news as well, a slow drift is not', () => {
      const own = (at: (t: number) => Partial<SeenThing> | null, change = 0.01) => pace(quiet, moving(rest).map(s => (s.t > 2.95 ? s : { ...s, change, things: [at(s.t)].flatMap(x => (x ? [thing('card', x)] : [])) })));
      const at = (x: number): SeenThing['box'] => [x, 500, x + 600, 1000], nothing = /0\.0 to 3\.0 s: nothing new for 3\.0 s/;
      fine(own(t => (t > 0.95 ? { id: t > 1.95 ? 'two' : 'one' } : null))); fine(own(t => ({ id: t < 1.25 ? 'one' : t < 2.45 ? 'two' : 'three', o: Math.min(1, t < 1.25 ? 1 : (t - (t < 2.45 ? 1.1 : 2.3)) / 0.8) }))); fine(own(t => ({ box: at(1000 - 500 * Math.max(0, Math.min(1, t - 1))) }))); fine(own(() => null, 0.06));
      names({ items: gather(own(t => ({ box: at(100 + 100 * t) })).items) }, nothing); names({ items: gather(own(t => (t > 0.95 ? { id: t > 1.95 ? 'two' : 'one' } : null), 0).items) }, nothing);
    });
    it('typing and turning count as long as they run', () => {
      const typing = look(quiet, t => (between(t, 0.5, 2.8) ? { news: [{ id: 'typed question', a: t, b: t, steady: true }], change: Math.round(t * 10) % 2 ? 0.0006 : 0 } : { news: rest, change: rest.some(n => t > n.a && t < n.b + 0.05) ? 0.05 : 0 }));
      fine(pace(quiet, typing));
      const slow = (rate: number) => pace(quiet, typing.map(s => ({ ...s, texts: between(s.t, 0.5, 2.8) ? [text('Wo steht das?'.slice(0, 1 + Math.floor(s.t * rate)), { id: 'question', role: 'ui', box: [100, 400, 160 + 40 * Math.floor(s.t * rate), 460] })] : [], news: s.news.map(n => ({ ...n, ...(n.steady ? { rate } : {}) })) }))); fine(slow(5)); names({ items: gather(slow(4).items) }, /^0\.0 to 3\.0 s: nothing new for 3\.0 s/, /is typed \(k\.typed, from 5 letters a second on\)/);
    });
    it('marked reading time does not count, neither in the middle nor at the end', () => {
      const film = (from: number, to: number): Film => ({ ...quiet, holds: [{ id: 's01.read', from, to }] }), one = [mo(0.5, 1), ...rest];
      names({ items: gather(pace(quiet, moving(one)).items) }, /1\.0 to 3\.0 s/, /"die Frage"/, /between 1\.8 and 2\.2 s/, /holds/);
      fine(pace(film(1.5, 2.5), moving(one))); assert.equal(pace(film(1.5, 1.8), moving(one)).items.length, 1);
      const long = [mo(0.5, 1), mo(1.7, 2, undefined, 's01.place'), mo(5.4, 5.8)], held = { ...film(2.5, 3), scenes: [{ ...quiet.scenes[0]!, to: 6 }] };
      names({ items: gather(pace(held, moving(long, held)).items) }, /2\.0 to 5\.4 s/, /2\.9 s/, /"Verträge" start 1\.7 s earlier/);
      const cut = { ...held, scenes: [{ ...quiet.scenes[0]!, to: 4.5 }, { ...quiet.scenes[1]!, from: 4.5 }] };
      names({ items: gather(pace(cut, moving(long, cut)).items) }, /2\.0 to 4\.5 s/, /2\.0 s/, /between 3\.3 and 3\.7 s/);
    });
    it('two reading times at the same moment count once', () => {
      const held = (...holds: [number, number][]): Film => ({ ...quiet, holds: holds.map(([from, to], i) => ({ id: `s01.h${i}`, from, to })) }), one = [mo(0.5, 1), ...rest];
      fine(pace(held([1.4, 2.4]), moving(one))); assert.equal(pace(held([1.4, 1.9], [1.5, 1.9]), moving(one)).items.length, 1); fine(pace(held([1.4, 2], [1.8, 2.4]), moving(one)));
    });
    it('says how much is marked as reading time, and that a quarter of the film is the most', () => {
      const list = moving([mo(0.5, 1), mo(1.7, 2.2), ...rest]), held = (to: number) => pace({ ...quiet, holds: [{ id: 's01.read', from: 0, to }] }, list);
      fine(held(1.5)); assert.match(held(1.5).found, /, 1\.5 s marked as reading time$/); assert.doesNotMatch(pace(quiet, list).found, /marked/);
      names({ items: gather(held(1.6).items) }, /^1\.6 s of the film are marked as reading time, at most 1\.5 s are allowed/i, /holds with op/);
    });
    it('names one second if only one is left', () => {
      const x = item(pace(quiet, moving([mo(0.1, 0.6), mo(3.4, 3.9), mo(4.4, 4.9), mo(5.2, 5.6)]))); assert.match(x.text, /0\.6 to 3\.0 s/); assert.match(x.fix, /come at 1\.8 s, or mark/);
    });
    it('a movement that begins before its scene is there from the first picture of the scene on', () => {
      const film = { ...quiet, scenes: [{ ...quiet.scenes[0]!, to: 2.5 }, { ...quiet.scenes[1]!, from: 2.5 }] };
      const x = names({ items: gather(pace(film, moving([mo(0.5, 1), mo(2.1, 2.6, undefined, 's02.field'), mo(3.4, 3.9), mo(4.4, 4.9)], film).map(s => (s.t < 2.5 ? { ...s, news: s.news.filter(n => n.id !== 's02.field'), change: s.t < 1.1 ? s.change : 0 } : s))).items) }, /1\.0 to 2\.5 s/, /1\.5 s until the change to "die Frage"/);
      assert.doesNotMatch(x.text + x.fix, /nobody|Look there/, 'before the change nobody is meant to see it');
    });
    it('the last picture may stand for three seconds', () => {
      const one = { ...quiet, scenes: [{ ...quiet.scenes[0]!, to: 6 }] }, film = (last: number) => pace(one, moving([mo(0.5, 1), mo(1.8, last)], one));
      fine(film(3)); names({ items: gather(film(2.9).items) }, /2\.9 to 6\.0 s/, /last picture/, /3\.1 s/, /at most 3 s/, /0\.1 s later/);
    });
  });

  describe('blank', () => {
    const one = thing('s01.contracts', { kind: 'card', move: 's01.contracts' }), said = (at: (t: number) => Partial<Seen>, film = mini) => gather(blank(film, look(film, at), 'tall').items);
    /** Empty in every picture from `a` on, up to the first one at `b` that shows something again. */
    const hole = (a: number, b: number, o: Partial<Seen> = {}, more: Partial<SeenThing> = {}) => said(t => (t > a - 0.01 && t < b - 0.01 ? o : { things: [{ ...one, ...more }] }));
    it('for half a second nothing may be there, not longer', () => {
      assert.deepEqual(hole(3, 3.5), []);
      only(hole(3, 3.6), /^3\.0 to 3\.6 s: in "die Frage" the picture is empty for 0\.6 s, without any photo, card or text\. At most 0\.5 s are allowed\. Draw "Verträge" 0\.1 s earlier in scenes\/s02\.js: .* What a scene draws itself with k\.ctx, k\.fill or k\.glow counts only while it changes the picture\.$/);
      only(hole(3, 4.1, {}, { move: undefined }), /for 1\.1 s/, /Let what comes next start 0\.6 s earlier \(scenes\/s02\.js\)/); assert.equal(hole(1, 1.6).length + hole(4, 4.6).length, 2, 'in every scene');
      only(hole(2.6, 3.4), /^2\.6 to 3\.4 s: in "der Ort" and "die Frage" the picture is empty/);
    });
    it('an earlier start helps only as long as the scene draws what moves', () => {
      const runs = (at: number, b = 3.8) => said(t => (t > 2.99 && t < b - 0.01 ? {} : { things: [one] }), begins('s01.contracts', at));
      only(runs(2.5), /Draw "Verträge" 0\.3 s earlier in scenes\/s02\.js: its movement has begun at 2\.5 s, but the scene shows it only from 3\.8 s on\./); only(runs(3.1), /Draw "Verträge" 0\.3 s earlier/); only(runs(3.7), /Let "Verträge" start 0\.3 s earlier \(moves\/s01\.contracts with op\)/);
    });
    it('at the end of the film too, and the beginning is said by check 1', () => {
      only(hole(5.4, 9), /^5\.4 to 6\.0 s: in "die Frage"/, /Let something stay in the picture up to the end \(scenes\/s02\.js\), or let the film end 0\.6 s earlier\./); assert.deepEqual(hole(5.5, 9), []);
      assert.deepEqual(hole(0, 2), []); assert.deepEqual(said(() => ({})), []);
    });
    it('something is there if one sees it, no matter what it is', () => {
      const long = (o: Partial<Seen>) => hole(1, 2.5, o).length, title = text('Alles an einem Ort.'), frame: SeenFrame = { box: [100, 500, 900, 800], line: 8, card: null, o: 1, settled: true, after: 0 };
      assert.deepEqual([{ texts: [title] }, { frames: [frame] }, { things: [thing('page', { box: [100, 100, 192, 192] })] }, { change: 0.001 }].map(long), [0, 0, 0, 0], 'a scene may draw past the kit');
      assert.deepEqual([{ texts: [{ ...title, o: 0.5 }] }, { texts: [{ ...title, contrast: 0.09 }] }, { texts: [{ ...title, lost: 0.5 }] }, { frames: [{ ...frame, o: 0.5 }] }, { things: [thing('page', { box: [100, 100, 190, 190] })] }, { change: 0.0009 }].map(long), [1, 1, 1, 1, 1, 1]);
      assert.deepEqual([[thing('ground', { kind: 'card', box: [0, 0, 1080, 1920] })], [one, thing('ground', { kind: 'card', box: [0, 0, 1080, 1920] })], [thing('screen', { lost: 1 })]].map(things => long({ things })), [1, 1, 1], 'a card over everything is only a colour, also if something lies under it');
    });
    it('what runs through the film at the edge does not fill a picture', () => {
      /** The picture of the second scene comes only at second 4. Until then this stands there, and that in the first scene. */
      const only4 = (there: Partial<Seen>, before = there) => said(t => { const x = t < 2.99 ? before : there; return { ...x, things: [...(x.things ?? []), ...(t > 2.99 && t < 3.99 ? [] : [one])] }; }, begins('s01.contracts', 3.9)), [sign] = along.things as [SeenThing], [name, note] = along.texts as [SeenText, SeenText];
      only(only4(along), /^3\.0 to 4\.0 s: in "die Frage" the picture is empty for 1\.0 s, without any photo, card or text\. At most 0\.5 s are allowed\. The logo, "Wissensdatenbank" and "Beispieldaten" alone do not fill a picture\. Let "Verträge" start 0\.5 s earlier/);
      only(only4({ texts: [note] }, {}), /"Beispieldaten" alone does not fill a picture\./); assert.equal(only4({ texts: [name] }).length, 1); assert.doesNotMatch(hole(3, 4.1)[0]!.text, /alone/);
      const at = (box: Box) => ({ things: [{ ...sign, box }] }), free = (what: string, there: Partial<Seen>, before?: Partial<Seen>) => assert.deepEqual(only4(there, before), [], what);
      only(hole(3, 4.1, { things: [one, card([0, 0, 1080, 1920])] }), /the picture is empty for 1\.1 s/, /Let what lies on "Verträge" go 0\.6 s earlier \(scenes\/s02\.js\)\./);
      free('the logo alone in one scene is its picture', at([98, 278, 407, 374]), {}); free('it stands at another place there', at([98, 278, 407, 374]), at([98, 290, 407, 386])); free('it is large', at([300, 500, 780, 640])); assert.equal(only4(at([98, 278, 407, 374]), at([98, 285, 407, 381])).length, 1);
      for (const before of [{}, at([98, 290, 162, 354])]) only(only4({ things: [sign] }, before), /the picture is empty for 1\.0 s.* The logo alone does not fill a picture\./);          // only its sign, wherever that stands
      for (const role of ['headline', 'cta', 'ui', 'caption'] as const) free(role, { texts: [{ ...name, role }] }); free('a small part of the product', { things: [thing('page', { box: [100, 700, 400, 800] })] }); free('an icon', { things: [thing('icon mail', { kind: 'icon', box: [490, 900, 590, 1000] })] });
    });
  });

  it('a large card on which nothing stands, as if its photo had been forgotten, is a hint', () => {
    const empty = (upper: number, lower: number, o: Partial<SeenThing> = {}, to = 3) => gather(faults(mini, look(mini, t => ({ things: between(t, 1, to) ? [card([100, 600, 980, 1600], { empty: [upper, lower], ...o })] : [] })), 'tall').hints);
    only(empty(1000, 1000), /^1\.0 to 2\.9 s: a card is empty, nothing stands on it\./, /Put on it what it is there for, or take it away \(scenes\/s01\.js\)\. If its photo is there, the crop shows a part of it without anything: k\.crop\('the photo', 'the words that matter', width, height\)\.$/);
    only(empty(250, 600), /a card is empty, hardly anything stands on it/); assert.deepEqual(empty(250, 590), []); only(empty(0, 790, { box: [100, 1000, 980, 2400], move: 's01.screen' }), /"Bildschirm" is empty/);          // of the last one 920 px are in the picture
    assert.deepEqual(empty(1000, 1000, {}, 2), [], 'for a second it may wait for what comes onto it'); for (const o of [{ settled: false }, { o: 0.5 }, { box: [100, 600, 500, 900] }, { kind: 'picture' }] as Partial<SeenThing>[]) assert.deepEqual(empty(1000, 1000, o), []);
  });

  describe('life', () => {
    let long: Film; before(() => { long = { ...mini, duration: 9, scenes: [{ ...mini.scenes[0]!, to: 4.5 }, { ...mini.scenes[1]!, from: 4.5, to: 9 }] }; });
    const box = (d: number): SeenThing['box'] => [100 - d, 500 - d, 980 + d, 1000 + d];
    /** A card that creeps nearer by `px` at each edge in a tenth of a second, except in these seconds. */
    const creep = (px: number, ...rest: [number, number][]) => { let d = 0, last = 0; return look(long, t => { if (!rest.some(([a, b]) => t > a + 1e-6 && t < b + 1e-6)) d += px * (t - last) * 10; last = t; return { things: [thing('s01.screen', { kind: 'card', move: 's01.screen', box: box(d) })] }; }); };
    const at = (seen: Seen[]) => life(long, seen, 'tall'), red = (seen: Seen[]) => gather(at(seen).items);
    it('says where nothing moves at all, how long it is, and what repairs it', () => {
      const x = red(creep(0.2, [1, 3])); assert.equal(x.length, 1);
      names({ items: x }, /^1\.0 to 3\.0 s: nothing moves for 2\.0 s, at most 1\.5 s are allowed\. Reading times count too\./, /Let "Bildschirm" come nearer very slowly: \{ \.\.\.m, s: m\.s \* k\.lerp\(1, 1\.04, k\.pr\(t, k\.from, k\.to\)\) \} \(scenes\/s01\.js\)/, /in the next scene, let it begin there where it ends here/);
      fine(at(creep(0.2, [1, 2.5]))); assert.equal(at(creep(0.2, [1, 2.5])).found, '17 % without any movement');
      fine(at(creep(0.2, [6.1, 9])));                                                // the last picture is for reading and acting
      const marked = { ...long, holds: [{ id: 'h1', from: 0, to: 9 }] }; assert.equal(gather(life(marked, creep(0.2, [1, 3]), 'tall').items).length, 1, 'reading times count too');
    });
    it('at most a third of the film', () => {
      const x = red(creep(0.2, [0.5, 1.9], [2.6, 4], [7.5, 9])); assert.equal(x.length, 1);
      names({ items: x }, /^Nothing moves at all for 4\.\d s of 9\.0 s \(4\d %\), at most a third is allowed\. Reading times count too\. The longest pieces: 7\.5 to 9\.0 s, 0\.5 to 1\.9 s and 2\.6 to 4\.0 s\./, /scenes\/s02\.js/);
      fine(at(creep(0.2, [0.5, 1.9], [7.5, 9])));
    });
    it('two pixels in a second are life, and so is all that changes the picture or is typed', () => {
      fine(at(creep(0.2))); assert.equal(at(creep(0.19)).items.length, 2, 'one piece and the whole'); const calm = creep(0);
      fine(at(calm.map(s => ({ ...s, change: 0.0005 })))); assert.equal(at(calm.map(s => ({ ...s, change: 0.0004 }))).items.length, 2); const typed = (much: (i: number) => number) => at(calm.map((s, i) => ({ ...s, change: much(i), news: [{ id: 'typed question', a: s.t, b: s.t, steady: true }] })));
      fine(typed(i => (i % 5 ? 0 : 0.0001))); assert.equal(typed(() => 0).items.length, 2, 'a line in the colour of its ground, or one that something covers'); assert.equal(typed(i => (i % 9 ? 0 : 0.0001)).items.length, 1, 'a letter in a second is hardly any life');
      fine(at(look(long, t => ({ texts: [text('Alles', { box: [100, 400 + t * 2, 900, 500 + t * 2] })] })))); fine(at(look(long, t => ({ things: [thing('page', { whole: box(3 * t) })] })))); fine(at(look(long, t => ({ things: [thing('page', { o: 0.7 + 0.03 * (Math.round(t * 10) % 2) })] }))));
    });
    it('a zoom that nobody can see is a still picture', () => {
      // 1 % in ten seconds, and 3 % in two and a half as in the first film
      const zoom = (by: number, w: number, h: number, o: (z: number) => Partial<SeenThing> = () => ({})) => at(look(long, t => { const z = 1 + by * t, grown = ([a, b]: [number, number]): Box => [540 - a / 2 * z, 960 - b / 2 * z, 540 + a / 2 * z, 960 + b / 2 * z]; return { things: [thing('s01.screen', { kind: 'card', move: 's01.screen', box: grown([w, h]), ...o(z) })] }; }));
      assert.equal(zoom(0.001, 950, 1400).items.length, 2); fine(zoom(0.012, 950, 1400)); names({ items: gather(zoom(0.001, 950, 1400).items) }, /^0\.0 to 4\.5 s: nothing moves for 4\.5 s, .* What moves there moves by less than 2 px a second, and nobody sees that\./); assert.doesNotMatch(red(creep(0.2, [1, 3]))[0]!.text, /less than/);
      const photo = (by: number) => zoom(by, 5000, 9000, z => ({ kind: 'picture', box: [0, 0, 1080, 1920], whole: [540 - 2500 * z, 960 - 4500 * z, 540 + 2500 * z, 960 + 4500 * z] })); assert.equal(photo(0.001).items.length, 2, 'its edges move by 4.5 px a second, but far outside of the picture'); fine(photo(0.0025));
      assert.equal(zoom(0.0035, 3000, 1000).items.length, 2, 'only its upper and its lower edge can be seen'); fine(zoom(0.0045, 3000, 1000));
    });
    it('typing is life only while enough letters come', () => {
      const calm = creep(0), typed = (rate: number | undefined, much: (i: number) => number = i => (i % 2 ? 0.0025 : 0)) => at(calm.map((s, i) => ({ ...s, change: much(i), news: [{ id: 'typed question', a: 0, b: 9, steady: true, ...(rate === undefined ? {} : { rate }) }] })));
      fine(typed(5)); fine(typed(undefined)); assert.equal(typed(4.9).items.length, 2); names({ items: gather(typed(4.94).items) }, /^0\.0 to 4\.5 s: nothing moves for 4\.5 s, .* A line is typed there, but only 4\.9 letters a second, from 5 on it counts\./);
      fine(typed(4.9, () => 0.003)); assert.equal(typed(4.9, () => 0.0029).items.length, 2, 'one letter after the other'); fine(at(creep(0.2).map(s => ({ ...s, news: [{ id: 'typed question', a: 0, b: 9, steady: true, rate: 1 }] }))));          // something else moves
    });
    it('what nobody can see does not live', () => {
      const move = (o: (t: number) => Partial<SeenThing>, ...over: SeenThing[]) => at(look(long, t => ({ things: [thing('s01.screen', { kind: 'card', box: box(2 * t), ...o(t) }), ...over] }))).items.length;
      assert.deepEqual([move(() => ({})), move(() => ({ o: 0.5 })), move(t => ({ box: [1100 + t * 9, 0, 1500 + t * 9, 900] })), move(t => ({ box: [100, 100 + 9 * t, 160, 160 + 9 * t] })), move(() => ({}), thing('front', { kind: 'card', box: [0, 0, 1080, 1920] }))], [0, 2, 2, 2, 2]);
    });
    it('a change of scene ends a piece, and the time up to it counts', () => {
      assert.deepEqual(red(creep(0.2, [3.1, 5.8])), [], 'two pieces of 1.4 and 1.3 s'); names({ items: red(creep(0.2, [2.8, 4.5])) }, /^2\.8 to 4\.5 s: nothing moves for 1\.7 s/);
      const one: Film = { ...long, scenes: [{ ...long.scenes[0]!, to: 9 }] }; fine(life(one, creep(0.2, [6.5, 9]).map(s => ({ ...s, scene: 's01' })), 'tall'));
    });
  });

  describe('ending', () => {
    const close = (o: Partial<SeenText> = {}): SeenText => text('Termin buchen', { id: 'close', role: 'cta', move: 's02.ask', ...o }), url = () => text(mini.brand.texts.url!, { id: 'brand.url', role: 'label', box: [100, 700, 700, 760] });
    /** Both are there from these seconds on, until the end at second 6. */
    const from = (a: number, b: number, more: (t: number) => Partial<SeenText> = () => ({})) => ending(begins('s02.ask', a), look(mini, t => ({ texts: [...(t > a - 1e-6 ? [close(more(t))] : []), ...(t > b - 1e-6 ? [url()] : [])] })));
    it('the button and the address rest for two seconds', () => {
      fine(from(4, 4)); assert.equal(from(4, 3.5).found, 'button and address rest for 2.0 s at the end');
      const x = gather(from(4.6, 4.7).items); assert.equal(x.length, 2);
      names({ items: x }, /^4\.6 to 6\.0 s: "Termin buchen" rests for only 1\.4 s in the last scene, at least 2 s are needed\./, /Let "Per Frage durchsuchbar\." start 0\.6 s earlier \(moves\/s02\.ask with op\), or let the film end 0\.6 s later \(scenes\/s02\/to and duration with op\)/); names({ items: x }, /"mustermarke\.example" rests for only 1\.3 s/, /scenes\/s02\.js/);
    });
    it('while it still arrives it does not rest, but a press of the button does not wake it up', () => {
      assert.equal(from(3.5, 3, t => ({ settled: t > 4.45 })).items.length, 1); fine(from(3.5, 3, t => ({ settled: t > 3.95 && !(t > 4.95 && t < 5.25), box: t > 4.95 && t < 5.25 ? [105, 402, 895, 498] : BOX })));
      names(from(3, 3, () => ({ o: 0.4 })), /"Termin buchen" never rests in the last scene/, /Let it rest for 2 s with full opacity/); names(from(3, 3, () => ({ contrast: 0 })), /never rests in the last scene/, /Nobody can see it where it rests, so more time does not help: give it another colour than what is behind it \(scenes\/s02\.js\)/); fine(from(3, 3, t => ({ settled: false, box: [100 - 20 * (t - 3), 400, 900 + 20 * (t - 3), 500] })));          // a slow approach all the time is as good as rest
    });
    it('an address inside of a text counts, and a film without both has nothing to say', () => {
      const other = (words: string) => ending(mini, look(mini, t => ({ texts: t > 4.95 ? [text(words, { role: 'headline' })] : [] }))); names(other('Mehr auf MusterMarke.example/kontakt'), /rests for only 1\.0 s/); fine(other('Alles an einem Ort.')); assert.equal(other('Alles').found, '');
      fine(ending(mini, look(mini, t => ({ texts: between(t, 1, 1.5) ? [close(), url()] : [] }))));                                           // in an earlier scene
    });
  });

  describe('read', () => {
    const shown = (words: string, from: number, to: number, more: (t: number) => Partial<SeenText> = () => ({})) => read(mini, look(mini, t => ({ texts: between(t, from, to) ? [text(words, more(t))] : [] })));
    const long = 'Dreißig Zeichen brauchen Ruhe.';                                   // 30 characters need 2.06 s
    it('a text that stays over a scene change is read in one go', () => { fine(shown(long, 1.9, 4)); });
    it('the longest time counts, so that a second look needs nothing', () => {
      fine(read(mini, look(mini, t => ({ texts: between(t, 0, 2.2) || between(t, 4, 4.4) ? [text(long)] : [] }))));
      names({ items: gather(read(mini, look(mini, t => ({ texts: between(t, 0, 1.2) || between(t, 3, 4.2) ? [text(long)] : [] }))).items) }, /30 characters/, /1\.2 s/);
    });
    it('only half visible or fast does not count, slowly gliding does', () => {
      const gliding = (speed: number) => shown(long, 0, 3, t => ({ settled: false, box: [100 + speed * t, 400, 900 + speed * t, 500] }));
      names(shown(long, 0, 3, () => ({ o: 0.5 })), /30 characters/, /never clear and still/); names(gliding(400), /30 characters/, /never clear and still/, /Let it rest for 2\.1 s with full opacity/); fine(gliding(200));
    });
    it('more time does not help a text that nobody can see where it rests', () => {
      const why = (o: Partial<SeenText>) => names({ items: gather(shown(long, 0, 3, () => o).items) }, /never clear and still/).fix;
      assert.equal(why({ contrast: 0.02 }), 'Nobody can see it where it rests, so more time does not help: give it another colour than what is behind it (scenes/s01.js).'); assert.match(why({ lost: 0.6, contrast: 0 }), /more time does not help: draw it after what lies on it, or keep the two apart \(scenes\/s01\.js\)/);
      assert.match(why({ card: [90, 600, 1000, 1200], box: [100, 300, 900, 400] }), /more time does not help: bring it into its card, whose edge cuts it off \(scenes\/s01\.js\)/); assert.match(why({ o: 0.5 }), /^Let it rest for 2\.1 s with full opacity \(scenes\/s01\.js\)\.$/);
      const under = (from: number, to = 3) => names({ items: gather(shown(long, 0, to, t => (t > from - 0.01 ? { lost: 0.9 } : {})).items) }, /can be read for 1\.5 s/).fix; assert.match(under(1.5), /^Let what lies on it come 0\.6 s later \(scenes\/s01\.js\), or shorten it to 20 characters/); assert.match(under(9, 1.5), /^Let it stay 0\.6 s longer/);
    });
    it('a text beyond the edge of its card cannot be read', () => {
      const card: SeenText['card'] = [90, 600, 1000, 1200], up = (t: number, o = 0) => ({ card, box: [100, 700 - o - 200 * t, 900, 800 - o - 200 * t] as SeenText['box'] });
      names(shown(long, 0, 3, () => up(0, 400)), /never clear and still/); names(shown(long, 0, 4, t => up(t)), /can be read for 1\.0 s/); fine(shown(long, 0, 3, () => up(0)));
    });
    it('one short word is seen with one look', () => {
      fine(shown('Handbücher', 1, 1.6)); fine(shown('Ja', 1, 1.5));
      const x = names({ items: gather(shown('Handbücher', 1, 1.4).items) }, /0\.4 s, its 10 characters need 0\.6 s/, /stay 0\.2 s longer/); assert.doesNotMatch(x.fix, /shorten/);
      names(shown('Wartungsvertrag', 1, 1.6), /15 characters need 1\.2 s/); names(shown('Auf Papier', 1, 1.6), /10 characters need 0\.9 s/);
      for (const word of ['„Durchsuchbar.“', 'Durchsuchbar!!!', 'CNC-Maschinen…']) fine(shown(word, 1, 1.6)); names(shown('Wartungsteile', 1, 1.6), /13 characters need 1\.1 s/); names(shown('„Wartungsteile.“', 1, 1.6), /13 characters need 1\.1 s/);          // twelve letters, whatever stands around them
    });
    it('counts what a person counts', () => {
      assert.equal(shown('Ja', 1, 2).found, '1 text, long enough'); assert.equal(read(mini, look(mini, () => ({}))).found, 'no headline');
      names(shown('Fertig \u{1F389}\u{1F389}\u{1F389}\u{1F389}', 1, 1.5), /11 characters/);
    });
    it('labels and texts of the program are not headlines', () => { fine(shown(long, 0, 0.3, () => ({ role: 'label' }))); fine(shown(long, 0, 0.3, () => ({ role: 'ui' }))); fine(shown(long, 0, 0.3, () => ({ role: 'caption' }))); });
    it('takes the time from the scene beside it if another text stands there until then', () => {
      // The first text goes at 1.5 s, the second comes at the same place and has only the rest of the scene.
      const after = (words: string, box: SeenText['box'], film = mini, from = 1.5, to = 3) => { const start = from === 1.5 ? 0 : 3; return gather(read(film, look(film, t => ({ texts: [...(between(t, start, from) ? [text('Auf Papier.')] : []), ...(between(t, from, to) ? [text(words, { box })] : [])] }))).items); };
      const [x, ...more] = after(long, BOX); assert.deepEqual(more, []); assert.match(x!.text, /can be read for 1\.5 s/); assert.match(x!.fix, /^Do not let it start earlier, because another text stands there until then\. Let "[^"]+" end 1 s later and take that from the scene after it \(scenes\/s01\/to and scenes\/s02\/from with op\), or shorten it to 20 characters/);
      assert.match(after(long, [BOX[0], BOX[1] + 400, BOX[2], BOX[3] + 400])[0]!.fix, /^Let it start 0\.6 s earlier/, 'beside it there is room');
      assert.match(after(long, BOX, mini, 4.5, 6)[0]!.fix, /end 1 s later, and the film as well \(scenes\/s02\/to and duration with op\)/);
    });
    it('says to stay longer if the scene goes on, and to start earlier if it ends', () => {
      assert.match(item(shown(long, 0.5, 1.7)).fix, /stay 0\.9 s longer/); assert.match(item(shown(long, 4.5, 6)).fix, /start 0\.6 s earlier/);
    });
  });

  describe('kit', () => {
    const paint = (at: (t: number) => Partial<Seen>) => kit(mini, look(mini, at));
    it('the logo has colours and letters of its own', () => { fine(paint(() => ({ colors: mini.brand.logo.wordColors.map(c => c.toLowerCase()), fonts: ['Poppins'] }))); });
    it('a text counts where it comes to rest, not while it pops up', () => {
      fine(paint(t => ({ texts: [text('Wächst', t < 0.3 ? { settled: false, size: 20 + 200 * t, box: [500 - 900 * t, 400, 500 + 900 * t, 500] } : { size: 80 })] })));
      names(paint(t => ({ texts: [text('Zieht', { settled: false, size: 50, box: [100 - 20 * t, 400, 900, 500] })] })), /"Zieht"/, /50 px/);
      names(paint(() => ({ texts: [text('Klein', { size: 40 })] })), /"Klein" is 40 px high, at least 56 px are needed\./, /Draw it 1\.40 times as large \(scenes\/s01\.js\)\. If its width w made it so small, make w larger, shorten the text or break its line/);
    });
    it('a note is as large as every other text, unless the brand allows it to be smaller', () => {
      const at = (size: number, role: SeenText['role'] = 'note') => () => ({ texts: [text('Beispieldaten', { role, size })] }), small = { ...mini, brand: { ...mini.brand, rules: { ...mini.brand.rules, minNote: 34 } } }, brand = (n: number, role?: SeenText['role']) => kit(small, look(small, at(n, role)));
      names(paint(at(40)), /"Beispieldaten" is 40 px high, at least 56 px are needed\./); fine(brand(34)); names(brand(30), /30 px high, at least 34 px are needed\./, /Draw it 1\.14 times as large/); names(brand(40, 'headline'), /at least 56 px are needed/);
    });
    it('a text that is being typed is one text, not one for each letter', () => {
      const whole = 'Wo steht das?', typed = (t: number, o: Partial<SeenText> = {}) => ({ texts: t >= 3 ? [] : [text(whole.slice(0, 1 + Math.floor(t * 10)), { id: 'question', role: 'ui', settled: t > 1.3, box: [100, 400, 200 + Math.min(700, 60 * t * 10), 460], ...o })] });
      const x = paint(t => typed(t, { size: 40 })); assert.equal(gather(x.items).length, 1); names(x, /"Wo steht das\?" is 40 px/);
      const y = safe(mini, look(mini, t => typed(t, { card: [100, 300, 1000, 560] })), 'wide', 'website'); names(y, /"Wo steht das\?" is 20 px too wide/); assert.match(y.found, /^1 text too large for the card/);
    });
    it('two lines of one headline have one size, or two that differ clearly', () => {
      const two = (a: number, b: number, o: Partial<SeenText> = {}, more: Partial<SeenText> = {}) => paint(t => ({ texts: t < 3 ? [text('Antwort', { size: a, box: [65, 400, 500, 490], ...more }), text('mit Fundstelle.', { size: b, box: [65, 530, 780, 610], ...o })] : [] })), red = (x: Result) => gather(x.items).length;
      const x = two(124, 109); assert.equal(red(x), 1); assert.equal(x.found, '1 headline in two sizes');
      names({ items: gather(x.items) }, /^0\.0 to 2\.9 s: "Antwort" and "mit Fundstelle\." are two lines of one headline, but 124 and 109 px high\./, /with: 'mit Fundstelle\.' in k\.type\('Antwort', …\) and with: 'Antwort' in k\.type\('mit Fundstelle\.', …\), both with the same w \(scenes\/s01\.js\)\. Or make one at least 1\.5 times as large/);
      assert.deepEqual([[124, 121], [124, 119], [124, 124], [124, 98], [124, 100], [214, 108], [109, 124]].map(([a, b]) => red(two(a!, b!))), [0, 1, 0, 0, 1, 0, 1]);
      assert.equal(red(two(124, 109, { box: [283, 530, 500, 610] })), 1, 'the same right edge'); assert.equal(red(two(124, 109, { box: [182, 530, 383, 610] })), 1, 'the same middle');
      for (const [why, o] of [['another role', { role: 'note' }], ['far below', { box: [65, 640, 780, 720] }], ['beside it', { box: [560, 400, 900, 490] }], ['with an edge of its own', { box: [200, 530, 900, 610] }], ['on a card of its own', { card: [40, 510, 800, 640] }]] as const) fine({ items: two(124, 109, o as Partial<SeenText>).items, found: why });
      fine(two(124, 109, { role: 'label' }, { role: 'label' }));                    // what the program shows has sizes of its own
    });
    it('names the nearest colour, by the name that a scene uses', () => {
      names(paint(() => ({ colors: ['#1451e6'] })), /#1451e6/, /nearest is k\.color\.accent \(#1450e5\)/); names(paint(() => ({ colors: ['#22c45d'] })), /nearest is success \(#22c55e\)/);
      names(paint(() => ({ colors: ['#e5143c'] })), /Use a colour of the kit in scenes\/s01\.js, k\.color\.accent \(#1450e5\) for example\.$/);
    });
  });

  describe('safe', () => {
    const at = (box: SeenText['box'], o: Partial<SeenText> = {}) => look(mini, () => ({ texts: [text('Alles an einem Ort.', { box, ...o }), text('Per Frage durchsuchbar.', { box: [100, 600, 800, 700] })] }));
    const reel = (seen: Seen[], film = mini) => safe(film, seen, 'tall', 'instagram-reel'), silent = (seen: Seen[]) => reel(seen, { ...mini, lines: [] });
    it('knows when moving is not enough', () => {
      assert.match(item(reel(at([20, 400, 500, 500]))).fix, /Move it 45 px to the right/);
      assert.match(item(reel(at([20, 400, 1060, 500]))).fix, /90 px narrower, then it fits between 65 and 1015 px/);
      assert.match(item(reel(at([90, 400, 1090, 500]))).fix, /50 px narrower, then it fits between 65 and 1015 px/);
      assert.match(item(reel(at([-171, 400, 1251, 500]))).fix, /^Make it 472 px narrower, then it fits between 65 and 1015 px \(/);
      assert.match(item(reel(at([20, 200, 1060, 500]))).fix, /^Make it 90 px narrower, then it fits between 65 and 1015 px, and move it 69 px down \(/);
    });
    it('two texts on each other', () => {
      const pair = (a: Partial<SeenText>, b: Partial<SeenText>, more: (t: number) => Partial<Seen> = () => ({})) => gather(silent(look(mini, t => ({ texts: [text('Alles an einem Ort.', { move: 's01.place', ...a }), text('Per Frage durchsuchbar.', { move: 's02.ask', ...b })], ...more(t) }))).items);
      const x = names({ items: pair({ box: [100, 400, 900, 500] }, { box: [300, 470, 1000, 570] }) }, /"Alles an einem Ort\."/, /"Per Frage durchsuchbar\."/, /on each other/); assert.equal(x.fix, 'Move "Alles an einem Ort." 54 px up (moves/s01.place with op), or "Per Frage durchsuchbar." 54 px down (moves/s02.ask with op).');
      names({ items: pair({ box: [200, 400, 560, 500] }, { box: [500, 400, 900, 500] }) }, /on each other/, /84 px to the left .* 84 px to the right/); names({ items: pair({ box: [100, 400, 560, 500] }, { box: [500, 400, 1000, 500] }) }, /on 60 x 100 px/, /Ort\." 124 px up .* 124 px up/);
      assert.equal(pair({ box: [200, 400, 560, 500] }, { box: [500, 400, 1000, 500] })[0]!.fix, 'Move "Alles an einem Ort." 84 px to the left (moves/s01.place with op).', 'only the shorter way');
      assert.match(pair({ box: [100, 400, 900, 500] }, { box: [300, 470, 1000, 570], move: 's01.place' })[0]!.fix, /54 px up \(scenes\/s01\.js\), or .* 54 px down \(scenes\/s01\.js\)/, 'in one place both would move');
      const free = (what: string, a: Partial<SeenText>, b: Partial<SeenText>, more?: (t: number) => Partial<Seen>) => assert.deepEqual(pair(a, b, more), [], what), low: SeenText['box'] = [100, 450, 900, 550];
      free('close lines', {}, { box: [100, 480, 900, 580] }); free('on cards of their own, one behind the other', { card: [70, 300, 1000, 900] }, { box: low, card: [70, 310, 1000, 910] }); free('one is just leaving', { settled: false, o: 0.3 }, { box: low });
      free('beside a short second line', { text: 'Alles an einem\nOrt.', box: [100, 400, 900, 620] }, { box: [500, 520, 900, 610] }); free('a card between them', {}, { box: low }, () => ({ things: [thing('card', { kind: 'card', box: [0, 300, 1080, 1100] })] }));
      const place: SeenText['card'] = [70, 300, 1000, 900], card = (id: string, box = place) => thing(id, { kind: 'card', box }), on = (...things: SeenThing[]) => [{ card: place }, { box: low, card: place }, () => ({ things })] as const;
      names({ items: pair(...on(card('window', [0, 0, 1080, 1900]), card('one'))) }, /on each other/);
      free('a second card exactly on the first', ...on(card('one'), card('two'))); free('a picture over the old words', {}, { box: low }, () => ({ things: [thing('photo', { box: place })] }));
      free('two lines that are turned a little', { box: [100, 400, 900, 584] }, { box: [100, 508, 900, 692] });
      const lens = (...ids: string[]) => silent(look(mini, () => ({ texts: ids.map((id, i) => text(id, { box: [100, 400 + 50 * i, 900, 500 + 50 * i] })) })));
      fine(lens('Alles', 'Ort', 'Alles')); fine(lens('Alles', 'Alles')); names(lens('Alles', 'Ort'), /on each other/);
    });
    it('a free text that lies half on a card', () => {
      const card = (box: SeenThing['box'], o: Partial<SeenThing> = {}) => thing('s01.screen', { kind: 'card', move: 's01.screen', box, ...o });
      const free = (things: SeenThing[], o: Partial<SeenText> = {}, film = mini) => reel(look(film, () => ({ things, texts: [text('Alles an einem Ort.', { move: 's01.place', ...o })] })), { ...film, lines: [] });
      names({ items: gather(free([card([150, 440, 930, 1100])]).items) }, /^0\.0 to 5\.9 s: "Alles an einem Ort\." lies half on "Bildschirm", on 750 x 60 px/, /Move it 84 px up \(moves\/s01\.place with op\)/);
      names(free([card([150, 440, 930, 1100], { id: 'card', move: undefined })]), /half on a card/); names(free([card([700, 100, 1000, 900], { id: 'side' })], { box: [300, 400, 900, 500] }), /Move it 224 px to the left/); names(free([card([700, 100, 1000, 900], { id: 'side' })]), /Move "Bildschirm" 224 px to the right/);
      names(free([thing('panel', { kind: 'card', box: [0, 200, 1080, 1900] }), card([150, 440, 600, 1100]), thing('two', { kind: 'card', box: [500, 420, 930, 1100] })]), /Move it 104 px up/);
      fine(free([card([90, 420, 1000, 900])])); names(free([card([90, 430, 1000, 900])]), /half on/);                                     // above its letters a text has some air of its own
      fine(free([card([150, 480, 930, 1100])])); fine(free([card([70, 300, 1000, 900])])); fine(free([card([150, 440, 930, 1100])], { card: [70, 300, 1000, 900] })); fine(free([card([150, 440, 930, 1100], { o: 0.5 })]));
      fine(free([card([150, 440, 930, 1100])], { role: 'label' })); names(free([card([150, 440, 930, 1100])], { role: 'label', id: 'brand.url' }), /half on/);          // a badge sits on the edge on purpose, the address of the company does not
      fine(free([card([600, 390, 910, 510])])); fine(free([card([150, 440, 930, 1100]), thing('front', { kind: 'card', box: [0, 100, 1080, 1200] })]));          // a marker behind a word, and a card behind another one
      const phone = turned(-8, [190, 512, 1010, 2288]);                                                                                  // its upper edge rises from y 578 at x 70 to y 464 at x 882, and the box around it begins at y 464
      fine(free([phone], { box: [100, 400, 400, 500] })); fine(free([phone], { box: [300, 800, 800, 900] }));                            // in its free corner, and as a whole on it
      names(free([phone], { box: [100, 480, 500, 690] }), /lies half on "Bildschirm", on 400 x 173 px/, /Move it 197 px up/); names(free([phone], { box: [65, 1000, 400, 1100] }), /on 270 x 100 px/, /Move "Bildschirm" 294 px to the right/);
      fine(free([card([0, 1200, 1080, 1800]), card([150, 440, 930, 1100])]));                                                             // the same card once more, under a lens
    });
    it('in the first picture of a scene a card that still moves counts as well', () => {
      const passes = (at: (t: number) => number, o: Partial<SeenThing> = {}, more: Partial<SeenText> = {}) => silent(look(mini, t => ({ things: [thing('s01.screen', { kind: 'card', move: 's01.screen', box: [150, at(t), 930, at(t) + 660], settled: false, ...o })], texts: [text('Alles an einem Ort.', { move: 's01.place', ...more })] })));
      fine(passes(t => 1600 - 300 * t)); fine(passes(t => (t < 3 ? 1100 : 440 - 300 * (t - 3)), { o: 0.8 })); fine(passes(t => (t < 3 ? 1100 : 1100 - 900 * (t - 3))));          // it goes over the words only later
      only(gather(passes(t => (t < 3 ? 1100 : 440 - 300 * (t - 3))).items), /^3\.0 s: "Alles an einem Ort\." lies half on "Bildschirm", on 750 x 60 px: the card covers the words, or its edge runs through them\./, /This is the first picture of the scene\. Let "Bildschirm" begin beside the text \(moves\/s01\.screen with op\), or let the text come once it has gone past \(moves\/s01\.place with op\)\.$/);
      only(gather(passes(t => 440 - 300 * t).items), /^0\.0 s: /, /first picture of the scene/);
      const long = gather(passes(t => 440 - 300 * t, {}, { lost: 0.4 }).items.filter(f => f.at! < 3)); assert.equal(long.length, 2, 'what is said about one picture is not everything');
      names({ items: long }, /^0\.0 s: .* lies half on "Bildschirm"/, /first picture/); names({ items: long }, /^0\.0 to 2\.9 s: 40 % of "Alles an einem Ort\." cannot be seen/, /let the text come later/);
    });
    it('a headline, a button and a note need a contrast of 3 to 1', () => {
      const blue = ['#0a1020', '#1450e5', '#5c8dff'], pale = (ratio: number | undefined, o: Partial<SeenText> = {}, colors = blue, from = 0, to = 9) => silent(look(mini, t => ({ colors, texts: between(t, from, to) ? [text('Alles an einem Ort.', { contrast: 0.29, ...(ratio ? { ratio } : {}), ...o })] : [] })));
      fine(pale(3)); fine(pale(undefined));
      only(gather(pale(2.03).items), /^0\.0 to 5\.9 s: "Alles an einem Ort\." is hard to read: k\.color\.accent \(#1450e5\) and k\.color\.accent2 \(#5c8dff\) differ only by 2\.0 to 1, at least 3 to 1 are needed\./, /Give the text k\.color\.onAccent, which differs from both by at least 3\.1 to 1 \(scenes\/s01\.js\)\.$/); assert.match(pale(2.03).found, /1 text hard to read/);
      assert.match(item(pale(2.96)).text, /only by 2\.9 to 1/); for (const role of ['cta', 'note'] as const) assert.equal(gather(pale(2, { role }).items).length, 1, role);
      only(gather(pale(1.34, { contrast: 0.12 }, ['#ffffff', '#f5f7fa', '#d9dfe8']).items), /"Alles an einem Ort\." is hard to read: k\.color\.card \(#ffffff\) and border \(#d9dfe8\) differ only by 1\.3 to 1/, /Give the text k\.color\.ink, which/);
      only(gather(pale(2.77, { o: 0.6 }, ['#f5f7fa', '#1450e5']).items), /^.*: "Alles an einem Ort\." is hard to read: k\.color\.paper \(#f5f7fa\) and k\.color\.accent \(#1450e5\), with 60 % opacity, differ only by 2\.7 to 1/, /Draw it with full opacity \(o: 1\), then it is 5\.\d to 1/);
      only(gather(pale(1.8, {}, ['#0a1020', '#888888']).items), /is hard to read: it differs from what lies behind it only by 1\.8 to 1, at least 3 to 1 are needed\./, /Take k\.color\.ink on a light ground, k\.color\.onNight on a dark one, or put a card under the text \(scenes\/s01\.js\)\.$/);
      fine(pale(2, {}, blue, 1, 1.25)); assert.equal(gather(pale(2, {}, blue, 1, 1.35).items).length, 1, 'four pictures');
      fine(silent(look(mini, t => ({ colors: blue, texts: between(t, 1, 2.45) ? [text('Alles an einem Ort.', { contrast: 0.29, ...(t < 1.95 ? { o: 0.6 + (t - 1) * 0.4, settled: false, ratio: 2 } : { ratio: 6 }) })] : [] }))));          // while it still fades in
      const back = (first: number) => silent(look(mini, t => ({ colors: blue, texts: [text('Alles an einem Ort.', { contrast: 0.29, ratio: t < first ? 6 : 2 })] }))); assert.deepEqual(back(1.55).items.filter(f => f.at! < 3), [], 'it may step back once people have had the 1.4 s they need for it'); assert.notDeepEqual(back(1.15).items.filter(f => f.at! < 3), []);
      /** Read for 2 s, and then this lies under it, or did so from the beginning. */
      const slides = (o: Partial<SeenThing>, before = false) => gather(silent(look(mini, t => ({ colors: [], texts: t < 2.95 ? [text('Alles an einem Ort.', { ratio: t < 1.95 ? 16 : 2.4 })] : [], things: before || t > 1.95 ? [thing('machine', { box: [100, 300, 900, 800], ...o })] : [] }))).items);
      only(slides({}), /^2\.0 to 2\.9 s: "Alles an einem Ort\." is hard to read: it differs from what lies behind it only by 2\.4 to 1/, /Something has come under it\. Keep the two apart: move one, or let the text go before that\. Or put a card or a shade between them \(scenes\/s01\.js\)\.$/); assert.equal(slides({ kind: 'card' }).length, 1);
      assert.deepEqual(slides({}, true), [], 'on the same ground it has stepped back itself'); assert.deepEqual(slides({ box: [100, 470, 900, 800] }).length, 1); for (const o of [{ box: [100, 490, 900, 800] }, { o: 0.2 }, { kind: 'icon' }] as Partial<SeenThing>[]) assert.deepEqual(slides(o), [], 'hardly under it');
      const hint = pale(2, { role: 'label' }); fine(hint); only(gather(hint.hints!), /is hard to read/); for (const role of ['ui', 'caption'] as const) assert.equal(gather(pale(2, { role }).hints!).length, 1, role); assert.equal(pale(2.03).hints, undefined); assert.equal(gather(pale(2, { role: 'label', id: 'brand.url' }).items).length, 1, 'the address');
    });
    it('a text that lies half on a card in one scene and under something else in the next one', () => {
      const x = gather(silent(look(mini, t => ({ things: t < 3 ? [thing('s01.screen', { kind: 'card', box: [150, 440, 930, 1100] })] : [], texts: [text('Alles an einem Ort.', { lost: 0.4 })] }))).items); assert.equal(x.length, 2);
      names({ items: x }, /^0\.0 to 2\.9 s: "Alles an einem Ort\." lies half on a card/); names({ items: x }, /^3\.0 to 5\.9 s: 40 % of "Alles an einem Ort\." cannot be seen/);
    });
    it('a text that lies under something in part, also while it still comes in', () => {
      const under = (lost: (t: number) => number, o: Partial<SeenText> = {}, things: SeenThing[] = [thing('s01.screen', { move: 's01.screen', box: [100, 440, 340, 1000] })], to = 2.5) => silent(look(mini, t => ({ things, texts: between(t, 1, to - 0.05) ? [text('Alles an einem Ort.', { move: 's01.place', lost: lost(t), ...o })] : [] })));
      only(gather(under(t => (t < 1.35 ? 0.3 : 0), { settled: false }).items), /^1\.0 to 1\.3 s: 30 % of "Alles an einem Ort\." cannot be seen, because "Bildschirm" lies on it\./, /Keep the two apart: move one, or let the text come later \(moves\/s01\.place with op\)\. If it has to stand on the photo, draw it after it, with a card or a shade between them \(scenes\/s01\.js\)\.$/);
      assert.match(gather(under(() => 0.3, { card: [80, 380, 920, 520] }).items)[0]!.fix, /^Draw the text after it \(scenes\/s01\.js\), or keep the two apart: move one, or let the text come later/, 'a button comes with its card');
      fine(under(t => (t < 1.25 ? 0.3 : 0))); fine(under(() => 0.2)); for (const n of [0.21, 0.97]) assert.equal(gather(under(() => n).items).length, 1); fine(under(() => 0.98)); fine(under(() => 0.5, { role: 'label' })); for (const o of [{ role: 'caption' }, { role: 'label', id: 'brand.url' }] as Partial<SeenText>[]) assert.equal(gather(under(() => 0.5, o).items).length, 1);
      const line = (t: number, speed: number, end = 0) => Math.min(1, Math.max(end, 1 - (t - 1) * speed)), wipe = (t: number, from: number, end = 1) => Math.min(end, Math.max(0, (t - from) * 1.2));
      fine(under(t => line(t, 1.2))); names({ items: gather(under(t => line(t, 1.2, 0.5)).items) }, /^1\.[45] to 2\.4 s: 50 % of/);          // from behind a card, and one that stays there half way
      fine(under(t => wipe(t, 1.3))); fine(under(t => wipe(t, 1.9))); names({ items: gather(under(t => wipe(t, 1.3, 0.6)).items) }, /^1\.5 to 2\.4 s: 60 % of/);          // a card wipes it away, until the cut too
      names({ items: gather(under(t => (t < 1.3 ? 0 : line(t, 0.8))).items) }, /^1\.3 to 1\.9 s: 76 % of/); names({ items: gather(under(t => (t < 1.8 ? wipe(t, 1) : 0)).items) }, /^1\.2 to 1\.7 s: 84 % of/);          // it was free before, or it is free again afterwards

      const who = (...things: SeenThing[]) => gather(under(() => 0.3, { role: 'caption' }, things).items)[0]!.text, side = thing('side', { kind: 'card', box: [660, 300, 900, 900] }), own = thing('panel', { kind: 'card', box: [80, 380, 920, 520] });
      assert.match(who(own, side), /because a card lies on it/); assert.match(who(), /because something that is drawn later lies on it/); assert.match(gather(under(() => 0.3, {}, []).items)[0]!.fix, /k\.bg, k\.fill, k\.glow and what a scene draws with k\.ctx/);
      const two = (a: number, b: number) => silent(look(mini, () => ({ texts: [text('Alles', { lost: a }), text('Alles', { lost: b, box: [100, 700, 900, 800] })] }))); fine(two(0.6, 0)); assert.equal(gather(two(0.6, 0.6).items).length, 2, 'one for each scene');          // the second one lies under a lens
      const both = silent(look(mini, () => ({ texts: [text('Alles an einem Ort.', { box: [100, 400, 900, 500], lost: 0.4 }), text('Per Frage durchsuchbar.', { box: [300, 450, 1000, 550] })] }))); only(gather(both.items), /on each other/);
    });
    it('a card that cuts off one letter of a text on another card', () => {
      const own: SeenThing['box'] = [80, 380, 920, 520], button = card(own, { id: 'button' }), cuts = (...things: SeenThing[]) => (lost: number, o: Partial<SeenText> = {}) => gather(silent(look(mini, t => ({ things, texts: t < 2.95 ? [text('Termin buchen', { role: 'cta', card: own, lost, ...o })] : [] }))).items);
      const side = (left: number, o: Partial<SeenThing> = {}) => thing('s01.screen', { kind: 'card', move: 's01.screen', box: [left, 300, 1080, 900], ...o });          // the text ends at 900 px and its letters are 100 px high
      only(cuts(button, side(860))(0.04), /^0\.0 to 2\.9 s: 4 % of "Termin buchen" cannot be seen, because "Bildschirm" lies on it\./, /Draw the text after it \(scenes\/s01\.js\), or keep the two apart/);
      assert.equal(cuts(button, side(860, { kind: 'picture', id: 'page' }))(0.04).length, 1); assert.deepEqual(cuts(button, side(860))(0.01), [], 'the soft edge of a letter');
      for (const [what, all] of [['nothing but a pointer lies on it', [button]], ['the window it stands in', [side(0), button]], ['only the air beside its letters', [button, side(880)]], ['a card that one hardly sees yet', [button, side(860, { o: 0.5 })]]] as [string, SeenThing[]][]) assert.deepEqual(cuts(...all)(0.04), [], what);
      assert.deepEqual(cuts(button, side(860))(0.04, { role: 'label' }), []);
    });
    it('what lies under something is not read', () => {
      const f: Film = { ...mini, lines: [{ id: 'l1', scene: 's01', text: 'Alles', at: 1, dur: 0.5, words: [{ text: 'Alles', a: 1, b: 1.5 }] }] }, says = (lost: number) => reel(look(f, t => ({ texts: t < 3 ? [text('Alles', { role: 'ui', lost })] : [] })), f).items.length; assert.deepEqual([says(0.2), says(0.3)], [0, 1]);
      const time = (lost: number) => read(mini, look(mini, () => ({ texts: [text('Alles an einem Ort.', { lost })] }))).items.length; assert.deepEqual([time(0.2), time(0.3)], [0, 1]);
    });
    it('a text that the film never really shows is a hint, with the reason', () => {
      const all: Film = { ...mini, texts: { contracts: { text: 'Verträge', role: 'label', fact: 'none' }, 'brand.cta': mini.texts['brand.cta']! } }, never = (o: Partial<SeenText> | null, to = 3, elsewhere: string[] = []) => gather(unshown(all, look(all, t => ({ texts: o && between(t, 1, to - 0.05) ? [text('Verträge', { id: 'contracts', role: 'label', ...o })] : [] })), 'tall', new Set(elsewhere)));
      assert.deepEqual(never({}), []); assert.deepEqual(never({}, 1.3), [], 'three pictures'); only(never({}, 1.2), /^1\.0 to 1\.1 s: "Verträge" is in the film, but nobody can read it: it is there for 0\.2 s only\./, /Give it at least 0\.6 s \(scenes\/s01\.js\), or take it out \(texts\/contracts with op\)\.$/);
      for (const [o, why, how] of [[{ box: [-900, 400, -300, 500] }, 'it lies outside of the picture', 'Move it into the picture'], [{ o: 0.55 }, 'at most 55 % of it are opaque', 'Make it fully opaque'], [{ lost: 0.7 }, 'something lies on 70 % of it', 'Draw it after what lies on it'], [{ contrast: 0.05 }, 'it has the colour of what is behind it', 'Give it another colour'], [{ card: [100, 600, 900, 700] }, 'it has scrolled out of its card', 'Scroll the card to it, or make the card larger'], [{ ratio: 1.2 }, 'it differs from what is behind it only by 1.2 to 1', 'Give it another colour']] as [Partial<SeenText>, string, string][]) only(never(o), new RegExp(`"Verträge" is in the film, but nobody can read it: ${why.replace(/\./g, '\\.')}\\.`), new RegExp(`\\. ${how} \\(scenes/s01\\.js\\), or take it out \\(texts/contracts with op\\)\\.$`));
      assert.equal(never({ ratio: 1.4 }).length, 1); assert.deepEqual(never({ ratio: 1.5 }), [], 'that it is pale is a hint of its own');
      only(never(null), /^No scene shows the text "Verträge", not even for 0\.1 s\./, /Draw it with k\.type\('contracts', …\), or take it out \(texts\/contracts with op\)\.$/); assert.deepEqual(never(null, 3, ['contracts']), [], 'the page shows it, or the film in the other format');
      assert.deepEqual(gather(unshown({ ...all, texts: { place: mini.texts.place! } }, look(all, () => ({ texts: [text('Alles an einem Ort.', { id: 'place', o: 0.3 })] })), 'tall', new Set())), [], 'check 4 says that of a headline already');
    });
    it('a text that is set like a headline is one, whatever it is called', () => {
      const f: Film = { ...mini, texts: { ...mini.texts, big: { text: 'Fünfhundert Akten', role: 'label', fact: 'none' } } }, big = (size: number, o: Partial<SeenText> = {}, heads = [120, 100, 90]) => titled(f, look(f, () => ({ texts: [...heads.map((h, i) => text(`Zeile ${i}`, { size: h })), text('Fünfhundert Akten', { id: 'big', role: 'label', size, ...o })] })))[0]!.texts.at(-1)!.role;
      assert.deepEqual([big(100), big(70), big(69)], ['headline', 'headline', 'label'], 'seven tenths of the middle one of their sizes'); for (const o of [{ role: 'ui' }, { card: [80, 380, 920, 520] }] as Partial<SeenText>[]) assert.deepEqual([big(99.6, o), big(99, o)], ['headline', o.role ?? 'label'], 'words of the program and those on a card of their own may be large'); assert.equal(big(100, { role: 'note' }), 'note', 'a note has the same rules anyway'); assert.equal(big(100, { id: 'brand.url' }), 'label');
      assert.equal(big(100, { o: 0.4 }), 'label', 'nobody sees it'); assert.equal(big(100, { settled: false }), 'label', 'it only flies by so large'); const least = mini.brand.rules.minText; assert.deepEqual([big(least * 1.5, {}, []), big(least * 1.5 - 1, {}, [])], ['headline', 'label'], 'a film without any headline');
      const seen = titled(f, look(f, t => ({ texts: [text('Zeile', { size: 100 }), ...(t < 0.5 ? [text('Fünfhundert Akten', { id: 'big', role: 'label', size: 120 })] : [])] }))); names({ items: gather(read(f, seen).items) }, /"Fünfhundert Akten" can be read for 0\.5 s, its 17 characters need 1\.3 s\. It is a label, but so large that people take it for a headline, so it counts as one\./);
      const says = /"Fünfhundert Akten" is a label, but so large that people take it for a headline, so it counts as one\./, two = (o: Partial<SeenText>, things: SeenThing[] = [], other = 'Zeile') => titled(f, look(f, () => ({ texts: [text(other, { size: 120, box: [65, 400, 500, 490] }), text('Fünfhundert Akten', { id: 'big', role: 'label', size: 135, box: [65, 530, 780, 610], ...o })], things })));
      names({ items: gather(kit(f, two({})).items) }, /are two lines of one headline, but 120 and 135 px high\./, says); names({ items: gather(faults(f, two({ box: [505, 400, 900, 490] }), 'tall').items) }, /only 5 px between "Zeile" and "Fünfhundert Akten"\./, says);
      names({ items: gather(faults(f, two({}, [thing('s01.screen', { kind: 'card', box: [65, 615, 900, 1500], move: 's01.screen' })]), 'tall').items) }, /only 5 px between "Fünfhundert Akten" and "Bildschirm"\. It is a label, but so large that/);
    });
    it('who does what the advice says needs no second round', () => {
      const red = (x: SeenText, s: Partial<Seen>) => { const film = { ...mini, lines: [] }, seen = look(film, () => ({ ...s, texts: [x, ...(s.texts ?? [])] })); return [...gather(reel(seen, film).items), ...gather(faults(film, seen, 'tall').items)]; };
      const own = (words: string, box: SeenText['box']) => text(words, { box, move: 's01.place' }), low = (y: number) => ({ texts: [text('Welche Frist gilt?', { box: [100, y, 700, y + 100], role: 'note' as const })] }), on = (...box: SeenThing['box']) => ({ things: [thing('s01.screen', { kind: 'card', move: 's01.screen', box })] });
      const cases: [SeenText, Partial<Seen>, RegExp][] = [
        [own('Alles an einem Ort.', BOX), on(150, 440, 930, 1100), /^Move it 84 px up/], [own('Alles an einem\nOrt.', [100, 500, 500, 700]), { things: [turned(-8, [190, 512, 1010, 2288])] }, /^Move it 207 px up/],
        [own('Alles an einem Ort.', BOX), low(460), /^Move "Alles an einem Ort\." 64 px up/], [own('Alles an einem Ort.', [200, 400, 900, 500]), on(850, 300, 1000, 900), /^Move it 74 px to the left/], [own('Alles an einem Ort.', BOX), on(800, 300, 1000, 900), /Move "Bildschirm" 124 px to the right/],
      ];
      for (const [x, s, says] of cases) {
        const first = red(x, s); assert.equal(first.length, 1); assert.match(first[0]!.fix, says); const [, what, px, way] = /Move (.*?) (\d+) px (up|down|to the left|to the right)/.exec(first[0]!.fix)!;
        const go = <T extends { box: Box }>(y: T): T => ({ ...y, box: y.box.map((v, i) => v + (i % 2 === (/up|down/.test(way!) ? 1 : 0) ? Number(px) * (/up|left/.test(way!) ? -1 : 1) : 0)) as Box }), card = what === '"Bildschirm"';
        assert.deepEqual(red(card ? x : go(x), card ? { things: s.things!.map(go) } : s), []);
      }
      const fix = (x: SeenText, s: Partial<Seen>) => { const list = red(x, s).filter(y => /half on|on each other/.test(y.text)); assert.equal(list.length, 1); return list[0]!.fix; }, high = (box: SeenText['box'] = [100, 290, 900, 390]) => own('Alles an einem Ort.', box);
      assert.equal(fix(high(), on(150, 330, 930, 1100)), 'The text has no free place beside it. Move "Bildschirm" 84 px down (moves/s01.screen with op), or make the text smaller.');          // 84 px up it would lie under the head of the app
      const above = (y: number) => fix(own('Alles an einem Ort.', BOX), { ...on(150, 440, 930, 1100), texts: [text('Neu', { box: [100, y - 60, 300, y], role: 'ui' })] }); assert.match(above(302), /^Move it 84 px up/); assert.match(above(306), /^The text has no free place beside it\. Move "Bildschirm" 84 px down/, '10 px below another text');
      for (const top of [thing('top', { kind: 'card', box: [65, 270, 1015, 390] }), thing('brand.logo', { box: [100, 290, 400, 360] })]) assert.match(fix(own('Alles an einem Ort.', BOX), { things: [...on(150, 440, 930, 1100).things, top] }), /^The text has no free place beside it\. Move "Bildschirm" 84 px down/);
      const ground = (y: number) => fix(own('Alles an einem Ort.', BOX), { things: [thing('ground', { kind: 'card', box: [0, y, 1080, 1900] }), ...on(150, 440, 930, 1100).things] }); assert.match(ground(200), /^Move it 84 px up/, 'what lies under both is only the ground'); assert.match(ground(380), /^The text has no free place beside it/, 'and there it would leave its ground');
      assert.equal(fix(high(), low(350)), 'Move "Welche Frist gilt?" 64 px down (scenes/s01.js).', 'the other one has no room above it');
      const room: SeenText['card'] = [70, 280, 1000, 460], both = (y: number) => ({ ...low(y).texts[0]!, card: room }); assert.equal(fix({ ...high(), card: room }, { texts: [both(350)], things: [thing('window', { kind: 'card', box: room! })] }), 'There is no room beside them. Make one of them smaller, or let the first one go before the other comes (scenes/s01.js).');
    });
    it('a text that nobody can ever see in its scene', () => {
      const shows = (contrast: (t: number) => number, o: Partial<SeenText> = {}) => silent(look(mini, t => ({ texts: between(t, 1, 3) ? [text('Alles an einem Ort.', { contrast: contrast(t), ...o })] : [] })));
      fine(shows(() => 0.11)); names({ items: gather(shows(() => 0.09).items) }, /^1\.0 to 2\.9 s: "Alles an einem Ort\." is there, but nobody can see it/, /another colour/, /scenes\/s01\.js/);
      fine(shows(t => (t < 1.05 ? 0.5 : 0)));                                       // another card covers it later
      fine(shows(() => 0, { o: 0.5 })); fine(shows(() => 0, { card: [90, 900, 1000, 1000] }));
    });
    it('the logo has to be free as well, other things may go beyond', () => {
      const seen = at([100, 400, 900, 500]).map(s => ({ ...s, things: [thing('screen', { box: [-100, 0, 1200, 1920] }), thing('brand.logo', { box: [300, 1500, 700, 1600] })] }));
      names(reel(seen), /logo/i, /1248 px/); assert.equal(gather(reel(seen).items).length, 2, 'one for each scene, because each has a place of its own for it');
    });
    it('a logo that comes in a little larger gets one repair, for the place where it rests', () => {
      const comes = (x: number, takes = 1.2, w = 700) => { const seen = look(mini, t => { const z = 1 + 0.06 * Math.max(0, 1 - t / takes), m = x + w / 2; return t < 3 ? { things: [thing('brand.logo', { box: [m - w / 2 * z, 500 - 60 * z, m + w / 2 * z, 500 + 60 * z] })] } : {}; }); return gather(silent(seen).items); };
      assert.deepEqual(comes(70), [], 'it arrives where it is free'); const x = comes(55); assert.equal(x.length, 1); names({ items: x }, /^0\.0 to 2\.9 s: the logo is not free in instagram-reel: its left edge is at 55 px, the free part begins at 65 px/, /Move it 10 px to the right/);
      only(comes(75, 4), /^0\.0 to 0\.\d s: the logo is not free/);                          // nothing comes in so slowly: it stood at the edge for two seconds
      assert.equal(gather(silent(look(mini, t => ({ things: [thing('brand.logo', { box: t < 0.6 ? [40, 440, 740, 560] : [70, 440, 770, 560] })] }))).items).length, 1, 'here it stood at the wrong place and went to a right one');
    });
    it('what goes from one wrong place to another gets one repair too, for the last one', () => {
      const goes = (second: number) => gather(silent(look(mini, t => (t < 3 ? { texts: [text('Alles an einem Ort.', { move: 's01.place', settled: t < 0.95 || t > 1.45, box: t < 0.95 ? [100, 200, 800, 300] : t > 1.45 ? [100, second, 800, second + 100] : [100, 200 + (t - 0.95) * 2000, 800, 300 + (t - 0.95) * 2000] })] } : {}))).items);
      only(goes(1200), /^1\.6 to 2\.9 s: "Alles an einem Ort\." is not free/, /Move it 52 px up \(moves\/s01\.place with op\)/); only(goes(1100), /^0\.0 to 0\.8 s: /, /Move it 69 px down/);
    });
    it('a text needs air inside of its card', () => {
      const inside = (box: SeenText['box']) => reel(at(box, { card: [100, 300, 700, 500] }));
      fine(inside([120, 312, 680, 488])); names(inside([120, 312, 685, 488]), /5 px too wide for its card, 20 px have to stay free at each side/, /Make the card 5 px wider, or the text smaller \(w: 560 in scenes\/s01\.js\) or shorter/); names(inside([200, 310, 600, 488]), /2 px too high for its card, 12 px have to stay free above and below/);
    });
    it('at the round ends of a button a text needs more air', () => {
      const button = (box: SeenText['box'], card: SeenThing['box'] = [100, 300, 900, 400], o: Partial<SeenThing> = { round: true }) => silent(look(mini, () => ({ things: [thing('s01.contracts', { kind: 'card', box: card, ...o })], texts: [text('Alles an einem Ort.', { box, card })] })));
      fine(button([135, 325, 865, 375])); names(button([125, 325, 875, 375]), /20 px too wide for its card, at round ends 35 px have to stay free at each side/, /Make the card 20 px wider, or the text smaller \(w: 730 in /);
      fine(button([125, 325, 875, 375], undefined, {}));                             // the same card with corners
      fine(button([122, 335, 198, 385], [100, 300, 220, 420]));                       // a number in a circle
    });
    it('what has scrolled out of its card is gone, what is cut in two is not', () => {
      const list = (up: number) => silent(at([120, 350 - up, 680, 450 - up], { card: [100, 300, 700, 500] }));
      fine(list(0)); fine(list(150)); fine(list(400)); names(list(100), /62 px too high/);
    });
    it('a scene that zooms all the time is looked at too', () => {
      names(reel(look(mini, t => ({ texts: [text('Alles an einem Ort.', { settled: false, box: [100, 100 - 5 * t, 900, 200 - 5 * t] }), text('Per Frage durchsuchbar.', { box: [100, 600, 800, 700] })] }))), /"Alles an einem Ort\."/, /269 px/);
    });
    it('spoken words: parts of a compound count, chance does not', () => {
      const say = (line: string, screen: string, o: Partial<SeenText> = {}, place = 'instagram-reel') => {
        const words = line.split(' ').map((w, i) => ({ text: w, a: 1 + i * 0.3, b: 1.3 + i * 0.3 })), f: Film = { ...mini, lines: [{ id: 'l1', scene: 's01', text: line, at: 1, dur: 2, words }] };
        return gather(safe(f, look(f, () => ({ texts: [text(screen, o)] })), 'tall', place).items);
      };
      for (const [line, screen] of [['Excel', 'Excel-Listen'], ['Excel-Listen', 'Excel Listen'], ['Vertrag', 'Der Wartungsvertrag'], ['„Wo?“', 'wo steht das'], ['3 Monate', '3 Monate.'], ['Alles – hier', 'Alles hier!'], ['Fragen und finden', 'Fragen & finden'], ['Größe „z. B.“ für alle', 'für\u00a0alle: Größe, z. B.']] as const) assert.deepEqual(say(line, screen), [], line);
      for (const [line, screen] of [['alle', 'Halle 3'], ['ein', 'Mein Haus'], ['drei', '3'], ['Listen', 'Liste']] as const) assert.equal(say(line, screen).length, 1, line);
      assert.equal(say('Excel', 'Excel', { o: 0.4 }).length, 1, 'hardly visible');
      assert.deepEqual(say('Ganz anders', 'Excel', { box: [200, 400, 800, 500] }, 'phone-feeds').map(x => x.text.match(/"(.+?)"/)![1]), ['Ganz anders'], 'neighbours are one entry');
      assert.match(say('„Größe, z. B.“', 'Excel')[0]!.text, /words "Größe, z\. B\." are/); assert.match(say('Ganz anders,', 'Excel')[0]!.text, /words "Ganz anders" are/);
      const wide = safe(mini, look(mini, () => ({ texts: [] })), 'wide', 'website'); assert.deepEqual(wide.items, [], 'a website has sound and time'); assert.equal(wide.found, 'no text');
      assert.match(say('Ganz', 'Excel', { box: [100, 400, 900, 500] })[0]!.fix, /k\.caption/);
    });
    it('a word counts from half a second before to one second after it is spoken, and in the logo', () => {
      const f: Film = { ...mini, lines: [{ id: 'l1', scene: 's01', text: 'Marke', at: 2, dur: 0.5, words: [{ text: 'Marke', a: 2, b: 2.5 }] }] };
      const when = (a: number, b: number) => safe(f, look(f, t => ({ change: 0.1, texts: between(t, a, b) ? [text('Marke')] : [] })), 'tall', 'instagram-reel').items.length;
      assert.deepEqual([when(0, 1.4), when(1, 1.7), when(3.4, 4), when(3.6, 5)], [1, 0, 0, 1]);
      fine(safe(f, look(f, () => ({ things: [thing('brand.logo', { box: [200, 400, 600, 500] })] })), 'tall', 'instagram-reel'));
      f.lines[0]!.guess = true; assert.match(item(safe(f, look(f, () => ({})), 'tall', 'instagram-reel')).text, /estimated/);
    });
    it('without a place nobody knows what is free', () => {
      const none = safe(mini, at([100, 400, 900, 500]), 'tall', undefined);
      assert.equal(none.state, 'open'); assert.match(none.items[0]!.text, /brief\.md names no place/); assert.match(none.items[0]!.fix, /place-tall: .*instagram-reel/);
      names(safe(mini, at([100, 400, 900, 500]), 'tall', 'website'), /"website" is no place for a tall film/, /instagram-reel/);
    });
  });

  describe('order', () => {
    it('says it once if film and page have the same mistake', () => {
      const bad = { same: 31, of: 48, first: 3.4 }, good = { same: 48, of: 48 };
      fine(order(mini, good, good)); assert.equal(order(mini, good, good).found, '48 of 48, on a page too');
      assert.equal(gather(order(mini, bad, bad).items).length, 1); assert.match(gather(order(mini, good, bad).items)[0]!.text, /page/);
    });
  });

  describe('facts', () => {
    it('every text, every line and the page name a fact', async () => {
      const r = await film(r => script(r, s => { s.texts[0]!.fact = 'F9'; s.lines[1]!.fact = ''; }));
      const at = (r: TestRoot) => facts(p(r), mini, look(mini, t => ({ texts: t >= 0.4 ? [text('place')] : [] })));
      fine(at(await film()));
      names({ items: gather(at(r).items) }, /^0\.4 s: the text "Alles an einem Ort\."/, /F9/, /facts\.md/); names({ items: gather(at(r).items) }, /^3\.3 s: the line "Per Frage durchsuchbar\."/, /names no fact/);
      writeFileSync(file(r, 'page.json'), JSON.stringify({ title: { text: 'Titel', fact: 'none' }, sections: [
        { id: 'oben', kind: 'hero', title: { text: 'Sieben Mal schneller', fact: 'F8' }, text: { text: 'Aus dem Kit', fact: 'brand.claim' } },
        { id: 'teil', kind: 'part', props: { cards: [{ title: { text: 'Ohne Beleg' } }], more: { text: 'Falsche Marke', fact: 'brand.nichts' } } }] }));
      const x = at(r);
      names(x, /page\.json/, /oben/, /"Sieben Mal schneller"/, /F8/); names(x, /teil/, /"Ohne Beleg"/, /names no fact/); names(x, /"Falsche Marke"/, /brand\.nichts, which is not in the brand kit/, /brand\.claim/);
      assert.equal(x.items.length, 5);
      writeFileSync(file(r, 'page.json'), '{ "title": '); const broken = at(r); assert.equal(broken.items.length, 3); names({ items: gather(broken.items) }, /^The file page\.json is not valid JSON, line 1/, /Repair it/);
    });

    it('knows what a number is, in both languages, and what only looks like one', () => {
      for (const text of ['Ein Klick.', 'Eine Frage, eine Antwort.', 'Einfach. Einmal. Einzigartig.', 'Achten Sie auf die Frist.', 'Achtung, ohne Zweifel.', 'Doppelte Arbeit? Nie mehr doppelt suchen.', 'Halle, Vierkant und Dreieck', 'Das zweite Gespräch', 'B2B, MP4, A4 und CO2', '3D-Druck in 4K, über 5G und mit 2FA', 'Zwei-Faktor-Anmeldung', 'SAP S/4HANA und Microsoft 365', 'Industrie 4.0', 'Windows 11', '1. Fragen\n2. Finden', 'Schritt 2: Finden', 'Welche Frist gilt für Halle 3?', 'An Pumpe 7.', 'What about Hall 3?', '1', '02', 'One click. One place.', 'Someone, often, a second look', 'Think twice.', 'Er lässt nichts außer Acht.', 'Im Jahrhundert der Daten',
        // A place in a law, the time of a story, the year ahead, a version and the counter of a step are no claims either.
        '§ 7 Laufzeit und Kündigung', '§ 7 Abs. 2 Satz 1', '§ 623 BGB', 'Artikel 28 DSGVO', 'See section 12 below', 'Montag, 8:12 Uhr.', 'Um 7:58 ruft der Kunde an.', 'Um 8 Uhr klingelt es.', '9:41', 'At 8:30 a.m. the phone rings.', 'Jetzt für 2027 planen', 'Bereit für 2027.', 'Ready for 2027', 'Version 2.0 ist da', '2 von 3', '1/3', 'Schritt 2 von 3', 'Every second counts.', 'Das dritte Mal',
        'Sie suchen viermal: im Postfach, in den Verträgen, in Handbüchern und in Excel. Und die Antwort, die steht im fünften.', 'Es sind zwei: der Vertrag oder der Anhang', 'Er sucht 3-mal: hier, dort, überall', 'You search three times: in the mailbox, in contracts, and in Excel.']) assert.deepEqual(numbersIn(text), [], text);
      for (const [text, ...found] of [['500 Kunden.', '500'], ['Über 1.000 Akten, 99,9 % sicher', '1.000', '99,9'], ['24/7 für Sie da', '24/7'], ['In 8:30 Minuten', '8:30'], ['Ab 8:30 Uhr für Sie da', '8:30'], ['Von 8 bis 17 Uhr erreichbar', '8', '17'], ['In zwei Klicks', 'zwei'], ['Acht Klicks', 'Acht'], ['ZWEI KLICKS', 'ZWEI'], ['Zehnmal schneller', 'Zehnmal'], ['Das Zehnfache', 'Zehnfache'], ['Seit siebzehn Jahren', 'siebzehn'], ['Fünfundzwanzig Projekte', 'Fünfundzwanzig'], ['Dreißig Prozent weniger', 'Dreißig Prozent'], ['30 Prozent', '30 Prozent'], ['Tausende Akten', 'Tausende'], ['Eine Million Zeilen', 'Million'], ['5 Millionen Zeilen', '5 Millionen'], ['achthundert\nFälle', 'achthundert'], ['Doppelt so schnell', 'Doppelt so'], ['In der halben Zeit', 'halben Zeit'], ['Die Hälfte der Kosten', 'Hälfte'], ['Halbiert die Suche', 'Halbiert'], ['Die Nummer eins', 'Nummer eins'], ['10x schneller', '10'], ['1 Klick genügt', '1'], ['500K Nutzer', '500'], ['10GB frei', '10'],
        ['ISO 27001', '27001'], ['Testsieger 2024', '2024'], ['Für 2027 Kunden', '2027'], ['Für 500 Kunden', '500'], ['2 von 3 Betrieben', '2', '3'], ['Die Nr. 1', '1'], ['Jeder zweite Betrieb sucht noch', 'Jeder zweite'], ['In jeder dritten Akte', 'jeder dritten'], ['Every third file', 'Every third'], ['Anderthalb Stunden am Tag', 'Anderthalb'], ['Zweieinhalb Tage', 'Zweieinhalb'], ['Zigtausend Akten', 'Zigtausend'], ['Abertausende Zeilen', 'Abertausende'], ['Millionenfach bewährt', 'Millionenfach'], ['Platz 1.', '1'], ['Seit 1998', '1998'], ['Nur 49', '49'], ['1. Platz', '1'], ['In 3 Klicks', '3'], ['Halle 3 spart 20 %', '3', '20'],
        // It proves itself only if it counts what follows, and nothing else.
        ['Sie suchen fünfmal: im Postfach, in Verträgen und in Excel.', 'fünfmal'], ['In drei Schritten: fragen, lesen, fertig.', 'drei'], ['Viermal schneller: im Postfach, in Verträgen, in Handbüchern und in Excel', 'Viermal'], ['Halbiert: die Suche', 'Halbiert'], ['Unsere Kunden: 500', '500'],
        ['Ten times faster', 'Ten'], ['Twenty-five teams', 'Twenty-five'], ['Two hundred files', 'Two hundred'], ['Hundreds of files', 'Hundreds'], ['Twice as fast', 'Twice as'], ['Half the time', 'Half the'], ['Doubles your sales', 'Doubles your'], ['Tenfold growth', 'Tenfold'], ['Forty percent less', 'Forty percent'], ['The number one', 'number one']]) assert.deepEqual(numbersIn(text!), found, text);
    });
    it('a number is a claim: every text but those of the program needs a fact for it', async () => {
      const has = async (role: 'headline' | 'cta' | 'note' | 'label' | 'ui', de: string, fact = 'none', more: (r: TestRoot) => void = () => {}, seen: Seen[] = look(mini, () => ({}))) => gather(facts(p(await film(r => { script(r, s => { s.texts.push({ id: 'many', role, fact, text: { de, en: 'many' } }); }); more(r); })), mini, seen).items);
      only(await has('headline', '500\nKunden.'), /^The text "500 Kunden\." holds the number "500", but says that it claims nothing\./, /Write into facts\.md where it comes from, also if it is only an example, and name that fact \(texts\/many\/fact with op\)\. Or say it without a number\.$/);
      for (const role of ['cta', 'note', 'label'] as const) assert.equal((await has(role, 'In zwei Klicks')).length, 1, role); assert.deepEqual(await has('ui', 'In zwei Klicks'), [], 'the program shows its own numbers');
      assert.deepEqual(await has('headline', '500 Kunden.', 'F1'), []); assert.deepEqual(await has('headline', 'Ein Klick.'), []); only(await has('headline', '3 Teams, 49 Akten, 2024'), /holds the numbers "3", "49" and "2024", but/);
      only(await has('headline', 'Ja', 'none', r => script(r, s => { Object.assign(s.lines[1]!, { fact: 'none', text: { de: 'Fünfhundert Kunden.', en: 'Many customers.' } }); })), /^3\.\d s: the line "Fünfhundert Kunden\." holds the number "Fünfhundert"/, /\(lines\/l2\/fact with op\)/);
      only(await has('ui', '500 Kunden.', 'none', undefined, look(mini, () => ({ texts: [text('500 Kunden.', { id: 'many' })] }))), /^0\.0 s: the text "500 Kunden\." holds/);          // set as large as a headline
    });
    it('what the product shows in a photo of the film, the film may say as well', async () => {
      const has = async (de: string, words: string, o: { product?: boolean; en?: string; shown?: boolean } = {}) => gather(facts(p(await film(r => {
        script(r, s => { s.texts.push({ id: 'many', role: 'headline', fact: 'none', text: { de, en: o.en ?? 'many' } }); }); change<{ assets: object[] }>(file(r, 'assets', 'assets.json'), a => { a.assets.push({ id: 'page', file: 'screen.png', w: 900, h: 560, source: 'a photo', fact: 'none', product: o.product ?? true, words: [{ text: words, at: [] }] }); });
      })), { ...mini, lang: o.en ? 'en' : 'de' }, look(mini, () => ({ things: o.shown === false ? [] : [thing('page')] }))).items).length;
      assert.equal(await has('3 Monate zum Quartalsende.', 'Die Frist beträgt 3 Monate zum Quartalsende.'), 0); assert.equal(await has('Halle 3 steht.', 'Wartungsvertrag Halle 3'), 0); assert.equal(await has('3 Monate zum Quartalsende.', '3 Monate', { en: '3 months to quarter end.' }), 0, 'the photo speaks only one language');
      assert.equal(await has('3 Kunden.', 'Halle 3, 3 Monate'), 1, 'another three'); assert.equal(await has('500', '500 Kunden'), 1, 'a number alone says nothing'); assert.equal(await has('3 Monate.', '3 Monate', { shown: false }), 1); assert.equal(await has('3 Monate.', '3 Monate', { product: false }), 1, 'only the product shows examples'); assert.equal(await has('3 Monate, 500 Kunden.', '3 Monate'), 1, 'every number needs it');
    });
    it('of a picture that somebody put in by hand nobody knows what it says', async () => {
      const at = async (o: object, shown = true) => gather(facts(p(await film(r => change<{ assets: object[] }>(file(r, 'assets', 'assets.json'), a => { a.assets.push({ id: 'haus', file: 'screen.png', w: 900, h: 560, source: 'made by hand', ...o }); }))), mini, look(mini, t => ({ things: shown && t >= 1.2 ? [thing('haus')] : [] }))).items);
      only(await at({}), /^1\.2 s: the picture "haus" was put in by hand and names no fact, so nobody knows what it says\./, /Look at it\. Words and numbers in it are claims: write "fact": "F1" beside it in assets\/assets\.json \(several as a list\)\. A picture that says nothing gets "none"\.$/);
      assert.deepEqual(await at({ fact: 'none' }), []); assert.deepEqual(await at({ fact: ['F1', 'F2'] }), []); assert.deepEqual(await at({}, false), [], 'nobody sees it'); assert.deepEqual(await at({ words: [] }), [], 'shoot has looked for words and found none');
      only(await at({ fact: 'F9' }), /the picture "haus" names the fact F9, which is not in facts\.md\./, /Add F9 to facts\.md with its source, or correct "fact" in assets\/assets\.json\.$/);
    });

    it('the address of the sample brand is none for another brand', async () => {
      const r = await film(), own = join(r.root, 'brand', 'brand.json'), at = () => facts(p(r), mini, look(mini, t => ({ texts: t >= 2 ? [text('mustermarke.example', { id: 'brand.url' })] : [] })));
      change<{ id: string }>(own, k => { k.id = 'own'; }); writeFileSync(file(r, 'brief.md'), readFile(file(r, 'brief.md')).replace('brand: muster', 'brand: own')); mkdirSync(join(r.root, 'brands'), { recursive: true }); writeFileSync(join(r.root, 'brands', 'muster.json'), readFile(own)); fine(at());
      change<{ name: string }>(own, k => { k.name = 'Wir'; }); const x = at(); assert.equal(x.found, 'the address of the sample brand'); names({ items: gather(x.items) }, /^2\.0 s: the address "[^"]+" is the one of the sample brand\./, /brand\/brand\.json: copy\.url\./);
      change<{ copy: { url: string } }>(own, k => { k.copy.url = 'wir.example'; }); fine(at());
    });

    it('words in a photo are said by the film as well', async () => {
      const words = ['Lokal', 'Offenes Sprachmodell', 'Drei', 'Vier', 'Fünf'].map(text => ({ text, at: [] })), photo = (id: string, o: object) => ({ id, file: 'screen.png', w: 900, h: 560, source: 'a photo', words, ...o });
      const r = await film(r => change<{ assets: object[] }>(file(r, 'assets', 'assets.json'), a => { a.assets.push(photo('good', { fact: ['F1', 'F2'] }), photo('nothing', { fact: 'none' }), photo('silent', {}), photo('wrong', { fact: ['F1', 'F9'] }), photo('unused', {}), photo('part', {})); }));
      const at = () => facts(p(r), mini, look(mini, t => ({ things: [thing('good'), thing('nothing'), ...(t >= 1.2 ? [thing('silent')] : []), ...(t >= 2 ? [thing('wrong')] : [])] }))), x = at();
      assert.equal(x.items.length, 2, JSON.stringify(x.items, null, 1)); assert.match(x.found, /^2 of \d+ without a fact$/);
      names({ items: gather(x.items) }, /^1\.2 s: the photo "silent" shows words and names no fact: "Lokal", "Offenes Sprachmodell", "Drei", "Vier" and 1 more\./, /"fact": "F1"/, /assets\/shots\.json/, /"none"/, /"hide"/, /npx studio shoot mini silent/);
      names({ items: gather(x.items) }, /^2\.0 s: the photo "wrong" names the fact F9, which is not in facts\.md\./, /Add F9 to facts\.md/);
      writeFileSync(file(r, 'page.json'), JSON.stringify({ sections: [{ id: 'teil', kind: 'part', props: { picture: 'asset:part' } }] })); assert.equal(at().items.length, 3); names(at(), /the photo "part" shows words/);
      change<{ assets: { id: string; fact?: string }[] }>(file(r, 'assets', 'assets.json'), a => { for (const y of a.assets) if (/silent|wrong|part/.test(y.id)) y.fact = 'none'; }); fine(at()); assert.match(at().found, /^\d+ texts and 5 photos, \d+ of them claim nothing$/);
    });
  });
});

describe('checks: what a person reads', () => {
  it('a long text is cut between two words', () => {
    assert.equal(quote('Kurz und\ngut'), '"Kurz und gut"'); assert.equal(quote('Dieser Satz ist länger als achtundvierzig Zeichen lang.'), '"Dieser Satz ist länger als achtundvierzig …"');
    assert.ok(quote(`a${'\u{1F600}'.repeat(60)}`).isWellFormed());
  });
  const one = (at: number, o: Partial<Finding> = {}): Finding => ({ key: 'a', at, text: `size ${o.size ?? 0}`, fix: 'fix', ...o });
  it('equal ones next to each other are one entry with the worst value', () => {
    assert.deepEqual(gather([one(4.2, { size: 9 }), one(4.1), one(4.3), one(5.5), one(1, { key: 'b', text: 'first' })]), [
      { at: 1, text: '1.0 s: first', fix: 'fix' }, { at: 4.1, text: '4.1 to 4.3 s: size 9', fix: 'fix' }, { at: 5.5, text: '5.5 s: size 0', fix: 'fix' },
    ]);
    assert.deepEqual(gather([{ key: 'x', text: 'no second', fix: 'fix' }]), [{ text: 'No second', fix: 'fix' }]);
  });
  it('after twelve entries only the number follows', () => {
    const list = gather(Array.from({ length: 17 }, (_, i) => one(i)));
    assert.equal(list.length, 13); assert.equal(list[12]!.text, 'and 5 more'); assert.ok(list[12]!.fix);
    assert.equal(gather(Array.from({ length: 12 }, (_, i) => one(i))).length, 12);
  });
});

describe('problems: the place in brief.md', () => {
  const place = (r: TestRoot, line: string) => writeFileSync(file(r, 'brief.md'), readFile(file(r, 'brief.md')).replace(/^place-tall: .*$/m, line));
  const found = (r: TestRoot) => problems(p(r)).filter(x => x.code.startsWith('place-'));
  it('stops at a place that does not exist or belongs to the other format', async () => {
    const r = await film(); assert.deepEqual(found(r), []);
    for (const wrong of ['instagramm', 'website', 'toString']) {
      place(r, `place-tall: ${wrong}`); const [x, ...more] = found(r);
      assert.equal(more.length, 0); assert.equal(x!.code, 'place-unknown'); assert.equal(x!.level, 'stop'); assert.equal(x!.where, 'place-tall');
      assert.match(x!.text, new RegExp(`"${wrong}".*tall.*instagram-reel.*tiktok`)); assert.doesNotMatch(x!.text.slice(x!.text.indexOf('Possible')), /website/);
    }
  });
  it('warns if the film is longer than the place allows', async () => {
    const r = await film(r => { place(r, 'place-tall: instagram-story'); script(r, s => { s.duration = s.scenes[1]!.to = 60; }); });
    assert.deepEqual(found(r), []);
    script(r, s => { s.duration = s.scenes[1]!.to = 64.5; });
    const [x] = found(r); assert.equal(x!.code, 'place-length'); assert.equal(x!.level, 'warn'); assert.match(x!.text, /64\.5 s.*instagram-story.*60 s/);
  });
});
