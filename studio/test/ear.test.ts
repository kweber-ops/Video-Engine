// The ear: what it hears, which recording is kept because of it, and what it finds in the finished sound.
// The first part listens for real, so it needs `npx studio setup --ears --lang en`. The others play an ear with answers of their own.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { loud } from '../checks/file.ts';
import { runCommand } from '../commands/index.ts';
import type { Result } from '../commands/types.ts';
import type { Edit, Script } from '../engine/types.ts';
import { filmFor } from '../project/film.ts';
import type { StudioError } from '../project/paths.ts';
import { readProject, type Project } from '../project/read.ts';
import { findTool, forgetTools, run, tool, voiceDir } from '../setup/tools.ts';
import { mixFilm } from '../sound/mix.ts';
import { asHeard, asLost, clearest, listen, lostInMix, unclearIn, withCommas, type Answer, type Heard, type Spoken } from '../voice/listen.ts';
import { recordVoice, type Recorded } from '../voice/record.ts';
import { EAR, isHere, VOICE_LIST } from '../voice/voices.ts';
import { change, makeRoot, writeVoice, type TestRoot } from './helpers.ts';
import { furnish, speak, type Sound } from './voices.ts';

const made: TestRoot[] = [], env = { ...process.env }, files = EAR.files, POSIX = process.platform !== 'win32', VOICES = findTool('python') && Object.values(VOICE_LIST).every(v => isHere(v));
const REAL = VOICES && isHere(EAR) ? false : 'needs `npx studio setup --ears --lang en`', PLAYED = VOICES && POSIX ? false : 'needs `npx studio setup --lang en`';
after(() => Promise.all(made.map(r => r.done())));
afterEach(() => { for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k]; Object.assign(process.env, env); EAR.files = files; forgetTools(); });

