// Records the lines of a film with the voice on this computer and keeps the second in which every word is spoken.
// voice.py speaks. This file decides which lines are due, puts the results in their place and says in plain words what is wrong.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang, Line, LineTiming, Problem, Timing } from '../engine/types.ts';
import { wordsOf, wordsWithSigns } from '../engine/words.ts';
import { locked, patiently, replaceFiles, writeEvents, type Who } from '../project/events.ts';
import { toText } from '../project/json.ts';
import { inside, StudioError } from '../project/paths.ts';
import { linePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject, type Project } from '../project/read.ts';
import { sweep, tidy } from '../setup/setup.ts';
import { findTool, run, tool, voiceDir } from '../setup/tools.ts';
import { asNote, clearest, fromNote, listen, unclearIn, type Heard, type Spoken } from './listen.ts';
import { EAR, hintsFor, isHere, setupFor, VOICE_LIST, withNames, type Voice } from './voices.ts';

export interface SpokenLine {
  id: string; state: 'new' | 'changed' | 'again' | 'kept'; dur: number;
  room: number;                                                                   // seconds until the next line or the end of the scene, negative = too long
  read: string;                                                                   // the sounds of every word: 'KI [kˈɑːˈiː]'. Empty if nothing was due and there is no voice on this computer
  unclear: Heard[];                                                               // the words that the ear hardly understands in this recording, the worst first
  takes: number;                                                                  // how many more recordings were made now because of such words. The clearest one stayed
}
export interface Recorded {
  lines: SpokenLine[]; hints: { line: string; word: string; say: string }[];
  gone: string[];                                                                 // lines that are not in the plan any more. Their recordings were taken away
  problems: Problem[];                                                            // what is wrong with the lines of this language now
  ear: 'listened' | 'missing' | 'broken';                                         // only if it has listened, no unclear words means that all of them are understood
}

const SCRIPT = join(import.meta.dirname, 'voice.py'), RATE = 22_050;                // samples per second, the same for all voices of VOICE_LIST
const TAKES = [1, 2, 3, 4, 5];
/** `take` and `before`: which variation of the voice the last recording of the same words was, and which of them were hard to understand in it. */
interface Job { id: string; state: SpokenLine['state']; of: string; text: string; say: string; speed: number; take: number; before: Heard[] }
interface Take { job: Job; timing: LineTiming; wav: Buffer }

/** Records what is new or has changed, `line`: only these lines, `again`: even if they have not changed.
 *  The film is locked only for the moment of writing, so everybody can go on working while the voice speaks. */
