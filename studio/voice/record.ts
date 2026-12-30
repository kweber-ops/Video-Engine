// Records the lines of a film with the voice on this computer and keeps the second in which every word is spoken.
// voice.py speaks. This file decides which lines are due, puts the results in their place and says in plain words what is wrong.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang, Line, LineTiming, Problem, Timing } from '../engine/types.ts';
import { wordsOf } from '../engine/words.ts';
import { locked, patiently, replaceFiles, writeEvents, type Who } from '../project/events.ts';
import { toText } from '../project/json.ts';
import { inside, StudioError } from '../project/paths.ts';
import { linePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject, type Project } from '../project/read.ts';
import { sweep, tidy } from '../setup/setup.ts';
import { findTool, run, tool, voiceDir } from '../setup/tools.ts';
import { hintsFor, isHere, setupFor, VOICE_LIST, withNames, type Voice } from './voices.ts';

export interface SpokenLine {
  id: string; state: 'new' | 'changed' | 'again' | 'kept'; dur: number;
  room: number;                                                                   // seconds until the next line or the end of the scene, negative = too long
  read: string;                                                                   // the sounds of every word: 'KI [kˈɑːˈiː]'. Empty if nothing was due and there is no voice on this computer
}
export interface Recorded {
  lines: SpokenLine[]; hints: { line: string; word: string; say: string }[];
  gone: string[];                                                                 // lines that are not in the plan any more. Their recordings were taken away
  problems: Problem[];                                                            // what is wrong with the lines of this language now
}

const SCRIPT = join(import.meta.dirname, 'voice.py'), RATE = 22_050;                // samples per second, the same for all voices of VOICE_LIST
interface Job { id: string; state: SpokenLine['state']; of: string; text: string; say: string; speed: number }
interface Take { job: Job; timing: LineTiming; wav: Buffer }

/** Records what is new or has changed, `line`: only these lines, `again`: even if they have not changed.
 *  The film is locked only for the moment of writing, so everybody can go on working while the voice speaks. */
