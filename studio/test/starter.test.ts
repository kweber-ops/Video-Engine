// What a new film begins with. If the starter, a ready-made film or a pattern breaks, every new film breaks.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { faults as hintsOf } from '../checks/hints.ts';
import { inked, kit } from '../checks/kit.ts';
import { used } from '../checks/layout.ts';
import { life, pace } from '../checks/pace.ts';
import { free, outside } from '../checks/places.ts';
import { runChecks } from '../checks/run.ts';
import type { Box, Seen } from '../engine/seen.ts';
import type { Asset, Edit, Format, Script } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import { readJson, toText } from '../project/json.ts';
import { newFilm, SAMPLE, samplesIn, SEQUENCES, type NewFilm, type Sequence } from '../project/new.ts';
import { STUDIO_DIR } from '../project/paths.ts';
import { problems } from '../project/problems.ts';
import { readProject, type Project } from '../project/read.ts';
import { withStage } from '../render/browser.ts';
import { shoot } from '../render/shoot.ts';
import { overview } from '../review/pack.ts';
import { makeRoot, screen } from './helpers.ts';

const REPO = resolve(STUDIO_DIR, '..'), roots: { done(): Promise<void> }[] = [];
after(() => Promise.all(roots.map(r => r.done())));
const over = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const make = async (o: NewFilm = {}, name = 'probe'): Promise<Project> => { const r = await makeRoot('empty'); roots.push(r); if (o.brand) nord(r.root); newFilm(r.root, name, o); return readProject(r.root, name); };

/** Texts that are cut off, too small, outside the free part of the picture, on each other or touched by something, and marked words of a photo that nobody sees. In both formats. Things move right after a change of scene, so there every third picture counts.
 *  With `whole` every tenth of a second counts and the first pictures of every movement, and so does what only the whole film shows: whether all letters are large enough and the rows of one text do not differ by a little, whether something new comes in time, whether the picture is used, and whether things that rest beside each other have enough air. */
