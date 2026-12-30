// What `npx studio setup` puts on a computer, and what `npx studio doctor` says about it. Downloads come from a server of our own, and Python only pretends.
// The last test needs a computer on which `npx studio setup --lang en` has run.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { after, afterEach, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { runCommand } from '../commands/index.ts';
import type { StudioError } from '../project/paths.ts';
import { print as printOf } from '../project/print.ts';
import type { Part } from '../setup/doctor.ts';
import { findPython, installPython, installVoice, pythonState, setup } from '../setup/setup.ts';
import { findTool, forgetTools, pythonDir, run, voiceDir } from '../setup/tools.ts';
import { EAR, isHere, VOICE_LIST, type Voice } from '../voice/voices.ts';
import { change, makeRoot, readFile, type TestRoot } from './helpers.ts';
import { furnish } from './voices.ts';

const POSIX = process.platform !== 'win32', before = { ...process.env }, made: TestRoot[] = [], ends: (() => unknown)[] = [];
after(async () => { for (const end of ends) await end(); await Promise.all(made.map(r => r.done())); });
/** Not `process.env = {...}`: a plain object does not know on Windows that Path and PATH are the same. */
const restore = (): void => { for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k]; Object.assign(process.env, before); };
afterEach(() => { restore(); forgetTools(); });
const place = async (): Promise<TestRoot> => { const r = await makeRoot(); made.push(r); return r; };
const quiet = (): void => {};

// ---- downloads

