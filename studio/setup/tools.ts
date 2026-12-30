// Finds and starts the programs the studio needs: ffmpeg for film and sound, Python for the voice and the mix.
// They are started with a list of arguments, never through a shell, so a folder may contain spaces and umlauts.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { homeDir, StudioError } from '../project/paths.ts';

export type Tool = 'ffmpeg' | 'python';
/** Where a program was found: named in a setting, installed by `studio setup`, or already on the computer. */
export interface Found { path: string; version: string; from: 'setting' | 'studio' | 'computer' }

const WIN = process.platform === 'win32', exe = (name: string): string => (WIN ? `${name}.exe` : name);
/** The folder with the studio's own Python and its packages. */
export const pythonDir = (home?: string): string => join(homeDir(home), 'python');
/** The folder with the voice models. */
export const voiceDir = (home?: string): string => join(homeDir(home), 'voices');
/** The ffmpeg that comes with the studio's Python packages, so that every computer has the same one. */
function ownFfmpeg(home?: string): string | null {
  const lib = join(pythonDir(home), WIN ? 'Lib' : 'lib'), list = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir) : []);
  for (const dir of WIN ? [lib] : list(lib).filter(d => d.startsWith('python3')).map(d => join(lib, d))) {
    const box = join(dir, 'site-packages', 'imageio_ffmpeg', 'binaries'), file = list(box).find(f => f.startsWith('ffmpeg-'));
    if (file) return join(box, file);
  }
  return null;
}

const SETTING: Record<Tool, string> = { ffmpeg: 'STUDIO_FFMPEG', python: 'STUDIO_PYTHON' };
const MISSING: Record<Tool, [code: string, text: string]> = {
  ffmpeg: ['no-ffmpeg', 'The program ffmpeg is missing. It makes the MP4 and measures the sound.'],
  python: ['no-python', 'The studio\'s Python with the voice and the sound is not installed yet.'],
};
const known = new Map<string, Found>();

/** The program, or null if it is not there. Only the studio's own one and the one of a setting are remembered, as long as they are in their place: a chat or a studio page stays open while somebody runs `npx studio setup` in another window, and it has to find what is there now. */
export function findTool(name: Tool, home?: string): Found | null {
  const key = `${name} ${home ?? ''}`, before = known.get(key), f = before && isThere(before.path) ? before : search(name, home);
  if (f && f.from !== 'computer') known.set(key, f);
  return f;
}
/** After something was installed. */
export const forgetTools = (): void => known.clear();

function search(name: Tool, home?: string): Found | null {
  const set = process.env[SETTING[name]];
  const own = name === 'python' ? join(pythonDir(home), WIN ? 'Scripts' : 'bin', exe('python')) : ownFfmpeg(home);
  for (const [path, from] of [[set, 'setting'], [own, 'studio'], [name === 'ffmpeg' ? onPath('ffmpeg') : null, 'computer']] as const) {
    if (!path || !isThere(path)) continue;
    const version = versionOf(name, path);
    if (version) return { path, version, from };
  }
  return null;
}

/** Path of a program that can be started, or an error that names the one command that installs it. */
export function tool(name: Tool): string {
  const f = findTool(name);
  if (!f) throw new StudioError(...MISSING[name], 'npx studio setup');
  return f.path;
}

/** Looks through PATH without starting a shell. */
export function onPath(name: string): string | null {
  if (isAbsolute(name)) return isThere(name) ? name : null;
  for (const dir of (process.env.PATH ?? '').split(delimiter)) if (dir && isThere(join(dir, exe(name)))) return join(dir, exe(name));
  return null;
}
/** On Windows the programs of the Store and of Python's install manager are only shortcuts. They start, but existsSync says that they are not there. */
function isThere(file: string): boolean {
  if (!WIN) return existsSync(file);
  try { return !!lstatSync(file, { throwIfNoEntry: false }); } catch { return false; }          // a folder in PATH that nobody may look into
}

function versionOf(name: Tool, path: string): string | null {
  const r = spawnSync(path, [name === 'python' ? '--version' : '-version'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  return /(?:ffmpeg version|Python) (\S+)/.exec(`${r.stdout ?? ''}${r.stderr ?? ''}`)?.[1] ?? null;
}

export interface RunOptions { input?: string | Buffer; signal?: AbortSignal; cwd?: string; env?: Record<string, string>; line?(text: string): void }

/** Starts a program and waits for it. `line` gets every line of its messages while it works. An error carries the last lines the program wrote. */
export function run(file: string, args: string[], o: RunOptions = {}): Promise<{ out: Buffer; err: string }> {
  return new Promise((ok, bad) => {
    if (o.signal?.aborted) { bad(new StudioError('stopped', 'Stopped.')); return; }
    const child = spawn(file, args, { cwd: o.cwd, env: { ...process.env, ...o.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = []; let err = '', rest = '';
    const stop = () => { child.kill('SIGKILL'); };
    o.signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.setEncoding('utf8').on('data', (s: string) => {
      err = (err + s).slice(-20_000);
      if (o.line) { const lines = (rest + s).split(/\r\n|[\r\n]/); rest = lines.pop()!; for (const l of lines) if (l.trim()) o.line(l); }
    });
    child.stdin.on('error', () => { /* the program ended before it had read everything; its exit code says why */ });
    child.stdin.end(o.input);
    child.on('error', e => { o.signal?.removeEventListener('abort', stop); bad(new StudioError('program-failed', `${file} cannot be started: ${e.message}`)); });
    child.on('close', code => {
      o.signal?.removeEventListener('abort', stop);
      if (o.signal?.aborted) bad(new StudioError('stopped', 'Stopped.'));
      else if (code === 0) ok({ out: Buffer.concat(out), err });
      else bad(Object.assign(new StudioError('program-failed', err.trim().split(/\r?\n/).slice(-6).join('\n') || `${file} ended with code ${code}.`), { exit: code }));
    });
  });
}
