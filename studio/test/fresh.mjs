#!/usr/bin/env node
// The last test: does the studio work for somebody who has just got the repository?
//   node studio/test/fresh.mjs [folder] [--from <repository>] [--home <folder>]
// Clones into a new folder with spaces and umlauts in its name and does there what studio/README.md says: set up, make the
// first film and its page, make a new film, start the studio. It uses an own STUDIO_HOME, so nothing that is already
// installed on this computer helps by accident. --home reuses one from an earlier run and saves the downloads.
// Nothing is deleted. Plain JavaScript without packages, because it runs before anything is installed.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32', FILM = 'wissensdatenbank', NEW = 'probefilm';
const words = process.argv.slice(2), option = name => { const i = words.indexOf(`--${name}`); return i < 0 ? undefined : words.splice(i, 2)[1]; };
const from = option('from') ?? resolve(fileURLToPath(new URL('../..', import.meta.url))), ownHome = option('home');
const box = words[0] ? resolve(words[0]) : mkdtempSync(join(tmpdir(), 'studio-fresh-')), root = join(box, 'Büro Müller (neu)'), log = join(box, 'fresh.log');
const home = ownHome ? resolve(ownHome) : join(box, 'home');
if (existsSync(root)) { console.error(`${root} is already there. Name another folder.`); process.exit(1); }
mkdirSync(home, { recursive: true }); writeFileSync(log, '');
const env = { ...process.env, STUDIO_HOME: home, TERM_PROGRAM: 'vscode', FORCE_COLOR: '0', NO_COLOR: '1' };   // vscode: the studio opens no browser of its own

