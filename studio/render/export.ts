// Makes the MP4 of a film: the browser draws the pictures, ffmpeg packs them together with the sound.
// The result is always a draft. approve.ts copies exactly this file to renders/ after a person has approved it.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Writable } from 'node:stream';
import { FPS, SIZE, type Format, type Lang } from '../engine/types.ts';
import { langsOf } from '../project/approve.ts';
import { locked, patiently, replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { readJson, toText } from '../project/json.ts';
import { need } from '../project/order.ts';
import { StudioError, toUrlPath } from '../project/paths.ts';
import { printFile, sourcePrint } from '../project/print.ts';
import { problems } from '../project/problems.ts';
import { readProject, type Project } from '../project/read.ts';
import { run, tool } from '../setup/tools.ts';
import { LOUD, measure } from '../sound/loud.ts';
import { mixFilm, type Mix } from '../sound/mix.ts';
import { withStage, type StagePage } from './browser.ts';

/** `print` is the fingerprint of the file, `made` the one of everything the pictures and the sound were made from. `ahead` names what was not approved yet.
 *  In the .json beside the MP4 `file` begins at the folder of the film, so that this folder can be moved. */
export interface Draft { file: string; print: string; made: string; format: Format; lang: Lang; frames: number; seconds: number; lufs: number; peak: number; ahead: string[]; at: string }
interface ExportOptions { format: Format; lang: Lang; ahead?: boolean; say(line: string): void; signal?: AbortSignal }

const SILENT = -70;                                                                 // what measure() gives for silence
// A JPEG has other colours than a film: all 256 levels and the older matrix. Without accurate_rnd and full_chroma_int ffmpeg rounds down, and the film gets darker.
// Soft light in the dark would break into rings. Two things keep it whole: ffmpeg rounds in a fine pattern when it comes from 12 bits, and a fine grain in all three planes keeps x264 from smoothing that away.
// The grain is 0 or -1, so all values get half a step more before (8 of 16), and no colour moves. setparams writes the names of the colours on the pictures, and ffmpeg takes them over into the stream and the file.
// The same film is the same file once more, as long as maxrate has nothing to do. In a film that is busier than that, the threads of x264 go by how far the others are, and a second export only looks the same. Nothing relies on it.
const PICTURE = [
  '-vf', 'scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p12le,lutyuv=y=val+8:u=val+8:v=val+8,format=yuv420p,noise=alls=2:allf=u,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high', '-level', '4.1', '-maxrate', '12M', '-bufsize', '24M', '-g', '60', '-x264-params', 'force-cfr=1',
];
// The usual way of ffmpeg's AAC now and then makes a peak in the middle of a film much higher than it was. The fast one does not.
const SOUND = ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
// Instagram and YouTube want the index in front (faststart) and no edit list. ffmpeg leaves that out only with the other two settings, and then the sound is 21 ms late, in every film by the same amount.
const FILE = ['-movflags', '+faststart+negative_cts_offsets', '-use_editlist', '0', '-f', 'mp4'];

const stopped = (): StudioError => new StudioError('stopped', 'Stopped.');
const draftOf = (p: Project, format: Format, lang: Lang): string => resolve(p.dir, 'out', `${p.film}-${format}-${lang}-draft`);
const tempOf = (file: string): string => resolve(dirname(file), `.${basename(file)}.${randomUUID().slice(0, 8)}.tmp`);

/** Makes out/<film>-<format>-<lang>-draft.mp4 and its .json. The draft from before stays until the new one is complete.
 *  If a file changes before the first picture, nothing is exported: that costs only seconds, and nobody has to guess which state the film shows.
 *  Later changes do not get into the film. It is finished, names the state it really shows, and so it counts as an old draft right away. */
export async function exportFilm(p: Project, o: ExportOptions): Promise<Draft> {
  const { format, lang, signal } = o, name = `${p.film} (${format}, ${lang})`;
  const again = `npx studio export ${p.film} --format ${format}${inLang(p, lang)}${o.ahead ? ' --ahead' : ''}`, halt = (): void => { if (signal?.aborted) throw stopped(); };
  halt();
  const { warnings, missing } = await ready(p, o), ffmpeg = tool('ffmpeg');

  const base = draftOf(p, format, lang), file = `${base}.mp4`, temp = tempOf(file), mark = await claim(p, base, name);
  // The newest line comes again every two seconds, so that everybody sees that it still works. The mark stays fresh for the same reason.
  let line = '';
  const beat = setInterval(() => { if (line) o.say(line); mark.touch(); }, 2000), tell = (text: string): void => { line = text; o.say(text); beat.refresh(); };
  // The state of the files at this moment. If they cannot be read, somebody is writing them, and that is a change as well.
  const now = async (): Promise<string> => { try { return await sourcePrint(readProject(p.root, p.film), lang, format); } catch { return ''; } };
  try {
    if (existsSync(file)) await patiently(() => { closeSync(openSync(file, 'r+')); }).catch(held(file));        // better to hear it now than after all the work
    for (const text of warnings) o.say(text);
    const made = await sourcePrint(p, lang, format), mixed = (): Promise<Mix> => mixFilm(p, lang, { say: tell, signal }), mix = await mixed();
    halt(); tell(`Opening ${name} in the invisible browser.`);
    const frames = await withStage(p, { lang, format, pages: Math.max(1, Math.min(6, availableParallelism() - 1)) }, async pages => {
      halt();
      if (await now() !== made) throw new StudioError('changed', `Something in ${name} has changed while it was being opened. Nothing was exported.`, again);
      const n = Math.round(pages[0]!.duration * FPS), count = (i: number): string => `${i} of ${n} pictures`;
      tell(count(0));
      await encode(ffmpeg, ['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0', '-i', mix.wav, '-map', '0:v', '-map', '1:a', ...PICTURE, ...SOUND, ...FILE, temp], signal, to => feed(pages, n, to, i => { line = count(i); }));
      tell(count(n));
      return n;
    });
    const { lufs, peak } = await level(ffmpeg, temp, mix.lufs, mixed, tell, signal);
    halt();

    const draft: Draft = { file, print: await printFile(temp), made, format, lang, frames, seconds: +(frames / FPS).toFixed(3), lufs, peak, ahead: missing, at: new Date().toISOString() }, mb = (statSync(temp).size / 1e6).toFixed(1);
    await replaceFiles([[`${base}.json`, toText({ ...draft, file: toUrlPath(p.dir, file) })]], () => patiently(() => { replace(temp, file); })).catch(held(file));
    const loud = lufs <= SILENT ? 'no sound' : `${lufs} LUFS${fits(draft) ? '' : ` instead of ${LOUD.lufs}, because the film has so little sound`}, peak ${peak} dBTP`;
    tell(`Finished: ${draft.seconds} s, ${mb} MB, ${loud}: ${toUrlPath(p.root, file)}`);
    if (await now() !== made) tell(`Something in ${name} has changed in the meantime. This draft shows the film from before, so it cannot be approved. Export it again: ${again}`);
    return draft;
  } catch (e) {
    throw signal?.aborted ? stopped() : e;                                          // ffmpeg hears a Ctrl+C as well, and then its end is no fault
  } finally {
    clearInterval(beat);
    await mark.leave();
  }
}

const inLang = (p: Project, lang: Lang): string => (p.script.languages.length > 1 ? ` --lang ${lang}` : '');
/** Stops an export before it begins: a language the film does not have, mistakes in its files, missing approvals. Gives back what is only worth a warning, and what somebody who works ahead leaves out. */
export async function ready(p: Project, { format, lang, ahead }: Pick<ExportOptions, 'format' | 'lang' | 'ahead'>): Promise<{ warnings: string[]; missing: string[] }> {
  if (!p.script.languages.includes(lang)) filmFor(p, lang);                         // throws, and names the languages there are
  const found = problems(p, { lang, voice: true }), [first, ...more] = found.filter(x => x.level === 'stop');
  if (first) {
    const fix = /^line-(missing|changed)$/.test(first.code) ? `npx studio voice ${p.film}${inLang(p, lang)}` : `npx studio show ${p.film} --part problems`;
    throw new StudioError(first.code, `${first.text}${more.length ? ` There ${more.length > 1 ? 'are' : 'is'} ${more.length} more.` : ''}`, fix);
  }
  return { warnings: found.map(x => x.text), ...await need(p, 'export', { ahead: !!ahead, format, lang }) };
}

// ---- one export of a draft at a time

const FRESH = 60_000, ours = new Set<string>();
const runs = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

/** Two exports of the same draft would take each other's place. So the first one leaves a mark with the number of its program and touches it all the time.
 *  The mark of a killed program does not count: its number is gone, or belongs to another program that does not touch the mark. */
async function claim(p: Project, base: string, name: string): Promise<{ touch(): void; leave(): Promise<void> }> {
  const out = dirname(base), own = `.${basename(base)}.`, mark = join(out, `${own}lock`), numberIn = (): number => { try { return Number(readFileSync(mark, 'utf8')); } catch { return 0; } };
  // What the checks write beside the draft at the same moment is not ours.
  const tidy = (): void => { for (const f of readdirSync(out)) if ([`${own}mp4.`, `${own}json.`].some(x => f.startsWith(x)) && f.endsWith('.tmp')) rmSync(join(out, f), { force: true }); };
  await locked(p.dir, () => {
    mkdirSync(out, { recursive: true });
    const pid = ours.has(mark) ? process.pid : numberIn(), fresh = Math.abs(Date.now() - (statSync(mark, { throwIfNoEntry: false })?.mtimeMs ?? 0)) < FRESH;
    if (ours.has(mark) || (fresh && pid > 0 && pid !== process.pid && runs(pid))) throw new StudioError('busy', `${name} is being exported right now, by the program with the number ${pid}. A second export was not started.`, 'Wait until it is finished, or stop it there.');
    writeFileSync(mark, String(process.pid)); ours.add(mark);
    try { tidy(); } catch { /* the ffmpeg of the killed program still has its file open: it is taken away at the end */ }
  });
  return {
    touch() { try { utimesSync(mark, new Date(), new Date()); } catch { /* somebody has emptied out/ */ } },
    async leave() {
      if (numberIn() === process.pid) for (const step of [tidy, () => { rmSync(mark, { force: true }); }]) await patiently(step).catch(() => { /* the next export takes it away */ });
      ours.delete(mark);
    },
  };
}

/** Puts a new file where the old one is. Windows does not replace a file that somebody reads, but the one that the studio page plays may be moved away. */
function replace(temp: string, file: string): void {
  try { return renameSync(temp, file); } catch (e) { if (!existsSync(file)) throw e; }
  const away = tempOf(file);
  renameSync(file, away);
  try { renameSync(temp, file); } catch (e) { renameSync(away, file); throw e; }
  try { rmSync(away); } catch { /* it goes with the other temporary files */ }
}

const held = (file: string) => (e: unknown): never => {
  if (!/^(EPERM|EACCES|EBUSY)$/.test((e as NodeJS.ErrnoException).code ?? '')) throw e;
  throw new StudioError('in-use', `${basename(file)} is open in another program or write-protected, so no new draft can take its place.`, 'Close the program that shows it, then export again.');
};

// ---- from the pages to ffmpeg

/** Sends all pictures in their order. Every page draws its next one ahead, but only one: if ffmpeg is slow, the pages wait. So a long film needs no more memory than a short one. */
export async function feed(pages: Pick<StagePage, 'jpg'>[], frames: number, to: Writable, sent: (n: number) => void): Promise<void> {
  const draw = (n: number): Promise<Buffer> => { const job = pages[n % pages.length]!.jpg(n / FPS); job.catch(() => { /* counts when it is its turn */ }); return job; };
  const next = pages.slice(0, frames).map((_, n) => draw(n));
  for (let n = 0; n < frames; n++) {
    const i = n % pages.length, jpg = await next[i]!;
    if (n + pages.length < frames) next[i] = draw(n + pages.length);
    if (!to.write(jpg)) await new Promise<void>(ok => { to.once('drain', ok); });
    sent(n + 1);
  }
  to.end();
}

/** Starts ffmpeg, lets `send` write into it and waits for the finished file. Whatever happens, ffmpeg is gone afterwards. */
async function encode(ffmpeg: string, args: string[], signal?: AbortSignal, send = async (to: Writable): Promise<void> => { to.end(); }): Promise<void> {
  if (signal?.aborted) throw stopped();
  const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostats', '-y', ...args], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] }), ended = Promise.withResolvers<number | null>(), halted = Promise.withResolvers<never>();
  let said = ''; const stop = (): void => { halted.reject(stopped()); };
  child.stderr.setEncoding('utf8').on('data', (s: string) => { said = (said + s).slice(-20_000); });
  child.stdin.on('error', () => { /* it ended before it had every picture, and its last lines say why */ });
  child.on('close', ended.resolve).on('error', e => { said = e.message; ended.resolve(-1); });
  const fail = (code: number | null): never => { throw failed(said.trim(), code); };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await Promise.race([send(child.stdin), ended.promise.then(fail), halted.promise]);
    const code = await Promise.race([ended.promise, halted.promise]); if (code !== 0) fail(code);
  } finally {
    signal?.removeEventListener('abort', stop);
    child.stdin.destroy(); child.kill('SIGKILL');                                   // while it waits for the next picture it does not react to anything softer
    await ended.promise;
  }
}

