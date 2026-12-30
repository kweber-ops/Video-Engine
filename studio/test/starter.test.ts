// What a new film begins with. If the starter or a pattern breaks, every new film breaks.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { inked } from '../checks/kit.ts';
import { outside } from '../checks/places.ts';
import { runChecks } from '../checks/run.ts';
import type { Box, Seen } from '../engine/seen.ts';
import type { Asset, Cue, Edit, Effect, Line, LineStart, Move, MusicSection, Script, Text } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import { readJson, toText } from '../project/json.ts';
import { newFilm, type NewFilm } from '../project/new.ts';
import { STUDIO_DIR } from '../project/paths.ts';
import { problems } from '../project/problems.ts';
import { readProject, type Project } from '../project/read.ts';
import { withStage } from '../render/browser.ts';
import { shoot } from '../render/shoot.ts';
import { overview } from '../review/pack.ts';
import { makeRoot, screen } from './helpers.ts';

const REPO = resolve(STUDIO_DIR, '..'), roots: { done(): Promise<void> }[] = [];
after(() => Promise.all(roots.map(r => r.done())));
const make = async (o: NewFilm = {}, name = 'probe'): Promise<Project> => { const r = await makeRoot('empty'); roots.push(r); newFilm(r.root, name, o); return readProject(r.root, name); };

/** Texts that are cut off, too small, outside the free part of the picture or touched by something, in both formats. Things move right after a change of scene, so there every third picture counts. */
async function faults(p: Project, lang: string): Promise<string[]> {
  const out = new Set<string>(), times = p.script.scenes.flatMap(({ from, to }) => Array.from({ length: Math.round((to - from) * 10) }, (_, i) => from + i / 10).filter((_, i) => i < 8 || i % 3 === 0));
  await Promise.all((['tall', 'wide'] as const).map(format => withStage(p, { lang, format, width: 270 }, async ([stage]) => {
    for (const t of times) {
      const seen: Seen = await stage!.see(+t.toFixed(2)), where = `${format} ${lang} ${t.toFixed(2)} s`;
      for (const x of seen.texts) {
        if (x.o < 0.6) continue;
        const near = x.card ? undefined : seen.things.find(y => y.kind !== 'icon' && y.o > 0.5 && inked(x).some(([l, u, r, b]) => l - 16 < y.box[2] && r + 16 > y.box[0] && u - 16 < y.box[3] && b + 16 > y.box[1]));
        if (near) out.add(`${where}: ${x.id} is touched by the ${near.kind} ${near.move ?? near.id}`);
        if (!x.settled) continue;
        for (const m of outside(p.brief.places[format]!, x.box, p.brand.rules.safe)) out.add(`${where}: ${x.id} is ${m.px.toFixed(0)} px too far to the ${m.side}`);
        if (x.size < p.brand.rules.minText - 0.5) out.add(`${where}: ${x.id} is only ${x.size.toFixed(0)} px high`);
        if (x.card && (x.box[0] < x.card[0] || x.box[1] < x.card[1] || x.box[2] > x.card[2] || x.box[3] > x.card[3])) out.add(`${where}: ${x.id} is cut off by its card`);
      }
      if (seen.raw.length) out.add(`${where}: free text ${seen.raw.join(', ')}`);
    }
  })));
  return [...out];
}

