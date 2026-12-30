import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { FilmError } from '../engine/error.ts';
import { bezier, clamp, out, pr, ratio, rgb, rnd, spring } from '../engine/math.ts';
import { PRESETS } from '../engine/presets.ts';
import { guessWords, resolveFilm } from '../engine/resolve.ts';
import type { Edit, Film, Lang, Script } from '../engine/types.ts';
import { colorsOf, parseCue, wordIndex, wordsOf, wordsWithSigns } from '../engine/words.ts';
import { readProject } from '../project/read.ts';
import { makeRoot, type TestRoot } from './helpers.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

describe('engine: words', () => {
  it('splits like the voice does', () => {
    assert.deepEqual(wordsOf('Eigenes Haus  – oder\neigener Server.'), ['Eigenes', 'Haus', 'oder', 'eigener', 'Server.']);
    assert.deepEqual(wordsOf('Excel-Listen, 38 €!'), ['Excel-Listen,', '38']);
  });
  it('a sign that stands alone is shown with the word before it', () => {
    assert.deepEqual(wordsWithSigns('Nur 49,90 € im Monat – für 100 %!'), ['Nur', '49,90 €', 'im', 'Monat –', 'für', '100 %!']);
    assert.deepEqual(wordsWithSigns('– Fragen  &\nAntworten'), ['– Fragen &', 'Antworten']); assert.deepEqual(wordsWithSigns(' … '), []);
    for (const text of ['Eigenes Haus  – oder\neigener Server.', '„ Für alle “', 'Ja!']) assert.equal(wordsWithSigns(text).length, wordsOf(text).length, text);
  });
  it('finds the word, also its second use, in any spelling', () => {
    const text = 'Das Buch, das ich „Für alle“ meine.';
    assert.equal(wordIndex(text, 'das'), 0); assert.equal(wordIndex(text, 'DAS', 2), 2); assert.equal(wordIndex(text, 'für'), 4); assert.equal(wordIndex(text, 'das', 3), -1);
    assert.equal(wordIndex('Für'.normalize('NFD'), 'für'), 0);
    assert.deepEqual(parseCue('l4:excel-listen#2'), { line: 'l4', word: 'excel-listen', nth: 2 });
    assert.deepEqual(parseCue('l4'), { line: 'l4', word: undefined, nth: 1 });
  });
  it('the colours of a word in a photo: written once if all words of the block have the same', () => {
    const at: [number, number, number, number][] = [[0, 0, 9, 9], [10, 0, 9, 9], [20, 0, 9, 9]], pale: [string, string] = ['#8a97a8', '#ffffff'], marked: [string, string] = ['#101828', '#ffe27a'];
    assert.deepEqual([0, 1, 2].map(i => colorsOf({ text: 'Seite 4 von', at, colors: [pale] }, i)), [pale, pale, pale]);
    assert.deepEqual([0, 1, 2].map(i => colorsOf({ text: 'Seite 4 von', at, colors: [pale, marked, pale] }, i)), [pale, marked, pale]);
    assert.equal(colorsOf({ text: 'Seite 4 von', at }, 1), undefined, 'a photo from before the studio measured it');
  });
  it('how well one colour can be read on another', () => {
    const on = (a: string, b: string) => +ratio(rgb(a), rgb(b)).toFixed(2);
    assert.equal(on('#000000', '#ffffff'), 21); assert.equal(on('#ffffff', '#000000'), 21); assert.equal(on('#767676', '#ffffff'), 4.54); assert.equal(on('#8a97a8', '#ffffff'), 2.97); assert.equal(on('#1450e5', '#1450e5'), 1);
  });
});

describe('engine: movement', () => {
  const ease = [0.16, 1, 0.3, 1] as [number, number, number, number];
  it('presets begin at 0 and end at 1', () => {
    for (const [name, p] of Object.entries(PRESETS)) { near(p.f(0, ease), 0); near(p.f(p.dur + .6, ease), 1, .01); assert.ok(p.dur <= 1.2, name); }
  });
  it('rise uses the easing of the kit', () => {
    near(PRESETS.rise.f(.3, ease), 0.9723, .002);                       // cubic-bezier(.16, 1, .3, 1) at one half
    near(bezier(.5, [0, 0, 1, 1]), .5, 1e-4); near(bezier(.5, [.42, 0, .58, 1]), .5, 1e-4);
    assert.equal(bezier(0, ease), 0); assert.equal(bezier(1, ease), 1);
  });
  it('the same number in, the same number out', () => {
    for (let i = 0; i < 50; i++) { assert.equal(rnd(i), rnd(i)); assert.ok(rnd(i) >= 0 && rnd(i) < 1); }
    assert.equal(pr(5, 0, 10), .5); assert.equal(pr(-1, 0, 1), 0); assert.equal(pr(3, 2, 2), 1); assert.equal(pr(1, 2, 2), 0); assert.equal(clamp(2), 1); assert.equal(out(1), 1);
    assert.ok(Math.max(...Array.from({ length: 200 }, (_, i) => spring(i / 100, 2, 1))) <= 1);
  });
});

