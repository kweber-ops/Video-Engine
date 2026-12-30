// `npx studio setup`: puts on this computer what the studio needs besides the npm packages: Python packages with the voice engine and ffmpeg, the voices, and a browser.
// It can run at any time. It looks first, and then does only what is missing.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { release } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Lang } from '../engine/types.ts';
import { patiently } from '../project/events.ts';
import { homeDir, StudioError } from '../project/paths.ts';
import { print } from '../project/print.ts';
import { EAR, VOICE_LIST, type Download } from '../voice/voices.ts';
import { forgetTools, onPath, pythonDir, run, voiceDir } from './tools.ts';

export interface SetupOptions { home?: string; signal?: AbortSignal; say(text: string): void }

const WIN = process.platform === 'win32', MAC = process.platform === 'darwin', AGAIN = 'Then run it again: npx studio setup', FETCH = join(import.meta.dirname, 'fetch.mjs');
const REQUIREMENTS = join(import.meta.dirname, 'requirements.txt'), PRINT = 'requirements.print', ROOM = 550;        // MB for the Python packages: 390 stay, the rest are the downloads while they are unpacked
export const mb = (files: Download['files']): string => `${Math.max(1, Math.round(files.reduce((n, f) => n + f.bytes, 0) / 1e6))} MB`;
/** A download or an installer has given up for this reason. With what a person can do then. */
const failed = (reason: string): StudioError => new StudioError('setup-failed', reason, `${/fingerprint/.test(reason) ? 'It arrived damaged, or something in your network changes files on their way. If this comes again, take another network or ask whoever looks after yours.'
  : /answers with (?:408|429|5\d\d)/.test(reason) ? 'The server is busy. Wait ten minutes.'
  : /certificate/i.test(reason) ? 'In a company network name the file with its certificate in the settings NODE_EXTRA_CA_CERTS and PIP_CERT.'
  : /proxy|tunnel/i.test(reason) ? 'A proxy in your network refuses it. Whoever looks after the network has to allow pypi.org, files.pythonhosted.org, huggingface.co and hf.co.'
  : /no space left|ENOSPC|WinError 112|MB free/i.test(reason) ? 'Make room on the disk.'
  : /satisfies the requirement/.test(reason) ? 'It does not exist for this system. The studio needs macOS 13 or newer, Windows (x64), or a common Linux like Ubuntu or Debian. Update the system.'
  : /cannot be written|permission denied|read-only|WinError 5\b/i.test(reason) ? 'Give yourself the right to write into this folder, or name another one in the setting STUDIO_HOME.' : 'Check the connection to the internet.'} ${AGAIN}`);
const lastLine = (e: Error): string => e.message.split('\n').at(-1)!;

/** The German voice always, other languages with `langs`, and with `ears` the ear that listens to them. */
export async function setup(o: SetupOptions & { langs?: Lang[]; ears?: boolean }): Promise<void> {
  const langs = ['de', ...(o.langs ?? [])], all = Object.values(VOICE_LIST), strange = langs.find(l => !all.some(v => v.lang === l));
  if (strange) throw new StudioError('no-voice', `There is no voice for the language "${strange}" yet. Possible are ${all.map(v => v.lang).join(', ')}.`);
  const python = pythonState(o.home), browser = browserTrouble();                  // both take a second to answer, so they are asked at the same time
  try {
    await installPython(o, python);
    for (const v of all) if (langs.includes(v.lang)) await installVoice(v, o);
    await installBrowser(o, browser);
    if (o.ears) await installVoice(EAR, o);                                       // last, because nobody has to have it: if it cannot be loaded, the rest is there
  } catch (e) {                                                                   // without its options another try would leave out what was wished for, and nobody would notice
    throw Object.assign(e as StudioError, { fix: (e as StudioError).fix?.replace(/npx studio setup$/, `$&${o.langs?.length ? ` --lang ${o.langs.join(' ')}` : ''}${o.ears ? ' --ears' : ''}`) });
  }
}

// ---- Python

/** The best one first. Python 3.14 has no voice engine for Intel Macs and for macOS 13. */
const PYTHONS = ['3.13', '3.12', '3.11', '3.10', ...(MAC && (process.arch === 'x64' || parseInt(release()) < 23) ? [] : ['3.14'])];
const inner = (dir: string): string => join(dir, ...(WIN ? ['Scripts', 'python.exe'] : ['bin', 'python']));
/** '3.12' for a Python, '3.12 (32 bit)' or '3.12 (ARM64)' for one of Windows for which there are no packages, '' for anything else. */
function versionOf(command: string[]): string {
  const env = { ...process.env, PYTHON_MANAGER_AUTOMATIC_INSTALL: 'false' };       // the newer "py" of Windows would download what it is only asked about
  const r = spawnSync(command[0]!, [...command.slice(1), '-VV'], { encoding: 'utf8', env, windowsHide: true, timeout: 20_000 }), text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const version = /^Python (\d+\.\d+)/m.exec(text)?.[1] ?? '', other = /32 bit|ARM64/.exec(text)?.[0];
  return version && other ? `${version} (${other})` : version;
}