/** Starts a program and collects what it says. npm and npx are scripts on Windows and need the shell there. */
function go(program, args, { cwd = root, want = 0 } = {}) {
  return new Promise((ok, bad) => {
    const child = spawn(program, args, { cwd, env, shell: WIN && program !== 'git', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    appendFileSync(log, `\n\n$ ${[program, ...args].join(' ')}\n`);
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', d => { text += d; appendFileSync(log, d); });
    child.on('error', bad);
    child.on('close', code => (code === want ? ok(text) : bad(new Error(`ended with ${code} instead of ${want}\n${text.trim().split(/\r?\n/).slice(-14).join('\n')}`))));
  });
}
const studio = (...args) => go('npx', ['studio', ...args]);
const must = (yes, text) => { if (!yes) throw new Error(text); };
const big = (file, least) => { must(existsSync(join(root, file)), `${file} is missing`); const n = statSync(join(root, file)).size; must(n > least, `${file} has only ${n} bytes`); return n < 1e5 ? `${(n / 1e3).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`; };

/** Starts the studio, waits for its address, reads the page and the state of the first film, and ends it again. */
async function startStudio() {
  const child = spawn('npx', ['studio', 'open', '--stay'], { cwd: root, env, shell: WIN, windowsHide: true, detached: !WIN, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const url = await new Promise((ok, bad) => {
      let text = '';
      const late = setTimeout(() => bad(new Error(`no address after 60 s\n${text}`)), 60_000);
      const end = f => v => { clearTimeout(late); f(v); };
      for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', d => { text += d; appendFileSync(log, d); const m = /studio: ready (\S+)/.exec(text); if (m) end(ok)(m[1]); });
      child.on('close', code => end(bad)(new Error(`the studio ended with ${code}\n${text}`)));
    });
    const page = await (await fetch(url)).text(), answer = await fetch(new URL(`/api/state?film=${FILM}`, url)), state = await answer.json();
    must(page.includes('window.studio'), 'the page does not know its film');
    must(answer.ok, `the state answers with ${answer.status}: ${JSON.stringify(state).slice(0, 300)}`);
    must(JSON.stringify(state).includes('s01'), 'the state has no scenes');
    return url;
  } finally {
    if (WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true });
    else try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
}

/** Only films may have changed. Everything the studio makes on the way has to be ignored by git. */
async function clean() {
  const lines = (await go('git', ['-c', 'core.quotepath=off', 'status', '--porcelain', '--untracked-files=all'])).split(/\r?\n/).filter(Boolean);
  const wrong = lines.filter(l => !new RegExp(`^( M|\\?\\?) "?projects/(${FILM}/events\\.jsonl|${NEW}/)`).test(l));
  must(!wrong.length, `git sees files that nobody asked for:\n${wrong.slice(0, 20).join('\n')}`);
  return `${lines.length} files in projects/`;
}

const both = async film => ['tall', 'wide'].map(f => big(`projects/${film}/out/${film}-${f}-de-draft.mp4`, 300_000)).join(' and ');
// name, what to do, and whether everything after it depends on it
const STEPS = [
  // autocrlf is what Git for Windows is set to. No file may change by it: the approvals count byte for byte.
  ['clone', async () => {
    await go('git', ['clone', '--quiet', '-c', 'core.autocrlf=true', from, root], { cwd: box });
    const changed = (await go('git', ['ls-files', '--eol'])).split(/\r?\n/).filter(l => /w\/(crlf|mixed)/.test(l)); must(!changed.length, `these files got other line endings:\n${changed.slice(0, 20).join('\n')}`);
    return (await go('git', ['log', '-1', '--format=%h %s'])).trim();
  }, true],
  ['npm ci', async () => { await go('npm', ['ci', '--no-audit', '--no-fund']); }, true],
  ['studio help', async () => { must((await studio('help')).includes('export'), 'no list of commands'); }, true],
  ['studio setup', async () => { await studio('setup'); }, true],
  ['studio setup again', async () => { await studio('setup'); }],
  ['studio doctor', async () => { await studio('doctor'); }],
  ['a missing film is explained', async () => { const t = await go('npx', ['studio', 'show', 'gibtesnicht'], { want: 1 }); must(t.includes(FILM), 'the answer does not name the films there are'); must(!/\n\s+at .*\(/.test(t), 'the answer has a stack trace'); }],
  ['first film: show', async () => { must(/Next:/.test(await studio('show', FILM)), 'no next step'); }],
  ['first film: look', async () => { await studio('look', FILM, '--at', '1.5,10', '--format', 'wide'); }],
  ['first film: export and checks', async () => { await studio('export', FILM, '--ahead'); return both(FILM); }],
  ['first film: page', async () => { await studio('site', FILM, 'build', '--ahead'); return big(`projects/${FILM}/site/dist/index.html`, 2_000); }],
  ['new film', async () => { await studio('new', NEW, '--title', 'Probefilm', '--from', 'starter'); }],
  ['new film: voice', async () => { await studio('voice', NEW, '--ahead'); return `${readdirSync(join(root, 'projects', NEW, 'voice'), { recursive: true }).filter(f => String(f).endsWith('.wav')).length} lines`; }],
  ['new film: sound', async () => { await studio('sound', NEW); }],
  ['new film: export and checks', async () => { await studio('export', NEW, '--ahead'); return both(NEW); }],
  ['studio open', startStudio],
  ['git stays clean', clean],
];

console.log(`${process.platform} ${process.arch}, Node ${process.versions.node}\nfrom  ${from}\nto    ${root}\nhome  ${home}\nlog   ${log}\n`);
const open = existsSync(join(from, '.git')) ? spawnSync('git', ['status', '--porcelain'], { cwd: from, encoding: 'utf8' }).stdout.split('\n').filter(Boolean).length : 0;
if (open) console.log(`${open} files in ${from} are not committed, so they are not part of this test.\n`);
let red = 0, stop = false;
for (const [name, work, needed] of STEPS) {
  const start = Date.now();
  let mark = 'ok', text = '';
  if (stop) { mark = 'skipped'; red++; }
  else try { text = (await work()) ?? ''; } catch (e) { mark = 'FAILED'; text = e.message; red++; if (needed) stop = true; }
  console.log(`${mark.padEnd(8)}${name.padEnd(34)}${mark === 'skipped' ? '' : `${((Date.now() - start) / 1000).toFixed(1)} s`.padStart(8)}  ${text.replaceAll('\n', '\n            ')}`);
}
console.log(red ? `\n${red} of ${STEPS.length} steps did not work. Everything that was printed is in ${log}` : `\nAll ${STEPS.length} steps worked. The folder ${box} is no longer needed.`);
process.exit(red ? 1 : 0);
