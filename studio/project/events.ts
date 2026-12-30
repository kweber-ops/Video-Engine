// The log of a film, and what everybody needs who writes into its folder: one lock, and a safe way to replace a file.
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { filmDir, StudioError } from './paths.ts';

/** Who made a change. 'assistant' is one that did not say which one it is. 'unknown': a file was changed outside of the studio, by whom nobody can say. */
export type Who = 'you' | 'claude-code' | 'copilot' | 'assistant' | 'unknown';
export type Role = 'scenes' | 'shots' | 'type' | 'cuts' | 'motion' | 'sound' | 'voice' | 'camera' | 'color' | 'rhythm' | 'code' | 'review';
/** `do` is for programs ('set moves/s01.screen/tall/x'), `text` is for people. */
export interface StudioEvent { n: number; at: string; who: Who; role: Role; do: string; text: string; from?: unknown; to?: unknown }

// ---- one writer at a time

const WAIT = 3000, OLD = 10_000, FORGOTTEN = 60_000;                                // a writer holds the lock for some milliseconds
const TEMP = /^\.(.+)\.(\d+-[0-9a-f]{8})\.(\d+)\.tmp$/;                                   // the file, the change with the number of its program, and the place in that change
const HELD = /^(EPERM|EACCES|EBUSY)$/, codeOf = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? '';
const queue = new Map<string, Promise<unknown>>(), writing = new Set<string>();                // our own changes that are not finished yet

/** Does `work` while nobody else writes into this folder, no matter from which program. Must not be called again inside of `work`. */
export function locked<T>(dir: string, work: () => T | Promise<T>, what = `the film "${basename(dir)}"`): Promise<T> {
  const key = resolve(dir), run = (queue.get(key) ?? Promise.resolve()).then(async () => {
    const open = await lock(join(key, '.lock'), what);
    try { await patiently(() => tidy(key)).catch(() => {}); return await work(); } finally { await open(); }
  });
  queue.set(key, run.catch(() => {}));                                              // an error stops only the one who made it
  return run;
}

async function lock(file: string, what: string): Promise<() => Promise<void>> {
  const mine = JSON.stringify({ pid: process.pid, at: new Date().toISOString(), id: randomUUID() }), end = Date.now() + WAIT, name = basename(dirname(file));
  for (;;) {
    let e: unknown;
    try {
      writeFileSync(file, mine, { flag: 'wx' });
      return () => patiently(() => { if (readFileSync(file, 'utf8') === mine) unlinkSync(file); }).catch(() => {});
    } catch (cause) { e = cause; }
    if ((e as NodeJS.ErrnoException).syscall === 'write') rmSync(file, { force: true });            // a full disk: our lock is there, but nothing is in it
    if (codeOf(e) === 'ENOENT') throw new StudioError('no-film', `There is no film "${name}".`, `npx studio new ${name}`);
    if (codeOf(e) !== 'EEXIST' && !HELD.test(codeOf(e))) throw cannotWrite(e, file);                // Windows refuses a file that is just being deleted
    if (await takeAway(file)) continue;
    if (Date.now() > end) {
      throw codeOf(e) === 'EEXIST' ? new StudioError('busy', `Another program is changing ${what} right now. Nothing was written.`, `Try again. If nothing else is running, delete the file ${file}.`) : cannotWrite(e, file);
    }
    await sleep(5 + Math.random() * 20);
  }
}

/** Takes away the lock of a program that is gone. Several may want to, but only one at a time does it, and looks again before:
 *  otherwise the second one would take away the new lock of the first one. */
async function takeAway(file: string): Promise<boolean> {
  const guard = `${file}.takeover.tmp`;
  const isOld = (): boolean => {
    const text = readFileSync(file, 'utf8'); let pid = 0, at = statSync(file).mtimeMs;
    try { const l = JSON.parse(text) as { pid: number; at: string }; pid = l.pid; at = Date.parse(l.at) || at; } catch { /* the program ended before anything was in it */ }
    return Math.abs(Date.now() - at) >= (isGone(pid) ? OLD : FORGOTTEN);
  };
  try { if (!isOld()) return false; writeFileSync(guard, '', { flag: 'wx' }); } catch {
    const s = statSync(guard, { throwIfNoEntry: false });
    if (s && Math.abs(Date.now() - s.mtimeMs) > OLD) rmSync(guard, { force: true });                // even this program can be ended in the middle of it
    return false;
  }
  try {
    if (!isOld()) return false;
    unlinkSync(file);
    return true;
  } catch { return false; } finally { await patiently(() => rmSync(guard, { force: true })).catch(() => {}); }
}

/** The number of a program can belong to another one after a restart. That is why FORGOTTEN exists, and why our own number counts as gone. */
function isGone(pid: number): boolean {
  if (pid === process.pid || !(pid > 0)) return true;
  try { process.kill(pid, 0); return false; } catch (e) { return codeOf(e) !== 'EPERM'; }
}

// ---- whole files

/** Windows does not let anybody replace a file while another program reads it. That lasts for a moment, so try again for a second. */
export async function patiently<T>(f: () => T): Promise<T> {
  for (const end = Date.now() + 1000; ; await sleep(30)) {
    try { return f(); } catch (e) { if (!HELD.test(codeOf(e)) || Date.now() > end) throw e; }
  }
}