export async function recordVoice(p: Project, lang: Lang, o: { line?: string[]; again?: boolean; who?: Who; signal?: AbortSignal } = {}): Promise<Recorded> {
  const voice = voiceFor(p, lang), out = join(p.dir, 'out'), temp = join(out, `.voice-${randomUUID().slice(0, 8)}.${process.pid}.tmp`);
  const jobs = chosen(p, o.line).map((l): Job => {
    const of = linePrint(p, l.id, lang), text = l.text[lang] ?? '', last = p.timing[lang]?.lines[l.id], same = last?.of === of ? last : undefined;
    return { id: l.id, state: stateOf(p, l, lang, o.again), of, text, say: spelling(l, lang), speed: l.speed?.[lang] ?? 1, take: same?.take ?? 0, before: fromNote(text, same?.unclear) };
  });
  const due = jobs.filter(j => j.state !== 'kept'); let sounds: Sounds = new Map(), heard: Listened = { ear: 'missing', takes: [], lines: {} };
  tidy(out, '.voice-');
  if (due.length || (jobs.length && isHere(voice) && findTool('python'))) {
    const python = pythonFor(voice), start = (list: Part[], ...more: string[]) => speak(python, voice, list, temp, o.signal, more);
    try {
      mkdirSync(temp, { recursive: true });
      const bad = problems(p, { lang }).filter(x => ['lang-missing', 'say-words', 'id-twice'].includes(x.code) && jobs.some(j => j.id === x.where)), texts = bad.map(x => x.text);
      sounds = soundsOf(await start(jobs.filter(j => !bad.some(x => x.where === j.id)), '--check').catch((e: StudioError) => { if (e.code !== 'voice-text') throw e; texts.push(e.message); return ''; }));
      if (texts.length) throw new StudioError('voice-text', texts.join('\n'), `npx studio op ${p.film} set lines/${bad[0]?.where ?? /line (\S+):/.exec(texts[0]!)?.[1] ?? jobs[0]!.id}/text/${lang} "…" writes another text. With "say" instead of "text" it is another spelling that only the voice reads.`);
      if (due.length) { await start(due); heard.takes = due.map(j => take(j, sounds.get(j.id)!, temp, lang)); }
      if (isHere(EAR)) heard = await hear(p, lang, jobs, sounds, heard.takes, temp, start, o.signal);
    } finally { sweep(temp); }
  }
  if (o.signal?.aborted) throw new StudioError('stopped', 'Stopped.');
  const unclear = (j: Job): Heard[] => heard.lines[j.id]?.unclear ?? j.before, { now, gone } = await keep(p, voice, heard.takes, new Map(jobs.map(j => [j.id, { of: j.of, unclear: asNote(unclear(j)) }])), o.who ?? 'you'), known = now.timing[lang]?.lines ?? {};
  return {
    gone, ear: heard.ear, hints: jobs.flatMap(j => hintsFor(voice, j.say).map(h => ({ line: j.id, ...h }))),
    lines: jobs.filter(j => now.script.lines.some(l => l.id === j.id) && known[j.id]?.of === linePrint(now, j.id, lang))
      .map(j => ({ id: j.id, state: j.state, dur: known[j.id]!.dur, room: roomAfter(now, j.id, known[j.id]!.dur), read: reading(j, sounds.get(j.id)), unclear: unclear(j), takes: heard.lines[j.id]?.takes ?? 0 })),
    problems: problems(now, { lang, voice: true }).filter(x => x.code.startsWith('line-')),
  };
}

// ---- what is due

function voiceFor(p: Project, lang: Lang): Voice {
  if (!p.script.languages.includes(lang)) throw new StudioError('no-lang', `The film "${p.film}" has no language "${lang}". It has ${p.script.languages.join(', ')}.`);
  const name = p.voice[lang] ?? '', all = Object.values(VOICE_LIST), own = all.filter(v => v.lang === lang).map(v => v.name);
  if (own.includes(name)) return withNames(VOICE_LIST[name]!, p.brand);
  if (!own.length) throw new StudioError('no-voice', `There is no voice for the language "${lang}" yet. Possible are ${all.map(v => v.lang).join(', ')}.`);
  throw new StudioError('no-voice', `The brief names the voice "${name}" for "${lang}", but the studio does not have it. Possible is ${own.join(' or ')}.`, `Change or delete the line voice-${lang} in brief.md.`);
}

function chosen(p: Project, only: string[] = []): Line[] {
  const all = p.script.lines, strange = only.filter(id => !all.some(l => l.id === id));
  if (strange.length) throw new StudioError('no-line', `There is no line "${strange.join('", "')}" in script.json. The lines are ${all.map(l => l.id).join(', ')}.`);
  return only.length ? all.filter(l => only.includes(l.id)) : all;
}

function stateOf(p: Project, l: Line, lang: Lang, again = false): SpokenLine['state'] {
  const old = p.timing[lang]?.lines[l.id], bytes = old && statSync(join(p.dir, old.file), { throwIfNoEntry: false })?.size;
  if (!old || !bytes || Math.abs(bytes - 44 - old.dur * RATE * 2) > 50) return 'new';     // another length: two branches were put together, or a program was ended between the sound and the times
  return old.of !== linePrint(p, l.id, lang) ? 'changed' : again ? 'again' : 'kept';
}

/** Emojis and signs like ™, which the engine would read with their names, and signs of control, which stop it. Letters stay, so the number of words stays the same. */
const SIGNS = /(?![\p{L}\s])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Cc}\p{Cs}\u200D\u20E3\uFE0F]/gu;
/** In one row. An umlaut that a Mac has written as two signs would be read as two. */
const plain = (text = ''): string => text.normalize('NFC').replace(SIGNS, '').split(/\s+/).filter(Boolean).join(' ');
/** What the voice reads. */
const spelling = (l: Line, lang: Lang): string => plain(l.say?.[lang] ?? l.text[lang]);