const GOOD = randomBytes(6_000_000), sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
type Answer = (rq: IncomingMessage, rs: ServerResponse, nth: number) => void;
/** A server that gives the answers of a test, and writes down what it was asked for. */
async function serve(answer: Answer): Promise<{ voice: Voice; asked: string[] }> {
  const asked: string[] = [], server = createServer((rq, rs) => { asked.push(rq.headers.range ?? 'all'); answer(rq, rs, asked.length); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok)); ends.push(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/voice.onnx`;
  return { asked, voice: { lang: 'de', name: 'test', licence: 'CC0', source: url, helper: 'x', say: {}, files: [{ name: 'Stimme ä.onnx', url, bytes: GOOD.length, sha256: sha256(GOOD) }] } };
}
const send = (rs: ServerResponse, body: Buffer, status = 200): void => { rs.writeHead(status, { 'content-length': body.length }); rs.end(body); };
const from = (rq: IncomingMessage): number => +/bytes=(\d+)-/.exec(rq.headers.range ?? 'bytes=0-')![1]!;
const inFolder = (home: string): string[] => (existsSync(voiceDir(home)) ? readdirSync(voiceDir(home)) : []);

describe('a download', { concurrency: true }, () => {
  it('a damaged download is refused', async () => {
    const { home } = await place(), said: string[] = [], bad = Buffer.from(GOOD); bad[3_000_000]! ^= 1;
    const { voice, asked } = await serve((_, rs, nth) => send(rs, nth === 1 ? bad : GOOD));
    await assert.rejects(installVoice(voice, { home, say: quiet }), (e: StudioError) => /Stimme ä\.onnx/.test(e.message) && /npx studio setup/.test(e.fix!) && !/\n/.test(e.message));
    assert.deepEqual(inFolder(home), []);
    await installVoice(voice, { home, say: t => said.push(t) });
    assert.deepEqual(inFolder(home), ['Stimme ä.onnx']); assert.ok(readFileSync(join(voiceDir(home), 'Stimme ä.onnx')).equals(GOOD)); assert.match(said.join('\n'), /6(\.0)? MB/);
    await installVoice(voice, { home, say: quiet }); assert.equal(asked.length, 2, 'the third run asks for nothing');
    writeFileSync(join(voiceDir(home), 'Stimme ä.onnx'), bad);                                                      // the right length, but damaged on the disk
    await installVoice(voice, { home, say: quiet }); assert.ok(readFileSync(join(voiceDir(home), 'Stimme ä.onnx')).equals(GOOD));
  });

  it('goes on after a break where it stopped', async () => {
    const { home } = await place();
    const { voice, asked } = await serve((rq, rs, nth) => {
      const a = from(rq); rs.writeHead(a ? 206 : 200, { 'content-length': GOOD.length - a, ...(a ? { 'content-range': `bytes ${a}-${GOOD.length - 1}/${GOOD.length}` } : {}) });
      if (nth < 3) rs.write(GOOD.subarray(a, a + 2_000_000), () => setTimeout(() => rs.destroy(), 50)); else rs.end(GOOD.subarray(a));
    });
    await installVoice(voice, { home, say: quiet });
    assert.equal(asked.length, 3); assert.equal(asked[0], 'all'); assert.match(asked[1]!, /^bytes=[1-9]\d{4,}-$/); assert.ok(readFileSync(join(voiceDir(home), 'Stimme ä.onnx')).equals(GOOD));
  });

  it('starts again if the server cannot go on in the middle', async () => {
    const { home } = await place(), { voice, asked } = await serve((_, rs, nth) => { rs.writeHead(200, { 'content-length': GOOD.length }); if (nth === 1) rs.write(GOOD.subarray(0, 1_000_000), () => setTimeout(() => rs.destroy(), 50)); else rs.end(GOOD); });
    await installVoice(voice, { home, say: quiet });
    assert.equal(asked.length, 2); assert.ok(readFileSync(join(voiceDir(home), 'Stimme ä.onnx')).equals(GOOD));
  });

  it('gets there on a line that breaks again and again, as long as it gets further', async () => {
    const { home } = await place(), part = (rs: ServerResponse, a: number, size: number): void => {
      rs.writeHead(a ? 206 : 200, { 'content-length': GOOD.length - a, ...(a ? { 'content-range': `bytes ${a}-${GOOD.length - 1}/${GOOD.length}` } : {}) });
      if (a + size < GOOD.length) rs.write(GOOD.subarray(a, a + size), () => setTimeout(() => rs.destroy(), 50)); else rs.end(GOOD.subarray(a));
    };
    const far = await serve((rq, rs) => part(rs, from(rq), 1_200_000)), stuck = await serve((_, rs) => part(rs, 0, 1_200_000));
    await installVoice(far.voice, { home, say: quiet }); assert.ok(far.asked.length > 3); assert.ok(readFileSync(join(voiceDir(home), 'Stimme ä.onnx')).equals(GOOD));
    rmSync(voiceDir(home), { recursive: true }); await assert.rejects(installVoice(stuck.voice, { home, say: quiet })); assert.equal(stuck.asked.length, 3, 'always the same piece'); assert.deepEqual(inFolder(home), []);
  });

  it('says what is wrong with the server and leaves nothing behind', async () => {
    const { home } = await place(), gone = await serve((_, rs) => send(rs, Buffer.from('no'), 404)), page = await serve((_, rs) => send(rs, Buffer.from('<html>Please log in</html>'))), more = await serve((_, rs) => send(rs, Buffer.concat([GOOD, GOOD])));
    await assert.rejects(installVoice(gone.voice, { home, say: quiet }), (e: StudioError) => /404/.test(e.message)); assert.equal(gone.asked.length, 1, 'asking again does not help');
    await assert.rejects(installVoice(page.voice, { home, say: quiet }), (e: StudioError) => /Stimme ä\.onnx/.test(e.message)); assert.equal(page.asked.length, 1);
    await assert.rejects(installVoice(more.voice, { home, say: quiet }), (e: StudioError) => /Stimme ä\.onnx/.test(e.message));
    const busy = await serve((_, rs) => send(rs, Buffer.from('slow down'), 429)); await assert.rejects(installVoice(busy.voice, { home, say: quiet }), (e: StudioError) => /answers with 429/.test(e.message) && /^The server is busy\. Wait ten minutes\. /.test(e.fix!)); assert.equal(busy.asked.length, 3);
    const nobody: Voice = { ...gone.voice, files: gone.voice.files.map(f => ({ ...f, url: 'http://127.0.0.1:9/voice.onnx' })) };
    await assert.rejects(installVoice(nobody, { home, say: quiet }), (e: StudioError) => /127\.0\.0\.1.*(ECONNREFUSED|bad port)/.test(e.message));
    assert.deepEqual(inFolder(home), []);
  });

  it('a download that was stopped leaves nothing behind', { skip: !POSIX }, async () => {
    const { home } = await place(), { voice } = await serve((_, rs) => { rs.writeHead(200, { 'content-length': GOOD.length }); rs.write(GOOD.subarray(0, 1_000_000)); }), f = voice.files[0]!;
    const child = spawn(process.execPath, [resolve(import.meta.dirname, '../setup/fetch.mjs'), f.url, join(voiceDir(home), f.name), String(f.bytes), f.sha256], { stdio: 'ignore' });
    while (!inFolder(home).some(x => /\.part$/.test(x))) await sleep(20);
    child.kill('SIGTERM'); await once(child, 'exit'); assert.deepEqual(inFolder(home), []);
    const stop = new AbortController(), job = installVoice(voice, { home, say: quiet, signal: stop.signal });                    // the same through the set-up, which cannot let it clean up
    while (!inFolder(home).some(x => /\.part$/.test(x))) await sleep(20);
    stop.abort(); await assert.rejects(job, (e: StudioError) => e.code === 'stopped'); assert.deepEqual(inFolder(home), []);
    const slow = (await serve((_, rs) => { rs.on('error', quiet).writeHead(200, { 'content-length': GOOD.length }); let n = 0; const more = setInterval(() => { rs.write(GOOD.subarray(n, n += 300_000)); if (n >= GOOD.length || rs.destroyed) clearInterval(more); }, 50); })).voice.files[0]!;
    const orphan = spawn(process.execPath, [resolve(import.meta.dirname, '../setup/fetch.mjs'), slow.url, join(voiceDir(home), slow.name), String(slow.bytes), slow.sha256], { stdio: ['ignore', 'ignore', 'pipe'] });
    await once(orphan.stderr!, 'data'); orphan.stderr!.destroy(); await once(orphan, 'exit'); assert.deepEqual(inFolder(home), [], 'the set-up was ended the hard way, so nobody listens any more');
  });

  it('a language without a voice is refused before anything happens', async () => {
    const { home } = await place(); let said = '';
    await assert.rejects(setup({ langs: ['de', 'fr'], home, say: t => { said += t; } }), (e: StudioError) => e.code === 'no-voice' && /"fr"/.test(e.message) && /de, en/.test(e.message));
    assert.equal(said, ''); assert.ok(!existsSync(join(home, '.video-studio')));
  });
});

it('a proxy that refuses and a disk that cannot be written have their own words', async () => {
  const proxy = createServer(); proxy.on('connect', (_, socket) => { socket.on('error', () => {}).end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n'); });
  await new Promise<void>(ok => proxy.listen(0, '127.0.0.1', ok)); ends.push(() => { proxy.closeAllConnections(); proxy.close(); });
  const { home } = await place(), { voice } = await serve((_, rs) => send(rs, GOOD)), at = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, far = { ...voice, files: voice.files.map(f => ({ ...f, url: 'https://voices.invalid/voice.onnx' })) };
  Object.assign(process.env, { HTTPS_PROXY: at, https_proxy: at, NO_PROXY: '', no_proxy: '' });
  await assert.rejects(installVoice(far, { home, say: quiet }), (e: StudioError) => /voices\.invalid.*Proxy.*403/.test(e.message) && /proxy.*huggingface\.co.*npx studio setup/.test(e.fix!)); restore();
  mkdirSync(join(voiceDir(home), 'Stimme ä.onnx', 'x'), { recursive: true });              // a folder where the file should be
  await assert.rejects(installVoice(voice, { home, say: quiet }), (e: StudioError) => /Stimme ä\.onnx cannot be written: /.test(e.message) && /right to write/.test(e.fix!)); assert.deepEqual(inFolder(home), ['Stimme ä.onnx']);
});

// ---- Python

/** Programs that behave like Python: they know their version, can make an environment, and write down what they were asked to do. */
function pretend(r: TestRoot, versions: Record<string, string>): { log: () => string[] } {
  const bin = join(r.home, 'bin'), log = join(r.home, 'log.txt'); rmSync(bin, { recursive: true, force: true }); mkdirSync(bin, { recursive: true });
  for (const [name, version] of Object.entries(versions)) {
    writeFileSync(join(bin, name), `#!/bin/sh
echo "$*" >> '${log}'
case "$*" in
  -VV|--version) echo "Python ${version}";;
  *ensurepip*) exit \${NO_VENV:-0};;
  *"-m venv "*) for d; do :; done; /bin/mkdir -p "$d/bin" && /bin/cp "$0" "$d/bin/python";;
  *"-m pip "*) echo "pid $$" >> '${log}'; echo "Downloading big_package-1.0-py3-none-any.whl (37.3 MB)"; [ -n "$SLOW" ] && exec /bin/sleep 60; if [ -n "$NO_PIP" ]; then echo "$NO_PIP" >&2; echo "ERROR: Only a consequence" >&2; exit 1; fi;;
