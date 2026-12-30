// Finding and starting other programs.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, describe, it } from 'node:test';
import { StudioError } from '../project/paths.ts';
import { findTool, forgetTools, onPath, pythonDir, run, tool } from '../setup/tools.ts';

const dir = mkdtempSync(join(tmpdir(), 'Eva Müller tools ')), before = { ...process.env };
after(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => { process.env = { ...before }; forgetTools(); });
const POSIX = process.platform !== 'win32';
const fake = (file: string, says: string) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, `#!/bin/sh\necho "${says}"\n`); chmodSync(file, 0o755); return file; };

describe('tools', () => {
  it('takes the named program first, then the installed one, then the one of the computer', { skip: !POSIX }, () => {
    const home = join(dir, 'home'), set = fake(join(dir, 'mein ffmpeg'), 'ffmpeg version 9.1 set'), path = join(dir, 'bin');
    fake(join(path, 'ffmpeg'), 'ffmpeg version 7.0 path'); process.env.PATH = path; process.env.STUDIO_HOME = home; delete process.env.STUDIO_FFMPEG;
    assert.deepEqual(findTool('ffmpeg'), { path: join(path, 'ffmpeg'), version: '7.0', from: 'computer' });
    fake(join(home, '.video-studio/python/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-linux-v8.0'), 'ffmpeg version 8.0 own');
    assert.equal(findTool('ffmpeg')!.from, 'studio', 'a set-up in another window has brought it in the meantime');
    process.env.STUDIO_FFMPEG = set; forgetTools();
    assert.deepEqual(findTool('ffmpeg'), { path: set, version: '9.1', from: 'setting' });
  });

  it('a missing program has a name and a command, not a stack trace', () => {
    process.env.STUDIO_HOME = join(dir, 'empty'); process.env.PATH = join(dir, 'nothing'); delete process.env.STUDIO_FFMPEG; delete process.env.STUDIO_PYTHON;
    assert.throws(() => tool('python'), (e: StudioError) => e.code === 'no-python' && e.fix === 'npx studio setup');
    assert.throws(() => tool('ffmpeg'), (e: StudioError) => e.code === 'no-ffmpeg' && /MP4/.test(e.message));
    assert.equal(onPath('ffmpeg'), null); assert.ok(pythonDir().startsWith(join(dir, 'empty', '.video-studio')));
  });

  it('a program that was missing is looked for again', { skip: !POSIX }, () => {
    process.env.STUDIO_HOME = join(dir, 'later'); delete process.env.STUDIO_PYTHON; assert.equal(findTool('python'), null);
    const path = fake(join(pythonDir(), 'bin', 'python'), 'Python 3.13.1'); assert.deepEqual(findTool('python'), { path, version: '3.13.1', from: 'studio' });
    fake(path, 'Python 3.13.2'); assert.equal(findTool('python')!.version, '3.13.1', 'what was found is not started again and again only to ask for its version');
  });

  it('a program that a new set-up has put into another folder is found there', { skip: !POSIX }, () => {
    process.env.STUDIO_HOME = join(dir, 'updated'); process.env.PATH = join(dir, 'nothing'); delete process.env.STUDIO_FFMPEG;
    const own = (python: string, version: string) => fake(join(pythonDir(), 'lib', python, 'site-packages/imageio_ffmpeg/binaries', `ffmpeg-linux-v${version}`), `ffmpeg version ${version} own`);
    const old = own('python3.12', '8.0'); assert.equal(tool('ffmpeg'), old); rmSync(pythonDir(), { recursive: true });
    const now = own('python3.13', '9.0'); assert.deepEqual(findTool('ffmpeg'), { path: now, version: '9.0', from: 'studio' });
    rmSync(pythonDir(), { recursive: true }); assert.throws(() => tool('ffmpeg'), { code: 'no-ffmpeg', fix: 'npx studio setup' });
  });

  it('hands over arguments, input and folder unchanged', async () => {
    const r = await run(process.execPath, ['-e', 'process.stdin.on("data", d => process.stdout.write(process.argv[1] + d + process.cwd()))', 'a "b" $c & d'], { input: 'ä\n', cwd: dir });
    assert.equal(r.out.toString(), `a "b" $c & dä\n${dir}`);
  });

  it('says what the program said when it fails', async () => {
    const lines: string[] = [];
    await assert.rejects(run(process.execPath, ['-e', 'console.error("one\\ntwo"); process.exit(3)'], { line: l => lines.push(l) }), (e: StudioError & { exit: number }) => e.code === 'program-failed' && /one\ntwo/.test(e.message) && e.exit === 3);
    assert.deepEqual(lines, ['one', 'two']);
    await assert.rejects(run(join(dir, 'not there'), []), (e: StudioError) => e.code === 'program-failed');
  });

  it('stops at once when it is told to', async () => {
    const stop = new AbortController(), t = Date.now(), job = run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { signal: stop.signal });
    setTimeout(() => stop.abort(), 100);
    await assert.rejects(job, (e: StudioError) => e.code === 'stopped'); assert.ok(Date.now() - t < 3000);
    await assert.rejects(run(process.execPath, ['-v'], { signal: stop.signal }), (e: StudioError) => e.code === 'stopped');
  });
});
