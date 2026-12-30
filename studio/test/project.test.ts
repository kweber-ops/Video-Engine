import assert from 'node:assert/strict';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { after, before, describe, it, test } from 'node:test';
import type { Edit, Script, Timing } from '../engine/types.ts';
import { houseBrand, leftOver, readBrand } from '../project/brand.ts';
import { toText } from '../project/json.ts';
import { filmFor } from '../project/film.ts';
import { newFilm } from '../project/new.ts';
import { filmDir, findRoot, inside, listFilms, STUDIO_DIR, StudioError } from '../project/paths.ts';
import { factPrint, linePrint, planPrint, print, printFile, sourcePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { parseFacts, readProject, VOICES } from '../project/read.ts';
import { guarded, sceneIssues } from '../project/scene-code.ts';
import { change, makeRoot, readFile, type TestRoot } from './helpers.ts';
import { hintsFor, VOICE_LIST, withNames } from '../voice/voices.ts';

describe('project: reading', () => {
  let r: TestRoot;
  before(async () => { r = await makeRoot(); });
  after(() => r.done());

  it('reads a film in a folder with spaces and umlauts', () => {
    assert.match(r.root, /Eva Müller.Meine Filme/);
    const p = readProject(r.root, 'mini');
    assert.equal(p.script.scenes.length, 2);
    // The brief of this film is an old one. It still says "languages" and "length", which nothing ever followed: script.json decides about both.
    const { body, ...head } = p.brief; assert.deepEqual(head, { product: 'Mini', brand: 'muster', places: { tall: 'instagram-reel', wide: 'website' }, voice: {} }); assert.match(readFile(join(p.dir, 'brief.md')), /^languages: .*\nlength: /m); assert.match(body, /^A film of six seconds/);
    assert.deepEqual(p.facts.map(f => f.id), ['F1', 'F2']);
    assert.match(p.facts[0]!.source, /docs\/facts/);
    for (const a of p.assets) assert.ok(existsSync(join(p.dir, 'assets', a.file)));
    assert.equal(p.brand.colors.primary, '#1450e5');
    assert.equal(p.brand.colors['dark.background'], '#0a1020');
    for (const f of [p.brand.logo.mark, ...p.brand.fonts.display.files.map(x => x.url)]) assert.ok(existsSync(f), f);
    assert.deepEqual(listFilms(r.root), [{ id: 'mini', title: 'Mini' }]);
    assert.equal(findRoot(join(p.dir, 'scenes')), r.root);
  });

  it('names the broken file and line', async () => {
    const q = await makeRoot(), file = join(q.dir, 'edit.json');
    writeFileSync(file, readFile(file).replace('"holds": []', '"holds": [],,'));
    assert.throws(() => readProject(q.root, 'mini'), (e: StudioError) => e.code === 'bad-json' && /edit\.json/.test(e.message) && /line \d\d/.test(e.message) && /back from git/.test(e.fix ?? ''));
    await q.done();
  });

  it('a file without one of its lists opens, and the rules can still judge it', async () => {
    const broken = await makeRoot(), { holds, starts, music, ...edit } = JSON.parse(readFileSync(join(broken.dir, 'edit.json'), 'utf8'));
    writeFileSync(join(broken.dir, 'edit.json'), JSON.stringify(edit));
    const q = readProject(broken.root, 'mini');
    assert.deepEqual([q.edit.holds, q.edit.starts, q.edit.music], [[], [], { chords: [], sections: [] }]);
    assert.ok(problems(q).some(x => x.code === 'line-no-start'));
    await broken.done();
  });

  it('refuses names that leave the folder', () => {
    for (const bad of ['../x', 'a/b', '', 'Ä', '.git', 'x\\y', 'x'.repeat(61)]) assert.throws(() => filmDir(r.root, bad), (e: StudioError) => e.code === 'bad-name');
    assert.throws(() => readProject(r.root, 'nix'), (e: StudioError) => e.code === 'no-film' && /studio new nix/.test(e.fix!));
    assert.ok(inside(r.dir, join(r.dir, 'assets', 'a.png')));
    assert.ok(!inside(r.dir, join(r.dir, '..', 'x')));
    assert.ok(!inside(r.dir, r.dir + '-other'));
  });

  it('reads facts in the forms people write them', () => {
    const f = parseFacts('# Facts\n- F1: a: b | source: x | y\n* **F2**: c | Quelle: z\n- not a fact\n');
    assert.deepEqual(f, [{ id: 'F1', text: 'a: b', source: 'x | y' }, { id: 'F2', text: 'c', source: 'z' }]);
  });
});

describe('project: files and fingerprints', () => {
  it('the print ignores formatting', () => {
    assert.equal(print({ a: 1, b: [2, { d: 1, c: 2 }] }), print({ b: [2, { c: 2, d: 1 }], a: 1 }));
    assert.notEqual(print([1, 2]), print([2, 1]));
    assert.match(print({}), /^[0-9a-f]{16}$/);
  });

  it('list items stay on one line, and nothing is lost', () => {
    assert.ok(toText({ moves: [{ id: 's01.a', t: 1 }] }).includes('\n    { "id": "s01.a", "t": 1 }\n'));
    const data = { a: [], b: {}, c: [[1, 2], [3]], d: 'ä"\n', e: { f: { g: [{ h: 1 }] } }, i: null };
    assert.deepEqual(JSON.parse(toText(data)), data);
    assert.ok(toText(data).endsWith('}\n'));
  });

  it('the files of the test film already have this form', async () => {
    const r = await makeRoot();
    for (const f of ['script.json', 'edit.json', 'assets/assets.json']) { const s = readFile(join(r.dir, f)); assert.equal(toText(JSON.parse(s)), s, f); }
    await r.done();
  });

  it('each print changes with its own things only', async () => {
    const r = await makeRoot(), first = readProject(r.root, 'mini');
    const all = async (p = readProject(r.root, 'mini')) => ({ plan: planPrint(p), fact: factPrint(p.facts[0]!), line: linePrint(p, 'l1', 'de'), tall: await sourcePrint(p, 'de', 'tall'), wide: await sourcePrint(p, 'de', 'wide'), en: await sourcePrint(p, 'en', 'tall') });
    const a = await all(first);
    assert.deepEqual(await all(), a);
    change<Script>(join(r.dir, 'script.json'), s => { s.texts[0]!.text.de = 'Neu'; s.scenes[0]!.name = 'anders'; });
    const b = await all();
    assert.equal(b.plan, a.plan); assert.equal(b.line, a.line); assert.notEqual(b.tall, a.tall);
    change<Edit>(join(r.dir, 'edit.json'), e => { e.moves[0]!.tall.x++; });
    const c = await all();
    assert.notEqual(c.tall, b.tall); assert.equal(c.wide, b.wide);
    change<Script>(join(r.dir, 'script.json'), s => { s.lines[0]!.say = { de: 'Alles an einem Ohrt.' }; });
    const d = await all();
    assert.notEqual(d.line, c.line); assert.equal(d.plan, a.plan); assert.equal(d.en, c.en);
    change<Script>(join(r.dir, 'script.json'), s => { s.scenes[0]!.to = 2.5; s.scenes[1]!.from = 2.5; });
    assert.notEqual((await all()).plan, a.plan);
    writeFileSync(join(r.dir, 'scenes', 's01.js'), readFile(join(r.dir, 'scenes', 's01.js')) + '\n');
    const e = await all(); assert.notEqual(e.tall, d.tall);
    writeFileSync(join(r.dir, 'brief.md'), readFile(join(r.dir, 'brief.md')).replace('place-tall: instagram-reel', 'place-tall: tiktok'));    // other buttons lie over the picture there, so the checks from before say nothing
    const f = await all(); assert.notEqual(f.tall, e.tall); assert.notEqual(f.en, e.en); assert.equal(f.wide, e.wide); assert.equal(f.plan, e.plan);
    await r.done();
  });

  // Otherwise the studio page would refuse a film that an assistant has exported: on Windows the two may write the same folder as c:\\Filme and C:\\Filme.
  it('the print of a film does not know in which folder it lies', async () => {
    const r = await makeRoot(), two = await makeRoot(), of = (root: string) => sourcePrint(readProject(root, 'mini'), 'de', 'tall'), own = await of(r.root);
    assert.equal(await of(two.root), own); if (process.platform === 'win32') for (const letter of [r.root[0]!.toLowerCase(), r.root[0]!.toUpperCase()]) assert.equal(await of(letter + r.root.slice(1)), own, letter);
    await r.done(); await two.done();
  });

  it('two files of a brand kit with the same name both count', async () => {
    const r = await makeRoot(), of = () => sourcePrint(readProject(r.root, 'mini'), 'de', 'tall'), file = (dir: string) => join(r.root, 'brand', dir, 'zeichen.svg');
    for (const dir of ['hell', 'dunkel']) { mkdirSync(join(r.root, 'brand', dir)); writeFileSync(file(dir), `<svg xmlns="http://www.w3.org/2000/svg"><title>${dir}</title></svg>`); }
    change<{ logo: { mark: string; markOnDark: string } }>(join(r.root, 'brand', 'brand.json'), k => { k.logo.mark = 'hell/zeichen.svg'; k.logo.markOnDark = 'dunkel/zeichen.svg'; });
    const all = [await of()]; for (const dir of ['hell', 'dunkel']) { writeFileSync(file(dir), '<svg xmlns="http://www.w3.org/2000/svg"/>'); all.push(await of()); }
    assert.equal(new Set(all).size, 3); await r.done();
  });

  it('what the scenes share counts like a scene', async () => {
    const r = await makeRoot(), file = join(r.dir, 'scenes', 'shared.js'), film = () => readProject(r.root, 'mini'), of = () => sourcePrint(film(), 'de', 'tall'), share = (code: string) => writeFileSync(file, `export default { id: 'shared', draw(t, k) {\n${code}\n} };\n`), prints = [await of()];
    for (const code of ['return { wide: 1 };', 'return { wide: 2 };']) { share(code); prints.push(await of()); } assert.equal(new Set(prints).size, 3); assert.equal(film().scenes.shared, file);
    share('return { wide: Math.random() };'); assert.deepEqual(sceneIssues(film()).map(x => [x.code, x.where]), [['scene-impure', 'shared.js:2']]); await r.done();
  });

  // Some editors on Windows end a line with two signs. With the next checkout git writes one again, and the film would have to be exported and approved once more.
  it('the line ends of a text file do not count, those of a picture do', async () => {
    const r = await makeRoot(), of = () => sourcePrint(readProject(r.root, 'mini'), 'de', 'tall'), before = await of(), logo = readBrand(r.root, 'muster').logo.mark, texts = [join(r.dir, 'scenes', 's01.js'), logo], prints = await Promise.all(texts.map(printFile));
    for (const f of texts) { const text = readFile(f); assert.ok(text.includes('\n') && !text.includes('\r')); writeFileSync(f, text.replaceAll('\n', '\r\n')); }
    assert.equal(await of(), before); assert.deepEqual(await Promise.all(texts.map(printFile)), prints);
    for (const [name, same] of [['a.json', true], ['a.md', true], ['a.png', false], ['a.wav', false]] as const) { const f = join(r.dir, name); writeFileSync(f, 'a\nb'); const one = await printFile(f); writeFileSync(f, 'a\r\nb'); assert.equal(await printFile(f) === one, same, name); }
    await r.done();
  });
});

// Node 22, and 24 before 24.15, read the path wrongly on Windows when they copy a whole folder: "Eva Müller" becomes "Eva MÃ¼ller". With a filter they copy file by file and do it right.
it('project: a new film gets its scenes and pictures in a folder with an ü, also from a Node on Windows that copies wrongly', async () => {
  const r = await makeRoot('empty'), real = fs.cpSync, wrong = (path: string | URL) => Buffer.from(String(path)).toString('latin1');
  fs.cpSync = ((from, to, o) => real(from, o?.recursive && !o.filter ? wrong(to) : to, o)) as typeof fs.cpSync; syncBuiltinESMExports();
  try { newFilm(r.root, 'neu'); } finally { fs.cpSync = real; syncBuiltinESMExports(); }
  const files = (dir: string, part: string) => readdirSync(join(dir, part)).sort(), starter = join(STUDIO_DIR, 'starter');
  for (const part of ['scenes', 'assets']) assert.deepEqual(files(filmDir(r.root, 'neu'), part), files(starter, part), part);
  await r.done();
});

describe('project: rules', () => {
  it('a correct film has no problems', async () => {
    const r = await makeRoot();
    assert.deepEqual(problems(readProject(r.root, 'mini'), { voice: true }), []);
    await r.done();
  });

  const S = 'script.json', E = 'edit.json', T = 'timing.de.json';
  const mistakes: [string, string, RegExp, string, (d: never) => void][] = [
    ['a gap between scenes', 'scene-gap', /s02.*3 s.*s01.*2\.5 s/, S, (d: Script) => { d.scenes[0]!.to = 2.5; d.scenes[0]!.still = 2; }],
    ['a change between two beats', 'scene-off-beat', /3\.1 s.*3 s/, S, (d: Script) => { d.scenes[0]!.to = 3.1; d.scenes[1]!.from = 3.1; }],
    ['a word that nobody says', 'cue-no-word', /place.*wort.*l1.*de/, S, (d: Script) => { d.cues[0]!.at.de = 'l1:wort'; }],
    ['a cue without a word in one language', 'cue-no-word', /en/, S, (d: Script) => { delete d.cues[0]!.at.en; }],
    ['a spelling with another number of words', 'say-words', /l1.*4.*3/, S, (d: Script) => { d.lines[0]!.say = { de: 'Alles aneinem Ort.' }; }],
    ['a line without one language', 'lang-missing', /l1.*en/, S, (d: Script) => { delete d.lines[0]!.text.en; }],
    ['an unknown fact', 'fact-unknown', /F9/, S, (d: Script) => { d.texts[0]!.fact = 'F9'; }],
    ['a movement in a scene that is not there', 'scene-unknown', /s09/, E, (d: Edit) => { d.moves[0]!.id = 's09.screen'; }],
    ['a movement with two starts', 'move-start', /s01\.place/, E, (d: Edit) => { d.moves[1]!.t = 1; }],
    ['a movement without a start', 'move-start', /s01\.screen/, E, (d: Edit) => { delete d.moves[0]!.t; }],
    ['a cue that does not exist', 'cue-unknown', /nope/, E, (d: Edit) => { d.moves[1]!.cue = 'nope'; }],
    ['a colour outside the kit', 'color-unknown', /gold.*primary/, E, (d: Edit) => { d.colors.accent = 'gold'; }],
    ['a line without a start', 'line-no-start', /l2/, E, (d: Edit) => { d.starts.pop(); }],
    ['an id that is there twice', 'id-twice', /s01\.screen/, E, (d: Edit) => { d.moves.push({ ...d.moves[0]! }); }],
    ['a place without a number', 'edit-value', /tall\/x/, E, (d: Edit) => { (d.moves[0]!.tall as { x: unknown }).x = null; }],
    ['an unknown sound', 'edit-value', /bang.*hit/, E, (d: Edit) => { (d.effects[0] as { kind: string }).kind = 'bang'; }],
    ['a line that is not recorded', 'line-missing', /l2.*studio voice mini/, T, (d: Timing) => { delete d.lines.l2; }],
    ['a line that was rewritten after recording', 'line-changed', /l2.*record it again/, S, (d: Script) => { d.lines[1]!.text.de = 'Per Frage auffindbar.'; }],
    ['a line that is too long for its scene', 'line-too-long', /l1.*0\.3 s/, T, (d: Timing) => { d.lines.l1!.dur = 3; }],
  ];
  for (const [name, code, text, file, edit] of mistakes) it(`finds ${name}`, async () => {
    const r = await makeRoot();
    change(join(r.dir, file), edit as (d: unknown) => void);
    const found = problems(readProject(r.root, 'mini'), { voice: code.startsWith('line-') });
    assert.deepEqual([...new Set(found.map(x => x.code))], [code], JSON.stringify(found, null, 1));
    assert.match(found.map(x => x.text).join('\n'), text);
    await r.done();
  });

  it('refuses values that the voice, the mixer or the engine cannot work with', async () => {
    const r = await makeRoot(), p = readProject(r.root, 'mini'), move = (e: Edit) => e.moves[0]!, sound = (e: Edit) => e.effects[0]!;
    const bad: [string, RegExp, (s: Script, e: Edit) => void][] = [
      ['plan-value', /200 s long.*at most 180 s/i, s => { s.duration = 200; s.scenes[1]!.to = 200; }], ['plan-value', /languages.*"de" twice/, s => { s.languages.push('de'); }],
      ...[0, -2, 100].map((v): [string, RegExp, (s: Script) => void] => ['plan-value', new RegExp(`l1.*speed ${v} in "de".*0\\.5 and 2`), s => { s.lines[0]!.speed = { de: v }; }]),
      ['edit-value', /s01\.screen.*tall\/o is 5\..*0 and 1/, (_, e) => { move(e).tall.o = 5; }], ['edit-value', /wide\/s is -1\..*0 and 20/, (_, e) => { move(e).wide.s = -1; }], ['edit-value', /tall\/x is 90000\./, (_, e) => { move(e).tall.x = 90000; }],
      ['edit-value', /s01\.screen.*ends at 0\.02 s, before it starts at 0\.05 s/, (_, e) => { move(e).until = .02; }], ['edit-value', /s01\.screen.*t is -80\./, (_, e) => { move(e).t = -80; }], ['edit-value', /s01\.place.*off is 99\./, (_, e) => { e.moves[1]!.off = 99; }],
      ...[-1, 900].map((v): [string, RegExp, (s: Script, e: Edit) => void] => ['edit-value', new RegExp(`s01\\.hit.*gain is ${v}\\..*0 and 4`), (_, e) => { sound(e).gain = v; }]),
      ['edit-value', /pan is 3\..*-1 and 1/, (_, e) => { sound(e).pan = 3; }], ['edit-value', /note is 60\..*-24 and 24/, (_, e) => { sound(e).note = 60; }], ['edit-value', /s01\.hit.*before the film/, (_, e) => { sound(e).t = -5; }],
      ...[-1, 2.5, 3_000_000].map((v): [string, RegExp, (s: Script, e: Edit) => void] => ['edit-value', new RegExp(`s02\\.typing.*count is ${v}\\..*whole number between 1 and 200`), (_, e) => { e.effects[2]!.count = v; }]),
      ...[0, -1].map((v): [string, RegExp, (s: Script, e: Edit) => void] => ['edit-value', new RegExp(`s02\\.typing.*every is ${v}\\.`), (_, e) => { e.effects[2]!.every = v; }]), ['edit-value', /s02\.typing.*"every"/, (_, e) => { delete e.effects[2]!.every; }],
      ...(['voice', 'music', 'effects'] as const).flatMap(k => [-.01, 1.51].map((v): [string, RegExp, (s: Script, e: Edit) => void] => ['edit-value', new RegExp(`volume of ${k}.*between 0 and 1\\.5`), (_, e) => { e.volume[k] = v; }])),
      ['edit-value', /chord without notes/, (_, e) => { e.music.chords.push([]); }], ['edit-value', /note.*is 200\..*12 and 108/, (_, e) => { e.music.chords[0]!.push(200); }], ['edit-value', /music of s01.*cut is 5\..*20 and 20000/, (_, e) => { e.music.sections[0]!.cut = 5; }],
      ['edit-value', /l2.*before its scene/, (_, e) => { e.starts[1]!.t = -.2; }], ['edit-value', /l2.*3 s after the start of s02, which lasts 3 s/, (_, e) => { e.starts[1]!.t = 3; }],
      ['plan-value', /product.*second 9.*0 to 6 s/, s => { s.productBy = 9; }], ['edit-value', /s02\.read.*ends 4 s after.*lasts only 3 s/, (_, e) => { e.holds.push({ id: 's02.read', from: 2, to: 4, why: 'x' }); }],
      ['edit-value', /s02\.read.*ends at 1 s.*starts at 2 s/, (_, e) => { e.holds.push({ id: 's02.read', from: 2, to: 1, why: 'x' }); }], ['edit-value', /s02\.read.*from is -1\./, (_, e) => { e.holds.push({ id: 's02.read', from: -1, to: 1, why: 'x' }); }],
    ];
    for (const [code, text, spoil] of bad) {
      const { script, edit } = structuredClone({ script: p.script, edit: p.edit }); spoil(script, edit);
      const found = problems({ ...p, script, edit }).filter(x => x.level === 'stop'), said = `${text}: ${JSON.stringify(found.map(x => [x.code, x.text]))}`;
      assert.equal(found.length, 1, said); assert.equal(found[0]!.code, code, said); assert.match(found[0]!.text, text);
    }
    for (const v of [0, 1.5]) assert.deepEqual(problems({ ...p, edit: { ...p.edit, volume: { voice: v, music: v, effects: v } } }), [], `a volume of ${v} is still possible`);
    await r.done();
  });

  // Otherwise the way around check 1 would be one number, and the person who approves the plan would not hear of it.
  it('a product that comes late stops nothing, but it is said', async () => {
    const r = await makeRoot(), p = readProject(r.root, 'mini'), by = (productBy: number) => problems({ ...p, script: { ...p.script, productBy } });
    assert.deepEqual(by(5), []); const [late, ...more] = by(5.1); assert.deepEqual([late?.code, late?.where, late?.level, more], ['product-late', 'productBy', 'warn', []]);
    assert.match(late!.text, /^The product has to be visible only by second 5\.1\. .*first seconds.*productBy.*say.*person who approves the plan/); await r.done();
  });

  it('says what each way out of a line that is too long costs', async () => {
    const r = await makeRoot(); change<Timing>(join(r.dir, T), d => { d.lines.l1!.dur = 3; });
    const { text } = problems(readProject(r.root, 'mini'), { voice: true, lang: 'de' }).find(x => x.code === 'line-too-long')!;
    assert.match(text, /^Line l1 is 0\.3 s too long for s01 \(de\)\. Make the text shorter or start it earlier\. .*longer scene.*moves everything after it.*stills are drawn again.*approves the plan and the stills/); assert.doesNotMatch(text, /stays as it is/); await r.done();
  });

  it('says when a movement or a sound waits for a moment after its scene', async () => {
    const r = await makeRoot(), p = readProject(r.root, 'mini'), { edit } = structuredClone({ edit: p.edit });
    edit.moves[2]!.t = 3; edit.effects[1]!.t = 3.5;                                      // s01 lasts 3 s
    assert.deepEqual(problems({ ...p, edit }).map(x => [x.code, x.where, x.level]), [['after-scene', 's01.contracts', 'warn'], ['after-scene', 's01.pop', 'warn']]);
    edit.moves[2]!.t = 2.9; edit.effects[1]!.t = 3; assert.deepEqual(problems({ ...p, edit }), [], 'a riser ends exactly on the cut');
    await r.done();
  });

  it('a scene without music is named, because nobody sees it', async () => {
    const r = await makeRoot(), p = readProject(r.root, 'mini'), music = (change: (list: Edit['music']['sections']) => Edit['music']['sections']) => problems({ ...p, edit: { ...p.edit, music: { ...p.edit.music, sections: change(p.edit.music.sections) } } }).filter(x => x.code === 'scene-quiet');
    assert.deepEqual(music(l => l), []); const [x, ...more] = music(l => l.slice(0, 1)); assert.deepEqual([x?.where, x?.level, more], ['s02', 'warn', []]); assert.match(x!.text, /^The music stops in s02 ".+", because music\/sections has no entry for it\. Add one with op, without layers if it has to be silent there\.$/);
    assert.deepEqual(music(l => [l[0]!, { ...l[1]!, layers: [] }]), [], 'silent on purpose'); assert.deepEqual(music(() => []), [], 'a film without any music is meant like that'); await r.done();
  });

  it('finds a movement that is over before its word is spoken', async () => {
    const r = await makeRoot(), p = readProject(r.root, 'mini'), { edit } = structuredClone({ edit: p.edit }), place = edit.moves[1]!;       // it waits for the first word, which is spoken at 0.3 s
    place.until = .2; assert.deepEqual(problems({ ...p, edit }), [], 'only the voice can show it');
    const found = problems({ ...p, edit }, { voice: true, lang: 'de' });
    assert.deepEqual(found.map(x => [x.code, x.where, x.level]), [['move-over', 's01.place', 'stop']]); assert.match(found[0]!.text, /"Alles an einem Ort\.".*cue "place".*starts at 0\.25 s.*ends at 0\.2 s.*nobody sees it.*moves\/s01\.place\/until/);
    place.until = 2.9; assert.deepEqual(problems({ ...p, edit }, { voice: true, lang: 'de' }), []);
    await r.done();
  });

  it('finds a fact number that is used twice', async () => {
    const two = await makeRoot(), file = join(two.dir, 'facts.md');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n- F1: Etwas ganz anderes. | source: test\n`);
    const found = problems(readProject(two.root, 'mini')).filter(x => x.code === 'fact-twice');
    assert.deepEqual(found.map(x => [x.where, x.level]), [['F1', 'stop']]);
    await two.done();
  });

  it('finds two lines that speak at once', async () => {
    const r = await makeRoot();
    change<Script>(join(r.dir, S), d => { d.lines[1]!.scene = 's01'; });
    change<Edit>(join(r.dir, E), d => { d.starts[1]!.t = 1; });
    const found = problems(readProject(r.root, 'mini'), { voice: true, lang: 'de' });
    assert.deepEqual(found.map(x => x.code), ['line-overlap']);
    assert.match(found[0]!.text, /l1.*1\.7 s.*l2.*1 s/);
    await r.done();
  });

  it('finds a missing picture and a missing scene file', async () => {
    const r = await makeRoot();
    unlinkSync(join(r.dir, 'assets', 'screen.png')); unlinkSync(join(r.dir, 'scenes', 's02.js'));
    assert.deepEqual(problems(readProject(r.root, 'mini')).map(x => [x.code, x.level]), [['scene-no-file', 'warn'], ['asset-missing', 'stop']]);
    await r.done();
  });
});

// What a scene can reach decides whether a second always gives the same picture, and whether it stays inside of its picture.
describe('project: scene code', () => {
  let r: TestRoot;
  before(async () => { r = await makeRoot(); });
  after(() => r.done());
  const found = (draw: string, first = '') => { writeFileSync(join(r.dir, 'scenes', 's01.js'), `${first}export default { id: 's01', draw(t, k) {\n${draw}\n} };\n`); return sceneIssues(readProject(r.root, 'mini'), ['s01']); };
  /** The names that are refused. */
  const refused = (draw: string, first = '') => found(draw, first).map(x => { assert.equal(x.code, 'scene-impure', x.text); return /line \d+: "(.+?)"/.exec(x.text)![1]!; });

  it('refuses every name that the scene has not declared itself', () => {
    for (const [code, name] of [
      ['top.document;', 'top'], ['parent.fetch("/x");', 'parent'], ['frames[0];', 'frames'], ['location.href = "https://example.org";', 'location'], ['open("https://example.org");', 'open'], ['navigator.sendBeacon("/x");', 'navigator'], ['new Worker("/x.js");', 'Worker'], ['new EventSource("/x");', 'EventSource'], ['eval("1");', 'eval'], ['Function("return 1")();', 'Function'],
      ['Reflect.get(k, "ctx");', 'Reflect'], ['const a = { top };', 'top'], ['k.fill(...frames);', 'frames'], ['typeof window;', 'window'], ['k.ctx[name];', 'name'], ['console.log(t);', 'console'],
      // Declared somewhere else is not declared here.
      ['{ const top = 1; k.icon("x", top); } top.document;', 'top'], ['const own = () => { var parent = 1; return parent; }; parent.fetch(own());', 'parent'], ['for (const open of [1]) k.icon("x", open); open("/x");', 'open'], ['try { k.bar(); } catch (top) { k.icon("x", top); } top.document;', 'top'], ['const own = class frames { x = frames; }; frames[own];', 'frames'],
    ] as const) assert.deepEqual(refused(code), [name], code);
    const [x] = found('\nkk.bg(k.color.paper);'); assert.match(x!.text, /^scenes\/s01\.js, line 3: "kk" is not declared here\. .*\bt, k\b.*Math, Number,.* NaN and Infinity\.$/); assert.equal(x!.where, 's01.js:3'); assert.equal(x!.level, 'stop');
  });

  it('refuses the plain ways from the drawing to the page around it', () => {
    for (const [code, name] of [
      ['k.ctx.canvas.width;', 'canvas'], ['k.ctx?.canvas;', 'canvas'], ["k.ctx['canvas'];", 'canvas'], ['k.ctx[`canvas`];', 'canvas'], ['const { canvas } = k.ctx;', 'canvas'], ['const { canvas: c } = k.ctx;', 'canvas'], ["const { ['canvas']: c } = k.ctx;", 'canvas'], ['let c; ({ canvas: c } = k.ctx);', 'canvas'], ['const own = ({ canvas }) => canvas; own(k.ctx);', 'canvas'],
      ['k.x.ownerDocument;', 'ownerDocument'], ['k.x.defaultView;', 'defaultView'], ['(() => {}).constructor("return this")();', 'constructor'], ['Array.prototype.x = 1;', 'prototype'], ['k.__proto__;', '__proto__'],
    ] as const) assert.deepEqual(refused(code), [name], code);
    assert.match(found('k.ctx.canvas.width;')[0]!.text, /"canvas" leads out of the drawing.*k\.W and k\.H/);
    for (const code of ['const a = import.meta.url;', "import('./x.js');"]) assert.deepEqual(found(code).map(x => x.code), ['scene-import'], code);
    assert.deepEqual(found('', "export * from './x.js';\n").map(x => x.code), ['scene-import'], 'a file that nobody looks at');
  });

  // What stands before the body of a function, or beside `switch`, does not see the names in there. It gets the one of the page.
  it('refuses a name that only seems to be declared', () => {
    for (const code of [
      'const own = (w = top) => { var top; return w; }; own();', 'const own = function (w = top) { for (var top of []) ; return w; }; own();', 'let w; switch (w = top) { default: let top; } w.x;', 'let w; switch (w = top) { case 1: class top {} } w.x;',
    ]) assert.deepEqual(refused(code), ['top'], code);
    assert.deepEqual(found('', "const s = { id: 's01', draw(t, k, w = top) { var top; w.x; } };\n").map(x => x.code), ['scene-impure']);
    assert.deepEqual(refused('const own = (n, size = n) => { var most = size; return most; }; switch (t) { case 0: let up = 1; k.icon("x", up); break; default: up = own(2); }'), [], 'and every honest one is found');
  });

  // JSON, Object and the others are the same for the whole page. Who changes them hears what the page does with them, also with the PIN.
  it('lets a scene use the names that belong to all, but not change them or hand them on', () => {
    for (const [code, name] of [
      ['JSON.stringify = () => "";', 'JSON.stringify'], ["JSON['stringify'] ||= () => '';", 'JSON.stringify'], ['(JSON.stringify) = 1;', 'JSON.stringify'], ['[JSON.stringify] = [() => ""];', 'JSON.stringify'], ['({ a: JSON.stringify } = { a: 1 });', 'JSON.stringify'], ['[...Object.keys] = [];', 'Object.keys'], ['[Array.from = 1] = [];', 'Array.from'], ['for (Object.keys of [1]) ;', 'Object.keys'], ['for (Object.keys in { a: 1 }) ;', 'Object.keys'], ['delete Math.sin;', 'Math.sin'], ['Math.PI++;', 'Math.PI'], ['Error.prepareStackTrace = (e, all) => all;', 'Error.prepareStackTrace'],
      ['JSON = { stringify: () => "" };', 'JSON'], ['[JSON] = [1];', 'JSON'], ['({ JSON } = k);', 'JSON'], ['const j = JSON; j.stringify = 1;', 'JSON'], ['k.pick(JSON, 1).stringify = 1;', 'JSON'], ['(m => m.random())(Math);', 'Math'], ['const own = (m = Math) => m.random(); own();', 'Math'], ['[Math][0].random();', 'Math'], ['const own = { Math }; own.Math.random();', 'Math'], ['(0, Math).random();', 'Math'], ['const own = ({} = Math); own.random();', 'Math'], ['class Own extends Array {}', 'Array'],
      ['Math[t]();', 'Math'], ["Math['ran' + 'dom']();", 'Math'], ["const { ['ran' + 'dom']: r } = Math; r();", 'Math'],
      ['Object.getPrototypeOf([]).map = 1;', 'Object.getPrototypeOf'], ["Object['getOwnPropertyDescriptors'](k.ctx);", 'Object.getOwnPropertyDescriptors'], ['const { getOwnPropertyDescriptor: d } = Object; d(k.ctx, "x");', 'Object.getOwnPropertyDescriptor'], ['Object.defineProperty(k, "x", {});', 'Object.defineProperty'], ['Object.assign([].slice, { call: 1 });', 'Object.assign'],
      // A method is the same for the whole page as well, and React calls some of them in this way. And the kit hands the pictures of the page to drawImage.
      ['({}).hasOwnProperty.call = (props, name) => name;', 'call'], ["[].slice['apply'] ??= 1;", 'apply'], ['const own = [].push; [own.bind] = [1];', 'bind'], ['k.ctx.drawImage = image => image;', 'drawImage'],
      ['class Same { constructor(x) { return x; } } class Own extends Same { call = 1; } new Own([].slice);', 'call'],
      ['k.ctx.__lookupGetter__("canvas");', '__lookupGetter__'], ['[].__defineGetter__("x", () => 1);', '__defineGetter__'],
      ['const own = async () => 1; own();', 'async'], ['class Own { async draw() {} } new Own();', 'async'], ['const own = { async draw() {} }; own.draw();', 'async'],
    ] as const) assert.equal(refused(code)[0], name, code);
    assert.deepEqual(refused('k.bar();', 'await 0;\n'), ['await']); assert.deepEqual(refused('k.bar();', 'for await (const x of []) x;\n'), ['await']);
    assert.match(found('JSON.parse = 1;')[0]!.text, /line 2: "JSON\.parse" belongs to the whole page, not to this scene\. .*const\.$/); assert.match(found('const own = Math; own.sin(t);')[0]!.text, /line 2: "Math" .*Math\.sin\(t\)/); assert.match(found('Object.assign({}, k);')[0]!.text, /line 2: "Object\.assign" .*keys, values, .*\{ \.\.\.a, \.\.\.b \}/);
    assert.deepEqual(refused(`
      const { sin, PI: half } = Math, cos = Math.cos, own = Object.create(null), list = Array(3).fill(0).map(Number).filter(Boolean), { length } = String(t); let max; ({ max } = Math); own.x = cos(half) + max(...list, sin(t), length);
      const all = Object.freeze({ ...own, ...Object.fromEntries(Object.entries({ a: 1 })) }), top = Math.max.apply(null, list), JSON = { parse: 1 }; JSON.parse = 2; k.ctx.fillStyle = 'red'; own.y = [].slice.call(list);
      k.icon(String(all instanceof Map || top === undefined), ['1', '2'].map(parseFloat).every(isFinite) ? -Infinity : NaN);`), []);
  });

  // The code cannot be read for a name that is only put together while the scene runs. So the scene that a browser gets looks at it in that moment.
  it('stops a name that is put together while the scene runs', async () => {
    const run = async (draw: string, first = ''): Promise<unknown> => {
      const { default: scene } = await import(`data:text/javascript,${encodeURIComponent(guarded(`${first}export default { id: 's01', draw(t, k) {\n${draw}\n} } // ende`))}`) as { default: { draw(t: number, k: unknown): unknown } };
      return scene.draw(1, { ctx: { get canvas() { return 'the page'; }, fillStyle: 'blue' } });
    };
    for (const code of [
      "return k.ctx['can' + 'vas'];", "const c = 'canvas'; return k.ctx[c];", 'return k.ctx[`${"can"}vas`];', "return k.ctx?.['can' + 'vas'];", 'for (const n in k.ctx) k.ctx[n];', "const c = 'canvas', { [c]: x } = k.ctx; return x;", "return (({ ['can' + 'vas']: x }) => x)(k.ctx);", "let x; ({ ['can' + 'vas']: x } = k.ctx); return x;",
      "return k.ctx[0, 'can' + 'vas'];", "const list = ['canvas']; return k.ctx[list[t - 1]];", "return k.ctx[['canvas']];", "const c = 'can' + 'vas'; return ({ __proto__: k.ctx, m() { return super[c]; } }).m();", "/* ä😀 */ return k.ctx['can' /* ] */ + 'vas'];",
    ]) await assert.rejects(run(code), /^Error: "canvas" leads out of the drawing/, code);
    for (const [code, name] of [["return (() => {})['constr' + 'uctor']('return 1')();", 'constructor'], ["[]['__pro' + 'to__'].map = 1;", '__proto__'], ["k.ctx['__lookup' + 'Getter__']('x');", '__lookupGetter__'], ["({}).hasOwnProperty['ca' + 'll'] = 1;", 'call'], ["[[].slice['app' + 'ly']] = [1];", 'apply'], ["class Same { constructor(x) { return x; } } class Own extends Same { ['ca' + 'll'] = 1; } new Own([].slice);", 'call']] as const) await assert.rejects(run(code), new RegExp(`^Error: "${name}" `), code);
    await assert.rejects(run("return k.ctx['can' + 'vas'];", 'const $ = 1, $$ = n => n, \\u0024$$ = $$;\n'), /"canvas"/, 'a scene cannot take its place');
    assert.equal(await run('let n = 0; return k.ctx[{ toString: () => (n++ ? "canvas" : "fillStyle") }];'), 'blue', 'the name that was looked at is the one that is used');
    assert.equal(await run("const at = { a: [3, 4] }, n = 'a'; let sum = 0; for (let i = 0; i < 2; i++) sum += at[n][i]; at[n + 1] = sum; at[n + 1]++; const { [n]: [x], ...rest } = at; return [k.ctx['fill' + 'Style'], x, rest.a1, at['a'].length, at[/* , */ n, n + 1], [].slice['ca' + 'll']('ab').length].join();"), 'blue,3,8,2,8,2');
    const e = await run("\nreturn k.ctx['can' + 'vas'];").catch(x => x as Error); assert.match((e as Error).stack!.split('\n')[1]!, /ende.*:3:\d+\)?$/, 'the line in the scene and not the one of the helper');
    const own = "export default { id: 's01', draw(t, k) { k.ctx['fillStyle'] = [1, 2][0]; } };\n"; assert.equal(guarded(own), own, 'where nothing is put together nothing is added');
    assert.equal(guarded('a b'), 'a b', 'the browser says what is wrong with it');
  });

  it('says what the best known names would bring in', () => {
    for (const [code, said] of [
      ['Date.now();', /"Date" brings in the clock\. The picture may depend only on t and k\.$/], ['setTimeout(() => {}, 9);', /"setTimeout" brings in a timer/], ['crypto.randomUUID();', /"crypto" brings in random numbers/], ['fetch("/x");', /"fetch" brings in the network/], ['new Image();', /"Image" brings in a file of its own/], ['document.title;', /"document" brings in the page/],
      // Without a fixed date the first one writes the one of today, and the picture would be another one tomorrow.
      ["new Intl.DateTimeFormat('de').format();", /"Intl" brings in the clock/], ['Temporal.Now.plainDateISO().day;', /"Temporal" brings in the clock/],
    ] as const) { const list = found(code); assert.equal(list.length, 1, code); assert.match(list[0]!.text, said); }
    for (const code of ['Math.random();', "Math['random']();", 'const { random } = Math;', 'let r; ({ random: r } = Math);']) assert.deepEqual(found(code).map(x => /"Math\.random".*k\.rnd\(i\)/.test(x.text)), [true], code);
  });

  it('leaves alone what a scene declares itself, and what only has such a name', () => {
    assert.deepEqual(refused(`
      const { top, parent: [open = 1, ...frames], ...rest } = k.pick({ top: 1, parent: [2] }, { top: 2, parent: [3] }), own = (name, { screen } = rest, ...status) => name + screen + status.length + later(self);
      var self = 2; function later(origin = top) { return history(origin); } function history(x) { return x + event; } let event = 3;
      outer: for (let i = 0; i < frames.length; i++) for (const document of frames) { if (document > i) continue outer; switch (i) { case 1: let closed = document; k.icon('x', closed); break outer; } }
      try { k.bar(); } catch ({ message }) { throw new Error(message ?? undefined); }
      class Dot { #window = 1; static name = 'x'; constructor(length) { this.at = length; } get window() { return this.#window; } } const dot = new Dot(1), all = new Map([['a', new Set([dot])]]);
      k.pick({ window: dot.window, location: 1, canvas: 2, random: 3 }, own).location; k.Date; k.random; const { random } = { random: 1 };
      k.fill(open, Math.round(random), Number(1), parseInt('1'), parseFloat('1'), JSON.stringify(Object.keys(rest)), String(isNaN(NaN) || isFinite(Infinity)), Boolean(all), Array.from({ length: 2 }, (_, i) => i));`), []);
    assert.deepEqual(refused('k.fill(0, 0, top, SIZE, 0, k.color.ink);', 'const top = 1, SIZE = top;\n'), []);
  });

  it('the starter, the patterns and the test film keep the rule', () => {
    const files = ['starter/scenes', 'patterns', 'test/fixtures/mini/scenes'].flatMap(d => readdirSync(join(STUDIO_DIR, d)).filter(f => f.endsWith('.js')).map(f => join(STUDIO_DIR, d, f)));
    assert.ok(files.length > 9, String(files.length));
    for (const f of files) { const id = /\bid: '(\w+)'/.exec(readFile(f))![1]!; assert.deepEqual(sceneIssues({ ...readProject(r.root, 'mini'), scenes: { [id]: f } }), [], f); }
  });
});

it('project: tests leave nothing behind', async () => {
  const r = await makeRoot('empty'), base = join(r.root, '..', '..');
  assert.ok(statSync(base).isDirectory()); assert.deepEqual(readdirSync(join(r.root, 'projects')), []);
  await r.done();
  assert.ok(!existsSync(base));
});

describe('project: brand kits', () => {
  type Font = { family: unknown; file?: string; files?: { file: string; weight: unknown }[]; weight?: unknown; letterSpacingEm?: unknown };
  type Kit = { id: string; colors: Record<string, unknown>; fonts: Record<'display' | 'body' | 'logo', Font>; logo: { mark: string; markOnDark: string; appIcon?: string }; shape: Record<string, unknown>; rules: Record<string, unknown> };
  let r: TestRoot; const kit = () => join(r.root, 'brands', 'kunde.json');
  /** The kit of a customer as the message for a missing kit says it: a copy of ours. borrow: it uses our fonts and our logo. */
  const make = (edit: (k: Kit) => void = () => {}, borrow = true) => {
    mkdirSync(join(r.root, 'brands'), { recursive: true }); writeFileSync(kit(), readFile(join(r.root, 'brand', 'brand.json')));
    change<Kit>(kit(), k => {
      if (borrow) { for (const f of Object.values(k.fonts)) for (const x of [f, ...(f.files ?? [])] as { file?: string }[]) if (x.file) x.file = `../brand/${x.file}`; for (const x of ['mark', 'markOnDark', 'appIcon'] as const) k.logo[x] = `../brand/${k.logo[x]}`; }
      edit(k);
    });
    return readBrand(r.root, 'kunde');
  };
  const refused = (edit: (k: Kit) => void, message: RegExp, fix: RegExp | undefined = undefined, borrow = true) => assert.throws(() => make(edit, borrow), (e: StudioError) => { assert.equal(e.code, 'bad-brand', e.message); assert.match(e.message, message); if (fix) assert.match(e.fix ?? '', fix); return true; });
  before(async () => { r = await makeRoot(); });
  after(() => r.done());

  it('a kit may use files of ours, and a copy without its files says how', () => {
    assert.equal(make().fonts.body.files[0]!.url, join(r.root, 'brand', 'fonts', 'Inter-Variable-latin.woff2'));
    const how = /^Paths count from the folder of the kit: put the fonts and the logo there, or write \.\.\/brand\/fonts\/… to use those of the kit in brand\/\.$/;
    refused(() => {}, /^The brand kit "kunde" names files that do not exist: brands\/logo\/mark\.svg, brands\/logo\/mark-on-dark\.svg, brands\/logo\/app-icon\.svg, brands\/fonts\/SpaceGrotesk-Variable-latin\.woff2, .*brands\/fonts\/Poppins-700-latin\.woff2\.$/, how, false);
    refused(k => { k.logo.appIcon = '../brand/logo/nope.svg'; }, /do not exist: brand\/logo\/nope\.svg\.$/, how);
    assert.throws(() => newFilm(r.root, 'kundenfilm', { brand: 'kunde' }), (e: StudioError) => e.code === 'bad-brand'); assert.ok(!existsSync(filmDir(r.root, 'kundenfilm')), 'and there is no half film');
    assert.throws(() => readBrand(r.root, 'neu'), (e: StudioError) => e.code === 'no-brand' && /^Copy brand\/brand\.json to brands\/neu\.json and change the values\. Paths in it count from brands\/: put the fonts and the logo there, or write \.\.\/brand\/fonts\/…/.test(e.fix!));
  });

  it('says how small a note may be', () => {
    const rules = (v?: unknown) => make(k => { if (v !== undefined) k.rules.minNotePxAt1080p = v; }).rules; assert.deepEqual([rules().minText, rules().minNote], [56, 56]); assert.deepEqual([rules(34).minText, rules(34).minNote, rules(3).minNote], [56, 34, 24]);
    refused(k => { k.rules.minNotePxAt1080p = '34px'; }, /"minNotePxAt1080p" in the brand kit "kunde" is "34px"\. Write a number without a unit/);
  });

  it('names each part of a kit that is missing, before a film is drawn with it', () => {
    type Full = { rules: { safeAreaPx?: unknown; maxWordsPerLine?: unknown }; motion: Record<string, unknown>; logo: { wordmark?: unknown } }; const without = (edit: (k: Full) => void, message: RegExp, fix: RegExp) => { refused(k => { edit(k as unknown as Full); }, message, fix); };
    without(k => { delete k.rules.maxWordsPerLine; }, /^"maxWordsPerLine" in the brand kit "kunde" is "missing"\./, /^$/); without(k => { k.rules.safeAreaPx = { x: '120px', y: 100 }; }, /^"safeAreaPx\.x" in the brand kit "kunde" is "120px"\. Write it under "rules" as a number/, /^$/); without(k => { delete k.rules.safeAreaPx; }, /^"safeAreaPx\.x" .* is "missing"/, /^$/);
    without(k => { delete k.motion['maxTransitionFrames']; }, /^"maxTransitionFrames" .* is "missing"\. Write it under "motion"/, /^$/); without(k => { k.motion['easing'] = 'ease-out'; }, /^"easing" .* Write four numbers under "motion", for example \[0\.16, 1, 0\.3, 1\]\.$/, /^$/);
    without(k => { k.logo.wordmark = 'Kunde'; }, /^"wordmark" .* in two parts under "logo"/, /^$/); without(k => { k.logo.wordmark = { primary: 'Kunde', secondary: '' }; k.motion['easing'] = 0; }, /^"easing"/, /^$/);
  });

  it('tells which texts of the sample brand are left in a kit with another name', async () => {
    const q = await makeRoot(), own = join(q.root, 'brand', 'brand.json'), text = readFile(own); mkdirSync(join(q.root, 'brands'), { recursive: true });
    try {
      assert.deepEqual(leftOver(q.root), [], 'without a file of the sample brand nobody can compare'); writeFileSync(join(q.root, 'brands', 'muster.json'), text); assert.deepEqual(leftOver(q.root), [], 'it is still the sample brand itself');
      change<Kit & { name: string }>(own, k => { k.name = 'Wir'; }); const all = leftOver(q.root); assert.ok(all.includes('copy.cta') && all.includes('copy.url'), all.join(', ')); assert.ok(!all.includes('copy.language'), 'a language may be the same');
      change<Kit & { copy: Record<string, string> }>(own, k => { for (const x of all.filter(x => x.startsWith('copy.'))) k.copy[x.slice(5)] = 'ganz anders'; }); assert.ok(leftOver(q.root).every(x => !x.startsWith('copy.')));
    } finally { await q.done(); }
  });

  it('a kit in English takes its own texts, and a film says what it still has from the sample brand', async () => {
    const q = await makeRoot(), own = join(q.root, 'brand', 'brand.json'), told = () => problems(readProject(q.root, 'mini')).filter(x => x.code === 'brand-sample').map(x => [x.level, x.text]);
    try {
      change<Kit & { copyIn: object }>(own, k => { k.copyIn = { en: { cta: 'Book a free call', tagline: 'Ask instead' } }; }); mkdirSync(join(q.root, 'brands'), { recursive: true }); writeFileSync(join(q.root, 'brands', 'muster.json'), readFile(own));
      change<Kit & { name: string; copy: Record<string, string> }>(own, k => { k.id = 'own'; k.name = 'Wir'; k.copy.language = 'en-GB'; k.copy.cta = 'Call us'; }); writeFileSync(join(q.dir, 'brief.md'), readFile(join(q.dir, 'brief.md')).replace('brand: muster', 'brand: own'));
      const kit = readBrand(q.root, 'own'); assert.deepEqual([kit.lang, kit.texts.cta, kit.textsIn], ['en', 'Call us', {}], 'an old English text does not come before the own one'); assert.ok(!leftOver(q.root).some(x => x.startsWith('copyIn.en')), 'nobody sees it');
      assert.deepEqual(told(), [], 'no scene shows any of them'); writeFileSync(join(q.dir, 'scenes', 's02.js'), readFile(join(q.dir, 'scenes', 's02.js')).replace("    k.type('ask',", "    k.type('brand.url', { x: k.W / 2, y: k.H - 150 }); k.type('brand.cta', { x: k.W / 2, y: k.H - 350 });\n    k.type('ask',"));
      assert.deepEqual(told(), [['warn', `The film still shows the sample brand: "${kit.texts.url}". Write your own into brand/brand.json: copy.url.`]]);
      change<Kit & { copy: Record<string, string> }>(own, k => { k.copy.url = 'wir.example'; }); assert.deepEqual(told(), []);
    } finally { await q.done(); }
  });

  it('a new film speaks the language of its brand kit', () => {
    make(k => { (k as unknown as { copy: { language: string } }).copy.language = 'en-GB'; }); newFilm(r.root, 'english', { brand: 'kunde' }); assert.deepEqual(readProject(r.root, 'english').script.languages, ['en']);
    newFilm(r.root, 'deutsch', { brand: 'kunde', lang: ['de'] }); assert.deepEqual(readProject(r.root, 'deutsch').script.languages, ['de']); make(k => { (k as unknown as { copy: { language: string } }).copy.language = 'fr-FR'; }); newFilm(r.root, 'andere', { brand: 'kunde' }); assert.deepEqual(readProject(r.root, 'andere').script.languages, ['de'], 'there is no voice for that one');
  });

  it('a film whose brief names no brand gets the kit in brand/, whatever its name is', async () => {
    const q = await makeRoot(), brief = join(q.dir, 'brief.md'), kitFile = join(q.root, 'brand', 'brand.json'), text = readFile(brief), name = () => readProject(q.root, 'mini').brief.brand;
    try {
      assert.equal(houseBrand(q.root), 'muster'); writeFileSync(brief, text.replace(/^brand: .*\n/m, '')); assert.equal(name(), 'muster'); assert.equal(readProject(q.root, 'mini').brand.name, 'Muster Marke');
      change<Kit & { id: string; name: string }>(kitFile, k => { k.id = 'wir'; k.name = 'Wir'; }); assert.equal(name(), 'wir'); newFilm(q.root, 'neu'); assert.match(readFile(join(q.root, 'projects', 'neu', 'brief.md')), /^brand: wir$/m);
      writeFileSync(brief, text); assert.throws(name, (e: StudioError) => e.code === 'no-brand' && /no brand kit "muster"\. Expected .*brands.muster\.json\.$/.test(e.message), 'the film names a kit that is not there any more');
      writeFileSync(kitFile, '{ "id": '); assert.throws(name, (e: StudioError) => /brand\.json/.test(e.message) && e.code !== 'no-brand', 'a broken kit is named as broken, not as missing');
      rmSync(join(q.root, 'brand'), { recursive: true }); assert.throws(name, (e: StudioError) => e.code === 'no-brand' && /^Get the folder brand\/ back from git\.$/.test(e.fix!));
    } finally { await q.done(); }
  });

  it('a kit says how the voice has to read its names', () => {
    const own = (say: unknown) => make(k => { (k as { say?: unknown }).say = say; }), hints = (text: string, say: unknown) => hintsFor(withNames(VOICE_LIST[VOICES.de!]!, own(say)), text).map(h => h.say);
    assert.deepEqual(hints('Muster Marke hilft.', undefined), []); assert.deepEqual(hints('Muster Marke hilft.', { de: { 'Muster Marke': 'Muhster Marke' } }), ['Muhster Marke']); assert.deepEqual(hints('Muster Marke hilft.', { en: { 'Muster Marke': 'Muhster Marke' } }), [], 'only for its language');
    refused(k => { (k as { say?: unknown }).say = { de: { 'Muster Marke': 'Muhster-Marke' } }; }, /The spelling of "Muster Marke" for the voice \(say, de\) in the brand kit "kunde" is "Muhster-Marke"\. It needs as many words as the name/);
  });

  it('only files in brand/ and brands/ get into a film and onto a page', () => {
    writeFileSync(join(r.root, 'geheim.txt'), 'x'); mkdirSync(join(r.root, 'brands', 'eigene'), { recursive: true }); writeFileSync(join(r.root, 'brands', 'eigene', 'icon.svg'), '<svg/>');
    const out = /^The brand kit "kunde" names files that are neither in brand\/ nor in brands\/: \.\.\/geheim\.txt\.$/;
    refused(k => { k.logo.appIcon = '../geheim.txt'; }, out); refused(k => { k.logo.mark = '../geheim.txt'; }, out); refused(k => { k.logo.markOnDark = '../geheim.txt'; }, out);
    refused(k => { k.fonts.body.file = '../geheim.txt'; }, out); refused(k => { k.fonts.logo.files![1]!.file = '../geheim.txt'; }, out);
    make(k => { k.logo.appIcon = 'eigene/icon.svg'; }); make(k => { delete k.logo.appIcon; });
  });

  it('a value that would break the page is named, with one that fits', () => {
    for (const name of ['cardRadiusPx', 'pillRadiusPx']) for (const v of ['12px', '0}</style>', null]) refused(k => { k.shape[name] = v; }, new RegExp(`^"${name}" in the brand kit "kunde" is "${v}"\\. Write a number without a unit, for example 12\\.$`));
    refused(k => { k.fonts.display.letterSpacingEm = '-0.02em'; }, /^"letterSpacingEm" of the font "display" in the brand kit "kunde" is "-0\.02em"\. Write a number without a unit, for example -0\.025\.$/);
    for (const v of ['bold', '400;}', '300-700', '']) refused(k => { k.fonts.body.weight = v; }, /^The weight of the font "body" in the brand kit "kunde" is ".*"\. Write it in digits, for example "700", or "300 700" for a file that holds everything in between\.$/);
    refused(k => { k.fonts.logo.files![1]!.weight = 'fett'; }, /weight of the font "logo".*"fett"/);
    for (const v of ['Inter, serif', 'Inter"', '</style>', '', undefined]) refused(k => { k.fonts.body.family = v; }, /^The family of the font "body" in the brand kit "kunde" is ".*"\. Write only its name, with letters, digits, spaces and hyphens\.$/);
    refused(k => { delete (k.fonts as Partial<Kit['fonts']>).body; }, /^The family of the font "body"/); refused(k => { delete k.fonts.body.file; }, /^The file of the font "body" in the brand kit "kunde" is ""\. Write its path, for example "fonts\/Name\.woff2"\.$/);
    for (const v of ['#fff', 'red', '#1450e5ff', 5, null]) refused(k => { k.colors.primary = v; }, /^The colour "primary" in the brand kit "kunde" is ".*"\. Colours look like #1450e5\.$/);
    refused(k => { (k.colors.dark as Record<string, string>).surface = 'url(x)'; }, /The colour "dark\.surface".*"url\(x\)"/);
    const good = make(k => { Object.assign(k.shape, { cardRadiusPx: 0, pillRadiusPx: 24.5 }); k.fonts.body = { ...k.fonts.body, family: 'Größe-2 Nova', weight: 400, letterSpacingEm: 0 }; k.colors.primary = '#ABCDEF'; });
    assert.deepEqual([good.fonts.body.family, good.fonts.body.files[0]!.weight, good.colors.primary], ['Größe-2 Nova', '400', '#abcdef']);
    make(k => { k.shape = {}; }); make(k => { delete (k as Partial<Kit>).shape; });
  });
});

test('brand texts follow the language of the film', async () => {
  const { root, dir, done } = await makeRoot();
  try {
    change<{ copyIn?: object }>(join(root, 'brand/brand.json'), b => { b.copyIn = { en: { cta: 'Book a free call' } }; });
    writeFileSync(join(dir, 'scenes/s02.js'), readFile(join(dir, 'scenes/s02.js')).replace('k.bg(', "if (t < 0) { k.type('brand.cta', { x: 0, y: 0 }, { size: 60 }); k.type('brand.claim', { x: 0, y: 0 }, { size: 60 }); }\n    k.bg("));
    const p = readProject(root, 'mini');
    assert.deepEqual(['de', 'en'].map(l => filmFor(p, l).texts['brand.cta']!.text), ['Kostenloses Erstgespräch', 'Book a free call']);
    assert.deepEqual(problems(p).map(x => [x.code, x.where, x.level]), [['brand-language', 'claim', 'warn']]);
  } finally { await done(); }
});