esac
`);
    chmodSync(join(bin, name), 0o755);
  }
  process.env.PATH = bin; delete process.env.STUDIO_PYTHON; forgetTools();
  return { log: () => readFile(log).trim().split('\n') };
}
const LIST = readFile(resolve(import.meta.dirname, '../setup/requirements.txt')).replaceAll('\r\n', '\n');
const inHome = (home: string): string[] => readdirSync(join(home, '.video-studio')).sort();

/** findPython() as on Windows or on a Mac. The code is the real one, only the system is played: which programs are there, with the versions they can start, the usual one first.
 *  `alias` is what the install manager and the Store of Windows put on a computer: it starts, but existsSync does not see it. */
interface Elsewhere { arch?: string; release?: string; files?: Record<string, string[]>; alias?: Record<string, string[]> }
const PLAYED = `import { registerHooks } from 'node:module'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import cp from 'node:child_process';
const [platform, code, json] = process.argv.slice(1), { arch = 'x64', release = '', files = {}, alias = {} } = JSON.parse(json), all = { ...files, ...alias }, at = f => Object.hasOwn(all, f), paths = platform === 'win32' ? path.win32 : path.posix;
Object.defineProperty(process, 'platform', { value: platform }); Object.defineProperty(process, 'arch', { value: arch }); process.env.PATH = [...new Set(Object.keys(all).map(f => paths.dirname(f)))].join(paths.delimiter);
const start = (file, args) => { const want = /^-(3\\.\\d+)$/.exec(args[0])?.[1], v = (all[file] ?? []).find(x => !want || x.startsWith(want + '.')); return v ? { status: 0, stdout: 'Python ' + v + '\\r\\n', stderr: '' } : { status: 9009, stdout: '', stderr: 'Python was not found; run without arguments to install from the Microsoft Store.' }; };
const played = { 'node:path': paths, 'node:os': { ...os, release: () => release }, 'node:child_process': { ...cp, spawnSync: start }, 'node:fs': { ...fs, existsSync: f => at(f) ? f in files : fs.existsSync(f), lstatSync: (f, o) => { if (at(f)) return {}; if (/^X:/.test(f)) throw Error('EACCES'); return fs.lstatSync(f, o); } } }; globalThis.played = played;
registerHooks({
  resolve: (id, from, next) => id in played && /\\/setup\\/(setup|tools)\\.ts$/.test(from.parentURL ?? '') ? { url: 'played:' + id, shortCircuit: true } : next(id, from),
  load: (url, from, next) => url.startsWith('played:') ? { format: 'module', shortCircuit: true, source: Object.keys(played[url.slice(7)]).filter(n => /^[a-z]\\w*$/i.test(n) && n !== 'default').map(n => 'export const ' + n + ' = globalThis.played["' + url.slice(7) + '"].' + n + ';').join('') } : next(url, from),
});
const { findPython } = await import(code); try { console.log(JSON.stringify(findPython())); } catch (e) { console.log(JSON.stringify({ text: e.message, fix: e.fix })); }`;
const elsewhere = (platform: 'win32' | 'darwin', o: Elsewhere): { command?: string[]; version?: string; text: string; fix: string } => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', PLAYED, platform, resolve(import.meta.dirname, '../setup/setup.ts'), JSON.stringify(o)], { encoding: 'utf8' }); assert.equal(r.stderr, ''); return JSON.parse(r.stdout);
};

describe('the studio\'s own Python', { skip: !POSIX }, () => {
  it('finds a Python that fits', async () => {
    const r = await place(); pretend(r, { python3: '3.9.18', 'python3.9': '3.9.18', 'python3.8': '3.8.1' });
    assert.throws(() => findPython(), (e: StudioError) => /3\.10 to 3\.14.*only 3\.9\./.test(e.message) && /sudo apt install python3 python3-venv.*npx studio setup/.test(e.fix!) && !/python\.org|VS Code/.test(e.fix!));
    pretend(r, { python3: '3.9.18', 'python3.12': '3.12.7' }); assert.deepEqual(findPython(), { command: [join(r.home, 'bin', 'python3.12')], version: '3.12' });
    pretend(r, { python3: '3.11.2' }); assert.equal(findPython().version, '3.11');
    pretend(r, { python3: '3.15.0', 'python3.15': '3.15.0' }); assert.throws(() => findPython(), (e: StudioError) => /not a newer one\. This computer has only 3\.15\./.test(e.message));
    pretend(r, {}); assert.throws(() => findPython(), (e: StudioError) => /This computer has no Python/.test(e.message));
    pretend(r, { python3: '3.12.3' }); process.env.NO_VENV = '1'; assert.throws(() => findPython(), (e: StudioError) => /python3-venv/.test(e.fix!) && /3\.12/.test(e.message));       // Debian without the package python3-venv
  });

  it('on Windows it sees the shortcuts of the install manager, and names a page with an installer that fits', () => {
    const apps = 'C:\\Users\\Eva Müller\\AppData\\Local\\Microsoft\\WindowsApps', py = 'C:\\Windows\\py.exe', store = { [`${apps}\\python.exe`]: [], [`${apps}\\python3.exe`]: [] };
    assert.deepEqual(elsewhere('win32', { alias: { [`${apps}\\py.exe`]: ['3.15.1', '3.14.2'] }, files: { 'X:\\locked\\other.exe': [] } }), { command: [`${apps}\\py.exe`, '-3.14'], version: '3.14' });
    const newer = elsewhere('win32', { files: { [py]: ['3.15.1'] }, alias: store }); assert.match(newer.text, /3\.10 to 3\.14 .*not a newer one\. This computer has only 3\.15\./);
    assert.match(newer.fix, /^Install Python 3\.14: on https:\/\/www\.python\.org\/downloads\/latest\/python3\.14\/ take "Windows installer \(64-bit\)" .*"winget install Python\.Python\.3\.14"\. Close VS Code and open it again.*: npx studio setup$/); assert.doesNotMatch(newer.fix, /ARM|sudo/);
    assert.match(elsewhere('win32', { alias: store }).text, /This computer has no Python\./, 'the Store only pretends to have one');
    assert.match(elsewhere('win32', { files: { [py]: ['3.12.1 (tags/v3.12.1) [MSC v.1942 32 bit (Intel)]'] } }).text, /only 3\.12 \(32 bit\)/);
    for (const o of [{ files: { [py]: ['3.13.1 (tags/v3.13.1) [MSC v.1942 64 bit (ARM64)]'] } }, { arch: 'arm64' }]) { const { fix } = elsewhere('win32', o); assert.match(fix, /"Windows installer \(64-bit\)".*not the one for ARM64/); assert.doesNotMatch(fix, /winget/, 'it would take the one for ARM64'); }
  });

  it('on a Mac it names the newest Python that has a voice engine there', () => {
    const page = (o: Elsewhere): string => { const { text, fix } = elsewhere('darwin', o); assert.match(fix, /"macOS installer".*Close VS Code.*: npx studio setup$/); return `${/3\.10 to (3\.\d+)/.exec(text)![1]} ${/https:\S+/.exec(fix)![0]}`; };
    assert.equal(page({ arch: 'arm64', release: '24.1.0', files: { '/opt/homebrew/bin/python3': ['3.15.1'] } }), '3.14 https://www.python.org/downloads/latest/python3.14/');
    for (const o of [{ arch: 'x64', release: '24.1.0' }, { arch: 'arm64', release: '22.6.0' }]) assert.equal(page(o), '3.13 https://www.python.org/downloads/release/python-31317/');       // Intel, and macOS 13
    assert.equal(elsewhere('darwin', { arch: 'arm64', release: '24.1.0', files: { '/usr/local/bin/python3.14': ['3.14.2'] } }).version, '3.14');
  });

  it('installs once and then leaves it alone', async () => {
    const r = await place(), said: string[] = [], { log } = pretend(r, { 'python3.13': '3.13.1' }), o = { home: r.home, say: (t: string) => { said.push(t); } };
    assert.equal(await pythonState(r.home), 'missing');
    await installPython(o); assert.equal(await pythonState(r.home), 'ok'); assert.deepEqual(inHome(r.home), ['python']); assert.equal(findTool('python', r.home)!.path, join(pythonDir(r.home), 'bin', 'python'));
    const pip = log().find(l => l.includes('-m pip'))!; assert.match(pip, /--no-user --only-binary :all: --require-hashes -r .*requirements\.txt/);
    assert.match(said.join('\n'), /3\.13[\s\S]*MB[\s\S]*big_package 1\.0 \(37\.3 MB\)/);
    const made = (): number => log().filter(l => /-m (venv|pip) /.test(l)).length; assert.equal(made(), 2); said.length = 0; await installPython(o); assert.equal(made(), 2); assert.deepEqual(said, []);
  });

  it('makes a broken, wrong or old one anew, and clears away what a stopped set-up has left', async () => {
    const r = await place(), o = { home: r.home, say: quiet }, dir = pythonDir(r.home), file = join(dir, 'bin', 'python'), print = join(dir, 'requirements.print'); pretend(r, { 'python3.12': '3.12.7' });
    const again = async (state: string): Promise<void> => { forgetTools(); assert.equal(await pythonState(r.home), state); await installPython(o); assert.equal(await pythonState(r.home), 'ok'); assert.deepEqual(inHome(r.home), ['python']); };
    mkdirSync(`${dir}.999999999.tmp/bin`, { recursive: true });                    // of a program that does not run any more
    mkdirSync(`${dir}.${process.pid}.tmp/half`, { recursive: true });              // of one that had our number
    await again('missing'); assert.ok(!existsSync(join(dir, 'half'))); const right = readFile(print), versions = LIST.split('\n').filter(l => !l.includes('--hash')).map(l => l.replace(/ \\$/, '')).join('\n');
    assert.equal(right.trim(), printOf(versions), 'nobody loads the same versions again because of new fingerprints');
    writeFileSync(print, `${right.trim()}0\n`); await again('old'); assert.equal(readFile(print), right);
    rmSync(print); await again('old');
    writeFileSync(file, '#!/bin/sh\nexit 1\n'); await again('broken');
    writeFileSync(file, readFile(file).replaceAll('3.12.7', '3.9.2')); await again('broken');
    rmSync(file); symlinkSync('/nowhere/python3.12', file); await again('missing');
  });

  it('a set-up that fails leaves nothing that looks complete', async () => {
    const r = await place(); pretend(r, { 'python3.12': '3.12.7' }); process.env.NO_PIP = 'ERROR: Could not install packages due to an OSError: [Errno 28] No space left on device';
    await assert.rejects(installPython({ home: r.home, say: quiet }), (e: StudioError) => /No space left/.test(e.message) && !/consequence/.test(e.message) && /room on the disk.*npx studio setup/.test(e.fix!));
    assert.deepEqual(inHome(r.home), []); assert.equal(await pythonState(r.home), 'missing');
    delete process.env.NO_PIP; await installPython({ home: r.home, say: quiet }); const print = join(pythonDir(r.home), 'requirements.print'); writeFileSync(print, 'another version'); process.env.NO_PIP = 'ERROR: x';
    await assert.rejects(installPython({ home: r.home, say: quiet })); assert.deepEqual(inHome(r.home), ['python']); assert.equal(await pythonState(r.home), 'old', 'the old one is still there');
  });

  it('names the command that was typed for another try, because the short one would leave the wish out', async () => {
    const r = await place(); pretend(r, { 'python3.12': '3.12.7' }); process.env.NO_PIP = 'ERROR: x';
    const fix = async (wish: { langs?: string[]; ears?: boolean }): Promise<string> => { let said = ''; await setup({ ...wish, home: r.home, say: quiet }).catch((e: StudioError) => { said = e.fix!; }); return /Then run it again: (.*)$/.exec(said)![1]!; };
    assert.deepEqual([await fix({}), await fix({ ears: true }), await fix({ langs: ['en'], ears: true })], ['npx studio setup', 'npx studio setup --ears', 'npx studio setup --lang en --ears']);
  });

  it('can be stopped while pip works, and pip stops as well', async () => {
    const r = await place(), stop = new AbortController(), { log } = pretend(r, { 'python3.12': '3.12.7' }); process.env.SLOW = '1';
    await assert.rejects(installPython({ home: r.home, signal: stop.signal, say: t => { if (/big_package/.test(t)) stop.abort(); } }), (e: StudioError) => e.code === 'stopped');
    assert.deepEqual(inHome(r.home), []); assert.throws(() => process.kill(+log().find(l => l.startsWith('pid '))!.slice(4), 0), /ESRCH/);
    delete process.env.SLOW; await installPython({ home: r.home, say: quiet }); assert.equal(await pythonState(r.home), 'ok');
  });

  const own = spawnSync('/usr/bin/unshare', ['-rm', '/bin/true']).status === 0;    // a small disk of our own, which only this test sees
  it('a disk that is too small or can only be read is named before anything is downloaded', { skip: own ? false : 'this computer cannot make a small disk for a test' }, async () => {
    const r = await place(), { log } = pretend(r, { 'python3.12': '3.12.7' }), disk = join(r.home, 'disk'), setup = resolve(import.meta.dirname, '../setup/setup.ts'); mkdirSync(disk);
    const code = `import { installPython } from ${JSON.stringify(setup)}; await installPython({ home: process.argv[1], say() {} }).catch(e => console.log(e.message, '|', e.fix))`;
    const on = (mount: string): string => spawnSync('/usr/bin/unshare', ['-rm', '/bin/sh', '-c', `${mount} && exec "$2" --input-type=module -e "$3" "$1"`, 'sh', disk, process.execPath, code], { encoding: 'utf8' }).stdout;
    assert.match(on('/bin/mount -t tmpfs -o size=20m tmpfs "$1"'), /only \d+ MB.*550 MB\. \| Make room on the disk\. .*npx studio setup/);
    const fixed = /disk\/\.video-studio.*(cannot be written|Read-only).* \| Give yourself the right to write.*STUDIO_HOME.*npx studio setup/;
    assert.match(on('/bin/mount -t tmpfs -o size=900m,ro tmpfs "$1"'), fixed); assert.ok(!log().some(l => /-m (venv|pip) /.test(l)));
    assert.match(on('/bin/mount -t tmpfs -o size=900m tmpfs "$1" && /bin/mkdir "$1/.video-studio" && /bin/mount -o remount,ro "$1"'), fixed); assert.ok(!log().some(l => /-m pip /.test(l)));
  });

  it('says what broke the connection, not what pip makes of it', async () => {
    const r = await place(); pretend(r, { 'python3.12': '3.12.7' }); const none = '\nERROR: Could not find a version that satisfies the requirement mpmath==1.3.0 (from versions: none)', retry = 'WARNING: Retrying (Retry(total=4, connect=None)) after connection broken by ';
    const fails = async (text: string): Promise<StudioError> => { process.env.NO_PIP = text; return installPython({ home: r.home, say: quiet }).then(() => assert.fail(), (e: StudioError) => e); };
    const net = await fails(`${retry}'NewConnectionError("HTTPSConnection(host='pypi.org', port=443): Failed to establish a new connection: [Errno 111] Connection refused")': /simple/mpmath/${none}`);
    assert.match(net.message, /: \[Errno 111\] Connection refused$/); assert.match(net.fix!, /connection to the internet.*npx studio setup/);
    assert.match((await fails(`${retry}'NameResolutionError("HTTPSConnection(host='pypi.org', port=443): Failed to resolve 'pypi.org' ([Errno -3] Temporary failure in name resolution)")': /simple/mpmath/${none}`)).message, /: \[Errno -3\] Temporary failure in name resolution$/);
    const wall = await fails(`${retry}'OSError('Tunnel connection failed: 403 Forbidden')': /simple/mpmath/${none}`); assert.match(wall.message, /: Tunnel connection failed: 403 Forbidden$/); assert.match(wall.fix!, /proxy.*pypi\.org.*npx studio setup/);
    const cert = await fails(`${retry}'SSLError(SSLCertVerificationError(1, '[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: self-signed certificate (_ssl.c:1035)'))': /simple/mpmath/${none}`);
    assert.match(cert.message, /certificate verify failed: self-signed certificate$/); assert.match(cert.fix!, /company.*PIP_CERT.*npx studio setup/);
    assert.match((await fails(`${retry}'ReadTimeoutError("x")': /simple/\nERROR: No matching distribution found for big_package==2.0`)).message, /No matching distribution found for big_package==2\.0$/, 'the connection came back');
    const other = await fails('ERROR: THESE PACKAGES DO NOT MATCH THE HASHES FROM THE REQUIREMENTS FILE. If you have updated the package versions, please update the hashes. Otherwise, examine the package contents carefully; someone may have tampered with them.\n    numpy==2.2.6 from https://files.pythonhosted.org/packages/numpy-2.2.6-cp313-cp313-win_amd64.whl (from -r /studio/setup/requirements.txt (line 30)):\n        Expected sha256 aaaa\n             Got        bbbb');
    assert.match(other.message, /numpy 2\.2\.6 .*not the file/); assert.doesNotMatch(other.message, /HASHES|sha256|https/); assert.match(other.fix!, /network.*npx studio setup/); assert.doesNotMatch(other.fix!, /connection to the internet/);
    const mac12 = await fails('Collecting onnxruntime==1.23.2\nERROR: Could not find a version that satisfies the requirement onnxruntime==1.23.2 (from versions: none)\nERROR: No matching distribution found for onnxruntime==1.23.2');
    assert.match(mac12.message, /requirement onnxruntime==1\.23\.2/); assert.match(mac12.fix!, /macOS 13.*Windows.*Linux/); assert.doesNotMatch(mac12.fix!, /internet/);
  });

  it('every package has one fixed version with the fingerprints of its files, and is needed', () => {
    const at = (file: string): string => readFile(resolve(import.meta.dirname, '..', file)), [asked] = LIST.split('# what the packages above need') as [string], all = LIST.replaceAll(/ \\\n +(?=--hash)/g, ' ').split('\n').filter(l => l && !l.startsWith('#'));
    for (const line of all) assert.match(line, /^[a-z0-9_-]+==[0-9.]+( ; [a-z_]+ [^-]+)?( --hash=sha256:[0-9a-f]{64})+$/);
    const prints = LIST.match(/sha256:\w+/g)!; assert.equal(new Set(prints).size, prints.length); assert.ok(prints.length > 5 * all.length, 'one for each system and each Python, not only for this computer');
    const used = at('voice/voice.py') + at('sound/mix.py') + 'import imageio_ffmpeg';        // tools.ts finds the ffmpeg in this one
    for (const name of new Set(asked.match(/^[a-z0-9-]+(?===)/gm))) assert.ok(new RegExp(`^\\s*(import|from) ${name.replace('-', '_')}\\b`, 'm').test(used), `${name} is installed, but nobody uses it`);
  });
});

// ---- the ear

describe('the ear', { concurrency: false }, () => {
  const real = EAR.files; afterEach(() => { EAR.files = real; });

  it('is loaded only for somebody who wants it, and only once', async t => {
    if (await pythonState() !== 'ok' || !isHere(VOICE_LIST['de_DE-thorsten-medium']!)) return t.skip('needs `npx studio setup`');               // otherwise it would load all the rest from the internet
    const { home } = await place(), said: string[] = [], o = { home, say: (t: string) => { said.push(t); } }, { voice, asked } = await serve((_, rs) => send(rs, GOOD)), file = join(voiceDir(home), 'Stimme ä.onnx');
    furnish(home); EAR.files = voice.files; const before = inFolder(home);
    await setup(o); assert.deepEqual([asked, said, inFolder(home)], [[], [], before], 'without the wish everything is as before');
    await setup({ ...o, ears: true }); assert.deepEqual(inFolder(home).sort(), [...before, 'Stimme ä.onnx'].sort()); assert.ok(readFileSync(file).equals(GOOD));
    assert.match(said.join('\n'), /^Downloading the ear that listens to the voice \(Apache 2\.0\), 6 MB\.\n {2}Stimme ä\.onnx: /);
    await setup({ ...o, ears: true }); assert.equal(asked.length, 1, 'the second time it asks for nothing');
    writeFileSync(file, Buffer.alloc(GOOD.length)); await setup(o); assert.equal(asked.length, 1); await setup({ ...o, ears: true }); assert.ok(readFileSync(file).equals(GOOD), 'a damaged one is repaired');
  });

  it('comes last, because nothing else needs it', async t => {
    if (await pythonState() !== 'ok' || !isHere(VOICE_LIST['de_DE-thorsten-medium']!)) return t.skip('needs `npx studio setup`');
    const { home } = await place(), at = (file: string): string => JSON.stringify(resolve(import.meta.dirname, '..', file)); furnish(home);                           // a computer without a browser and without a connection
    const code = `import { setup } from ${at('setup/setup.ts')}; import { EAR } from ${at('voice/voices.ts')}; EAR.files = EAR.files.map(f => ({ ...f, url: 'http://127.0.0.1:9/ear' })); await setup({ home: process.argv[1], ears: true, say() {} }).catch(e => console.log(e.message));`;
    const { out } = await run(process.execPath, ['--input-type=module', '-e', code, home], { env: { PLAYWRIGHT_BROWSERS_PATH: home, PLAYWRIGHT_DOWNLOAD_HOST: 'http://127.0.0.1:9' } }); assert.match(out.toString(), /^The browser cannot be installed/, 'a computer that never gets the ear has at least the browser');
  });

  it('comes from one fixed state and may be used in a paid film', () => {
    assert.match(EAR.licence, /Apache 2\.0/); assert.equal(new Set(EAR.files.map(f => /resolve\/([0-9a-f]{40})\//.exec(f.url)?.[1])).size, 1);
    for (const f of EAR.files) { assert.match(f.url, /^https:\/\/huggingface\.co\/[\w-]+\/[\w-]+\/resolve\/[0-9a-f]{40}\//); assert.match(f.name, /^ear-/); assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.bytes > 1000); }
  });

  it('the doctor says whether it is there, and what it is good for if it is not', { skip: !POSIX }, async () => {
    const r = await place(); furnish(r.home); const part = async (env: Record<string, string> = {}): Promise<Part> => (await look(r.root, { STUDIO_HOME: r.home, STUDIO_PYTHON: '', ...env })).find(p => p.id === 'ear')!, at = (i: number): string => join(voiceDir(r.home), EAR.files[i]!.name);
    const none = await part(); assert.deepEqual([none.state, none.needed, none.fix], ['ok', false, undefined], 'nothing is wrong without it');
    assert.match(none.detail, /^optional, not installed\. .*hard to understand.*npx studio setup --ears .*250 MB/);
    EAR.files.forEach((f, i) => { writeFileSync(at(i), ''); truncateSync(at(i), f.bytes); }); const damaged = await part();            // the right length, but nothing in it
    assert.deepEqual([damaged.state, damaged.needed, damaged.fix], ['old', false, 'npx studio setup --ears']); assert.match(damaged.detail, /missing or damaged.*without it/);
    rmSync(at(0)); assert.equal((await part()).state, 'old', 'one of its files is gone');
  });

  it('the doctor starts it', { skip: !POSIX || !isHere(EAR) ? 'needs `npx studio setup --ears`' : false }, async () => {
    const r = await place(), python = join(pythonDir(), 'bin', 'python'), broken = join(r.home, 'python'); furnish(r.home, true);
    writeFileSync(broken, `#!/bin/sh\ncase "$*" in *listen.py*) echo "ImportError: no luck" >&2; exit 1;; esac\nexec '${python}' "$@"\n`); chmodSync(broken, 0o755);
    const [good, bad] = await Promise.all([look(r.root, { STUDIO_HOME: r.home }), look(r.root, { STUDIO_HOME: r.home, STUDIO_PYTHON: broken })]).then(all => all.map(parts => parts.find(p => p.id === 'ear')!)) as [Part, Part];
    assert.equal(good.state, 'ok'); assert.match(good.detail, /^Apache 2\.0, 250 MB$/);
    assert.deepEqual([bad.state, bad.needed, bad.fix], ['old', false, 'npx studio setup --ears']); assert.match(bad.detail, /does not start: ImportError: no luck/);
  });
});