describe('listen.py', { skip: REAL }, () => {
  let r: TestRoot, de: Record<string, Sound>, en: Record<string, Sound>;
  before(async () => {
    r = await makeRoot('empty');
    de = await speak(join(r.home, 'de'), [['zahlen', 'Das Dashboard zeigt drei Zahlen.'], ['preis', 'Ab 49 € im Monat.'], ['beispiel', 'Zum Beispiel Verträge, Rechnungen und Angebote.'], ['lang', 'Das Dashboard zeigt drei Zahlen und den Preis im Monat, und es geht immer weiter. '.repeat(8).trim()]].map(([id, text]) => ({ id: id!, text: text! })));
    en = await speak(join(r.home, 'en'), [{ id: 'team', text: 'Your team finds every contract in seconds.' }], 'en');
  });
  after(() => r.done());
  const line = (id: string, sound: Sound, text: string, more: Partial<Spoken> = {}): Spoken => ({ id, words: text.split(' '), sounds: [sound.file], ...more });

  it('is sure of what is said, and of nothing else', async () => {
    const { sure, instead } = await listen('de', [line('right', de.zahlen!, 'Das Dashboard zeigt drei Zahlen.'), line('between', de.preis!, 'Ab 49 Euro im Monat.'), line('wrong', de.zahlen!, 'Das Dashboard kennt drei Kunden.')]);
    assert.ok(sure.right![0]!.every(x => x > .6 && x <= 1), String(sure.right)); const [das, dashboard, kennt, drei, kunden] = sure.wrong![0]!;
    assert.ok(kennt! < .1 && kunden! < .1 && Math.min(das!, dashboard!, drei!) > .4, String(sure.wrong)); assert.deepEqual(instead, { right: {}, between: {}, wrong: { 2: 'zeigt', 4: 'Zahlen' } }, 'and says what it hears there');
    const { team } = (await listen('en', [line('team', en.team!, 'Your team finds any contract in minutes.')])).sure; team![0]!.forEach((x, i) => assert.ok(i === 3 || i === 6 ? x < .1 : x > .4, `${i}: ${team}`));
  });

  it('says what it hears instead only of the last sound of a line, and nothing if there is nothing', async () => {
    const { instead } = await listen('de', [line('more', de.zahlen!, 'Das neue Dashboard zeigt gerade drei Zahlen.'), line('two', de.preis!, 'Ab 49 Euro im Monat.', { sounds: [de.zahlen!.file, de.preis!.file] }), line('near', de.zahlen!, 'Das Dashboard kennt vier Zahlen.', { ask: false })]);
    assert.deepEqual(instead, { more: { 1: '', 4: '' }, two: {}, near: {} });
  });

  it('does not mind how a word is written, and takes the reading that is given with it', async () => {
    const { sure: got } = await listen('de', [line('sign', de.preis!, '', { words: ['Ab', '49 €', 'im', 'Monat'] }), line('digits', de.zahlen!, '„das Dashboard“ zeigt 3 zahlen'), line('words', de.preis!, '', { words: ['AB', 'neunundvierzig Euro', '(im)', 'Monat –'] }),
      line('and', de.beispiel!, 'zum Beispiel „Verträge“, Rechnungen & angebote'), line('read', de.preis!, '', { words: ['Ab', '49 €', 'mtl.'], other: ['Ab', '49 Euro', 'im Monat.'] })]);
    for (const [id, x] of Object.entries(got)) assert.ok(x[0]!.every(y => y > .4), `${id}: ${x}`);
  });

  it('hears a long film piece by piece, and the same every time', async () => {
    const film = Array.from({ length: 14 }, (_, i): Spoken => (i % 2 ? line(`l${i}`, de.zahlen!, 'Das Dashboard zeigt drei Zahlen.') : line(`l${i}`, de.preis!, 'Ab 49 Euro im Monat.', { sounds: i === 12 ? [de.preis!.file, de.zahlen!.file] : [de.preis!.file] })));
    const all = [...film, line('long', de.lang!, 'Das geht nicht.')], { sure: got } = await listen('de', all); assert.deepEqual(Object.keys(got), film.map(l => l.id), 'a line of more than 30 seconds has no answer');
    for (const { id, words, sounds } of film) { assert.deepEqual(got[id]!.map(x => x.length), sounds.map(() => words.length)); assert.ok(got[id]![0]!.every(x => x > .4), `${id}: ${got[id]}`); }
    assert.ok(Math.max(...got.l12![1]!.slice(0, 2)) < .1, 'the second sound says something else'); assert.deepEqual((await listen('de', all)).sure, got);
    const { sure: last } = await listen('de', all.map(l => ({ ...l, ask: l.id === 'l13' }))), [near, next] = Object.keys(last); assert.ok(!film.slice(0, 9).some(l => l.id === near), 'nobody has asked for the lines at the start, or for one that is near them');
    assert.deepEqual([last[next!], last.l13], [got[next!], got.l13]); assert.notDeepEqual(last[near!], got[near!], 'the last line of a piece stands at the start of the next one as well, so that the next line has a neighbour');
  });

  it('hears the sound of a film as well: two channels, 48 000 values a second', async () => {
    const { wav } = de.zahlen!, x = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length)), n = Math.floor(x.length / 22050 * 48000), out = Buffer.alloc(44 + n * 4), file = join(r.home, 'film.wav');
    wav.copy(out, 0, 0, 44); out.writeUInt16LE(2, 22); out.writeUInt32LE(48000, 24); out.writeUInt32LE(192000, 28); out.writeUInt16LE(4, 32); out.writeUInt32LE(n * 4, 40); out.writeUInt32LE(36 + n * 4, 4);
    for (let i = 0; i < n; i++) { const t = i * 22050 / 48000, k = Math.floor(t), v = Math.round(x[k]! + ((x[k + 1] ?? 0) - x[k]!) * (t - k)); out.writeInt16LE(v, 44 + i * 4); out.writeInt16LE(v, 46 + i * 4); }
    writeFileSync(file, out); const { l } = (await listen('de', [{ id: 'l', words: ['Das', 'Dashboard', 'zeigt', 'drei', 'Zahlen.'], sounds: [file] }])).sure; assert.ok(l![0]!.every(x => x > .6), String(l));
  });

  it('names a word that is clear in the voice alone and gets lost only in the finished sound', async () => {
    const x = await makeRoot(); made.push(x); change<Script>(join(x.dir, 'script.json'), s => { s.lines[1]!.say = { de: 'Per Frage durrch-suchbar.' }; }); await recordVoice(readProject(x.root, 'mini'), 'de', { again: true });
    const p = readProject(x.root, 'mini'), film = filmFor(p, 'de'), mix = await mixFilm(p, 'de'), word = film.lines[0]!.words[3]!; assert.deepEqual(await lostInMix(film, mix), [], 'music and effects of this film cover nothing');
    const wav = readFileSync(mix.wav), loud = join(x.home, 'loud.wav'), from = Math.round(word.a * 48000), n = Math.round(word.b * 48000) - from; for (let i = 0; i < n * 2; i++) wav.writeInt16LE(((i * 7919 * (i + 3)) % 60_000) - 30_000, 44 + from * 4 + i * 2); writeFileSync(loud, wav);        // a rattle, louder than the voice
    const lost = (await lostInMix(film, { ...mix, wav: loud }))!, [ort] = lost; assert.deepEqual(lost.map(w => [w.line, w.nr, w.word, w.at]), [['l1', 3, 'Ort', word.a]]); assert.ok(ort!.alone > .5 && ort!.sure < .2 && !/ort/i.test(ort!.instead), JSON.stringify(ort));
  });

  it('says what is wrong with its input', async () => {
    const says = (text: RegExp) => (e: StudioError & { exit?: number }): boolean => e.exit === 2 && text.test(e.message) && !/Traceback/.test(e.message);
    await assert.rejects(listen('fr', []), says(/^listen\.py: the ear does not understand the language "fr", only en and de$/));
    writeFileSync(join(r.home, 'page.wav'), '<html>'); for (const file of ['page.wav', 'nothing.wav']) await assert.rejects(listen('de', [{ id: 'a', words: ['Hallo'], sounds: [join(r.home, file)] }]), says(new RegExp(`^listen\\.py: cannot read .*${file}`)));
  });
});