/** A Python of this computer that can make an environment for the studio. */
export function findPython(): { command: string[]; version: string } {
  const names = WIN ? [...PYTHONS.map(v => ['py', `-${v}`]), ['py'], ['python'], ['python3']] : [...PYTHONS.map(v => [`python${v}`]), ['python3'], ['python']], seen = new Set<string>(); let bare = '';
  for (const [name, ...args] of names) {
    const path = onPath(name!), command = [path!, ...args];
    if (!path || (MAC && path === '/usr/bin/python3')) continue;                    // Apple's own is 3.9, and only asking for its version can open a window
    const version = versionOf(command);
    if (!PYTHONS.includes(version)) { if (version) seen.add(version); continue; }
    if (spawnSync(path, [...args, '-I', '-c', 'import ensurepip, venv'], { windowsHide: true }).status === 0) return { command, version };
    bare = version;
  }
  const all = [...PYTHONS].sort((a, b) => +a.slice(2) - +b.slice(2));
  throw new StudioError('python-missing', bare ? `Python ${bare} is there, but its part for environments (python3-venv) is missing.` : `The studio needs Python ${all[0]} to ${all.at(-1)} with 64 bits, not a newer one. ${seen.size ? `This computer has only ${[...seen].join(' and ')}.` : 'This computer has no Python.'}`, `${source([...seen])} ${AGAIN}`);
}
/** Where a Python comes from that fits. The large button on python.org loads a newer one, and since 3.13.18 there is no installer for 3.13 any more. */
function source(seen: string[]): string {
  if (!WIN && !MAC) return 'Install it with "sudo apt install python3 python3-venv" (Debian, Ubuntu).';
  const [version, page] = PYTHONS.includes('3.14') ? ['3.14', 'latest/python3.14/'] : ['3.13', 'release/python-31317/'], arm = process.arch === 'arm64' || seen.some(v => /ARM/.test(v));
  const file = !WIN ? '"macOS installer" from the list at the bottom' : `"Windows installer (64-bit)" from the list at the bottom, ${arm ? 'not the one for ARM64' : `or in a terminal "winget install Python.Python.${version}"`}`;      // winget takes the one for ARM64
  return `Install Python ${version}: on https://www.python.org/downloads/${page} take ${file}. Close VS Code and open it again, because an open program does not find a new Python.`;
}

/** 'old': other versions than requirements.txt asks for. 'broken': it does not start, or a package is missing. */
export async function pythonState(home?: string): Promise<'ok' | 'missing' | 'old' | 'broken'> {
  const dir = pythonDir(home), python = inner(dir);
  if (!existsSync(python)) return 'missing';
  if (!PYTHONS.includes(versionOf([python]))) return 'broken';
  const file = join(dir, PRINT);
  if (!existsSync(file) || readFileSync(file, 'utf8').trim() !== wanted()) return 'old';
  return starts(python).then(() => 'ok' as const, () => 'broken' as const);
}
/** What the list asks for, without the fingerprints: nobody has to load the same versions again because of them. */
const wanted = (): string => print(readFileSync(REQUIREMENTS, 'utf8').replace(/\r\n/g, '\n').replace(/.*--hash.*\n| \\$/gm, ''));
/** Loads what voice.py and mix.py need. A package can be there and still not start. */
export const starts = async (python: string): Promise<void> => void await run(python, ['-I', '-X', 'utf8', '-c', 'import numpy, onnxruntime, piper_tts']);