describe('engine: the film', () => {
  let r: TestRoot;
  before(async () => { r = await makeRoot(); });
  after(() => r.done());
  const film = (lang: Lang = 'de', change: (s: Script, e: Edit) => void = () => {}): Film => {
    const p = readProject(r.root, 'mini'); change(p.script, p.edit);
    return resolveFilm({ film: 'mini', script: p.script, edit: p.edit, timing: p.timing[lang]!, brand: p.brand, assets: p.assets, urlOf: (kind, f) => `/${kind}/${f.split(/[\\/]/).at(-1)}` }, lang);
  };

  it('a cue is the second in which the word is spoken', () => {
    const f = film();
    near(f.cues.place!, .3); near(f.cues.ask!, 3.3 + .35);               // l2 starts at 3.3, "Frage" is its second word
    near(f.moves['s02.ask']!.at, 3.65 - .1); near(film('en').cues.ask!, 3.65);
    assert.deepEqual(f.lines[1]!.words.map(w => w.text), ['Per', 'Frage', 'durchsuchbar.']);
    assert.deepEqual(film('de', s => { s.lines[1]!.text.de = 'Per Frage – für 49 €.'; }).lines[1]!.words.map(w => w.text), ['Per', 'Frage –', 'für', '49 €.'], 'the captions would lose the price otherwise');
  });
  it('a movement follows its word, a movement with a second stays', () => {
    const f = film('de', (_, e) => { e.starts[1]!.t = .8; });
    near(f.moves['s02.ask']!.at, 4.05); near(f.moves['s02.field']!.at, 3.1);
  });
  it('the second use of a word', () => {
    const f = film('de', s => { s.lines[0]!.text.de = 'Ort an Ort Ort.'; s.cues[0]!.at.de = 'l1:ort#2'; });
    near(f.cues.place!, .3 + 2 * .35);
  });
  it('movements never start before their scene', () => {
    near(film('de', (_, e) => { e.moves[4]!.off = -2; }).moves['s02.ask']!.at, 3);
  });
  it('every and count make single sounds', () => {
    const type = film().effects.filter(e => e.kind === 'type');
    assert.equal(type.length, 13); near(type[0]!.at, 3.5); near(type[12]!.at, 3.5 + 12 * .0625);
    assert.equal(new Set(film().effects.map(e => e.id)).size, film().effects.length);
  });
  it('brand texts, colours and addresses are there', () => {
    const f = film();
    assert.deepEqual(f.texts['brand.cta'], { text: 'Kostenloses Erstgespräch', role: 'cta', fact: 'brand' });
    assert.equal(f.colors.night, '#0a1020'); assert.equal(f.assets.screen!.url, '/asset/screen.png'); assert.match(f.brand.logo.mark, /^\/brand\//); assert.match(f.brand.fonts.body.files[0]!.url, /^\/brand\//);
    near(f.scenes[1]!.still, 5.5); assert.ok(f.moves['s01.place']!.end > f.duration);
    assert.deepEqual(JSON.parse(JSON.stringify(f)), f);                  // travels to the browser as JSON
  });
  it('a line without a recording gets estimated times', () => {
    const p = readProject(r.root, 'mini');
    const f = resolveFilm({ film: 'mini', script: p.script, edit: p.edit, timing: null, brand: p.brand, assets: [], urlOf: (_, x) => x }, 'de');
    assert.ok(f.lines.every(l => l.guess && l.dur > .5 && l.dur < 4 && l.words.length > 1));
    const g = guessWords('Wo steht das?'); assert.ok(g.words[1]![0] > g.words[0]![1] && g.dur === g.words[2]![1]);
  });
  it('says which cue has no word', () => {
    assert.throws(() => film('de', s => { s.cues[0]!.at.de = 'l1:nie'; }), (e: FilmError) => e.code === 'cue-no-word' && e.where === 'place' && /l1:nie/.test(e.message));
  });
});