describe('the sound that the ear gets', { skip: findTool('python') ? false : 'needs `npx studio setup`' }, () => {
  // listen.py with a recognizer that is played: it has its numbers for every time it listens, later on every word is clear. It notes from when to when there is sound
  const play = `import json, sys, numpy as np; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import listen; turns, loud = json.loads(sys.argv[2]), []
class Played:
    def __init__(self, files, lang): self.speller = self
    def line(self, words): return [[(0, None)] for _ in words]
    def listen(self, x, readings): loud.append((np.flatnonzero(np.diff(np.concatenate([[0], x > .1, [0]]))) / listen.RATE).round(2).tolist()); return np.array(turns.pop(0) if turns else [.9] * len(readings[0])), None
    def write(self, states, readings, k): return f'word {k}'
listen.Ear = Played; listen.main(); print(json.dumps(loud))`;
  let file: string; before(async () => {
    const r = await makeRoot('empty'), wav = Buffer.alloc(44 + 16000 * 2); made.push(r); file = join(r.home, 'a.wav'); wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(32000, 40);
    for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(8000, i); writeFileSync(file, wav);              // one second
  });
  const hear = async (lines: Partial<Spoken>[], turns: number[][] = [], closely?: boolean): Promise<[Answer, number[][]]> => (await run(tool('python'), ['-I', '-X', 'utf8', '-c', play, resolve(import.meta.dirname, '../voice'), JSON.stringify(turns)], { input: JSON.stringify({ ear: [], lang: 'de', closely, lines: lines.map((l, i) => ({ id: `l${i}`, words: ['Halle', 'drei'], sounds: [file], ...l })) }) })).out.toString().trim().split('\n').map(x => JSON.parse(x) as unknown) as [Answer, number[][]];

  it('is heard a second time where a word is hard to understand, half a second later, and the better number counts', async () => {
    const once = [[.2, 1.2]], twice = [...once, [.7, 1.7]];
    assert.deepEqual(await hear([{}], [[.1, .9], [.4, .7]], true), [{ sure: { l0: [[.4, .9]] }, instead: { l0: {} } }, twice]); assert.deepEqual(await hear([{}], [[.05, .9], [.19, .9]], true), [{ sure: { l0: [[.19, .9]] }, instead: { l0: { 0: 'word 0' } } }, twice]);
    assert.deepEqual(await hear([{}], [[.2, .9]], true), [{ sure: { l0: [[.2, .9]] }, instead: { l0: {} } }, once], 'nothing is unclear'); assert.deepEqual(await hear([{}], [[.1, .9]]), [{ sure: { l0: [[.1, .9]] }, instead: {} }, once], 'nobody wants to know it closely');
  });

  it('has a pause after every line, but none in a film that is cut into its lines, and always room for the second time', async () => {
    assert.deepEqual((await hear([{}, {}]))[1], [[.2, 1.2, 1.6, 2.6]]); assert.deepEqual((await hear([{ part: [0, .5] }, { part: [.25, 1] }]))[1], [[.2, 1.45]]);
    const full = await hear(Array(21).fill({}), [], true); assert.deepEqual(full[1].map(x => x.length / 2), [20, 2], '21 lines are 29.6 seconds, and with half a second more over 30. The last line is the neighbour of the next one'); assert.equal(Object.keys(full[0].sure).length, 21);
  });
});

it('the ear is a program of its own, without the voice engine and its licence', () => {
  const code = readFileSync(resolve(import.meta.dirname, '../voice/listen.py'), 'utf8'), names = [...code.matchAll(/^(?:import|from) (\w+)/gm)].map(m => m[1]);
  assert.deepEqual(names.sort(), ['json', 'numpy', 'onnxruntime', 're', 'sys', 'wave']); assert.doesNotMatch(code, /^[ \t]+(?:import|from \w+ import)|__import__|importlib/m);
});