function pythonFor(v: Voice): string {
  try {
    const python = tool('python');
    if (isHere(v)) return python;
    throw new StudioError('no-voice', `The voice for "${v.lang}" is not installed on this computer yet.`);
  } catch (e) { throw Object.assign(e as StudioError, { fix: setupFor(v.lang) }); }
}

// ---- the voice

/** One recording that voice.py makes. `take`: 0 is the calm voice, every other number another natural variation. */
type Part = Pick<Job, 'id' | 'say' | 'speed'> & { take?: number };

/** Starts voice.py with these lines. It names everything that is wrong with them at once. */
async function speak(python: string, voice: Voice, jobs: Part[], dir: string, signal: AbortSignal | undefined, more: string[]): Promise<string> {
  const file = join(dir, 'lines.json'), said: string[] = [];
  writeFileSync(file, JSON.stringify({ voice: join(voiceDir(), voice.files[0]!.name), helper: voice.helper, skip: voice.skip, out: dir, lines: jobs.map(({ id, say, speed, take }) => ({ id, text: say, speed, take })) }));
  try {
    return (await run(python, ['-I', '-X', 'utf8', SCRIPT, file, ...more], { signal, line: l => said.push(l), env: { OPENBLAS_NUM_THREADS: '1' } })).out.toString();
  } catch (e) {
    const { exit } = e as { exit?: number }, reasons = said.map(l => l.replace(/^voice\.py: /, '').replace(/^lines\[(\d+)\]/, (_, k: string) => `line "${jobs[+k]!.id}"`));
    if (exit === undefined) throw e;
    if (/No space left/.test(reasons.at(-1) ?? '')) throw new StudioError('disk-full', 'The disk is full. Nothing was changed.', 'Make some room on the disk, then try again.');
    if (exit === 2 && reasons.every(r => r.startsWith('line "'))) throw new StudioError('voice-text', reasons.map(r => r.replace(/^line "(.*?)"/, 'The line $1')).join('\n'));
    throw new StudioError('voice-failed', `The voice cannot speak: ${reasons.at(-1) ?? 'it ended without a message.'}`, setupFor(voice.lang));
  }
}

/** Line -> the sounds of every piece between two spaces, null for one that is not spoken. */
type Sounds = Map<string, (string | null)[]>;
/** From what voice.py --check prints. */
const soundsOf = (out: string): Sounds => new Map(out.split(/\r?\n/).filter(Boolean).map(row => {
  const { id, words } = JSON.parse(row) as { id: string; words: [string, string | null][] };
  return [id, words.map(w => w[1])];
}));

/** For every piece the word of the film it belongs to, -1 for a dash. The voice speaks a "€" or "%" that stands alone, the film does not count it: it belongs to the word before. */
function wordAt(say: string, sounds: (string | null)[]): number[] {
  let word = -1;
  return say.split(' ').map((piece, i) => (wordsOf(piece).length ? ++word : sounds[i] === null ? -1 : Math.max(word, 0)));
}

const reading = (j: Job, sounds?: (string | null)[]): string => {
  if (!sounds) return '';
  const at = wordAt(j.say, sounds);
  return wordsOf(j.text).map((w, k) => `${w} [${sounds.filter((x, i) => x !== null && at[i] === k).join(' ')}]`).join('  ');
};

/** Reads one recording from the temporary folder. */
function take(j: Job, sounds: (string | null)[], dir: string, lang: Lang, name = j.id, nr = j.take): Take {
  const { lines } = JSON.parse(readFileSync(join(dir, 'voice.json'), 'utf8')) as { lines: { id: string; dur: number; words: [string, number, number][] }[] };
  const { dur, words } = lines.find(l => l.id === name)!, at = wordAt(j.say, sounds);
  const times = wordsOf(j.text).map((_, k): [number, number] => { const own = words.filter((_, i) => at[i] === k); return [own[0]![1], own.at(-1)![2]]; });
  return { job: j, timing: { file: `voice/${lang}/${j.id}.wav`, of: j.of, dur, words: times, ...(nr ? { take: nr } : {}) }, wav: readFileSync(join(dir, `${name}.wav`)) };
}