/** The doctor helps only if ffmpeg itself is broken. When it gives up, it always says why. So without a word somebody has killed it: Windows gives no other sign of that. */
function failed(said: string, code: number | null): StudioError {
  if (/No space left|quota exceeded/.test(said)) return new StudioError('disk-full', 'The disk is full. Nothing was changed.', 'Make some room on the disk, then try again.');
  if (code === null || !said) return new StudioError('ffmpeg-failed', 'ffmpeg was killed in the middle of its work. Computers do that when they have no memory left.', 'Close some programs, then start the same command again.');
  return new StudioError('ffmpeg-failed', `ffmpeg could not finish its work: ${said.split(/\r?\n/).slice(-6).join('\n')}`, 'npx studio doctor');
}

// ---- the sound

const fits = ({ lufs, peak }: { lufs: number; peak: number }, goal = LOUD.lufs): boolean => Math.abs(lufs - goal) <= LOUD.by && peak <= LOUD.peak;

/** AAC changes the sound a little, so the finished file is measured. If it is off, only the sound is encoded again, each time from the WAV. That one is asked for again,
 *  because the mixes that were not used for the longest time are cleared away, and somebody may have tried many others in the meantime.
 *  A film with very little sound stays as quiet as its mix, which does not lift it any further on purpose, and which is what the studio plays. */