// ---- the browser

it('a browser that cannot be downloaded', async () => {
  const { home } = await place(), env = { PLAYWRIGHT_BROWSERS_PATH: home, PLAYWRIGHT_DOWNLOAD_HOST: 'http://127.0.0.1:9' };
  const { said, error } = JSON.parse((await run(process.execPath, [resolve(import.meta.dirname, 'child-voice-browser.ts')], { env })).out.toString()) as { said: string[]; error: StudioError };
  assert.match(said.join(), /Chromium.*MB/); assert.equal(error.code, 'setup-failed'); assert.match(error.message, /ECONNREFUSED 127\.0\.0\.1:9$/, 'the installer has understood its options and has tried'); assert.match(error.fix!, /npx studio setup/);
});

// ---- the doctor

const look = async (root: string, env: Record<string, string> = {}): Promise<Part[]> => JSON.parse((await run(process.execPath, [resolve(import.meta.dirname, 'child-voice-doctor.ts'), root], { env })).out.toString()) as Part[];
const stateOf = (parts: Part[]): Record<string, string> => Object.fromEntries(parts.map(p => [p.id, p.state]));

it('a chat or a studio page that stays open finds what was installed in the meantime', { skip: !POSIX }, async () => {
  const r = await place(), python = pythonDir(), ask = (name: string, input = {}) => runCommand(name, input, { root: r.root, who: 'you', say: quiet });
  Object.assign(process.env, { STUDIO_HOME: r.home, STUDIO_PYTHON: '', STUDIO_FFMPEG: '' });
  assert.match((await ask('doctor')).text, /^missing Python for voice/m); assert.match((await ask('sound', { film: 'mini' })).text, /not installed yet\.\nFix: npx studio setup/);
  mkdirSync(join(r.home, '.video-studio')); symlinkSync(python, pythonDir());
  assert.match((await ask('doctor')).text, /^ok +Python for voice/m); assert.match((await ask('sound', { film: 'mini' })).text, /LUFS/);
});