// ---- the ear

interface Listened { ear: Recorded['ear']; takes: Take[]; lines: Record<string, Pick<SpokenLine, 'unclear' | 'takes'>> }

/** Listens to the lines next to each other as they are in the film. If a word of a new recording is hard to understand, the voice speaks the line five times more, and the clearest recording that fits into the film takes its place.
 *  An ear that does not work changes nothing: the first ones stay. */
async function hear(p: Project, lang: Lang, jobs: Job[], sounds: Sounds, takes: Take[], temp: string, start: (list: Part[]) => Promise<string>, signal?: AbortSignal): Promise<Listened> {
  const name = (id: string, n: number): string => `_${id}-${n}`, file = (id: string): string => join(temp, `${id}.wav`);         // _ because another line can be called l1-1, but none can start with it
  let film = [...p.script.lines].sort((a, b) => startOf(p, a) - startOf(p, b)).flatMap((l): Spoken[] => {
    const job = jobs.find(j => j.id === l.id), other = job && l.say?.[lang] ? readAs(job, sounds.get(l.id)!) : undefined;
    const sound = takes.some(t => t.job.id === l.id) ? file(l.id) : stateOf(p, l, lang) === 'kept' ? join(p.dir, p.timing[lang]!.lines[l.id]!.file) : null;
    return sound ? [{ id: l.id, words: wordsWithSigns(plain(l.text[lang])), other, sounds: [sound], ask: !!job }] : [];
  });
  try {
    let clear = takes, unclear: Record<string, Heard[]> = Object.fromEntries(jobs.map(j => [j.id, j.before]));
    const look = async (): Promise<void> => { const heard = await listen(lang, film, { signal }); unclear = Object.fromEntries(jobs.map(j => [j.id, unclearIn(heard, j.id, j.text, unclear[j.id])])); };
    await look(); const bad = takes.map(t => t.job).filter(j => unclear[j.id]!.length);
    if (bad.length) {
      await start(bad.flatMap(({ id, say, speed }) => TAKES.map(n => ({ id: name(id, n), say, speed, take: n }))));
      const { sure } = await listen(lang, film.map(l => (bad.some(j => j.id === l.id) ? { ...l, sounds: [...l.sounds, ...TAKES.map(n => file(name(l.id, n)))] } : { ...l, ask: false })), { signal, closely: false });
      const other = (j: Job, n: number): Take => take(j, sounds.get(j.id)!, temp, lang, name(j.id, n), n), fits = (j: Job, n: number): boolean => roomAfter(p, j.id, other(j, n).timing.dur) >= 0;
      const best = new Map(bad.map(j => [j.id, clearest(sure[j.id]!.map((x, n) => (!n || fits(j, n) ? x : [0])))]).filter(([, n]) => n) as [string, number][]);     // they can be a second longer, and the text would have to be cut because of the ear
      if (best.size) {
        clear = takes.map(t => (best.has(t.job.id) ? other(t.job, best.get(t.job.id)!) : t));
        film = film.map(l => (best.has(l.id) ? { ...l, sounds: [file(name(l.id, best.get(l.id)!))] } : l));
        await look();                                                               // as it stays: a word is also understood from the words around it, and they can be new
      }
    }
    return { ear: 'listened', takes: clear, lines: Object.fromEntries(jobs.map(j => [j.id, { unclear: unclear[j.id]!, takes: bad.includes(j) ? TAKES.length : 0 }])) };
  } catch (e) {
    if ((e as StudioError).code === 'stopped') throw e;
    return { ear: 'broken', takes, lines: {} };
  }
}

/** How the words of a line are read out, for an ear that would write them so: "KI" as "Ka Ih", "z. B." as "zum Beispiel". */
function readAs(j: Job, sounds: (string | null)[]): string[] {
  const at = wordAt(j.say, sounds), pieces = j.say.split(' ');
  return wordsOf(j.text).map((_, k) => pieces.filter((_, i) => at[i] === k).join(' ').replace(/-/g, ' '));
}