describe('what is said about a word', () => {
  const words = (...nr: number[]): Heard[] => nr.map(n => ({ nr: n, word: '', sure: 0, instead: '' }));

  it('names it without the signs around it, the worst first, with what the ear hears', () => {
    const heard = unclearIn({ sure: { l1: [[1, 1, 1, 1], [.144, .9, .006, .02]] }, instead: { l1: { 0: 'alle', 2: '', 3: 'Herr' } } }, 'l1', '„Halle“: ab 49 € – per'); assert.deepEqual(heard.map(asHeard), ['"49 €" is 1 % clear and as good as not there', '"per" is 2 % clear and sounds like "Herr"', '"Halle" is 14 % clear and sounds like "alle"']); assert.deepEqual(heard.map(w => w.nr), [2, 3, 0]);
    assert.equal(asLost({ line: 'l4', at: 12.401, nr: 2, word: 'per', alone: .994, sure: .02, instead: 'Herr' }), '"per" in l4 at 12.4 s, 99 % clear in the voice alone, 2 % in the mix, where it sounds like "Herr"'); assert.match(asLost({ line: 'l4', at: 2, nr: 0, word: 'Ihr', alone: .6, sure: .1, instead: '' }), /, 10 % in the mix, where it is as good as not there$/);
  });

  it('puts a comma before it for the voice, where there is a place for one', () => {
    assert.equal(withCommas('Welche Frist hat der Wartungsvertrag Halle 3?', words(5)), 'Welche Frist hat der Wartungsvertrag, Halle 3?'); assert.equal(withCommas('Zwölf Filialen – und ein Bestand', words(4, 1)), 'Zwölf, Filialen – und ein, Bestand', 'a dash is not a word');
    for (const [say, nr] of [['Halle drei', 0], ['In Köln, Halle drei', 2], ['Bestellt – Halle drei', 1], ['Ab 49 € im Monat', 2]] as const) assert.equal(withCommas(say, words(nr)), null, say); assert.equal(withCommas('In Köln, Halle drei', words(2, 3)), 'In Köln, Halle, drei', 'only the second one has a place');
  });
});

it('the clearest recording is the one with the clearest worst word, then the one with the clearest words, and the calm one if that is only chance', () => {
  assert.equal(clearest([[.9, .05], [.3, .3], [.9, .2]]), 1, 'first its worst word'); assert.equal(clearest([[.9, .05], [.6, .7], [.55, .99], [.51, .6]]), 2, 'over 0.5 a word is understood, then all of them count');
  assert.equal(clearest([[.9, .05], [.9, .19]]), 0); assert.equal(clearest([[.9, .05], [.9, .21]]), 1); assert.equal(clearest([[.9, .45], [.9, .95]]), 0, 'nearly understood is good enough'); assert.equal(clearest([[.1, .1]]), 0);
});

// ---- the recordings, with an ear that is played

/** The film of the tests before anybody has spoken, on a computer on which the ear answers with the numbers of the test: line, recording, word. The last recording counts for all that follow, and what is not named is understood well. Instead of a word it hears "not that word". */
async function deaf(sure: Record<string, number[][]>, instead = ''): Promise<TestRoot & { read(): Project; record(o?: Parameters<typeof recordVoice>[2]): Promise<Recorded>; asked(): Spoken[][] }> {
  const r = await makeRoot(), python = tool('python'), wrap = join(r.home, 'python'), play = join(r.home, 'play.mjs'), log = join(r.home, 'asked.jsonl'); made.push(r); furnish(r.home);
  rmSync(join(r.dir, 'voice'), { recursive: true }); for (const lang of ['de', 'en']) rmSync(join(r.dir, `timing.${lang}.json`));
  EAR.files = files.map(f => ({ ...f, bytes: 3, sha256: createHash('sha256').update('ear').digest('hex') })); for (const f of EAR.files) writeFileSync(join(voiceDir(r.home), f.name), 'ear');
  writeFileSync(join(r.home, 'sure.json'), JSON.stringify(sure)); writeFileSync(play, `import { appendFileSync, readFileSync } from 'node:fs';
    const here = f => new URL(f, import.meta.url), { lines } = JSON.parse(readFileSync(0, 'utf8')), sure = JSON.parse(readFileSync(here('sure.json'), 'utf8')); appendFileSync(here('asked.jsonl'), JSON.stringify(lines) + '\\n');
    const say = lines.filter(l => l.ask !== false).map(l => [l.id, l.sounds.map((s, k) => { const n = +(/-(\\d)\\.wav$/.exec(s)?.[1] ?? k); return l.words.map((_, i) => (sure[l.id]?.[n] ?? sure[l.id]?.at(-1))?.[i] ?? .9); }), l.words]);
    console.log(JSON.stringify({ sure: Object.fromEntries(say), instead: Object.fromEntries(say.map(([id, all, words]) => [id, Object.fromEntries(all.at(-1).flatMap((x, i) => (x < .2 ? [[i, 'not ' + words[i]]] : [])))])) }));`);
  writeFileSync(wrap, `#!/bin/sh\ncase "$*" in *listen.py*) ${instead || `exec '${process.execPath}' '${play}'`};; esac\nexec '${python}' "$@"\n`); chmodSync(wrap, 0o755);
  process.env.STUDIO_HOME = r.home; process.env.STUDIO_PYTHON = wrap; forgetTools();
  const read = (): Project => readProject(r.root, 'mini');
  return { ...r, read, record: o => recordVoice(read(), 'de', o), asked: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(x => JSON.parse(x) as Spoken[]) : []) };
}
const sound = (r: TestRoot, id = 'l1'): Buffer => readFileSync(join(r.dir, 'voice', 'de', `${id}.wav`));
const leftovers = (r: TestRoot): string[] => readdirSync(r.dir, { recursive: true }).map(String).filter(f => /\.(tmp|part|lock)$|voice-|lines\.json/.test(f));