describe('the doctor', { concurrency: 2 }, () => {
  it('doctor names one command per part', async () => {
    const r = await place(), empty = join(r.home, 'nothing'); mkdirSync(empty);
    const parts = await look(r.root, { STUDIO_HOME: r.home, PLAYWRIGHT_BROWSERS_PATH: empty, PATH: empty, STUDIO_PYTHON: '', STUDIO_FFMPEG: '' });
    assert.deepEqual(stateOf(parts), { node: 'ok', packages: 'ok', browser: 'missing', ffmpeg: 'missing', python: 'missing', 'voice-de': 'missing', 'voice-en': 'missing', ear: 'ok', brand: 'ok' });
    for (const p of parts) { assert.ok(p.name && p.detail); assert.equal(p.needed, p.id !== 'ear'); assert.equal(p.state === 'ok', p.fix === undefined, p.id); assert.doesNotMatch(p.detail, /\n| at .*:\d+/); }
    assert.equal(parts.find(p => p.id === 'browser')!.fix, 'npx studio setup'); assert.equal(parts.find(p => p.id === 'voice-en')!.fix, 'npx studio setup --lang en');
  });

  it('a broken film or a missing brand kit is no reason to stop', async () => {
    const r = await place(); writeFileSync(join(r.dir, 'script.json'), '{ broken'); rmSync(join(r.root, 'brand'), { recursive: true });
    const parts = await look(r.root, { STUDIO_HOME: r.home }), brand = parts.find(p => p.id === 'brand')!;
    assert.equal(brand.state, 'missing'); assert.ok(brand.fix); assert.ok(parts.some(p => p.id === 'voice-de') && !parts.some(p => p.id === 'voice-en'), 'without a readable film it looks for the German voice');
  });

  it('looks at every kit that a film names, and wants its sizes as numbers', async () => {
    const r = await place(), own = join(r.root, 'brand', 'brand.json'), other = join(r.root, 'projects', 'other'), brief = join(other, 'brief.md'), kit = async (): Promise<Part> => (await look(r.root, { STUDIO_HOME: r.home })).find(p => p.id === 'brand')!;
    assert.equal((await kit()).state, 'ok');
    for (const [what, value] of [['minFontPxAt1080p', '56px'], ['minFontPxAt1080p', undefined], ['maxWordsPerLine', '8']] as const) {
      const good = readFile(own), k = JSON.parse(good) as { rules: Record<string, unknown> }; k.rules[what] = value; writeFileSync(own, JSON.stringify(k));
      const { state, detail } = await kit(); assert.equal(state, 'missing', what); assert.match(detail, new RegExp(`"${what}" in the brand kit .* is "${value ?? 'missing'}"\\. Write it under "rules" as a number without a unit`)); writeFileSync(own, good);
    }
    cpSync(r.dir, other, { recursive: true }); writeFileSync(brief, readFile(brief).replace(/^brand: .*\n/m, '').replace(/^---\n/, '---\nbrand: fremd\n'));
    const named = await kit(); assert.equal(named.state, 'missing'); assert.match(named.detail, /There is no brand kit "fremd"/, 'this film cannot be read, and the reason is the kit');
  });

  it('a silent film needs no voice, and the last line ends with one full stop', async () => {
    const r = await place(), script = join(r.dir, 'script.json'); change<{ languages: string[]; lines: unknown[]; texts: { text: Record<string, string> }[] }>(script, s => { s.languages = ['de', 'fr']; for (const x of s.texts) x.text.fr = x.text.de!; });
    assert.ok((await look(r.root, { STUDIO_HOME: r.home })).some(p => p.id === 'voice-fr'), 'with spoken lines it asks for a voice');
    change<{ lines: unknown[] }>(script, s => { s.lines = []; }); assert.ok(!(await look(r.root, { STUDIO_HOME: r.home })).some(p => p.id === 'voice-fr'));
    rmSync(join(r.root, 'brand'), { recursive: true }); assert.doesNotMatch((await runCommand('doctor', {}, { root: r.root, who: 'you', say: quiet })).text, /\.\./);
  });

  it('one part per language, also if a film names a voice that does not exist', async () => {
    const r = await place(), other = join(r.root, 'projects', 'other'), brief = join(other, 'brief.md'); cpSync(r.dir, other, { recursive: true });
    writeFileSync(brief, readFile(brief).replace('---\n', '---\nvoice-de: de_DE-nobody-high\n'));
    const [de, ...more] = (await look(r.root)).filter(p => p.id === 'voice-de');
    assert.equal(more.length, 0); assert.equal(de!.state, 'missing'); assert.match(de!.detail, /de_DE-nobody-high/); assert.match(de!.fix!, /voice-de in the brief\.md/);
  });

  it('notices a program that is too old', { skip: !POSIX }, async () => {
    const r = await place(), ffmpeg = join(r.home, 'ffmpeg'); writeFileSync(ffmpeg, '#!/bin/sh\necho "ffmpeg version 3.4"\necho " V..... mpeg4  MPEG-4"\n'); chmodSync(ffmpeg, 0o755);
    const { ffmpeg: f } = Object.fromEntries((await look(r.root, { STUDIO_HOME: r.home, STUDIO_FFMPEG: ffmpeg })).map(p => [p.id, p]));
    assert.equal(f!.state, 'old'); assert.match(f!.detail, /libx264/); for (const x of ['noise', 'setparams', 'lutyuv', 'select']) assert.match(f!.detail, new RegExp(x), 'the export or look --draft needs it'); assert.match(f!.fix!, /STUDIO_FFMPEG/);
    const whole = (version: string) => { writeFileSync(ffmpeg, `#!/bin/sh\necho "ffmpeg version ${version}"\n${['libx264', 'aac', 'png', 'ebur128', 'scale', 'format', 'noise', 'setparams', 'lutyuv', 'select'].map(x => `echo " ...... ${x}  does something"`).join('\n')}\n`); return look(r.root, { STUDIO_HOME: r.home, STUDIO_FFMPEG: ffmpeg }).then(all => all.find(p => p.id === 'ffmpeg')!); };
    const before = await whole('5.1.6-0+deb12u1'); assert.equal(before.state, 'old'); assert.match(before.detail, /5\.1\.6.*at least 6\.1/);
    for (const v of ['6.1.1-3ubuntu5', '10.0', 'n7.1', 'N-118000-g1234567']) assert.equal((await whole(v)).state, 'ok', v);
  });

  it('on a complete computer everything is there', async () => {
    const r = await place(), parts = await look(r.root);
    assert.deepEqual(parts.filter(p => p.needed && p.state !== 'ok'), []); assert.equal(parts.length, 9);
  });
});