test('a new film runs at once, in both formats and languages', async () => {
  const p = await make({ title: 'Mein "Produkt"', lang: ['de', 'en'] });
  assert.deepEqual(problems(p).map(x => [x.code, x.level]), [['brand-language', 'warn']], 'the English film needs an English button text');
  assert.equal(p.script.title, 'Mein "Produkt"');
  assert.equal(p.brief.product, 'Mein "Produkt"');
  assert.deepEqual(p.brief.places, { tall: 'instagram-reel', wide: 'website' });
  assert.deepEqual(p.facts, [], 'the example in facts.md must not count as a fact');
  for (const file of ['brief.md', 'facts.md', 'script.json', 'edit.json']) assert.doesNotMatch(readFileSync(join(p.dir, file), 'utf8'), /\{\{|undefined/, file);
  assert.deepEqual((await Promise.all(['de', 'en'].map(l => faults(p, l)))).flat(), []);
});

/** What the ten checks say, hints included: assistants copy the starter and the patterns, so nothing in them may be left to look at. */
async function said(p: Project): Promise<string[]> {
  const out: string[] = [];
  for (const lang of ['de', 'en']) for (const [format, checks] of await Promise.all((['tall', 'wide'] as const).map(async f => [f, await runChecks(p, { lang, format: f })] as const))) {
    for (const c of checks) for (const x of [...c.state === 'bad' ? c.items : [], ...c.hints ?? []]) out.push(`${format} ${lang}, ${c.name}, ${x.at ?? '-'} s: ${x.text}`);
  }
  return out;
}

/** When the voices of the brand kit say each word of a line, and when they are done with it, as `voice` has measured it. They need 0.6 to 0.9 of the estimate, so words come earlier and pauses get longer as soon as somebody records. */
const SAID: Record<string, number[]> = {
  'Ihr Produkt. In Aktion.': [0.01, 0.13, 0.92, 1.07, 1.68], 'Your product. In action.': [0.01, 0.29, 0.96, 1.13, 1.65],
  'Ein Klick. Erledigt.': [0.01, 0.24, 0.93, 1.54], 'One click. Done.': [0.01, 0.31, 0.89, 1.33],
  'Ihr Nutzen, in einem Satz.': [0.01, 0.14, 0.64, 0.74, 1.01, 1.4], 'Your benefit, in one sentence.': [0.01, 0.26, 0.88, 1.05, 1.36, 2.08],
  'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?': [0.01, 0.3, 1.1, 1.25, 1.34, 2.16, 2.35, 2.85], 'What is the notice period for Hall 3?': [0.01, 0.48, 0.65, 0.77, 1.23, 1.69, 1.86, 2.18, 2.61],
  'Einfach fragen.': [0.01, 0.46, 0.93], 'Just ask.': [0.01, 0.47, 1.02],
  '3 Monate zum Quartalsende.': [0.01, 0.35, 0.79, 0.92, 1.75], '3 months to quarter end.': [0.01, 0.34, 0.71, 0.83, 1.34, 1.7],
  'Mit der Stelle im Vertrag.': [0.01, 0.13, 0.28, 0.61, 0.72, 1.31], 'With the clause to prove it.': [0.01, 0.15, 0.26, 0.71, 0.83, 1.2, 1.49],
  'Ihr Wissen, per Frage durchsuchbar.': [0.01, 0.14, 0.67, 0.84, 1.15, 1.78], 'Your knowledge, one question away.': [0.01, 0.17, 1.11, 1.38, 1.84, 2.27],
};

/** The same film after `voice`. */
function recorded(p: Project): Project {
  const lines = (lang: string) => Object.fromEntries(p.script.lines.map(l => { const at = SAID[l.text[lang]!]; assert.ok(at, `Record "${l.text[lang]}" with npx studio voice, and write its seconds into SAID.`); return [l.id, { file: '', of: '', dur: at.at(-1)!, words: at.slice(0, -1).map((a, i): [number, number] => [a, at[i + 1]!]) }]; }));
  return { ...p, timing: Object.fromEntries(p.script.languages.map(lang => [lang, { version: 1 as const, lang, voice: p.voice[lang]!, lines: lines(lang) }])) };
}

/** Lines that leave less than 0.3 s of air before the next one, or before the end. */
const breathless = (p: Project): string[] => p.script.languages.flatMap(lang => { const { lines, duration } = filmFor(p, lang); return lines.map((l, i) => [l.id, (lines[i + 1]?.at ?? duration) - l.at - l.dur] as const).filter(([, air]) => air < 0.295).map(([id, air]) => `${lang}: ${air.toFixed(2)} s of air after ${id}`); });

test('no check is red on a new film, and none has a hint, before and after the voice is recorded', async () => {
  const p = await make({ title: 'Mein Produkt', lang: ['de', 'en'] }), spoken = recorded(p);
  assert.deepEqual([...await said(p), ...await said(spoken), ...await faults(spoken, 'de'), ...await faults(spoken, 'en'), ...breathless(spoken)], []);
});

// The names stand in the plan, in the layers of the studio page and, for people who cannot see, in the finished product page.
test('the scenes and movements of an English film have English names', async () => {
  const ALIKE = ['Logo'], names = async (lang: string[]) => { const { script, edit } = await make({ lang }, `named-${lang.join('-')}`); return [...script.scenes, ...edit.moves].map(x => x.name); };
  const de = await names(['de', 'en']), en = await names(['en', 'de']); assert.deepEqual(en.filter((x, i) => x === de[i] && !ALIKE.includes(x)), [], 'write what these are called into studio/starter/names.json'); assert.deepEqual(await names(['en']), en);
});

test('one language and an empty film', async () => {
  const p = await make({ lang: ['en'], tall: 'instagram-reel', wide: 'youtube' }, 'only-english');
  assert.deepEqual(problems(p).filter(x => x.level === 'stop'), []);
  assert.equal(p.script.title, 'Only english');
  assert.deepEqual([p.script.lang, p.script.languages], ['en', ['en']]);
  assert.ok(p.script.texts.every(t => Object.keys(t.text).join() === 'en'));
  assert.deepEqual(await faults(p, 'en'), []);
  const e = await make({ from: 'empty', title: 'Leer' });
  assert.deepEqual(problems(e), []);
  assert.deepEqual([e.script.duration, e.script.scenes.length, e.script.texts, e.edit.moves, e.assets], [3, 1, [], [], []]);
  await withStage(e, { lang: 'de', format: 'tall', width: 108 }, async ([s]) => assert.ok((await s!.png(1)).length > 100));
});

test('a wrong wish writes nothing', async () => {
  const r = await makeRoot('empty'); roots.push(r);
  const refused = (name: string, o: NewFilm, code: string) => assert.throws(() => newFilm(r.root, name, o), (e: { code?: string }) => e.code === code, `${name} ${code}`);
  refused('Mein Film', {}, 'bad-name'); refused('a', { lang: ['fr'] }, 'no-voice'); refused('a', { tall: 'website' }, 'no-place'); refused('a', { wide: 'nowhere' }, 'no-place'); refused('a', { brand: 'other' }, 'no-brand');
  assert.deepEqual(readdirSync(join(r.root, 'projects')), []);
  newFilm(r.root, 'a'); const before = readFileSync(join(r.root, 'projects/a/script.json'), 'utf8');
  refused('a', { title: 'new' }, 'film-exists');
  assert.equal(readFileSync(join(r.root, 'projects/a/script.json'), 'utf8'), before);
});

// ---- the patterns

type Op = { do: string; at: 'lines' | 'texts' | 'cues' | 'starts' | 'moves' | 'effects' | 'music/sections'; item: Line & Text & Cue & LineStart & Move & Effect & MusicSection };
const PATTERNS = join(STUDIO_DIR, 'patterns'), names = readdirSync(PATTERNS).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort(), opsOf = (name: string) => readJson<Op[]>(join(PATTERNS, `${name}.json`));
/** Every pattern is in one of them. Each film begins with another pattern and ends with "end", because only that one is a last scene. */
const FILMS: Record<string, [name: string, seconds: number][]> = { question: [['hook', 4], ['ask', 3.5], ['zoom', 3.5], ['end', 4]], others: [['callouts', 4], ['turn', 4], ['steps', 4], ['compare', 4], ['end', 4]] };

/** Photos of a real program: the demo program of this repository, taken with the list that lies beside the patterns. */
const photos = (() => {
  let made: Promise<string> | undefined;
  return () => made ??= (async () => {
    const p = await make({ from: 'empty' }, 'photos'), dir = join(p.dir, 'assets');
    cpSync(join(REPO, 'demo-app'), join(p.root, 'demo-app'), { recursive: true, filter: f => !/[\\/]dist$/.test(f) }); symlinkSync(join(REPO, 'node_modules'), join(p.root, 'node_modules'), 'junction');
    cpSync(join(PATTERNS, 'shots.json'), join(dir, 'shots.json')); await shoot(p);
    mkdirSync(join(dir, 'turn')); for (const n of [0, 1, 2, 3]) writeFileSync(join(dir, 'turn', `00${n}.png`), screen(1200, 900));
    const file = join(dir, 'assets.json'), all = readJson<{ version: 1; assets: Asset[] }>(file);
    writeFileSync(file, toText({ ...all, assets: [...all.assets, { id: 'turn', file: 'turn/%03d.png', frames: 4, w: 1200, h: 900, source: 'test', product: true, fact: 'none' }] }));
    return dir;
  })();
})();

/** A film that is made only of patterns, as somebody would put it together with op. */
async function filmOf(scenes: [name: string, seconds: number][]): Promise<Project> {
  const p = await make({ from: 'empty', lang: ['de', 'en'] }, 'film'), script = readJson<Script>(join(p.dir, 'script.json')), edit = readJson<Edit>(join(p.dir, 'edit.json')); let from = 0;
  script.scenes = scenes.map(([name, seconds]) => {
    const id = /id: '(s\d\d)'/.exec(readFileSync(join(PATTERNS, `${name}.js`), 'utf8'))![1]!; cpSync(join(PATTERNS, `${name}.js`), join(p.dir, 'scenes', `${id}.js`));
    for (const { at, item } of opsOf(name)) (at === 'lines' || at === 'texts' || at === 'cues' ? script[at] : at === 'music/sections' ? edit.music.sections : edit[at]).push(item as never);
    return { id, name, from, to: from += seconds, still: 3 };
  });
  script.duration = from; edit.music.sections = edit.music.sections.filter(x => script.scenes.some(s => s.id === x.id));      // an empty film brings the music of s01
  cpSync(await photos(), join(p.dir, 'assets'), { recursive: true });
  writeFileSync(join(p.dir, 'script.json'), toText(script)); writeFileSync(join(p.dir, 'edit.json'), toText(edit));
  const made = readProject(p.root, 'film'); assert.deepEqual(problems(made).filter(x => x.level === 'stop' || x.code !== 'brand-language'), []);
  return made;
}

test('every pattern is green in all checks, with photos of a real program', async () => {
  assert.deepEqual([...new Set(Object.values(FILMS).flat().map(([name]) => name))].sort(), names, 'every pattern is in one of the two films');
  for (const name of names) for (const op of opsOf(name)) assert.ok(op.do === 'add' && ['lines', 'texts', 'cues', 'starts', 'moves', 'effects', 'music/sections'].includes(op.at), `${name}.json`);
  for (const [name] of FILMS.question!) assert.ok(opsOf(name).some(op => op.at === 'lines'), `${name}.json brings what is spoken, so that the four are a whole film`);
  for (const [name, scenes] of Object.entries(FILMS)) { const film = await filmOf(scenes); assert.deepEqual([...await said(film), ...await faults(film, 'de'), ...await faults(film, 'en')], [], name); }
  const spoken = recorded(await filmOf(FILMS.question!)); assert.deepEqual([...await said(spoken), ...await faults(spoken, 'de'), ...await faults(spoken, 'en'), ...breathless(spoken)], [], 'after the voice is recorded');
});

test('the button has room at its sides, in the starter and in the last pattern', async () => {
  for (const p of [await make({ lang: ['de', 'en'] }), await filmOf([['end', 4]])]) for (const format of ['tall', 'wide'] as const) await withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => {
    const { box, card } = (await s!.see(p.script.duration - 0.1)).texts.find(x => x.id === 'brand.cta')!, high = card![3] - card![1];
    for (const room of [box[0] - card![0], card![2] - box[2]]) assert.ok(room >= 0.4 * high, `${p.film} ${format}: ${room.toFixed(0)} px beside the text, the button is ${high.toFixed(0)} px high`);
  });
});

test('small notes stand in the same place in every pattern', () => {
  const at = names.flatMap(opsOf).filter(op => op.at === 'moves' && op.item.id.endsWith('.note')).map(({ item }) => JSON.stringify([item.tall, item.wide]));
  assert.ok(at.length > 5); assert.equal(new Set(at).size, 1);
});

test('nothing runs through the words of a pattern, not even for one picture', async () => {
  const crossed = new Set<string>(), over = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  for (const scenes of Object.values(FILMS)) { const p = await filmOf(scenes); await Promise.all((['tall', 'wide'] as const).map(format => withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => {
    for (const { id, from } of p.script.scenes) for (let i = 0; i < 30; i++) {                        // right after a cut most things move, and faster than any other picture shows
      const { texts, things } = await s!.see(+(from + i / 30).toFixed(3)), free = texts.filter(x => !x.card && x.o > 0.2);
      free.forEach((x, n) => { for (const y of [...free.slice(n + 1).filter(y => y.id !== x.id).map(y => ({ name: y.id, at: inked(y) })), ...things.filter(y => y.kind === 'card' && y.o > 0.2).map(y => ({ name: y.move ?? 'a card', at: [y.box] }))]) if (inked(x).some(a => y.at.some(b => over(a, b)))) crossed.add(`${format} ${id}: ${x.id} and ${y.name}`); });
    }
  }))); }
  assert.deepEqual([...crossed], []);
});