describe('the ear and the recordings', { skip: PLAYED }, () => {
  it('a line with a word that is hard to understand is spoken five times more, and the clearest recording stays', async () => {
    const r = await deaf({ l1: [[.9, .9, .05, .9], [.9, .9, .04, .9], [.9, .9, .6, .3], [.9, .8, .7, .9], [.9, .9, .1, .9], [.2, .9, .9, .9]] }), got = await r.record(), [l1, l2] = got.lines;
    assert.equal(got.ear, 'listened'); assert.deepEqual([l1!.takes, l1!.unclear, l2!.takes, l2!.unclear], [5, [], 0, []]);
    const all = await speak(join(r.home, 'all'), [0, 1, 2, 3, 4, 5].map(take => ({ id: `l1-${take}`, text: 'Alles an einem Ort.', take }))), l2calm = await speak(join(r.home, 'l2'), [{ id: 'l2', text: 'Per Frage durchsuchbar.' }]);
    assert.ok(sound(r).equals(all['l1-3']!.wav), 'the third one'); assert.ok(sound(r, 'l2').equals(l2calm.l2!.wav), 'nobody has complained about l2');
    const { dur, words } = r.read().timing.de!.lines.l1!; assert.equal(l1!.dur, dur); assert.equal(dur, all['l1-3']!.dur); assert.deepEqual(words, all['l1-3']!.words.map(w => w.slice(1)), 'the times belong to the recording that stays'); assert.notDeepEqual(words, all['l1-0']!.words.map(w => w.slice(1)));
    const [first, second, third, ...more] = r.asked(); assert.equal(more.length, 0); assert.deepEqual(first!.map(l => [l.id, l.words, l.sounds.length, l.ask]), [['l1', ['Alles', 'an', 'einem', 'Ort.'], 1, true], ['l2', ['Per', 'Frage', 'durchsuchbar.'], 1, true]]);
    assert.deepEqual(second!.map(l => [l.id, l.sounds.length, l.ask]), [['l1', 6, true], ['l2', 1, false]], 'l2 is only there because l1 is heard next to it'); assert.deepEqual(third, [{ ...first![0], sounds: [second![0]!.sounds[3]] }, first![1]], 'the film as it stays'); assert.deepEqual(leftovers(r), []);
  });

  it('the calm recording stays if no other one is clearly better, and the word is named', async () => {
    const r = await deaf({ l1: [[.9, .1, .9, .05], [.9, .12, .9, .07], [.9, .06, .9, .9]], l2: [[.9, .9, .02], [.9, .9, .01]] }), { lines } = await r.record();
    assert.deepEqual(lines.map(l => [l.id, l.takes, l.unclear]), [['l1', 5, [{ nr: 3, word: 'Ort', sure: .05, instead: 'not Ort.' }, { nr: 1, word: 'an', sure: .1, instead: 'not an' }]], ['l2', 5, [{ nr: 2, word: 'durchsuchbar', sure: .02, instead: 'not durchsuchbar.' }]]]); assert.equal(r.asked().length, 2, 'nothing has changed since the first time');
    const calm = await speak(join(r.home, 'calm'), [{ id: 'l1', text: 'Alles an einem Ort.' }, { id: 'l2', text: 'Per Frage durchsuchbar.' }]); for (const id of ['l1', 'l2']) assert.ok(sound(r, id).equals(calm[id]!.wav), id);
  });

  it('what is recorded already is listened to again, but not spoken again', async () => {
    const r = await deaf({ l2: [[.9, .1, .9]] }); await r.record(); const before = sound(r, 'l2'), n = r.asked().length, got = await r.record();
    assert.deepEqual(got.lines.map(l => [l.state, l.takes, l.unclear]), [['kept', 0, []], ['kept', 0, [{ nr: 1, word: 'Frage', sure: .1, instead: 'not Frage' }]]]); assert.equal(r.asked().length, n + 1); assert.ok(sound(r, 'l2').equals(before));
  });

  it('hears a single line next to the others as they are in the film', async () => {
    const r = await deaf({}); change<Script>(join(r.dir, 'script.json'), s => { s.lines.unshift({ id: 'l3', scene: 's02', fact: 'none', text: { de: 'Für 49 € – „sofort“ ✅' }, say: { de: 'Für 49-Euro sofort.' } }); }); await r.record({ line: ['l1', 'l2'] });
    change<Script>(join(r.dir, 'script.json'), s => { s.lines.at(-1)!.text.de = 'Per Frage sofort da.'; }); await r.record({ line: ['l3'] });
    const [one, two] = r.asked(); assert.deepEqual(one!.map(l => l.id), ['l1', 'l2'], 'l3 is not recorded yet');
    assert.deepEqual(two!.map(({ sounds, ...l }) => l), [{ id: 'l1', words: ['Alles', 'an', 'einem', 'Ort.'], ask: false }, { id: 'l3', words: ['Für', '49 € –', '„sofort“'], other: ['Für', '49 Euro', 'sofort.'], ask: true }], 'the recording of l2 has other words than the text by now');
    assert.equal(two![0]!.sounds[0], join(r.dir, 'voice/de/l1.wav'));
  });

  it('without an ear, and with one that does not work, the voice speaks as ever', async () => {
    const calm = await speak(join((await deaf({})).home, 'calm'), [{ id: 'l1', text: 'Alles an einem Ort.' }]);
    for (const [instead, ear] of [['gone', 'missing'], ['damaged', 'broken'], ['echo "ImportError: no luck" >&2; exit 1', 'broken'], ['echo "{}"; kill -9 $$', 'broken'], ['echo "no JSON"; exit 0', 'broken']] as const) {
      const own = instead === 'gone' || instead === 'damaged', r = await deaf({ l1: [[.01, .01, .01, .01], [.9, .9, .9, .9]] }, own ? '' : instead), file = join(voiceDir(), EAR.files[1]!.name); if (instead === 'gone') rmSync(file); if (instead === 'damaged') writeFileSync(file, 'oar');        // as long as before, so it could start and hear nonsense
      const got = await r.record(); assert.deepEqual([got.ear, ...got.lines.map(l => [l.state, l.takes, l.unclear])], [ear, ['new', 0, []], ['new', 0, []]]); assert.ok(sound(r).equals(calm.l1!.wav)); assert.deepEqual(r.asked(), []); assert.deepEqual(leftovers(r), []);
    }
  });

  it('can be stopped while it listens', async () => {
    const r = await deaf({}, 'exec sleep 60'), stop = new AbortController(), t = performance.now(); setTimeout(() => stop.abort(), 6000);
    await assert.rejects(r.record({ signal: stop.signal }), (e: StudioError) => e.code === 'stopped'); assert.ok(performance.now() - t < 20_000); assert.deepEqual(leftovers(r), []); assert.equal(existsSync(join(r.dir, 'timing.de.json')), false);
  });
});