async function level(ffmpeg: string, file: string, wanted: number, mixed: () => Promise<Mix>, tell: (line: string) => void, signal?: AbortSignal): Promise<{ lufs: number; peak: number }> {
  const goal = wanted < LOUD.lufs - LOUD.by ? wanted : LOUD.lufs, temp = `${file}.tmp`; let now = await measure(file), gain = 0;
  for (let i = 0; i < 3 && !fits(now, goal) && now.lufs > SILENT; i++) {
    const step = Math.min(goal - now.lufs, LOUD.peak - 0.1 - now.peak);
    if (Math.abs(step) < 0.1) break;                                                // louder would be too high at its peaks
    gain += step; tell(`The sound in the file has ${now.lufs} LUFS and a peak of ${now.peak} dBTP. Encoding only the sound again.`);
    await encode(ffmpeg, ['-i', file, '-i', (await mixed()).wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB`, ...SOUND, ...FILE, temp], signal);
    await patiently(() => { renameSync(temp, file); });
    now = await measure(file);
  }
  return now;
}

/** The sound of a finished MP4 as WAV, because the tab in VS Code may not play the sound of an MP4. It is exactly what is in the file. */
export async function soundOf(file: string, to: string): Promise<void> {
  if (!existsSync(file)) throw new StudioError('no-file', `${basename(file)} is missing (${file}).`);
  const temp = tempOf(to); mkdirSync(dirname(to), { recursive: true });
  try {
    await encode(tool('ffmpeg'), ['-i', resolve(file), '-map', '0:a:0', '-c:a', 'pcm_s16le', '-f', 'wav', temp]);
    await patiently(() => { replace(temp, to); });
  } finally { rmSync(temp, { force: true }); }
}

/** An expression that is true for each of these pictures. In pairs of pairs, because ffmpeg refuses a sum with more than 100 numbers in a row. */
const oneOf = (n: number[]): string => (n.length > 1 ? `(${oneOf(n.slice(0, n.length / 2))}+${oneOf(n.slice(n.length / 2))})` : `eq(n\\,${n[0]})`);
/** Pictures of a finished MP4 as PNG, by their numbers: what really stands in the file. `width`: scaled to this width, for a sheet. */
export async function framesOf(file: string, numbers: number[], width?: number): Promise<Buffer[]> {
  const once = [...new Set(numbers)].sort((x, y) => x - y), scale = `scale=${width ?? 'iw'}:-1:flags=lanczos+accurate_rnd+full_chroma_int,format=rgb24,setparams=color_primaries=unknown:color_trc=unknown`;       // the browser would draw a PNG darker that says it has the colours of a film
  const { out } = await run(tool('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-i', resolve(file), '-map', '0:v:0', '-vf', `select=${oneOf(once)},${scale}`, '-fps_mode', 'passthrough', '-frames:v', String(once.length), '-f', 'image2pipe', '-c:v', 'png', '-']), found: Buffer[] = [];
  const end = Buffer.from('0000000049454e44ae426082', 'hex');                       // how every PNG ends: they come one behind the other
  for (let from = 0, at = out.indexOf(end); at >= 0; at = out.indexOf(end, from)) { found.push(out.subarray(from, at + end.length)); from = at + end.length; }
  if (found.length < once.length) throw new StudioError('no-second', `${basename(file)} has no picture at second ${(once[found.length]! / FPS).toFixed(2)}, it ends before.`, 'Take an earlier second, or export the film again.');
  return numbers.map(n => found[once.indexOf(n)]!);
}

/** The drafts there are, main language first. draftReady() of approve.ts says whether one can be approved. */
export const drafts = (p: Project): Draft[] => langsOf(p).flatMap(lang => (Object.keys(SIZE) as Format[]).flatMap(format => {
  const base = draftOf(p, format, lang), file = `${base}.mp4`;
  try { const d = readJson<Draft | null>(`${base}.json`); return d?.print && existsSync(file) ? [{ ...d, file }] : []; } catch { return []; }
}));