test('no scene of a pattern is silent', async () => {
  for (const [name, scenes] of Object.entries(FILMS)) { const { script, edit } = await filmOf(scenes); assert.deepEqual(edit.music.sections.map(x => x.id).sort(), script.scenes.map(x => x.id).sort(), name); }
});

test('the first picture says its question, before anybody speaks', async () => {
  const p = await filmOf(FILMS.question!);
  for (const format of ['tall', 'wide'] as const) await withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => { const { contrast } = (await s!.see(0)).texts.find(x => x.id === 'question')!; assert.ok(contrast > 0.3, `${format}: ${contrast.toFixed(2)}, black on white has 1`); });
});

test('who looks at a film with fresh eyes sees the finger press', async () => {
  const film = filmFor(await filmOf([['ask', 3.5]]), 'de'), pressed = film.effects.find(x => x.kind === 'clack')!.at, seconds = overview(film, 40), long = overview({ ...film, duration: 20 }, 40);
  assert.ok(seconds.some(t => t > pressed + 0.05 && t < pressed + 0.3), `it is pressed at ${pressed.toFixed(2)} s, the sheets show ${seconds.join(', ')} s`);
  assert.deepEqual(seconds, seconds.toSorted((a, b) => a - b), 'one after the other, as in the film'); assert.ok(long.length <= 40 && long.at(-1)! > 19, `the sheets have room for 40 pictures, not for ${long.length}, and go on to the end: ${long.at(-1)} s`);
});