describe('the ear and the finished sound', { skip: PLAYED }, () => {
  const sound = async (sure: Record<string, number[][]>, instead?: string): Promise<{ r: Awaited<ReturnType<typeof deaf>>; film: ReturnType<typeof filmFor>; mix: { wav: string; stems: Record<'voice' | 'music' | 'effects', string>; missing: string[] } }> => {
    const r = await deaf(sure, instead); for (const lang of ['de', 'en'] as const) writeVoice(r.root, lang); return { r, film: filmFor(r.read(), 'de'), mix: { wav: 'mix.wav', stems: { voice: 'voice.wav', music: '', effects: '' }, missing: [] } };
  };

  it('names only words that are clear alone, with their second', async () => {
    const { r, film, mix } = await sound({ l1: [[.9, .4, .9, .9], [.1, .05, .2, .9]], l2: [[.9, .9, .6], [.9, .9, .01]] }), [l1, l2] = film.lines;
    assert.deepEqual(await lostInMix(film, mix), [{ line: 'l1', nr: 0, word: 'Alles', at: l1!.words[0]!.a, alone: .9, sure: .1, instead: 'not Alles' }, { line: 'l2', nr: 2, word: 'durchsuchbar', at: l2!.words[2]!.a, alone: .6, sure: .01, instead: 'not durchsuchbar.' }]);
    const parts = (): unknown => r.asked().at(-1)!.map(l => l.part); assert.deepEqual(r.asked()[0]!.map(({ part, ...l }) => l), film.lines.map(l => ({ id: l.id, words: l.words.map(w => w.text), sounds: ['voice.wav', 'mix.wav'] }))); assert.deepEqual(parts(), [[0, l2!.at - .3], [l2!.at - .3, film.duration]], 'the film as it is, with the music between the lines');
    assert.deepEqual((await lostInMix({ ...film, duration: 30, lines: [{ ...l2!, at: 12 }, l1!] }, mix))!.map(w => w.line), ['l1', 'l2'], 'in the order of the film'); assert.deepEqual(parts(), [[0, l1!.at + l1!.dur + 2], [12 - .3, 12 + l2!.dur + 2]], 'but not more than two seconds without a word');
    const end = .1 + l1!.dur; await lostInMix({ ...film, lines: [{ ...l1!, at: .1 }, { ...l2!, at: end + .1 }] }, mix); assert.deepEqual(parts(), [[0, end], [end, end + .1 + l2!.dur + 2]], 'nothing before the start of the film, and no piece of the line before');
  });

  it('leaves out what is not in it, and says nothing without an ear that works', async () => {
    const { r, film, mix } = await sound({ l1: [[.9], [.1]], l2: [[.9], [.1]] }); assert.deepEqual((await lostInMix({ ...film, lines: film.lines.map(l => (l.id === 'l1' ? { ...l, guess: true } : l)) }, mix))!.map(w => w.line), ['l2']);
    assert.deepEqual((await lostInMix(film, { ...mix, missing: ['l2'] }))!.map(w => w.line), ['l1']); rmSync(join(voiceDir(), EAR.files[1]!.name)); assert.equal(await lostInMix(film, mix), null); assert.equal(r.asked().length, 2);
    const broken = await sound({}, 'exit 1'); assert.equal(await lostInMix(broken.film, broken.mix), null); const damaged = await sound({ l1: [[.9], [.1]] }); writeFileSync(join(voiceDir(), EAR.files[0]!.name), 'oar'); assert.equal(await lostInMix(damaged.film, damaged.mix), null);
    const slow = await sound({}, 'exec sleep 60'), stop = new AbortController(); setTimeout(() => stop.abort(), 300); await assert.rejects(lostInMix(slow.film, slow.mix, stop.signal), (e: StudioError) => e.code === 'stopped');
  });
});