/** Makes the environment under another name and moves it into place when it is complete, so that a set-up that was stopped never leaves half of one. */
export async function installPython(o: SetupOptions, looked = pythonState(o.home)): Promise<void> {
  tidy(homeDir(o.home));
  const state = await looked, dir = pythonDir(o.home), temp = `${dir}.${process.pid}.tmp`, python = inner(temp);
  if (state === 'ok') return;
  const own = findPython(), free = freeMb(dir);
  if (free < ROOM) throw failed(`There are only ${Math.floor(free)} MB free on the disk, but the Python packages need ${ROOM} MB.`);
  o.say(`${{ missing: 'Installing', old: 'Updating', broken: 'Repairing' }[state]} the voice engine, the sound tools and ffmpeg for Python ${own.version}. This downloads about 145 MB and needs ${ROOM} MB on the disk.`);
  try {
    sweep(temp);                                                                    // our number can have belonged to one that was stopped
    try { mkdirSync(dirname(dir), { recursive: true }); } catch { throw failed(`The folder ${dirname(dir)} cannot be written.`); }        // Node's own reason is wrong on a disk that can only be read
    await run(own.command[0]!, [...own.command.slice(1), '-I', '-m', 'venv', temp], { signal: o.signal }).catch((e: StudioError) => { throw e.code === 'stopped' ? e : failed(`Python ${own.version} cannot make a folder for the packages: ${lastLine(e)}`); });
    // --no-user: on some computers pip is set to put everything into the folder of the user, and here it would refuse to work.
    await follow('The Python packages', python, ['-I', '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--no-user', '--only-binary', ':all:', '--require-hashes', '-r', REQUIREMENTS], o.signal, line => {
      const m = /^\s*(?:Downloading|Using cached) ([\w.]+)-(\d[\w.]*)-\S+\.whl \((\d.* MB)\)/.exec(line);
      if (m) o.say(`  ${m[1]} ${m[2]} (${m[3]})`); else if (/^Installing collected/.test(line)) o.say('  unpacking');
    });
    await starts(python).catch((e: StudioError) => {
      if (/DLL load failed|dynamic link library/i.test(e.message)) throw new StudioError('no-runtime', 'Windows lacks the Microsoft Visual C++ runtime, which the voice engine needs.', `Install https://aka.ms/vs/17/release/vc_redist.x64.exe. ${AGAIN}`);
      throw new StudioError('setup-failed', `The Python packages are installed, but do not start: ${lastLine(e)}`);
    });
    writeFileSync(join(temp, PRINT), `${wanted()}\n`);
    await replace(temp, dir);
  } finally { sweep(temp); }
  forgetTools();
}

/** MB that are free where this folder is or will be. */
function freeMb(dir: string): number {
  try {
    const { blocks, bavail, bsize } = statfsSync(dir);
    return blocks ? bavail * bsize / 1e6 : Infinity;                                // some network disks do not tell
  } catch { return dir === dirname(dir) ? Infinity : freeMb(dirname(dir)); }
}

/** Puts a finished folder in the place of the old one. If that is not possible, the old one stays. */
async function replace(temp: string, dir: string): Promise<void> {
  const old = `${dir}.${process.pid}.old.tmp`, there = existsSync(dir);
  const move = async (from: string, to: string, tries: number): Promise<void> => { try { await patiently(() => renameSync(from, to)); } catch (e) { if (tries < 2) throw e; await move(from, to, tries - 1); } };
  try {
    if (there) await move(dir, old, 1);
    try { await move(temp, dir, WIN ? 15 : 1); } catch (e) { if (there) renameSync(old, dir); throw e; }        // seconds. A virus scanner can still be busy with ten thousand new files
  } catch { throw new StudioError('in-use', `${dir} cannot be replaced, because a program uses it.`, `Close the studio and everything that makes sound or voice with it. ${AGAIN}`); }
  sweep(old);
}

/** Deletes what a program has left behind that was stopped: its number stands in the name, and it is gone. `start`: only names that begin like this. */
export function tidy(dir: string, start = ''): void {
  const gone = (pid: number): boolean => { try { process.kill(pid, 0); return false; } catch (e) { return (e as NodeJS.ErrnoException).code !== 'EPERM'; } };
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    const pid = f.startsWith(start) && /\.(\d+)(?:\.old)?\.(?:tmp|part)$/.exec(f)?.[1];
    if (pid && gone(+pid)) sweep(join(dir, f));
  }
}
/** Never a reason to stop: what a virus scanner holds now goes the next time. */
export const sweep = (path: string): void => { try { rmSync(path, { recursive: true, force: true, maxRetries: 5 }); } catch { /* see tidy */ } };

/** Starts an installer and hands over every line it writes. `run` hears only stderr, but pip and the installer of the browser tell on stdout how far they are.
 *  It is stopped like with Ctrl+C, so that it clears away its own temporary files. */