export async function recordVoice(p: Project, lang: Lang, o: { line?: string[]; again?: boolean; who?: Who; signal?: AbortSignal } = {}): Promise<Recorded> {
  const voice = voiceFor(p, lang), out = join(p.dir, 'out'), temp = join(out, `.voice-${randomUUID().slice(0, 8)}.${process.pid}.tmp`);
  const jobs = chosen(p, o.line).map((l): Job => ({ id: l.id, state: stateOf(p, l, lang, o.again), of: linePrint(p, l.id, lang), text: l.text[lang] ?? '', say: spelling(l, lang), speed: l.speed?.[lang] ?? 1 }));
  const due = jobs.filter(j => j.state !== 'kept'); let sounds: Sounds = new Map(), takes: Take[] = [];
  tidy(out, '.voice-');
  if (due.length || (jobs.length && isHere(voice) && findTool('python'))) {
    const python = pythonFor(voice), start = (list: Job[], ...more: string[]) => speak(python, voice, list, temp, o.signal, more);
    try {
      mkdirSync(temp, { recursive: true });
      const bad = problems(p, { lang }).filter(x => ['lang-missing', 'say-words', 'id-twice'].includes(x.code) && jobs.some(j => j.id === x.where)), texts = bad.map(x => x.text);
      sounds = soundsOf(await start(jobs.filter(j => !bad.some(x => x.where === j.id)), '--check').catch((e: StudioError) => { if (e.code !== 'voice-text') throw e; texts.push(e.message); return ''; }));
      if (texts.length) throw new StudioError('voice-text', texts.join('\n'), `npx studio op ${p.film} set lines/${bad[0]?.where ?? /line (\S+):/.exec(texts[0]!)?.[1] ?? jobs[0]!.id}/text/${lang} "…" writes another text. With "say" instead of "text" it is another spelling that only the voice reads.`);
      if (due.length) { await start(due); takes = due.map(j => take(j, sounds.get(j.id)!, temp, lang)); }
    } finally { sweep(temp); }
  }
  if (o.signal?.aborted) throw new StudioError('stopped', 'Stopped.');
  const { now, gone } = await keep(p, voice, takes, o.who ?? 'you'), known = now.timing[lang]?.lines ?? {};
  return {
    gone, hints: jobs.flatMap(j => hintsFor(voice, j.say).map(h => ({ line: j.id, ...h }))),
    lines: jobs.filter(j => now.script.lines.some(l => l.id === j.id) && known[j.id]?.of === linePrint(now, j.id, lang))
      .map(j => ({ id: j.id, state: j.state, dur: known[j.id]!.dur, room: roomAfter(now, j.id, known[j.id]!.dur), read: reading(j, sounds.get(j.id)) })),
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
/** What the voice reads, in one row. An umlaut that a Mac has written as two signs would be read as two. */
const spelling = (l: Line, lang: Lang): string => (l.say?.[lang] ?? l.text[lang] ?? '').normalize('NFC').replace(SIGNS, '').split(/\s+/).filter(Boolean).join(' ');

function pythonFor(v: Voice): string {
  try {
    const python = tool('python');
    if (isHere(v)) return python;
    throw new StudioError('no-voice', `The voice for "${v.lang}" is not installed on this computer yet.`);
  } catch (e) { throw Object.assign(e as StudioError, { fix: setupFor(v.lang) }); }
}

// ---- the voice

/** Starts voice.py with these lines. It names everything that is wrong with them at once. */
async function speak(python: string, voice: Voice, jobs: Job[], dir: string, signal: AbortSignal | undefined, more: string[]): Promise<string> {
  const file = join(dir, 'lines.json'), said: string[] = [];
  writeFileSync(file, JSON.stringify({ voice: join(voiceDir(), voice.files[0]!.name), helper: voice.helper, skip: voice.skip, out: dir, lines: jobs.map(j => ({ id: j.id, text: j.say, speed: j.speed })) }));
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
function take(j: Job, sounds: (string | null)[], dir: string, lang: Lang): Take {
  const { lines } = JSON.parse(readFileSync(join(dir, 'voice.json'), 'utf8')) as { lines: { id: string; dur: number; words: [string, number, number][] }[] };
  const { dur, words } = lines.find(l => l.id === j.id)!, at = wordAt(j.say, sounds);
  const times = wordsOf(j.text).map((_, k): [number, number] => { const own = words.filter((_, i) => at[i] === k); return [own[0]![1], own.at(-1)![2]]; });
  return { job: j, timing: { file: `voice/${lang}/${j.id}.wav`, of: j.of, dur, words: times }, wav: readFileSync(join(dir, `${j.id}.wav`)) };
}

// ---- the film

/** Puts the recordings into the film. It reads the film again before: a text that was changed while the voice spoke is not recorded. */
async function keep(p: Project, voice: Voice, takes: Take[], who: Who): Promise<{ now: Project; gone: string[] }> {
  const { lang } = voice, dir = join(p.dir, 'voice', lang), lost = (x: Project): string[] => Object.keys(x.timing[lang]?.lines ?? {}).filter(id => !x.script.lines.some(l => l.id === id));
  const half = (): string[] => (existsSync(dir) ? readdirSync(dir).filter(f => /^\..*\.tmp$/.test(f)) : []);                    // from replaceFiles, of a program that was ended there
  if (!takes.length && !lost(p).length && !half().length) return { now: p, gone: [] };
  return locked(p.dir, async () => {
    for (const f of half()) sweep(join(dir, f));
    const now = readProject(p.root, p.film), old = now.timing[lang]?.lines ?? {}, gone = lost(now), plan = now.script.lines.map(l => l.id);
    const good = takes.filter(({ job }) => plan.includes(job.id) && linePrint(now, job.id, lang) === job.of);
    if (!good.length && !gone.length) return { now, gone };
    const all = { ...old, ...Object.fromEntries(good.map(t => [t.job.id, t.timing])) };
    const timing: Timing = { version: 1, lang, voice: voice.name, lines: Object.fromEntries(plan.filter(id => all[id]).map(id => [id, all[id]!])) };
    mkdirSync(dir, { recursive: true });
    await replaceFiles([...good.map((t): [string, Buffer] => [join(p.dir, t.timing.file), t.wav]), [join(p.dir, `timing.${lang}.json`), toText(timing)]], () => writeEvents(p.dir, [
      ...good.map(({ job, timing: t }) => ({ who, role: 'voice' as const, do: `record ${lang}/${job.id}`, text: `Line ${job.id} (${lang}) recorded, ${t.dur.toFixed(1)} s: ${job.text.replace(/\s+/g, ' ')}` })),
      ...gone.map(id => ({ who, role: 'voice' as const, do: `unrecord ${lang}/${id}`, text: `Recording of line ${id} (${lang}) taken away, the line is not in the plan any more` })),
    ]));
    for (const id of gone) { const file = join(p.dir, old[id]!.file); if (inside(dir, file)) await patiently(() => rmSync(file, { force: true })).catch(() => { /* open in a player; without its entry nobody uses it */ }); }
    return { now: { ...now, timing: { ...now.timing, [lang]: timing } }, gone };
  });
}

/** Seconds from the end of a line to the next one, or to the end of its scene. */
function roomAfter(p: Project, id: string, dur: number): number {
  const scene = (l: Line) => p.script.scenes.find(s => s.id === l.scene), at = (l: Line): number => (scene(l)?.from ?? 0) + (p.edit.starts.find(s => s.id === l.id)?.t ?? 0);
  const line = p.script.lines.find(l => l.id === id)!, start = at(line), next = p.script.lines.filter(l => l !== line).map(at).filter(t => t >= start);
  return +(Math.min(scene(line)?.to ?? p.script.duration, ...next) - start - dur).toFixed(3);
}