describe('what the commands say', { skip: PLAYED }, () => {
  const say = async (r: TestRoot, name: string, input: object = {}): Promise<Result> => { const got = await runCommand(name, { film: 'mini', lang: 'de', ...input }, { root: r.root, who: 'claude-code', say: () => {} }); assert.ok(got.ok, got.text); return got; };
  const row = (text: string, start: RegExp): string => { const all = text.split('\n').filter(l => start.test(l)); assert.equal(all.length, 1, `${start}: ${all.length} rows in\n${text}`); return all[0]!; };

  it('voice names the word, what the ear hears and what helps, with one command for a line', async () => {
    const r = await deaf({ l1: [[.9, .9, .9, .05]], l2: [[.9, .1, .9], [.9, .9, .9]] }), { text } = await say(r, 'voice', { ahead: true });
    assert.equal(row(text, /HARD TO/), '   HARD TO UNDERSTAND: "Ort" is 5 % clear and sounds like "not Ort.". This is the clearest of 6 recordings.'); assert.match(text, /^l2 new, .*\n   read as: .*\n   a word was hard to understand, so this is the clearest of 6 recordings$/m);
    assert.equal(row(text, /comma before/), 'A comma before the unclear word in l1 often helps, only for the voice: npx studio op mini set lines/l1/say/de "Alles an einem, Ort."'); row(text, /^What helps if a comma does not/);
    assert.equal(text.split('\n')[0], 'Voice "de_DE-thorsten-medium" (de): 2 recorded, 0 kept. Hard to understand: "Ort" in l1', 'the studio page shows only this line');
    assert.doesNotMatch(text, /understands every word/); const again = await say(r, 'voice', { line: ['l1'], ahead: true }); assert.equal(row(again.text, /HARD TO/), '   HARD TO UNDERSTAND: "Ort" is 5 % clear and sounds like "not Ort.".', 'nothing was recorded now');
  });

  it('a word that has a better spelling gets that one, and only the others get a comma', async () => {
    const r = await deaf({ l1: [[.9, .9, .9, .9, .01]], l2: [[.01, .9, .9, .02]] }); change<Script>(join(r.dir, 'script.json'), s => { s.lines[0]!.text.de = 'Jede Frage an die KI.'; s.lines[1]!.text.de = 'Chat in jedem Ort.'; s.cues = []; });
    change<Edit>(join(r.dir, 'edit.json'), e => { for (const m of e.moves) if (m.cue) { delete m.cue; delete m.off; m.t = 0; } for (const x of e.effects) if (x.cue) { delete x.cue; delete x.off; x.t = 0; } });
    const { text } = await say(r, 'voice', { ahead: true }); assert.equal(row(text, /^"KI" in l1/), '"KI" in l1 is often heard wrong. With "Ka-Ih" it sounds better: npx studio op mini set lines/l1/say/de "Jede Frage an die Ka-Ih."');
    assert.equal(row(text, /^"Chat" in l2/), '"Chat" in l2 is often heard wrong. With "Tschätt", and a comma before the unclear word, it sounds better: npx studio op mini set lines/l2/say/de "Tschätt in jedem, Ort."'); assert.doesNotMatch(text, /^A comma before/m);
  });

  it('voice says that every word is understood, nothing without an ear, and what to do about one that does not work', async () => {
    const all = await say(await deaf({ l2: [[.9, .1, .9], [.9, .9, .9]] }), 'voice', { ahead: true }); assert.match(all.text, /^The ear of the studio understands every word\.$/m); assert.doesNotMatch(all.text, /What helps/);
    const none = await deaf({}); rmSync(join(voiceDir(), EAR.files[1]!.name)); assert.doesNotMatch((await say(none, 'voice', { ahead: true })).text, /\bear\b|understand/);
    const { text } = await say(await deaf({}, 'exit 1'), 'voice', { ahead: true }); assert.match(text, /^The ear of the studio does not work, so nobody has listened to these recordings: npx studio doctor$/m); assert.doesNotMatch(text, /understands every word/);
  });

  it('check 6 names what is hard to understand, in every film and on every computer, until it is recorded better', async () => {
    const r = await deaf({ l1: [[.9, .9, .9, .05]] }), hints = async (lang = 'de') => (await loud(readProject(r.root, 'mini'), 'tall', lang)).hints ?? []; assert.deepEqual(await hints(), []); await say(r, 'voice', { ahead: true });
    const { lines } = filmFor(readProject(r.root, 'mini'), 'de'), l1 = lines.find(l => l.id === 'l1')!, want = [{ key: 'unclear l1', at: l1.at, to: l1.at + l1.dur, text: 'a word is hard to understand in "Alles an einem Ort." (l1): "Ort" is 5 % clear and sounds like "not Ort.".', fix: 'npx studio voice mini says what helps. The ear can be wrong: if a person understands the word, leave it.' }];
    assert.deepEqual(await hints(), want); rmSync(join(voiceDir(), EAR.files[1]!.name)); assert.deepEqual(await hints(), want, 'the note stands beside the recording, so no ear is needed'); assert.deepEqual(await hints('en'), [], 'the other language has its own recordings');
    change<Script>(join(r.dir, 'script.json'), s => { s.lines[0]!.text.de = 'Alles an diesem Ort.'; }); assert.deepEqual(await hints(), [], 'this recording says something else, so its note is worth nothing');
  });

  it('sound names the words that get lost under music and effects, with what helps', async () => {
    const r = await deaf({ l1: [[.9, .9, .9, .9], [.9, .9, .9, .1]], l2: [[.9], [.9]] }); writeVoice(r.root, 'de'); const { text, data } = await say(r, 'sound'), at = (data as { covered: { at: number }[] }).covered.map(w => w.at.toFixed(1));
    assert.equal(at.length, 1); assert.match(row(text, /^Hard to understand/), new RegExp(`^Hard to understand: "Ort" in l1 at ${at[0]} s, 90 % clear in the voice alone, 10 % in the mix, where it sounds like "not Ort\\."\\. Lower the music \\(npx studio op mini set volume/music 0\\.48\\) or move the effects away from these words\\.$`));
    const many = await deaf({ l1: [[.9], [.1]], l2: [[.9], [.1]] }); writeVoice(many.root, 'de'); writeFileSync(join(many.home, 'sure.json'), JSON.stringify({ l1: [[.9, .9, .9, .9], [.1, .1, .1, .1]], l2: [[.9, .9, .9], [.1, .9, .9]] }));
    assert.match(row((await say(many, 'sound')).text, /^Hard to understand/), /"einem" in l1 at [^;]*; and 2 more words\. Lower the music/); rmSync(join(voiceDir(), EAR.files[1]!.name)); assert.doesNotMatch((await say(many, 'sound')).text, /Hard to understand|ear of the studio/);
    const broken = await deaf({}, 'exit 1'); writeVoice(broken.root, 'de'); assert.match((await say(broken, 'sound')).text, /^The ear of the studio does not work, so nobody has listened to the mix: npx studio doctor$/m);
  });
});