function follow(what: string, file: string, args: string[], signal: AbortSignal | undefined, line: (text: string) => void, env: Record<string, string> = {}): Promise<void> {
  return new Promise((ok, bad) => {
    const child = spawn(file, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGINT' }), said: string[] = [];
    const fail = (reason: string): void => bad(failed(`${what} cannot be installed: ${reason}`));
    for (const s of [child.stdout, child.stderr]) createInterface(s).on('line', l => { if (l.trim()) { said.push(l.trim()); line(l); } });
    child.on('error', e => { if (!signal?.aborted) fail(e.message); }).on('close', code => { if (signal?.aborted) bad(new StudioError('stopped', 'Stopped.')); else if (code === 0) ok(); else fail(why(said)); });
  });
}
/** The first error is the reason, what comes after it are only consequences. Without a connection pip says that there are no versions, and the reason stands in the warnings before. */
function why(said: string[]): string {
  const first = said.find(l => /^error\b/i.test(l))?.replace(/^error:\s*/i, ''), broken = said.find(l => /connection broken by/.test(l));
  const other = /^([\w.-]+)==([\d.]+) from /.exec(said[said.findIndex(l => /DO NOT MATCH THE HASHES/.test(l)) + 1] ?? '');
  if (other) return `${other[1]} ${other[2]} is not the file that the studio knows, its fingerprint is another one.`;
  if (broken && /from versions: none/.test(first ?? '')) return /(?:\[(?:Errno|WinError|SSL)[^\]]*\] |Tunnel connection failed|Read timed out)[^"'()]*/.exec(broken)?.[0].trim() ?? 'no connection to the server.';
  return first ?? said.at(-1) ?? 'it ended without a message.';
}

// ---- voices and the ear

const sha256 = async (file: string): Promise<string> => { const h = createHash('sha256'); for await (const part of createReadStream(file)) h.update(part as Buffer); return h.digest('hex'); };

/** The files of a voice or of the ear that are not here yet, or not as they should be. */
export async function lacking(v: Download, home?: string): Promise<Download['files']> {
  const lacks: Download['files'] = [];
  for (const f of v.files) { const file = join(voiceDir(home), f.name); if (statSync(file, { throwIfNoEntry: false })?.size !== f.bytes || await sha256(file) !== f.sha256) lacks.push(f); }
  return lacks;
}

/** The certificates of a company network. Node 24 and newer do not start with both this and --use-openssl-ca, which some companies set. */
const SYSTEM_CA: Record<string, string> = /--use-openssl-ca\b/.test(process.env.NODE_OPTIONS ?? '') ? {} : { NODE_USE_SYSTEM_CA: '1' };
/** Downloads what is lacking of a voice or of the ear. */
export async function installVoice(v: Download, o: SetupOptions): Promise<void> {
  const dir = voiceDir(o.home); tidy(dir);
  const due = await lacking(v, o.home);
  if (due.length) o.say(`Downloading the ${'lang' in v ? `voice ${v.name}` : v.name} (${v.licence}), ${mb(due)}.`);
  for (const f of due) {
    await run(process.execPath, ['--disable-warning=UNDICI-EHPA', FETCH, f.url, join(dir, f.name), String(f.bytes), f.sha256], { signal: o.signal, env: { NODE_USE_ENV_PROXY: '1', ...SYSTEM_CA }, line: t => { if (/ MB$/.test(t)) o.say(`  ${t}`); } })
      .catch((e: StudioError) => { tidy(dir); throw e.code === 'stopped' ? e : failed(lastLine(e)); });
  }
}

// ---- the browser

/** The error that opening the browser ends with, or null. */
async function browserTrouble(): Promise<StudioError | null> {
  try { await (await (await import('../render/browser.ts')).openBrowser()).close(); return null; } catch (e) { return e as StudioError; }
}

/** The browser belongs to the version of playwright-core, so its own installer gets it. Browsers of other programs stay. */
export async function installBrowser({ say, signal }: SetupOptions, looked = browserTrouble()): Promise<void> {
  let trouble = await looked;
  if (trouble?.code === 'no-browser') {
    say('Downloading the browser that draws the pictures (Chromium), about 110 MB.');
    const cli = join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js');
    await follow('The browser', process.execPath, [cli, 'install', 'chromium', '--only-shell', '--no-remove'], signal, line => { const m = /(\d+)% of ([\d.]+ \w+)/.exec(line); if (m) say(`  ${m[1]}% of ${m[2]}`); }, { PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '', ...SYSTEM_CA });
    trouble = await browserTrouble();
    if (trouble?.code === 'no-browser') throw new StudioError('no-libraries', 'The browser is installed, but this computer lacks system libraries that it needs.', 'npx playwright-core install-deps chromium');
  }
  if (trouble) throw new StudioError('setup-failed', `The browser does not start: ${trouble.message.split('\n')[0]}`);
}