/** What a person can do about it. */
function cannotWrite(e: unknown, file: string): unknown {
  if (/^(ENOSPC|EDQUOT)$/.test(codeOf(e))) return new StudioError('disk-full', 'The disk is full. Nothing was changed.', 'Make some room on the disk, then try again.');
  const name = basename(file) === '.lock' ? `The folder "${basename(dirname(file))}"` : basename(file);
  return HELD.test(codeOf(e)) || codeOf(e) === 'EROFS' ? new StudioError('in-use', `${name} cannot be written. Another program holds it open, or it is write-protected. Nothing was changed.`, 'Close the programs that use it, then try again.') : e;
}

/** Replaces all of these files or none. Each one is written next to the old one first, so nobody ever finds half a file.
 *  `last` belongs to it: if it fails, the files go back as well. */
export async function replaceFiles<T = void>(files: [file: string, content: string | Buffer][], last: () => T | Promise<T> = () => undefined as T, mode?: number): Promise<T> {
  const old = files.map(([f]) => (existsSync(f) ? readFileSync(f) : null)), temps: string[] = [], change = `${process.pid}-${randomUUID().slice(0, 8)}`;
  let done = 0; writing.add(change);
  try {
    for (const [i, [file, content]] of files.entries()) {
      const place = files.slice(0, i).filter(([f]) => dirname(f) === dirname(file)).length;         // see tidy(): it looks into one folder only
      const temp = join(dirname(file), `.${basename(file)}.${change}.${place}.tmp`), fd = openSync(temp, 'wx', mode);
      temps.push(temp);
      try { writeFileSync(fd, content); fsyncSync(fd); } finally { closeSync(fd); }
    }
    for (; done < files.length; done++) await patiently(() => renameSync(temps[done]!, files[done]![0]));
    return await last();
  } catch (e) {
    const failed = files[done]?.[0];
    for (const t of temps.reverse()) await patiently(() => rmSync(t, { force: true })).catch(() => {});
    while (done--) { const [file] = files[done]!, before = old[done]!; if (before) await replaceFiles([[file, before]], undefined, mode); else rmSync(file, { force: true }); }
    throw failed ? cannotWrite(e, failed) : e;
  } finally { writing.delete(change); }
}

/** What a program that was ended had begun to write is thrown away. But if the first file of its change is in place already, the next ones follow, otherwise half of it would stay.
 *  Not if a project file is newer: then somebody has repaired it in the meantime, for example with git. */
function tidy(dir: string): void {
  const names = readdirSync(dir), time = (f: string): number => statSync(join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const inWork = (change: string, f: string): boolean => writing.has(change) || (!isGone(parseInt(change)) && Math.abs(Date.now() - time(f)) < FORGOTTEN);      // not everybody asks for the lock before
  const left = names.flatMap(f => { const m = TEMP.exec(f); return m && !inWork(m[2]!, f) ? [{ temp: f, file: m[1]!, change: m[2]!, place: +m[3]! }] : []; }).sort((a, b) => b.place - a.place);
  if (!left.length) return;
  const newest = Math.max(...names.filter(f => /^[^.].*\.json$/.test(f)).map(time));
  for (const { temp, file, change } of left) {
    if (left.some(x => x.change === change && x.place === 0) || time(temp) < newest) rmSync(join(dir, temp), { force: true }); else renameSync(join(dir, temp), join(dir, file));
  }
}

// ---- the log

const LOG = 'events.jsonl';
const logOf = (dir: string): string => { const file = join(dir, LOG); return existsSync(file) ? readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : ''; };

/** Reads from the end. A line that is no event is skipped: half a line after a crash, or a mark that git left there. */
function parse(text: string, last: number): StudioEvent[] {
  const out: StudioEvent[] = [], lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0 && out.length < last; i--) {
    try { const e = JSON.parse(lines[i]!) as StudioEvent | null; if (typeof e?.n === 'number' && typeof e.text === 'string') out.push(e); } catch { /* see above */ }
  }
  return out.reverse();
}

/** Adds events to the log. Only inside of `locked`. An answer names its note by the number, so none is given twice: after git has put two logs together, the last one is not the highest. Without `at` it is now. */
export async function writeEvents(dir: string, list: (Omit<StudioEvent, 'n' | 'at'> & { at?: string })[]): Promise<StudioEvent[]> {
  const text = logOf(dir), at = new Date().toISOString(), before = parse(text, Infinity).reduce((n, e) => Math.max(n, e.n), 0);
  const lines = list.map((e, i) => JSON.stringify({ n: before + i + 1, at, ...e })), file = join(dir, LOG);
  const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  if (lines.length) await patiently(() => appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`)).catch(e => {
    try { truncateSync(file, size); } catch { /* then nothing was added either */ }                 // on a full disk a part of the lines is in it, and has taken the room that the way back needs
    throw cannotWrite(e, file);
  });
  return lines.map(l => JSON.parse(l) as StudioEvent);
}

export async function addEvent(root: string, film: string, e: Omit<StudioEvent, 'n' | 'at'>): Promise<StudioEvent> {
  const dir = filmDir(root, film);
  return (await locked(dir, () => writeEvents(dir, [e])))[0]!;
}

/** The events in the order in which they happened, all or the last ones. */
export const readEvents = (root: string, film: string, last = Infinity): StudioEvent[] => parse(logOf(filmDir(root, film)), last);
