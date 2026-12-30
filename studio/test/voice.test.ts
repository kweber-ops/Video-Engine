// The voice: what gets recorded, what stays, and whether the seconds of the words are right. Speaks for real, so it needs `npx studio setup --lang en`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, afterEach, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Edit, Line, Script } from '../engine/types.ts';
import { wordsOf } from '../engine/words.ts';
import { locked, readEvents } from '../project/events.ts';
import type { StudioError } from '../project/paths.ts';
import { sourcePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject, VOICES, type Project } from '../project/read.ts';
import { forgetTools, pythonDir, run, tool, voiceDir } from '../setup/tools.ts';
import { recordVoice, type Recorded } from '../voice/record.ts';
import { EAR, hintsFor, VOICE_LIST } from '../voice/voices.ts';
import { change, makeRoot, readFile, type TestRoot } from './helpers.ts';
import { furnish, speak } from './voices.ts';

const made: TestRoot[] = [], home = mkdtempSync(join(tmpdir(), 'studio-test-home-')); furnish(home); process.env.STUDIO_HOME = home;              // the voices of this computer without its ear, which would listen to every recording. ear.test.ts is about that
const before = { ...process.env }, POSIX = process.platform !== 'win32';
after(async () => { await Promise.all(made.map(r => r.done())); rmSync(home, { recursive: true, force: true }); });
/** Not `process.env = {...}`: a plain object does not know on Windows that Path and PATH are the same. */
const restore = (): void => { for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k]; Object.assign(process.env, before); forgetTools(); };
afterEach(restore);