// ---- the film

/** Puts the recordings into the film, and beside each one what the ear has heard. It reads the film again before: a text that was changed while the voice spoke is not recorded. */
async function keep(p: Project, voice: Voice, takes: Take[], heard: Map<string, Required<Pick<LineTiming, 'of' | 'unclear'>>>, who: Who): Promise<{ now: Project; gone: string[] }> {
  const { lang } = voice, dir = join(p.dir, 'voice', lang), lost = (x: Project): string[] => Object.keys(x.timing[lang]?.lines ?? {}).filter(id => !x.script.lines.some(l => l.id === id));
  const half = (): string[] => (existsSync(dir) ? readdirSync(dir).filter(f => /^\..*\.tmp$/.test(f)) : []);                    // from replaceFiles, of a program that was ended there
  const noted = (id: string, { unclear, ...t }: LineTiming): LineTiming => { const now = heard.get(id)?.of === t.of ? heard.get(id)!.unclear : unclear ?? []; return now.length ? { ...t, unclear: now } : t; };
  const other = (x: Project): boolean => Object.entries(x.timing[lang]?.lines ?? {}).some(([id, t]) => JSON.stringify(noted(id, t)) !== JSON.stringify(t));
  if (!takes.length && !lost(p).length && !half().length && !other(p)) return { now: p, gone: [] };
  return locked(p.dir, async () => {
    for (const f of half()) sweep(join(dir, f));
    const now = readProject(p.root, p.film), old = now.timing[lang]?.lines ?? {}, gone = lost(now), plan = now.script.lines.map(l => l.id);
    const good = takes.filter(({ job }) => plan.includes(job.id) && linePrint(now, job.id, lang) === job.of);
    if (!good.length && !gone.length && !other(now)) return { now, gone };
    const all = { ...old, ...Object.fromEntries(good.map(t => [t.job.id, t.timing])) };
    const timing: Timing = { version: 1, lang, voice: voice.name, lines: Object.fromEntries(plan.filter(id => all[id]).map(id => [id, noted(id, all[id]!)])) };
    mkdirSync(dir, { recursive: true });
    await replaceFiles([...good.map((t): [string, Buffer] => [join(p.dir, t.timing.file), t.wav]), [join(p.dir, `timing.${lang}.json`), toText(timing)]], () => writeEvents(p.dir, [
      ...good.map(({ job, timing: t }) => ({ who, role: 'voice' as const, do: `record ${lang}/${job.id}`, text: `Line ${job.id} (${lang}) recorded, ${t.dur.toFixed(1)} s: ${job.text.replace(/\s+/g, ' ')}` })),
      ...gone.map(id => ({ who, role: 'voice' as const, do: `unrecord ${lang}/${id}`, text: `Recording of line ${id} (${lang}) taken away, the line is not in the plan any more` })),
    ]));
    for (const id of gone) { const file = join(p.dir, old[id]!.file); if (inside(dir, file)) await patiently(() => rmSync(file, { force: true })).catch(() => { /* open in a player; without its entry nobody uses it */ }); }
    return { now: { ...now, timing: { ...now.timing, [lang]: timing } }, gone };
  });
}

const sceneOf = (p: Project, l: Line) => p.script.scenes.find(s => s.id === l.scene);
/** The second of the film in which a line starts. */
const startOf = (p: Project, l: Line): number => (sceneOf(p, l)?.from ?? 0) + (p.edit.starts.find(s => s.id === l.id)?.t ?? 0);

/** Seconds from the end of a line to the next one, or to the end of its scene. */
function roomAfter(p: Project, id: string, dur: number): number {
  const line = p.script.lines.find(l => l.id === id)!, start = startOf(p, line), next = p.script.lines.filter(l => l !== line).map(l => startOf(p, l)).filter(t => t >= start);
  return +(Math.min(sceneOf(p, line)?.to ?? p.script.duration, ...next) - start - dur).toFixed(3);
}