async function faults(p: Project, lang: string, whole = false): Promise<string[]> {
  const out = new Set<string>(), film = filmFor(p, lang), times = p.script.scenes.flatMap(({ from, to }) => Array.from({ length: Math.round((to - from) * 10) }, (_, i) => from + i / 10).filter((_, i) => whole || i < 8 || i % 3 === 0));
  const first = whole ? Object.values(film.moves).flatMap(({ at }) => [1, 2, 3, 4].map(i => at + i / 30)).filter(t => t > 0 && t < film.duration) : [];
  await Promise.all((['tall', 'wide'] as const).map(format => withStage(p, { lang, format, width: 270 }, async ([stage]) => {
    const place = p.brief.places[format]!, all: Seen[] = [], parts = free(place, p.brand.rules.safe), most = [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...parts.map(x => x[i]!)));      // what an app leaves free anywhere: a photo may reach into all of it
    for (const t of first) {
      const texts = (await stage!.see(+t.toFixed(3))).texts.filter(x => x.o > 0.3);
      texts.forEach((x, n) => { for (const y of texts.slice(n + 1)) if (y.id !== x.id && inked(x).some(a => inked(y).some(b => over(a, b)))) out.add(`${format} ${lang} ${t.toFixed(2)} s: ${x.id} runs over ${y.id}`); });
    }
    for (const t of times) {
      const seen: Seen = await stage!.see(+t.toFixed(2)), where = `${format} ${lang} ${t.toFixed(2)} s`; all.push(seen);
      for (const x of seen.texts) {
        if (x.o < 0.6) continue;
        const near = x.card ? undefined : seen.things.find(y => y.kind !== 'icon' && y.o > 0.5 && inked(x).some(([l, u, r, b]) => l - 16 < y.box[2] && r + 16 > y.box[0] && u - 16 < y.box[3] && b + 16 > y.box[1]));
        if (near) out.add(`${where}: ${x.id} is touched by the ${near.kind} ${near.move ?? near.id}`);
        if (!x.settled) continue;
        for (const m of outside(place, x.box, p.brand.rules.safe)) out.add(`${where}: ${x.id} is ${m.px.toFixed(0)} px too far to the ${m.side}`);
        if (x.size < p.brand.rules[x.role === 'note' ? 'minNote' : 'minText'] - 0.5) out.add(`${where}: ${x.id} is only ${x.size.toFixed(0)} px high`);
        const room = x.card ? Math.min(...x.box.map((v, i) => (i < 2 ? v - x.card![i]! : x.card![i]! - v))) : 99; if (room < 12) out.add(`${where}: ${x.id} is ${room < 0 ? 'cut off by' : `only ${room.toFixed(0)} px from the edge of`} its card`);
      }
      const clear = seen.texts.filter(x => x.o > 0.6); clear.forEach((x, n) => { for (const y of clear.slice(n + 1)) {
        if (y.id !== x.id && inked(x).some(a => inked(y).some(b => over(a, b)))) out.add(`${where}: ${x.id} lies on ${y.id}`);
        if (y.id === x.id && (Math.abs(x.size - y.size) > 1 || Math.abs(x.box[0] - y.box[0]) > 0.1 * x.size)) out.add(`${where}: ${x.id} is drawn twice, and its letters do not lie on each other`);      // for example what the voice has read already
      } });
      for (const x of seen.things) if (x.id === 'brand.logo' && x.o > 0.6 && x.settled) for (const m of outside(place, x.box, p.brand.rules.safe)) out.add(`${where}: the logo is ${m.px.toFixed(0)} px too far to the ${m.side}`);
      seen.things.forEach((x, n) => { for (const b of x.settled && x.o > 0.6 ? x.strong ?? [] : []) {
        const far = Math.max(...b.map((v, i) => (i < 2 ? most[i]! - v : v - most[i]!))); if (far > 24 && t < p.script.scenes.at(-1)!.from) out.add(`${where}: marked words of ${x.id} are ${far.toFixed(0)} px outside`);      // a page goes up slowly, so it may begin a little lower, and in the end picture it goes on below the free part
        const inner = b.map((v, i) => (i < 2 ? v + 4 : v - 4)) as Box, cut = inner.some((v, i) => (i < 2 ? v < x.box[i]! : v > x.box[i]!)), on = seen.things.slice(n + 1).find(y => y.kind !== 'icon' && y.o > 0.9 && over(y.box, inner) && !(y.id === x.id && y.box.every((v, i) => v === x.box[i])));
        if (cut || on) out.add(`${where}: marked words of ${x.id} are cut off${on ? ` by ${on.id}` : ''}`);
      } });
      if (seen.raw.length) out.add(`${where}: free text ${seen.raw.join(', ')}`);
    }
    if (whole) for (const x of [...[kit(film, all), pace(film, all), life(film, all, format), used(film, all, format, place)].flatMap(r => r.items), ...hintsOf(film, all, format, place).hints.filter(h => / px between /.test(h.text))]) out.add(`${format} ${lang} ${x.at ?? '-'} s: ${x.text}`);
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

const ALL = [['tall', 'de'], ['wide', 'de'], ['tall', 'en'], ['wide', 'en']] as const, SOME = [ALL[0], ALL[3]] as const;
/** What the ten checks say, hints included: assistants copy the starter and the patterns, so nothing in them may be left to look at. Only that the words are samples is right. */
async function said(p: Project, films: readonly (readonly [Format, string])[] = ALL): Promise<string[]> {
  const out: string[] = [];
  for (const [format, lang] of films) {
    for (const c of await runChecks(p, { lang, format })) if (c.id !== 'facts' || !samplesIn(p).length) for (const x of [...c.state === 'bad' ? c.items : [], ...c.hints ?? []]) out.push(`${format} ${lang}, ${c.name}, ${x.at ?? '-'} s: ${x.text}`);
  }
  return out;
}

/** When the voices of the brand kit say each word of a line, and when they are done with it, as `voice` has measured it. They need 0.6 to 0.9 of the estimate, so words come earlier and pauses get longer as soon as somebody records. */
const SAID: Record<string, number[]> = {
  'Ihr Produkt. In Aktion.': [0.01, 0.13, 0.92, 1.07, 1.68], 'Your product. In action.': [0.01, 0.29, 0.96, 1.13, 1.65],
  'Ein Klick. Erledigt.': [0.01, 0.24, 0.93, 1.54], 'One click. Done.': [0.01, 0.31, 0.89, 1.33],
  'Ihr Nutzen, in einem Satz.': [0.01, 0.14, 0.64, 0.74, 1.01, 1.4], 'Your benefit, in one sentence.': [0.01, 0.26, 0.88, 1.05, 1.36, 2.08],
  'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?': [0.01, 0.3, 1.08, 1.22, 1.32, 2.11, 2.29, 2.73], 'What is the notice period for Hall 3?': [0.01, 0.48, 0.65, 0.77, 1.23, 1.69, 1.86, 2.18, 2.61],
  '3 Monate zum Quartalsende.': [0.01, 0.31, 0.74, 0.85, 1.68], '3 months to quarter end.': [0.01, 0.34, 0.71, 0.83, 1.34, 1.7],
  'Wartungsvertrag Halle 3, Seite 4.': [0.01, 0.87, 1.06, 1.49, 1.81, 2.17], 'Hall 3, page 4.': [0.01, 0.36, 1.37, 1.83, 2.29],
  'Eine Frage. Eine Antwort. Mit Fundstelle.': [0.01, 0.24, 1.05, 1.3, 2.17, 2.36, 3], 'One question. One answer. With its source.': [0.01, 0.28, 0.89, 1.17, 1.83, 2.05, 2.28, 2.93],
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
  const kinds: NewFilm['from'][] = ['starter', ...Object.keys(SEQUENCES) as (keyof typeof SEQUENCES)[]], ALIKE = ['Logo'], names = async (from: NewFilm['from'], lang: string[]) => { const { script, edit } = await make({ from, lang }, `${from}-${lang.join('-')}`); return [...script.scenes, ...edit.moves].map(x => x.name); };
  for (const from of kinds) { const de = await names(from, ['de', 'en']), en = await names(from, ['en', 'de']); assert.deepEqual(en.filter((x, i) => x === de[i] && !ALIKE.includes(x)), [], `${from}: write what these are called into studio/starter/names.json`); assert.deepEqual(await names(from, ['en']), en); }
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

// ---- the ready-made films, and the patterns they are made of

const PATTERNS = join(STUDIO_DIR, 'patterns'), names = readdirSync(PATTERNS).filter(f => f.endsWith('.js') && f !== 'shared.js').map(f => f.slice(0, -3)).sort();
/** The patterns that are in no ready-made film make one of their own here, so that `new` puts each of them into a film. */
Object.assign(SEQUENCES, { others: { fits: 'nothing else', scenes: [['ask', 'die Frage', 4, 2], ['answer', 'die Antwort', 2, 1.5], ['callouts', 'die Fundstelle', 4, 3], ['turn', 'das Produkt', 4, 3], ['end', 'der Absender', 5, 4]] } });
const FILMS = Object.keys(SEQUENCES) as Sequence[];

/** Pages of other shapes than the one that the patterns show: three paragraphs, only one, a low table and a high list. And buttons in colours that no brand has, one of them as wide as a phone. */
const PAGES = `<!doctype html><html lang="de"><meta charset="utf-8"><style>
body { margin: 24px; background: #f4f6f9; font: 15px/1.55 Inter, sans-serif; color: #1b2433 } div, table { background: #fff; width: 100%; border-radius: 12px; overflow: hidden; border-collapse: collapse; margin: 0 0 24px }
p, h2, th, td { margin: 0; padding: 10px 18px; text-align: left; font-size: 15px } th { background: #e7ecf3; font-weight: 400 } mark { background: #ffe27a; color: inherit } a { display: inline-block; background: #0b7a4b; color: #fff; border-radius: 8px; padding: 14px 26px } #send { display: block; width: 350px; padding: 11px 0; text-align: center; background: #5b2fc9 }
</style>
<div id="three"><table style="margin: 0"><tr><th>Mietvertrag_Lager_Nord.pdf</th><th>Seite 7</th></tr></table><h2>§ 12 Haftung und Versicherung</h2><p>Der Vermieter hält das Gebäude in einem Zustand, der die vereinbarte Nutzung erlaubt.</p>
<p>Für Schäden an eingelagerten Waren haftet der Vermieter <mark>nur bei Vorsatz und grober Fahrlässigkeit, höchstens jedoch bis zu einem Betrag von 250.000 Euro je Schadensfall</mark>, soweit das Gesetz nichts anderes vorsieht.</p><p>Der Mieter versichert seine Waren selbst. Er weist dies dem Vermieter jährlich nach.</p></div>
<div id="one"><p>Der Betreiber haftet für den sicheren Zustand der Anlage. Aushang vom 3. Mai</p></div>
<table id="table"><tr><th>Anlage</th><th>Prüfung</th><th>Prüfer</th></tr><tr><td>Presse 1</td><td>12.02.2026</td><td>TÜV</td></tr><tr><td>Presse 2</td><td>14.03.2026</td><td>TÜV</td></tr><tr><td>Kran 4</td><td>02.09.2026</td><td>intern</td></tr></table>
<table id="list"><tr><th>Offene Bestellungen</th><th>Stand 8 Uhr</th></tr>${['Dichtungen', 'Filter F7', 'Hydrauliköl', 'Keilriemen', 'Lager 6204', 'Messer P200', 'Schrauben M8', 'Sensoren', 'Ventile'].map((x, i) => `<tr><td>${x}</td><td>${3 * i + 2} Stück</td></tr>`).join('')}</table>
<a id="search">Antwort suchen</a><br><a id="send">Frage absenden</a></html>`;

/** Photos of real programs: the demo program of this repository, taken with the list that lies beside the patterns, and the pages above. */
const photos = (() => {
  let made: Promise<string> | undefined;
  return () => made ??= (async () => {
    const p = await make({ from: 'empty' }, 'photos'), dir = join(p.dir, 'assets'), list = readJson<{ shots: object[] }>(join(PATTERNS, 'shots.json')), page = { url: 'pages/index.html', size: [1200, 1400], scale: 4, product: true, fact: 'none' };
    cpSync(join(REPO, 'demo-app'), join(p.root, 'demo-app'), { recursive: true, filter: f => !/[\\/]dist$/.test(f) }); symlinkSync(join(REPO, 'node_modules'), join(p.root, 'node_modules'), 'junction');
    mkdirSync(join(p.root, 'pages')); writeFileSync(join(p.root, 'pages/index.html'), PAGES);
    const more = [['three', '#three', 400], ['one', '#one', 360], ['table', '#table', 380], ['list', '#list', 360], ['search', '#search'], ['send', '#send']].map(([id, select, width]) => ({ ...page, id, select, ...(width && { width }) }));
    writeFileSync(join(dir, 'shots.json'), toText({ ...list, shots: [...list.shots, ...more] })); await shoot(p);
    mkdirSync(join(dir, 'turn')); for (const n of [0, 1, 2, 3]) writeFileSync(join(dir, 'turn', `00${n}.png`), screen(1200, 900));
    const file = join(dir, 'assets.json'), all = readJson<{ version: 1; assets: Asset[] }>(file);
    writeFileSync(file, toText({ ...all, assets: [...all.assets, { id: 'turn', file: 'turn/%03d.png', frames: 4, w: 1200, h: 900, source: 'test', product: true, fact: 'none' }] }));
    return dir;
  })();
})();

/** A ready-made film as it comes out of `new`, with its photos. */
async function ready(from: Sequence, o: NewFilm = {}): Promise<Project> {
  const p = await make({ from, lang: ['de', 'en'], ...o }, 'film'); cpSync(await photos(), join(p.dir, 'assets'), { recursive: true });
  const made = readProject(p.root, 'film'); assert.deepEqual([...new Set(problems(made).filter(x => x.level === 'stop').map(x => x.code))], ['fact-unknown'], `${from}: only the samples stand in the way`);
  return made;
}

/** What the checks hint at in the scenes steps, compare, callouts and turn: cards that cut a field of the program in two, and a word close to a photo. This line goes away as soon as they are drawn anew. In the film "question" there is none of it. */
const LATER = /: the (left|right) edge of its card cuts through the button, the field or the row with ".*" in the photo "(sources|answer)"|only 30 px between "From every side\." and the photo "turn"/;
test('every ready-made film is green in all checks as it comes out of new, before and after the voice is recorded', async () => {
  assert.deepEqual([...new Set(FILMS.flatMap(from => SEQUENCES[from].scenes.map(([name]) => name)))].sort(), names, 'every pattern is in one of these films');
  for (const from of FILMS) { const p = await ready(from), spoken = recorded(p), films = from === 'question' ? ALL : SOME; assert.deepEqual([...from === 'question' ? await said(p) : [], ...(await said(spoken, films)).filter(x => from === 'question' || !LATER.test(x)), ...await faults(spoken, 'de'), ...await faults(spoken, 'en'), ...breathless(spoken)], [], from); }
});

/** What an assistant changes in a ready-made film: values in SHOW, words, the word that a cue waits for, seconds, and what it leaves out. */
interface Other { o?: NewFilm; show: Record<string, unknown>; say: Record<string, string>; cues?: Record<string, string>; without?: string[]; seconds?: number[] }
const OTHERS: Record<string, Other> = {
  'a short question, a sentence as the answer in one row of text, no button, one paragraph, all on the light ground, 12 seconds': {
    show: { button: '', answer: ['number'], page: 'one', from: '', marked: 'Der Betreiber haftet', same: '', place: ['Aushang vom 3. Mai'], dark: false, searched: ['mail', 'book'] }, seconds: [3.5, 1.5, 3, 4], without: ['rest', 's02.rest'],
    say: { l1: 'Wer haftet?', question: 'Wer haftet?', ask: 'Suchen', l2: 'Der Betreiber der Anlage.', number: 'Der Betreiber, in dessen Halle sie steht.', l3: 'So steht es im Aushang.', place: 'Aushang' }, cues: { place: 'l3:aushang' },
  },
  'a number with its unit, a low table, one marked word, another brand with a longer name, button and address': {
    o: { brand: 'nord' }, show: { page: 'table', from: '', marked: '14.03.2026', same: '', place: ['Presse 2'] },
    say: { name: 'Prüfplan für Betriebe', note: 'Beispieldaten', l1: 'Wann wird Presse 2 geprüft?', question: 'Wann wird Presse 2 geprüft?', l2: 'Am 14. März, vom TÜV.', number: '14. März', rest: 'vormittags, durch den TÜV', l3: 'So steht es im Prüfplan.', place: 'Presse 2' }, cues: { place: 'l3:prüfplan' },
  },
  'a question of 80 letters, marked words over many rows, three paragraphs, 20 seconds': {
    show: { page: 'three', from: '§ 12 Haftung und Versicherung', marked: 'nur bei Vorsatz und grober Fahrlässigkeit, höchstens jedoch bis zu einem Betrag von 250.000 Euro je Schadensfall', same: '250.000 Euro', place: ['Mietvertrag_Lager_Nord.pdf', 'Seite 7'] }, seconds: [6.5, 2, 5.5, 6],
    say: { l1: 'Bis zu welchem Betrag haftet der Vermieter für Schäden an den eingelagerten Waren?', question: 'Bis zu welchem Betrag haftet der Vermieter für Schäden an den eingelagerten Waren?', l2: 'Höchstens 250.000 Euro.', number: '250.000 Euro', rest: 'je Schadensfall', l3: 'Das steht auf Seite 7.', place: 'Seite 7' }, cues: { place: 'l3:seite' },
  },
  'a high list, a button in another colour, nothing to look through, and the places that leave the least room': {
    o: { tall: 'tiktok', wide: 'youtube-ad' }, show: { button: 'search', page: 'list', from: '', marked: 'Messer P200', same: '', place: ['Offene Bestellungen', 'Stand 8 Uhr'], searched: [] },
    say: { name: 'Lager', l1: 'Wie viele Ersatzmesser für die Schneidanlage P200 fehlen?', question: 'Wie viele Ersatzmesser für die Schneidanlage P200 fehlen?', l2: '17 Stück für die P200.', number: '17 Stück', rest: 'für die P200', l3: 'Bestellungen, Stand 8 Uhr.', place: 'Stand 8 Uhr' }, cues: { place: 'l3:stand' },
  },
  'letters that reach above and below their row, and one row as the answer': {
    show: { button: '', answer: ['number'], same: '' }, without: ['rest', 's02.rest'], seconds: [4, 1.5, 4.5, 5],
    say: { l1: 'Übergang fertig?', question: 'Übergang fertig?', ask: 'Nachfragen', l2: 'Bis Freitag.', number: 'Bis Freitag.', l4: 'Einmal gefragt. Sofort gewusst.', end: 'Einmal gefragt.', proof: 'Sofort gewusst.' }, cues: { proof: 'l4:sofort' },
  },
  'one word as the answer, and no page that proves it': {
    show: { answer: ['number'], page: '', place: [], same: '', marked: '' }, without: ['rest', 's02.rest', 's03', 'l3', 'place'], seconds: [4, 1.5, 5],
    say: { l1: 'Ist Halle 3 frei?', question: 'Ist Halle 3 frei?', l2: 'Ja.', number: 'Ja.' },
  },
};

/** The film "question" after these changes. */
async function changed({ o, show, say, cues = {}, without = [], seconds }: Other): Promise<Project> {
  const p = await make({ from: 'question', lang: ['de'], ...o }, 'film'), code = join(p.dir, 'scenes/shared.js'), script = readJson<Script>(join(p.dir, 'script.json')), edit = readJson<Edit>(join(p.dir, 'edit.json'));
  const goes = (id = '') => without.some(x => id === x || id.startsWith(`${x}.`)), save = (file: string, what: object) => writeFileSync(join(p.dir, file), toText(what)), stays = <T extends { id: string; cue?: string; scene?: string }>(list: T[]) => list.filter(x => !goes(x.id) && !goes(x.cue) && !goes(x.scene));
  writeFileSync(code, Object.entries(show).reduce((text, [key, v]) => { const next = text.replace(new RegExp(`^  ${key}: .*,$`, 'm'), () => `  ${key}: ${JSON.stringify(v)},`); assert.match(next, new RegExp(`^  ${key}: `, 'm')); return next; }, readFileSync(code, 'utf8')));
  if ('ask' in say) script.texts.push({ id: 'ask', role: 'ui', fact: SAMPLE, text: { de: '' } });
  for (const x of [...script.lines, ...script.texts]) if (x.id in say) x.text = { de: say[x.id]! };
  for (const x of script.cues) if (x.id in cues) x.at = { de: cues[x.id]! };
  let from = 0; script.scenes = script.scenes.filter(x => !goes(x.id)).map((x, i) => ({ ...x, from, to: from += seconds?.[i] ?? x.to - x.from, still: 1 })); script.duration = from;
  script.lines = stays(script.lines); script.texts = stays(script.texts); script.cues = stays(script.cues); edit.moves = stays(edit.moves); edit.starts = stays(edit.starts); edit.effects = stays(edit.effects); edit.music.sections = stays(edit.music.sections);
  save('script.json', script); save('edit.json', edit); cpSync(await photos(), join(p.dir, 'assets'), { recursive: true }); for (const id of without) rmSync(join(p.dir, 'scenes', `${id}.js`), { force: true });
  return readProject(p.root, 'film');
}

/** Another brand with other colours, a longer button and a longer address. */
function nord(root: string): void {
  const kit = JSON.parse(readFileSync(join(root, 'brand/brand.json'), 'utf8').replace(/"((fonts|logo)\/)/g, '"../brand/$1')) as { id: string; name: string; colors: Record<string, unknown>; logo: { wordmark: object }; copy: object };
  Object.assign(kit, { id: 'nord', name: 'Nordwerk Service' }); Object.assign(kit.colors, { primary: '#B4232A', primaryBright: '#E0666B', background: '#FBF7F2', foreground: '#221A14' }); kit.logo.wordmark = { primary: 'Nordwerk', secondary: 'Instandhaltung' };
  Object.assign(kit.copy, { cta: 'Beratung für Ihren Betrieb anfragen', url: 'www.nordwerk-service-beispiel.de' });
  mkdirSync(join(root, 'brands')); writeFileSync(join(root, 'brands/nord.json'), toText(kit));
}

test('the film "question" stays whole with other words, photos, places, seconds and another brand', async () => {
  for (const [what, other] of Object.entries(OTHERS)) {
    const p = await changed(other); assert.deepEqual([...new Set(problems(p).filter(x => x.level === 'stop').map(x => x.code))], ['fact-unknown'], what);
    assert.deepEqual(await faults(p, 'de', true), [], what);
  }
});

test('the button has room at its sides, in the starter and in the ready-made films', async () => {
  for (const p of [await make({ lang: ['de', 'en'] }), await ready('question')]) for (const format of ['tall', 'wide'] as const) await withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => {
    const { box, card } = (await s!.see(p.script.duration - 0.1)).texts.find(x => x.id === 'brand.cta')!, high = card![3] - card![1];
    for (const room of [box[0] - card![0], card![2] - box[2]]) assert.ok(room >= 0.4 * high, `${p.film} ${format}: ${room.toFixed(0)} px beside the text, the button is ${high.toFixed(0)} px high`);
  });
});

test('the button leaves its field without lying on a word beside it, never gets wider than the field, and what makes room for it does so in one movement', async () => {
  const say = { l1: 'Wie viele Messer sind bestellt?', question: 'Wie viele Messer sind bestellt?' };
  const buttons: [string, Other][] = [['the one of the patterns', { show: {}, say }], ['a photo as wide as a phone', { show: { button: 'send' }, say }], ['a long text', { show: { button: '' }, say: { ...say, ask: 'Angebot anfragen lassen' } }],
    ['the least room', { o: { tall: 'tiktok', wide: 'youtube-ad' }, show: { button: '' }, say: { ...say, ask: 'Nachfragen' } }]];
  for (const [what, other] of buttons) { const p = await changed(other), go = filmFor(p, 'de').moves['s01.button']!.at; for (const format of ['tall', 'wide'] as const) await withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => {
    const where = `${what}, ${format}`, tops: number[] = [], field = (await s!.see(0)).things.find(x => x.move === 's01.field')!.box; let place: Box | undefined;
    for (let i = -8; i < 20; i++) {
      const { texts, things } = await s!.see(+(go + i / 30).toFixed(3)), words = texts.find(x => x.id === 'question' && x.o > 0.2), ask = texts.find(x => x.id === 'ask'), { box } = things.find(x => x.move === 's01.button')!; if (i >= 0) place ??= box;
      if (place && words && box[1] < words.box[3]) assert.ok(box[0] > place[0] - 16, `${where}: it stands ${(place[0] - box[0]).toFixed(0)} px farther to the left ${i} pictures after it has started, still beside the last row, and there were only 40 px between them`);
      if (ask) assert.ok(ask.size > p.brand.rules.minText - 0.5, `${where}: its words are only ${ask.size.toFixed(0)} px high`);
      assert.ok(box[0] > field[0] - 1 && box[2] < field[2] + 1, `${where}: it goes from x ${box[0].toFixed(0)} to ${box[2].toFixed(0)}, the field from ${field[0].toFixed(0)} to ${field[2].toFixed(0)}`);
      const tile = things.find(x => x.kind === 'card' && !x.move); if (tile) { tops.push(tile.box[1]); assert.ok(tile.box[2] - tile.box[0] > 120, `${where}: a tile is only ${(tile.box[2] - tile.box[0]).toFixed(0)} px wide beside it`); }
    }
    const steps = tops.slice(1).map((y, i) => y - tops[i]!).filter(d => Math.abs(d) > 0.5); assert.ok(tops.length > 20, `${where}: the tiles are not seen`);
    assert.ok(steps.every(d => d > 0) || steps.every(d => d < 0), `${where}: the tiles go there and back: ${tops.map(y => y.toFixed(0)).join(' ')}`);
  }); }
});

test('the sender stands in the same place in every scene, from the first picture on', async () => {
  const p = await ready('question');
  for (const format of ['tall', 'wide'] as const) await withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => {
    const at = new Set<string>(); for (const { from, to } of p.script.scenes) for (const t of [from, to - 0.5]) { const { texts, things } = await s!.see(t); at.add(JSON.stringify([texts.find(x => x.id === 'name')!.box, things.find(x => x.id === 'brand.logo')!.box].map(b => b.map(Math.round)))); }
    assert.equal(at.size, 1, `${format}: ${[...at].join(' ')}`);
  });
});

test('nothing runs through the words of a pattern, not even for one picture', async () => {
  const crossed = new Set<string>();
  for (const from of FILMS) { const p = await ready(from); await Promise.all((['tall', 'wide'] as const).map(format => withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => {
    for (const { id, from } of p.script.scenes) for (let i = 0; i < 30; i++) {                        // right after a cut most things move, and faster than any other picture shows
      const { texts, things } = await s!.see(+(from + i / 30).toFixed(3)), free = texts.filter(x => !x.card && x.o > 0.2);
      free.forEach((x, n) => { for (const y of [...free.slice(n + 1).filter(y => y.id !== x.id).map(y => ({ name: y.id, at: inked(y) })), ...things.filter(y => y.kind === 'card' && y.o > 0.2).map(y => ({ name: y.move ?? 'a card', at: [y.box] }))]) if (inked(x).some(a => y.at.some(b => over(a, b)))) crossed.add(`${format} ${id}: ${x.id} and ${y.name}`); });
    }
  }))); }
  assert.deepEqual([...crossed], []);
});

test('no scene of a ready-made film is silent', async () => {
  for (const from of FILMS) { const { script, edit } = await ready(from); assert.deepEqual(edit.music.sections.map(x => x.id).sort(), script.scenes.map(x => x.id).sort(), from); }
});

test('the first picture says its question, before anybody speaks', async () => {
  const p = await ready('question');
  for (const format of ['tall', 'wide'] as const) await withStage(p, { lang: 'de', format, width: 270 }, async ([s]) => { const { contrast } = (await s!.see(0)).texts.find(x => x.id === 'question')!; assert.ok(contrast > 0.3, `${format}: ${contrast.toFixed(2)}, black on white has 1`); });
});

test('who looks at a film with fresh eyes sees the finger press', async () => {
  const film = filmFor(await ready('question'), 'de'), pressed = film.effects.find(x => x.kind === 'clack')!.at, seconds = overview(film, 40), long = overview({ ...film, duration: 20 }, 40);
  assert.ok(seconds.some(t => t > pressed + 0.05 && t < pressed + 0.3), `it is pressed at ${pressed.toFixed(2)} s, the sheets show ${seconds.join(', ')} s`);
  assert.deepEqual(seconds, seconds.toSorted((a, b) => a - b), 'one after the other, as in the film'); assert.ok(long.length <= 40 && long.at(-1)! > 19, `the sheets have room for 40 pictures, not for ${long.length}, and go on to the end: ${long.at(-1)} s`);
});