/** The film of the tests before anybody has spoken. */
async function silent(edit?: (s: Script) => void): Promise<TestRoot> {
  const r = await makeRoot(); made.push(r);
  rmSync(join(r.dir, 'voice'), { recursive: true }); for (const lang of ['de', 'en']) rmSync(join(r.dir, `timing.${lang}.json`));
  if (edit) script(r, edit);
  return r;
}
const script = (r: TestRoot, f: (s: Script) => void): void => change<Script>(join(r.dir, 'script.json'), f);
const read = (r: TestRoot): Project => readProject(r.root, 'mini');
const record = (r: TestRoot, lang = 'de', o?: Parameters<typeof recordVoice>[2]): Promise<Recorded> => recordVoice(read(r), lang, o);
const sha256 = (x: Buffer | string): string => createHash('sha256').update(x).digest('hex');
const states = (got: Recorded): string => got.lines.map(l => `${l.id} ${l.state}`).join(', ');
/** Every file of the film except the log, with its content and the time it was written. */
const files = (r: TestRoot): string[] => (readdirSync(r.dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile() && f.name !== 'events.jsonl')
  .map(f => join(f.parentPath, f.name)).sort().map(f => `${f.slice(r.dir.length)} ${statSync(f).mtimeMs} ${readFileSync(f).toString('base64').slice(-4000)}`);
const leftovers = (r: TestRoot): string[] => readdirSync(r.dir, { recursive: true }).map(String).filter(f => /\.(tmp|part|lock)$|voice-|lines\.json/.test(f));

interface Wav { rate: number; dur: number; loud: boolean[] }
/** A WAV of the voice, and for every 5 ms whether something can be heard (above -45 dB). */
function wav(file: string): Wav {
  const b = readFileSync(file), rate = b.readUInt32LE(24), n = b.readUInt32LE(40) / 2, block = Math.round(rate * .005), loud: boolean[] = [];
  assert.deepEqual([b.toString('latin1', 0, 4), b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt16LE(34)], ['RIFF', 1, 1, 16]);
  for (let i = 0; i + block <= n; i += block) { let e = 0; for (let k = i; k < i + block; k++) e += (b.readInt16LE(44 + k * 2) / 32768) ** 2; loud.push(Math.sqrt(e / block) > 10 ** (-45 / 20)); }
  return { rate, dur: n / rate, loud };
}
/** A film with these texts instead of its own. */
const saying = (lang: string, texts: string[], say: Record<number, string> = {}): Promise<TestRoot> => silent(s => {
  s.lines = texts.map((t, i): Line => ({ id: `l${i + 1}`, scene: 's01', fact: 'none', text: { de: t, en: t }, ...(say[i] ? { say: { [lang]: say[i] } } : {}) }));
});

describe('record the voice', { concurrency: 3 }, () => {
  it('records what is missing', async () => {
    const r = await silent();
    for (const [lang, voice] of Object.entries(VOICES)) {
      const got = await record(r, lang, { who: 'claude-code' });
      assert.equal(states(got), 'l1 new, l2 new'); assert.deepEqual([got.gone, got.problems], [[], []]);
      assert.deepEqual(got.hints, lang === 'de' ? [{ line: 'l2', word: 'durchsuchbar', say: 'durrch-suchbar' }] : []);
      const t = read(r).timing[lang]!;
      assert.deepEqual([t.version, t.lang, t.voice, Object.keys(t.lines)], [1, lang, voice, ['l1', 'l2']]);
      for (const l of got.lines) {
        const at = t.lines[l.id]!, w = wav(join(r.dir, at.file));
        assert.equal(at.file, `voice/${lang}/${l.id}.wav`); assert.equal(w.rate, 22050); assert.ok(Math.abs(w.dur - at.dur) < .001 && l.dur === at.dur);
        assert.ok(at.dur > .5 && at.dur < 2.5 && l.room > 0, `${l.id}: ${at.dur} s, room ${l.room}`);
      }
    }
    assert.deepEqual(problems(read(r), { voice: true }), []); assert.deepEqual(leftovers(r), []);
    const log = readEvents(r.root, 'mini');
    assert.deepEqual(log.map(e => [e.who, e.role, e.do]), ['de/l1', 'de/l2', 'en/l1', 'en/l2'].map(x => ['claude-code', 'voice', `record ${x}`]));
    assert.match(log[0]!.text, /l1.*Alles an einem Ort/);
  });

  it('leaves the rest alone', async () => {
    const r = await silent(); await record(r);
    const first = files(r), log = readFile(join(r.dir, 'events.jsonl'));
    assert.equal(states(await record(r)), 'l1 kept, l2 kept'); assert.deepEqual(files(r), first); assert.equal(readFile(join(r.dir, 'events.jsonl')), log);

    script(r, s => { s.lines[0]!.text.de = 'Alles an nur einem Ort.'; });
    const l2 = first.filter(f => /l2\.wav/.test(f)), old = read(r).timing.de!.lines;
    assert.equal(states(await record(r)), 'l1 changed, l2 kept');
    assert.deepEqual(files(r).filter(f => /l2\.wav/.test(f)), l2); assert.deepEqual(read(r).timing.de!.lines.l2, old.l2); assert.notEqual(read(r).timing.de!.lines.l1!.of, old.l1!.of);

    const second = files(r), only = await record(r, 'de', { line: ['l2'], again: true });
    assert.equal(states(only), 'l2 again'); assert.deepEqual(files(r).filter(f => /l1\.wav|timing/.test(f)).map(f => f.split(' ')[2]), second.filter(f => /l1\.wav|timing/.test(f)).map(f => f.split(' ')[2]));   // the same sound again
    assert.notDeepEqual(files(r).filter(f => /l2\.wav/.test(f)), l2);
    assert.equal(readEvents(r.root, 'mini').length, 4);
  });

  it('another speed or a lost file needs a new recording', async () => {
    const r = await silent(); const { lines } = await record(r);
    script(r, s => { s.lines[1]!.speed = { de: .8 }; });
    const got = await record(r);
    assert.equal(states(got), 'l1 kept, l2 changed'); assert.ok(got.lines[1]!.dur > lines[1]!.dur + .05);
    rmSync(join(r.dir, 'voice', 'de', 'l1.wav')); assert.equal(states(await record(r)), 'l1 new, l2 kept');
  });

  it('words are the words of the text', async () => {
    const texts = ['Verträge, E-Mails und Excel-Listen – alles an einem Ort.', 'Für 49,90 € im Monat, 100 % lokal.', 'Fragen & Antworten: Es ist da. Und zwar 2026 in 24 Stunden!', '„Wo steht das?“\nDie KI weiß es.', '– Fertig –'];
    const r = await saying('de', texts, { 1: 'Für 49-Euro-90 im Monat, hundert-Prozent lokal.' }), got = await record(r), t = read(r).timing.de!.lines;
    texts.forEach((text, i) => {
      const { words, dur, file } = t[`l${i + 1}`]!, w = wav(join(r.dir, file));
      assert.equal(words.length, wordsOf(text).length, text); assert.ok(Math.abs(w.dur - dur) < .001);
      words.forEach(([a, b], k) => { assert.ok(a >= (words[k - 1]?.[1] ?? 0) && b > a && b <= dur, `${text}: word ${k + 1} lasts from ${a} to ${b}`); });
      assert.match(got.lines[i]!.read, new RegExp(`^${wordsOf(text)[0]!.replace(/[.?]/g, '\\$&')} \\[.+\\]$`)); assert.equal(got.lines[i]!.read.split(/\]  /).length, words.length);
    });
    assert.match(got.lines[2]!.read, /^Fragen \[frˈɑːɡən ˈʊnt\]  Antworten/); assert.ok(t.l3!.words[1]![0] - t.l3!.words[0]![1] < .1, 'the "&" is spoken, so its time belongs to the word before');

    const r2 = await saying('de', ['Die KI weiß es.']), a = (await record(r2)).lines[0]!; script(r2, s => { s.lines[0]!.say = { de: 'Die Ka-Ih weiß es.' }; });
    const sound = readFileSync(join(r2.dir, 'voice/de/l1.wav')), b = (await record(r2)).lines[0]!;
    assert.notDeepEqual(readFileSync(join(r2.dir, 'voice/de/l1.wav')), sound); assert.equal(read(r2).timing.de!.lines.l1!.words.length, 4);
    assert.match(b.read, /^Die \[.*\]  KI \[kˈɑːˈiː\]  weiß/); assert.notEqual(a.read, b.read);
  });

  for (const [lang, texts] of Object.entries({
    de: ['Sieben Suchen, sieben Orte – und jeder sucht selbst.', 'Verträge. Protokolle. Preise. Alles da.', 'Frag einfach: Wo steht das? Antwort: hier!', 'Ab 1.000 Seiten, bis 31.12.2026 und für 3,5 Mio. Dokumente.', 'Mit Ihrer Firma, nicht über sie; ganz ohne Cloud.'],
    en: ['It\'s here, and we\'ll show you.', 'Contracts, e-mails, lists – all in one place.', 'Ask it: where\'s the customer\'s contract? Right there!', 'From $1,250 a month, or 30% less until December 24, 2026.', 'Dr. Smith\'s state-of-the-art search isn\'t slow; it\'s GDPR-compliant.', 'Speak up. Steel, spleen, school.'],
  })) it(`a word starts where its sound starts (${lang})`, async () => {
    const r = await saying(lang, texts); await record(r, lang);
    let pauses = 0; const off: number[] = [];
    texts.forEach((text, i) => {
      const { words, file } = read(r).timing[lang]!.lines[`l${i + 1}`]!, { loud } = wav(join(r.dir, file));
      assert.equal(words.length, wordsOf(text).length, text);
      for (let a = 0; a < loud.length;) {                                          // every silence of 60 ms or more, and the word that is nearest to its end
        if (loud[a]) { a++; continue; }
        let z = a; while (z < loud.length && !loud[z]) z++;
        if (z < loud.length && (a === 0 || z - a >= 12)) { pauses++; off.push(Math.min(...words.map(w => Math.abs(w[0] - z * .005)))); }
        a = z;
      }
    });
    off.sort((a, b) => a - b);
    assert.ok(pauses >= texts.length * 2, `${pauses} pauses`); assert.ok(off[off.length >> 1]! <= .01, `median ${off[off.length >> 1]} s`);
    assert.ok(off[Math.floor(off.length * .75)]! <= .03, `three of four within ${off[Math.floor(off.length * .75)]} s: ${off.join(' ')}`);     // the rest is the short silence inside of a "t" or "k"
  });

  it('the same text sounds the same', async () => {
    const [a, b] = await Promise.all([silent(), silent()]);
    await record(a); await record(b, 'de', { line: ['l2'] }); await record(b);
    for (const f of ['voice/de/l1.wav', 'voice/de/l2.wav', 'timing.de.json']) assert.ok(readFileSync(join(a.dir, f)).equals(readFileSync(join(b.dir, f))), f);
  });

  it('a decomposed umlaut from a Mac is the same word', async () => {
    const [a, b] = await Promise.all([saying('de', ['Für Verträge.'.normalize('NFC')]), saying('de', ['Für Verträge.'.normalize('NFD')])]);
    await record(a); await record(b); assert.ok(readFileSync(join(a.dir, 'voice/de/l1.wav')).equals(readFileSync(join(b.dir, 'voice/de/l1.wav'))));
  });

  it('does not read the names of signs aloud', async () => {
    const r = await saying('de', ['Fertig 🎉 in 5 Minuten™ 👍🏽', 'Fertig in 5 Minuten', 'ℹ Neu']), got = await record(r), sound = (id: string): Buffer => readFileSync(join(r.dir, `voice/de/${id}.wav`));
    assert.ok(sound('l1').equals(sound('l2'))); assert.match(got.lines[0]!.read, /^Fertig \[[^ ]+\]  in \[[^ ]+\]  5 \[[^ ]+\]  Minuten™ \[[^ ]+\]$/); assert.equal(read(r).timing.de!.lines.l3!.words.length, 2);
    assert.equal(wordsOf('ℹ Neu').length, 2, 'the one sign among them that counts as a letter');
  });

  it('brackets and signs of control that stand alone do no harm', async () => {
    const r = await saying('de', ['Verträge und [ Preise ] hier.', 'Verträge\u0000 und\u0007 Preise.', 'Verträge und Preise.']), got = await record(r), sound = (id: string): Buffer => readFileSync(join(r.dir, `voice/de/${id}.wav`));
    assert.match(got.lines[0]!.read, /^Verträge \[[^\[\]]+\]  und \[ʊnt\]  Preise \[[^\[\]]+\]  hier\. \[[^\[\]]+\]$/); assert.ok(sound('l2').equals(sound('l3')));
  });

  it('a line in which nothing can be spoken says so', async () => {
    const texts = ['–', '🎉', '   ', '…'], r = await saying('de', texts);
    await assert.rejects(record(r), (e: StudioError) => { texts.forEach((_, i) => assert.match(e.message, new RegExp(`The line l${i + 1}: there is no word that can be spoken`))); return e.code === 'voice-text' && e.fix!.includes(`npx studio op mini set lines/${/^The line (l\d):/.exec(e.message)![1]}/text/de `); });
  });

  it('all problems at once', async () => {
    const r = await silent(s => { s.lines[0]!.say = { de: 'Alles an einem.' }; s.lines[1]!.text.de = 'Für 1 000 000 Euro.'; }), was = files(r);
    await assert.rejects(record(r), (e: StudioError) => {
      assert.match(e.message, /l1.*4 words.*3/); assert.match(e.message, /l2.*"1" and "000" and "000"/); assert.equal(e.message.split('\n').length, 2);
      assert.doesNotMatch(e.message + e.fix, /Traceback|File "|voice\.py/); assert.match(e.fix!, /say/); return e.code === 'voice-text';
    });
    assert.deepEqual(files(r), was); assert.deepEqual(leftovers(r), []);
    assert.equal(states(await record(r, 'en')), 'l1 new, l2 new');                                             // the other language is fine
    script(r, s => { delete s.lines[0]!.text.de; s.lines[1]!.text.de = 'Gut.'; s.lines[1]!.speed = { de: 9 }; });
    await assert.rejects(record(r), (e: StudioError) => /l1 has no text in "de"/.test(e.message) && /l2.*speed.*0\.5 to 2/.test(e.message));
    script(r, s => { s.lines[0]!.text.de = 'Für 1 000 000 Euro.'; s.lines[1]!.text.de = 'Über 2 000 000 Nutzer.'; delete s.lines[0]!.say; delete s.lines[1]!.speed; });
    await assert.rejects(record(r), (e: StudioError) => /line l1: cannot tell.*\nThe line l2: cannot tell/.test(e.message));
  });

  it('two at the same time', async () => {
    const r = await silent(), child = resolve(import.meta.dirname, 'child-voice.ts');
    const out = await Promise.all([['de', 'l1'], ['de', 'l2'], ['en']].map(a => run(process.execPath, [child, r.root, ...a])));
    assert.deepEqual(out.map(o => o.out.toString().trim()), ['l1 new', 'l2 new', 'l1 new, l2 new']);
    assert.deepEqual(problems(read(r), { voice: true }), []); assert.equal(readEvents(r.root, 'mini').length, 4); assert.deepEqual(leftovers(r), []);
  });

  it('needs the film for itself only to write', async () => {
    const r = await silent(), spoken = (): boolean => leftovers(r).some(f => f.endsWith('voice.json')); let job!: Promise<Recorded>;
    await locked(r.dir, async () => {                                               // somebody else writes all this time
      job = record(r); for (const end = Date.now() + 60_000; !spoken() && Date.now() < end;) await sleep(5);
      assert.ok(spoken(), 'the voice speaks without waiting for the film'); await sleep(400); assert.ok(!existsSync(join(r.dir, 'voice')), 'but it does not write');
    });
    assert.equal(states(await job), 'l1 new, l2 new'); assert.deepEqual(leftovers(r), []);
  });

  it('stopping changes nothing', async () => {
    const r = await silent(); await record(r); const was = files(r), stop = new AbortController();
    script(r, s => { s.lines[0]!.text.de = 'Etwas anderes.'; s.lines.push(...Array.from({ length: 40 }, (_, i): Line => ({ ...s.lines[1]!, id: `m${i}`, text: { de: 'Und noch ein Satz. '.repeat(8), en: 'x' } }))); }); const now = files(r);
    const job = record(r, 'de', { signal: stop.signal }), t = Date.now();
    while (!leftovers(r).some(f => f.endsWith('l1.wav')) && Date.now() - t < 60_000) await sleep(5);                                              // the first line is spoken, the others would need half a minute
    assert.ok(leftovers(r).some(f => f.endsWith('l1.wav'))); const asked = Date.now(); stop.abort();
    await assert.rejects(job, (e: StudioError) => e.code === 'stopped'); assert.ok(Date.now() - asked < 5000, 'the voice does not go on alone');
    assert.deepEqual(files(r), now); assert.deepEqual(files(r).filter(f => !f.startsWith('/script')), was.filter(f => !f.startsWith('/script'))); assert.deepEqual(leftovers(r), []);
    await assert.rejects(record(r, 'de', { signal: stop.signal }), (e: StudioError) => e.code === 'stopped');
  });

  it('what a program that was ended has left behind goes with the next recording', async () => {
    const r = await silent(), child = spawn(process.execPath, [resolve(import.meta.dirname, 'child-voice.ts'), r.root, 'de'], { stdio: 'ignore' }), t = Date.now();
    while (!leftovers(r).length && Date.now() - t < 60_000) await sleep(5);
    child.kill('SIGKILL'); await once(child, 'exit'); assert.ok(leftovers(r).length);
    mkdirSync(join(r.dir, 'voice/de'), { recursive: true }); writeFileSync(join(r.dir, 'voice/de/.l1.wav.0153dd90.0.tmp'), 'ended while it wrote');
    const other = join(r.dir, `out/.voice-0153dd90.${process.ppid}.tmp`); mkdirSync(other);                      // of a program that still runs
    assert.equal(states(await record(r)), 'l1 new, l2 new'); assert.deepEqual(leftovers(r), [other.slice(r.dir.length + 1)]);
  });

  it('a recording that does not belong to its times is made again', async () => {
    const r = await silent(); await record(r); const file = (id: string): string => join(r.dir, `voice/de/${id}.wav`), sound = readFileSync(file('l1'));
    copyFileSync(file('l2'), file('l1'));                                         // two branches put together, or a program that was ended between the sound and the times
    assert.equal(states(await record(r)), 'l1 new, l2 kept'); assert.ok(readFileSync(file('l1')).equals(sound));
  });

  it('a text that changes while the voice speaks does not count as recorded', async () => {
    const r = await silent(), job = record(r), t = Date.now();
    while (!leftovers(r).length && Date.now() - t < 60_000) await sleep(5);
    script(r, s => { s.lines[0]!.text.de = 'Doch etwas anderes.'; s.title = 'Neu'; });
    const got = await job;
    assert.equal(states(got), 'l2 new'); assert.deepEqual(got.problems.map(x => [x.code, x.where]), [['line-missing', 'l1']]);
    assert.deepEqual(Object.keys(read(r).timing.de!.lines), ['l2']); assert.equal(read(r).script.title, 'Neu'); assert.ok(!existsSync(join(r.dir, 'voice/de/l1.wav')));
  });

  it('takes away what is not in the plan any more', async () => {
    const r = await silent(); await record(r); await record(r, 'en');
    writeFileSync(join(r.dir, 'voice/de/mine.wav'), 'x');
    change<Edit>(join(r.dir, 'edit.json'), e => { e.starts = e.starts.filter(x => x.id !== 'l2'); }); script(r, s => { s.lines = s.lines.filter(l => l.id !== 'l2'); });
    const got = await record(r);
    assert.deepEqual(got.gone, ['l2']); assert.equal(states(got), 'l1 kept'); assert.deepEqual(Object.keys(read(r).timing.de!.lines), ['l1']);
    assert.deepEqual(readdirSync(join(r.dir, 'voice/de')).sort(), ['l1.wav', 'mine.wav']); assert.ok(existsSync(join(r.dir, 'voice/en/l2.wav')));
  });

  it('says how much room is left', async () => {
    const r = await silent(); change<Edit>(join(r.dir, 'edit.json'), e => { e.starts = [{ id: 'l1', t: .5 }, { id: 'l2', t: .25 }]; });
    script(r, s => { s.lines[1]!.text.de = 'Per Frage durchsuchbar, und zwar ganz genau so, wie Sie es sich immer gewünscht haben.'; });
    const { lines: [l1, l2], problems: bad } = await record(r);
    assert.ok(Math.abs(l1!.room - (3 - .5 - l1!.dur)) < .002); assert.ok(l2!.room < 0 && Math.abs(l2!.room - (3 - .25 - l2!.dur)) < .002);
    assert.deepEqual(bad.map(x => [x.code, x.where]), [['line-too-long', 'l2']]);
    script(r, s => { s.lines[1]!.scene = 's01'; }); change<Edit>(join(r.dir, 'edit.json'), e => { e.starts[1]!.t = 1; });
    assert.ok(Math.abs((await record(r, 'de', { line: ['l1'] })).lines[0]!.room - (.5 - l1!.dur)) < .002);                                       // the next line comes before the end of the scene
  });

  it('a line may have every name that the studio allows', async () => {
    const r = await silent(s => { s.lines[1]!.id = 'l2.short'; }); assert.equal(states(await record(r)), 'l1 new, l2.short new'); assert.ok(existsSync(join(r.dir, 'voice/de/l2.short.wav')));
  });
  it('what does not exist has a name', async () => {
    const r = await silent(), p = read(r);
    await assert.rejects(recordVoice(p, 'fr'), (e: StudioError) => e.code === 'no-lang' && /"fr".*de, en/.test(e.message));
    await assert.rejects(recordVoice(p, 'de', { line: ['l1', 'l7'] }), (e: StudioError) => e.code === 'no-line' && /l7/.test(e.message) && /l1, l2/.test(e.message));
    p.voice.en = 'en_GB-somebody-high';
    await assert.rejects(recordVoice(p, 'en'), (e: StudioError) => e.code === 'no-voice' && /en_GB-somebody-high/.test(e.message) && /en_US-ljspeech-medium/.test(e.message));
  });

});

describe('several takes of a line', () => {
  for (const [lang, a, b] of [['de', 'Kostenloses Erstgespräch: 20 Minuten.', 'Einfach fragen. Fertig.'], ['en', 'Your knowledge, one question away.', 'Just ask. Done.']] as const) it(`a take sounds the same whatever was spoken before it (${lang})`, async () => {
    const { home } = await silent(), line = (id: string, text: string, take?: number, speed = .9) => ({ id, text, speed, ...(take === undefined ? {} : { take }) });
    const calm = await speak(join(home, 'calm'), [line('a', a), line('b', b)], lang), one = await speak(join(home, 'one'), [line('a2', a, 2)], lang);
    const all = await speak(join(home, 'all'), [line('b1', b, 1), line('a0', a, 0), line('a1', a, 1), line('b', b), line('a2', a, 2), line('a3', a, 3), line('fast', a, 2, 1.1), line('a', a)], lang);
    for (const id of ['a', 'b']) assert.ok(all[id]!.wav.equals(calm[id]!.wav), `${id}: takes next to it change nothing`); assert.ok(all.a0!.wav.equals(calm.a!.wav), 'take 0 is the calm one');
    assert.ok(all.a2!.wav.equals(one.a2!.wav)); assert.deepEqual(all.a2!.words, one.a2!.words);
    const sounds = ['a', 'a1', 'a2', 'a3', 'fast'].map(id => all[id]!.wav.toString('base64')); assert.equal(new Set(sounds).size, 5, 'every take is another one');
    for (const [id, text] of [['a1', a], ['a2', a], ['a3', a], ['fast', a], ['b1', b]] as const) {
      const { dur, words, wav } = all[id]!; assert.deepEqual(words.map(w => w[0]), text.split(' ')); assert.ok(Math.abs((wav.length - 44) / 2 / 22050 - dur) < .001);
      words.forEach(([w, from, to], k) => assert.ok(from >= (words[k - 1]?.[2] ?? 0) && to > from && to <= dur, `${id}: ${w} lasts from ${from} to ${to} of ${dur} s`));
    }
    assert.ok(all.fast!.dur < all.a2!.dur, 'the speed counts for a take as well');
  });

  it('refuses a number of a take that is none', async () => {
    const { home } = await silent(), bad = [-1, 1.5, '2', true, null];
    await assert.rejects(speak(home, bad.map((take, i) => ({ id: `l${i}`, text: 'Hallo.', take: take as number }))), (e: StudioError & { exit: number }) => { bad.forEach((_, i) => assert.match(e.message, new RegExp(`line "l${i}": "take" must be a whole number, 0 = calm`))); return e.exit === 2; });
  });

  /** Records with an ear that is played: `answer` is code that gets the `lines` it is asked about and returns what it says of them. */
  async function heardBy(answer: string, r: TestRoot, o?: Parameters<typeof recordVoice>[2]): Promise<Recorded> {
    const python = tool('python'), wrap = join(r.home, 'python'), play = join(r.home, 'play.mjs'), real = EAR.files; if (!existsSync(voiceDir(r.home))) furnish(r.home);
    writeFileSync(play, `import { createHash } from 'node:crypto'; import { appendFileSync, existsSync, readFileSync } from 'node:fs'; const { lines } = JSON.parse(readFileSync(0, 'utf8')); console.log(JSON.stringify((() => { ${answer} })()));`);
    writeFileSync(wrap, `#!/bin/sh\ncase "$*" in *listen.py*) exec '${process.execPath}' '${play}';; esac\nexec '${python}' "$@"\n`); chmodSync(wrap, 0o755); process.env.STUDIO_HOME = r.home; process.env.STUDIO_PYTHON = wrap; forgetTools();
    try { EAR.files = real.map(f => ({ ...f, bytes: 3, sha256: sha256('ear') })); for (const f of EAR.files) writeFileSync(join(voiceDir(), f.name), 'ear'); return await record(r, 'de', o); } finally { EAR.files = real; restore(); }
  }

  it('a line may be called like a take of another one', { skip: !POSIX }, async () => {
    const r = await silent(s => { s.lines[1]!.id = 'l1-1'; });                      // the ear understands every recording of l1 except the calm one, and notes what it gets for the other line
    const got = await heardBy(`const [l1, other] = lines, log = new URL('heard', import.meta.url), first = !existsSync(log); appendFileSync(log, createHash('sha256').update(readFileSync(other.sounds[0])).digest('hex') + '\\n');
      return { sure: { l1: l1.sounds.map((_, k) => l1.words.map(() => (first || (!k && l1.sounds[1]) ? .05 : .9))), 'l1-1': [[.9, .9, .9]] }, instead: first ? { l1: { 0: 'alle' } } : {} };`, r);
    const own = sha256(readFileSync(join(r.dir, 'voice/de/l1-1.wav'))); assert.deepEqual([got.ear, ...got.lines.map(l => [l.id, l.takes])], ['listened', ['l1', 5], ['l1-1', 0]]);
    assert.deepEqual(readFile(join(r.home, 'heard')).trim().split('\n'), [own, own, own], 'the ear gets the recording of l1-1 every time, never the first take of l1');
  });

  it('a word that was hard to understand stays named until it is clear, a little better is not enough', { skip: !POSIX }, async () => {
    const ear = (take: number): string => `const sure = l => l.sounds.map(s => l.words.map((_, i) => (l.id !== 'l1' || i ? .9 : /l1-2\\.wav$/.test(s) ? ${take} : .04)));
      return { sure: Object.fromEntries(lines.map(l => [l.id, sure(l)])), instead: Object.fromEntries(lines.map(l => [l.id, sure(l).at(-1)[0] < .2 ? { 0: 'als' } : {}])) };`;     // the second take of l1 is the only better one
    const better = await heardBy(ear(.24), await silent()), clear = await heardBy(ear(.6), await silent());
    assert.deepEqual([better, clear].map(x => [x.lines[0]!.takes, x.lines[0]!.unclear]), [[5, [{ nr: 0, word: 'Alles', sure: .24, instead: 'als' }]], [5, []]]);
  });

  it('what was hard to understand is noted beside the recording: the next call names it again, also without an ear, and it changes no film', { skip: !POSIX }, async () => {
    const ear = (sure: number): string => `const all = l => l.sounds.map(s => l.words.map((_, i) => (l.id !== 'l1' || i ? .9 : /l1-2\\.wav$/.test(s) || !/_/.test(s) ? ${sure} : .04)));
      return { sure: Object.fromEntries(lines.map(l => [l.id, all(l)])), instead: Object.fromEntries(lines.map(l => [l.id, all(l).at(-1)[0] < .2 ? { 0: 'als' } : {}])) };`;
    const r = await silent(), note = () => { const { take, unclear } = read(r).timing.de!.lines.l1!; return [take, unclear]; }, named = (x: Recorded) => [x.ear, x.lines[0]!.state, x.lines[0]!.unclear.map(w => [w.nr, w.word, w.sure, w.instead])], halle = [[0, 'Alles', .24, 'als']];
    await record(r); const calm = await sourcePrint(read(r), 'de', 'tall'); assert.deepEqual(note(), [undefined, undefined], 'nobody has listened');
    assert.deepEqual(named(await heardBy(ear(.1), r)), ['listened', 'kept', [[0, 'Alles', .1, 'als']]]); assert.deepEqual(note(), [undefined, [[0, .1, 'als']]], 'a recording that stays gets the note as well'); assert.equal(await sourcePrint(read(r), 'de', 'tall'), calm, 'so no draft gets old and no approval is lost');
    rmSync(join(r.dir, 'timing.de.json')); assert.deepEqual(named(await heardBy(ear(.24).replace(' || !/_/.test(s)', ''), r)), ['listened', 'new', halle]); assert.deepEqual(note(), [2, [[0, .24, 'als']]]);
    const before = files(r); assert.deepEqual(named(await heardBy(ear(.24), r)), ['listened', 'kept', halle], 'a little better is still not clear'); assert.deepEqual(named(await record(r)), ['missing', 'kept', halle], 'the note is all that a computer without an ear knows'); assert.deepEqual(files(r), before, 'and nothing is written for it');
    await heardBy(ear(.8), r); assert.deepEqual(note(), [2, undefined], 'now it is understood');
    script(r, s => { s.lines[0]!.text.de = 'Alle an einem Ort.'; }); assert.deepEqual(named(await record(r)), ['missing', 'changed', []]); assert.deepEqual(note(), [undefined, undefined], 'other words, another recording');
  });

  it('a line that is recorded once more keeps the take that was chosen, also without an ear', { skip: !POSIX }, async () => {
    const r = await silent(), wave = (): string => sha256(readFileSync(join(r.dir, 'voice/de/l1.wav'))); await record(r); const calm = wave(); rmSync(join(r.dir, 'timing.de.json'));
    await heardBy(`const all = l => l.sounds.map(s => l.words.map((_, i) => (l.id !== 'l1' || i || /l1-2\\.wav$/.test(s) ? .9 : .04))); return { sure: Object.fromEntries(lines.map(l => [l.id, all(l)])), instead: Object.fromEntries(lines.map(l => [l.id, all(l).at(-1)[0] < .2 ? { 0: 'als' } : {}])) };`, r);
    const chosen = wave(); assert.notEqual(chosen, calm); assert.equal(read(r).timing.de!.lines.l1!.take, 2);
    assert.equal(states(await record(r, 'de', { again: true })), 'l1 again, l2 again'); assert.equal(wave(), chosen); assert.equal(read(r).timing.de!.lines.l1!.take, 2);
    rmSync(join(r.dir, 'voice/de/l1.wav')); assert.equal(states(await record(r)), 'l1 new, l2 kept'); assert.equal(wave(), chosen, 'a file that got lost comes back as it was');
  });

  it('a clearer recording that is too long for its place is not taken', { skip: !POSIX }, async () => {
    const all = await speak(join((await silent()).home, 'all'), [0, 1, 2, 3, 4, 5].map(take => ({ id: `${take}`, text: 'Alles an einem Ort.', take }))), dur = (n: number): number => all[n]!.dur, n = [1, 2, 3, 4, 5].sort((a, b) => dur(b) - dur(a))[0]!; assert.ok(dur(n) > dur(0) + .02);
    const only = `const sure = l => l.sounds.map(s => l.words.map((_, i) => (l.id !== 'l1' || i || /l1-${n}\\.wav$/.test(s) ? .9 : .04)));                       // the longest one is the only clear one
      return { sure: Object.fromEntries(lines.map(l => [l.id, sure(l)])), instead: Object.fromEntries(lines.map(l => [l.id, sure(l).at(-1)[0] < .2 ? { 0: 'als' } : {}])) };`;
    for (const [room, stays] of [[dur(n) + .01, n], [(dur(0) + dur(n)) / 2, 0]] as const) {
      const r = await silent(); change<Edit>(join(r.dir, 'edit.json'), e => { const { from, to } = read(r).script.scenes[0]!; e.starts.find(s => s.id === 'l1')!.t = to - from - room; });
      const { lines: [l1], problems: wrong } = await heardBy(only, r); assert.deepEqual([l1!.dur, l1!.unclear.length, wrong.map(x => x.code)], [dur(stays), stays ? 0 : 1, []], `${room} s`);
    }
  });
});

it('the ear knows a number written as a word: it writes "Zweitausend Kunden" as "2.000 Kunden"', async () => {
  const { out } = await run(tool('python'), ['-I', '-X', 'utf8', '-c', 'import json, sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import listen; print(json.dumps([listen.twins(x) for x in ("de", "en")]))', resolve(import.meta.dirname, '../voice')]), [de, en] = JSON.parse(out.toString()) as Record<string, string>[];
  for (const [word, digits] of [['hundert', '100'], ['einhundert', '100'], ['dreihundert', '300'], ['tausend', '1000'], ['zweitausend', '2000'], ['fünfundzwanzigtausend', '25000'], ['zweihundertfünfzig', '250'], ['hundertzwanzig', '120'], ['zweitausendsechsundzwanzig', '2026'], ['einundzwanzig', '21'], ['drei', '3'], ['ein', '1']] as const) assert.equal(de![word], digits, word);
  assert.deepEqual([de!['49'], de!['3'], en!['49'], en!['forty-nine'], de!['€'], de!.euro], ['neunundvierzig', 'drei', 'forty-nine', '49', 'euro', '€']); assert.ok(!Object.keys(en!).some(w => /hundert|tausend/.test(w)), 'English writes them as two words');
});

describe('without Python or a voice', () => {
  it('what is missing names the command', { skip: !POSIX }, async () => {
    const r = await silent(), python = pythonDir(), voices = voiceDir();
    process.env.STUDIO_HOME = r.home; delete process.env.STUDIO_PYTHON; forgetTools();
    await assert.rejects(record(r), (e: StudioError) => e.code === 'no-python' && e.fix === 'npx studio setup');
    await assert.rejects(record(r, 'en'), (e: StudioError) => e.code === 'no-python' && e.fix === 'npx studio setup --lang en');
    mkdirSync(join(r.home, '.video-studio')); symlinkSync(python, pythonDir()); forgetTools();
    await assert.rejects(record(r), (e: StudioError) => e.code === 'no-voice' && e.fix === 'npx studio setup');
    await assert.rejects(record(r, 'en'), (e: StudioError) => e.code === 'no-voice' && e.fix === 'npx studio setup --lang en');
    const [model, about] = VOICE_LIST[VOICES.de!]!.files, file = (dir: string, f: typeof model): string => join(dir, f!.name);
    mkdirSync(voiceDir()); symlinkSync(file(voices, model), file(voiceDir(), model)); writeFileSync(file(voiceDir(), about), '{"half":');
    await assert.rejects(record(r), (e: StudioError) => e.code === 'no-voice');
    writeFileSync(file(voiceDir(), about), '{'.padEnd(about!.bytes));              // the right length, but damaged
    await assert.rejects(record(r), (e: StudioError) => e.code === 'voice-failed' && e.fix === 'npx studio setup' && !/Traceback|File "/.test(e.message) && e.message.split('\n').length === 1);
    assert.deepEqual(leftovers(r), []);
  });

  it('a full disk is no reason for a set-up', { skip: !POSIX }, async () => {
    const r = await silent(), python = join(r.home, 'python'); writeFileSync(python, '#!/bin/sh\n[ "$1" = --version ] && echo "Python 3.13.1" && exit\necho "OSError: [Errno 28] No space left on device" >&2; exit 1\n'); chmodSync(python, 0o755);
    process.env.STUDIO_PYTHON = python; forgetTools();
    await assert.rejects(record(r), (e: StudioError) => e.code === 'disk-full' && /disk is full/.test(e.message) && /room/.test(e.fix!)); assert.deepEqual(leftovers(r), []);
  });

  it('a studio that is open finds what was installed in the meantime', { skip: !POSIX }, async () => {
    const r = await silent(), python = pythonDir(), voices = voiceDir(); process.env.STUDIO_HOME = r.home; forgetTools();
    await assert.rejects(record(r), (e: StudioError) => e.code === 'no-python');
    mkdirSync(join(r.home, '.video-studio')); symlinkSync(python, pythonDir()); symlinkSync(voices, voiceDir());
    assert.equal(states(await record(r)), 'l1 new, l2 new');
  });

  it('a finished film needs neither Python nor a voice', { skip: !POSIX }, async () => {
    const r = await silent(); await record(r);
    process.env.STUDIO_HOME = r.home; forgetTools();
    assert.equal(states(await record(r)), 'l1 kept, l2 kept');
  });
});

describe('words the voice reads wrong', () => {
  const de = VOICE_LIST[VOICES.de!]!, en = VOICE_LIST[VOICES.en!]!, hints = (v: typeof de, text: string): string[] => hintsFor(v, text).map(h => `${h.word} > ${h.say}`);

  it('a hint for hard words', async () => {
    const r = await silent(s => { s.lines[0]!.text.de = 'Die KI findet es.'; }), first = await record(r, 'de', { line: ['l1'] });
    assert.deepEqual(first.hints, [{ line: 'l1', word: 'KI', say: 'Ka-Ih' }], 'only for the lines that were asked for');
    script(r, s => { s.lines[0]!.say = { de: 'Die Ka-Ih findet es.' }; }); assert.deepEqual((await record(r, 'de', { line: ['l1'] })).hints, []);
  });

  it('finds whole words, also between quotes, before a full stop and in a compound', () => {
    assert.deepEqual(hints(de, 'Mit KI-Suche, „KI“ und der KI.'), ['KI-Suche > Ka-Ih-Suche', 'KI > Ka-Ih']);
    assert.deepEqual(hints(de, 'Kiel hat KIs, ein Skilift und Kino.'), ['KIs > Ka-Ihs']);
    assert.deepEqual(hints(de, 'Ein Cloud-Server, z. B. für Excel.'), ['Cloud-Server > Klaud-Sörwer', 'z. B. > zum Beispiel', 'Excel > Exel']);
    assert.deepEqual(hints(de, 'Team, Tool, PDF, DSGVO, 100 %, 2026, 1.000 und 3,5.'), []);
    assert.deepEqual(hints(en, 'No. We don\'t. AI, API, CRM and GDPR are fine.'), []);
  });

  it('knows prices, times and dates', () => {
    assert.deepEqual(hints(de, 'Für 49,90 € oder 1.249,50 Euro, um 18:30 Uhr, ab 9:00 Uhr, 8–17 Uhr.'),
      ['49,90 € > 49-Euro-90', '1.249,50 Euro > 1.249-Euro 50', '18:30 Uhr > 18-Uhr 30', '9:00 Uhr > 9 Uhr', '8–17 Uhr > 8-bis-17 Uhr']);
    assert.deepEqual(hints(de, 'Seit 1. März 1998.'), ['Seit 1. März > seit ersten März', '1998 > 19-hundert-98']);
    assert.deepEqual(hints(en, 'Only $49.90 for 24/7 support, No. 5 in 1998, €99 or $2.5M.'), ['$49.90 > 49-dollars-90', '24/7 > twenty-four-seven', 'No. 5 > number 5', '1998 > nineteen-98', '€99 > 99-euros', '$2.5M > 2.5-million-dollars']);
  });

  it('knows a word also at the start of a sentence, and a sign that means two things', () => {
    assert.deepEqual(hints(de, 'Ca. 5 Leute. Z. B. hier: Inkl. Kaffee! Am 3.7. ist Max. da.'), ['Ca. > zirka', 'Z. B. > zum Beispiel', 'Inkl. > inklusive', 'Am 3.7. > am dritten-siebten']);
    assert.deepEqual(hints(de, 'Min. 5 Personen, noch 5 min. warten, noch 7 Min. warten, min. 3, oder 5–10 Min. Min. Laufzeit.'), ['Min. 5 > mindestens 5', '5 min. > 5 Minuten', '7 Min. > 7 Minuten', 'min. 3 > mindestens 3', '5–10 Min. > 5-bis-10 Minuten']);
  });

  it('a price per month does not lose its currency', () => {
    assert.deepEqual(hints(de, 'Nur 49 €/Monat, 49€/Monat, 49,00 €/Monat, 49,90 €/Monat, 49,90€/Monat, 49,00€/Monat, 5 Euro/Nutzer, 3 h/Woche, 49,– € und ~20 Minuten.'),
      ['€/Monat > Euro-pro-Monat', '49€/Monat > 49-Euro-pro-Monat', '49,00 €/Monat > 49 Euro-pro-Monat', '49,90 €/Monat > 49-Euro-90 pro-Monat', '49,90€/Monat > 49-Euro-90-pro-Monat', '49,00€/Monat > 49-Euro-pro-Monat',
        'Euro/Nutzer > Euro-pro-Nutzer', 'h/Woche > Stunden-pro-Woche', '49,– € > 49 €', '~20 > rund-20']);
    assert.deepEqual(hints(en, '$5/month, $49.90/mo, €49/user, $49.00, 3 hrs/week, 5 min, 1 min, 30 sec, 5 mins, 2 h, 3 km, ~20 pages.'),
      ['$5/month > 5-dollars-per-month', '$49.90/mo > 49-dollars-90-per-month', '€49/user > 49-euros-per-user', '$49.00 > 49-dollars', 'hrs/week > hours-per-week', '5 min > 5 minutes', '1 min > 1 minute', '30 sec > 30 seconds',
        '5 mins > 5 minutes', '2 h > 2 hours', '3 km > 3 kilometres', '~20 > about-20']);
  });

  it('one is not many', () => {
    assert.deepEqual(hints(en, '1 h, 1 min, 1 sec, 1 ft, 1 km, 1 kg, 1 GB, 2 GB, $1/month, $1.'),
      ['1 h > 1 hour', '1 min > 1 minute', '1 sec > 1 second', '1 ft > 1 foot', '1 km > 1 kilometre', '1 kg > 1 kilogram', '1 GB > 1 gigabyte', 'GB > gigabytes', '$1/month > 1-dollar-per-month', '$1 > 1-dollar']);
    assert.deepEqual(hints(de, 'Ab 1 €/Monat, 1€/Monat, 1 Euro/Monat.'), ['1 €/Monat > ein Euro-pro-Monat', '1€/Monat > ein-Euro-pro-Monat', '1 Euro/Monat > ein Euro-pro-Monat']);
  });

  it('less than one euro are cents', () => {
    assert.deepEqual(hints(de, 'Nur 0,50 €, 0,05€ oder 0,99 Euro.'), ['0,50 € > 50-Cent', '0,05€ > 5-Cent', '0,99 Euro > 99 Cent']);
    assert.deepEqual(hints(en, 'Just $0.99, €0.50 or £0.05/page.'), ['$0.99 > 99-cents', '€0.50 > 50-cents', '£0.05/page > 5-pence-per-page']);
  });

  it('a date has the form that belongs to the word before it', () => {
    assert.deepEqual(hints(de, 'Bis 24. Dezember, seit 1. März, am 24. und 25. Mai, ab 1.4., am 3.7.2026, der 1. Mai.'),
      ['Bis 24. Dezember > bis vierundzwanzigsten Dezember', 'seit 1. März > seit ersten März', '24. und 25. Mai > vierundzwanzigsten und fünfundzwanzigsten Mai', 'ab 1.4. > ab ersten-vierten', 'am 3.7.2026 > am dritten-siebten-2026', 'der 1. Mai > der erste Mai']);
    assert.deepEqual(hints(de, '24. Dezember: zu. Stand 3.7.2026.'), ['24. Dezember > vierundzwanzigster Dezember', '3.7.2026 > dritter-siebter-2026']);
  });

  it('knows numbers before a noun', () => {
    assert.deepEqual(hints(de, 'Im 2. Quartal, der 24. Dezember, die 3. Ausgabe und in der 1. Woche, vom 5. bis 8. Mai.'),
      ['Im 2. Quartal > im zweiten Quartal', 'der 24. Dezember > der vierundzwanzigste Dezember', 'die 3. Ausgabe > die dritte Ausgabe', 'in der 1. Woche > in der ersten Woche', '5. bis 8. Mai > fünften bis achten Mai']);
    assert.deepEqual(hints(de, '1 Monat gratis, 1 Klick genügt, 1 Jahr Garantie, für 1 Monat, nach 1 Woche, seit 1 Jahr, mit 1 Mio. Dokumenten, für 1 €.'),
      ['1 Jahr > ein Jahr', 'für 1 Monat > für einen Monat', 'nach 1 Woche > nach einer Woche', 'seit 1 Jahr > seit einem Jahr', 'mit 1 Mio. > mit einer Million', 'für 1 € > für einen-Euro'], '"1 Monat" alone can also mean "einen Monat"');
    assert.deepEqual(hints(de, 'Mit 1 Klick, in 1 Minute, nur 1 € statt 49,00 €, 1 Mio. Treffer.'), ['Mit 1 Klick > mit einem Klick', 'in 1 Minute > in einer Minute', '1 € > ein-Euro', '49,00 € > 49 €', '1 Mio. > eine Million']);
    assert.deepEqual(hints(de, 'Um 08:05 Uhr, um 9.30 Uhr, um 9:00, seit 1900, seit 1905, in 24 h, am 3.7.2005, 3x.'),
      ['08:05 Uhr > 8-Uhr 5', '9.30 Uhr > 9-Uhr 30', '9:00 > 9-Uhr', '1900 > 19-hundert', '1905 > 19-hundert-5', '24 h > 24 Stunden', 'am 3.7.2005 > am dritten-siebten-2005', '3x > 3-mal']);
    assert.deepEqual(hints(en, 'In the 1990s and the \'90s, founded in 1900, $49.05 at 09:00.'), ['1990s > nineteen-nineties', '90s > nineties', '$49.05 > 49-dollars-5', '09:00 > 9-o\'clock']);
  });

  it('every spelling has as many words as the original, needs no other hint and can be placed by the voice', async () => {
    const dir = (await silent()).root;
    for (const v of [de, en]) {
      const real = (s: string): string => { let n = 0; return s.replace(/\{(\w+)\}/g, (_, k: string) => (k === 'd' ? ['7', '12'][n++ % 2]! : { n: '12', nn: '30', tt: '98', y: '2026', w: 'user', W: 'Quartal', P: 'nach', A: 'zum', D: 'ab' }[k]!)); };
      const all = Object.keys(v.say).map(key => { const text = real(key), found = hintsFor(v, text); assert.equal(found.length, 1, key); assert.equal(found[0]!.word, text); return { text, say: found[0]!.say }; });
      for (const { text, say } of all) { assert.equal(wordsOf(say).length, wordsOf(text).length, `${text} > ${say}`); assert.deepEqual(hintsFor(v, say), [], say); }
      const lines = all.map((x, i) => ({ id: `l${i}`, text: v === de ? `Das ist ${x.say} für alle.` : `This is ${x.say} for everybody.` })), job = join(dir, `${v.lang}.json`);
      writeFileSync(job, JSON.stringify({ voice: join(voiceDir(), v.files[0]!.name), helper: v.helper, skip: v.skip, out: dir, lines }));
      const { out } = await run(tool('python'), ['-I', '-X', 'utf8', resolve(import.meta.dirname, '../voice/voice.py'), job, '--check']);
      assert.equal(out.toString().trim().split(/\r?\n/).length, lines.length);
    }
  });

  it('every voice may be used in a paid film and says where it comes from', () => {
    for (const [name, v] of Object.entries(VOICE_LIST)) {
      assert.equal(v.name, name); assert.equal(VOICES[v.lang], name); assert.match(v.licence, /CC0|public domain/i); assert.match(v.source, /^https:/); assert.equal(v.helper.split(/\s/).length, 1);
      assert.deepEqual(v.files.map(f => f.name), [`${name}.onnx`, `${name}.onnx.json`]);
      for (const f of v.files) { assert.match(f.url, new RegExp(`^https://huggingface\\.co/rhasspy/piper-voices/resolve/[0-9a-f]{40}/.*/${f.name}$`)); assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.bytes > 1000); }
    }
  });
});
