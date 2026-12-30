// npm run test:studio                -> all tests
// npm run test:studio -- export mcp  -> studio/test/export*.test.ts and mcp*.test.ts
import { spawn, spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..'), given = process.argv.slice(2);
const names = given.filter(a => !a.startsWith('-')), options = given.filter(a => a.startsWith('-'));   // Node ignores options that stand behind the files
if (options.includes('--test-name-pattern')) { console.error('Give the start of a file name instead: npm run test:studio -- export. Or write --test-name-pattern="text" with the equals sign.'); process.exit(1); }
const files = globSync('studio/test/**/*.test.ts', { cwd: root }).filter(f => !names.length || names.some(n => basename(f).startsWith(n))).sort();
if (!files.length) { console.error(`No test file for: ${names.join(', ')}`); process.exit(1); }                // Node itself would report success

const limit = Number(process.env.STUDIO_TEST_LIMIT ?? 300_000), windows = process.platform === 'win32';   // ms in which some test has to report
const p = spawn(process.execPath, ['--test', '--test-reporter=spec', `--test-timeout=${limit * 9}`, ...options, ...files], {     // Node counts a whole file as one test, and the largest one needs six minutes on a computer that has nothing else to do
  cwd: root, stdio: ['ignore', 'pipe', 'inherit'], detached: !windows,                                     // a group of its own, so that stop() reaches programs that a test has started
  env: { ...process.env, ...(process.stdout.isTTY ? { FORCE_COLOR: '1' } : {}) },
});
const stop = (): void => {
  if (windows) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']);
  else try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* already gone */ }
};
// Newer versions of Node report a test that runs into the limit, but its process stays. --test-force-exit is no way out: it loses results.
let last = performance.now();
p.stdout.on('data', () => { last = performance.now(); }).pipe(process.stdout);
const watch = setInterval(() => {
  if (performance.now() - last < limit * 1.25) return;
  clearInterval(watch); process.exitCode = 1; stop();
  console.error(`Stopped: no test has reported for ${Math.round(limit * 1.25 / 1000)} seconds. The one after the last line above never ends, or a test leaves a server, a timer or a program open.`);
}, 500);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { process.exitCode = 130; stop(); });
p.on('close', code => { clearInterval(watch); process.exitCode ||= code ?? 1; if (!windows) stop(); });
