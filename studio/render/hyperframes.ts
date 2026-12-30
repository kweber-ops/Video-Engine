// The way out: a pinned HyperFrames draws a film folder. Everything it writes stays in `work`.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Browser } from 'playwright-core';
import { StudioError } from '../project/paths.ts';

export const HYPERFRAMES = '0.10.81';

/** HyperFrames ends with code 1 on anything older than Node 22.19. */
export const nodeFits = (version = process.versions.node): boolean => { const [a = 0, b = 0] = version.split('.').map(Number); return a > 22 || (a === 22 && b >= 19); };

/** No usage data, no update or skill check, no search for other programs, no helper that stays behind. */
const QUIET = Object.fromEntries(['HYPERFRAMES_NO_TELEMETRY', 'DO_NOT_TRACK', 'HYPERFRAMES_NO_UPDATE_CHECK', 'HYPERFRAMES_NO_AUTO_INSTALL', 'HYPERFRAMES_SKIP_SKILLS', 'HYPERFRAMES_NO_OPTIONAL_INSTALL', 'HYPERFRAMES_NO_PREVIEW_DISCOVERY', 'HYPERFRAMES_NO_WARM_CHECK'].map(k => [k, '1']));

interface Done { code: number | null; out: string; err: string; late: boolean }
function run(cmd: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; limit: number; shell?: boolean }): Promise<Done> {
  return new Promise((ok, bad) => {
    const c = spawn(cmd, args, { cwd: o.cwd, env: o.env, shell: o.shell ?? false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '', late = false;
    c.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; }); c.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
    const timer = setTimeout(() => { late = true; c.kill('SIGKILL'); }, o.limit);      // SIGTERM is not enough: a failed render catches it and stays
    c.once('error', e => { clearTimeout(timer); bad(e); });
    c.once('close', code => { clearTimeout(timer); ok({ code, out, err, late }); });
  });
}

/** Installs the pinned version once, 127 MB, without running any install script. */
async function install(work: string): Promise<string> {
  const dir = join(work, HYPERFRAMES), bin = join(dir, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'), done = join(dir, 'installed');
  if (existsSync(done)) return bin;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'package.json'), '{ "private": true }\n');
  const cache = join(work, 'npm-cache');
  const r = await run('npm', ['install', '--prefix', '.', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', '--loglevel=error', `hyperframes@${HYPERFRAMES}`], { cwd: dir, limit: 300_000, shell: process.platform === 'win32', env: { ...process.env, npm_config_cache: cache, npm_config_update_notifier: 'false' } });
  if (r.code !== 0 || !existsSync(bin)) throw new StudioError('no-hyperframes', `HyperFrames ${HYPERFRAMES} could not be installed: ${r.late ? 'no answer after 5 minutes' : r.err.trim().split('\n').slice(0, 3).join(' ')}`);
  rmSync(cache, { recursive: true, force: true }); writeFileSync(done, '');
  return bin;
}

/** The program file of a running browser, so that both sides draw with the very same one. */
export async function browserFile(browser: Browser): Promise<string> {
  const s = await browser.newBrowserCDPSession(), { commandLine } = await s.send('SystemInfo.getInfo'); await s.detach();
  return /^"?(.+?)"? --/.exec(commandLine)![1]!;
}

/** After a hard stop the browser still writes for a moment. `maxRetries` of rmSync does not look for new files, so this starts again. */
async function clear(folders: string[]): Promise<void> {
  for (let i = 0; ; i++) try { for (const f of folders) rmSync(f, { recursive: true, force: true }); return; } catch (e) { if (i === 40) throw e; await new Promise(r => setTimeout(r, 250)); }
}

/** One PNG for each second. The folder needs an index.html as `writeStatic` makes it. */
export async function hyperframesPictures(folder: string, seconds: number[], o: { work: string; browser: string; limit?: number }): Promise<Buffer[]> {
  const work = resolve(o.work), bin = await install(work), at = (name: string) => join(work, name), film = at('film'), out = at('out');
  await clear([film, out, at('tmp')]);
  for (const d of [out, at('tmp'), at('home')]) mkdirSync(d, { recursive: true });
  cpSync(resolve(folder), film, { recursive: true, filter: () => true });               // it writes a folder .hyperframes into the film. Without a filter Node 22 loses umlauts in a path on Windows
  const own = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(HYPERFRAMES|PRODUCER|PUPPETEER)_|^NODE_OPTIONS$|KEY|TOKEN|SECRET|PASSWORD/i.test(k)));
  const env = {
    ...own, ...QUIET, HYPERFRAMES_BROWSER_PATH: o.browser, HOME: at('home'), USERPROFILE: at('home'), TMPDIR: at('tmp'), TEMP: at('tmp'), TMP: at('tmp'),
    HYPERFRAMES_CONFIG_DIR: at('config'), HYPERFRAMES_CACHE_DIR: at('cache'), HYPERFRAMES_HISTORY_ROOT: at('history'), HYPERFRAMES_EXTRACT_CACHE_DIR: at('extract'),
  };
  const r = await run(process.execPath, [bin, 'snapshot', film, '--at', seconds.join(','), '--no-end', '--keep', '--no-browser-gpu', '--timeout', '20000', '-o', out, '--json'], { cwd: work, env, limit: o.limit ?? 90_000 });
  let said: { ok?: boolean; error?: { message?: string }; frames?: { path: string; time: number }[] } = {};
  try { said = JSON.parse(r.out); } catch { /* it ended before its answer */ }
  if (r.code !== 0 || !said.ok) throw new StudioError('hyperframes', `HyperFrames ${HYPERFRAMES} ${r.late ? 'gave no answer in time' : `ended with code ${r.code}`}: ${said.error?.message ?? r.err.trim().split('\n').at(-1) ?? ''}`);
  return seconds.map(t => readFileSync(said.frames!.find(f => f.time === t)!.path));
}

/** How far two PNGs of the same size are apart: `mean` and `most` from 0 to 255. Another size counts as 255. */
export async function apart(browser: Browser, a: Buffer, b: Buffer): Promise<{ mean: number; most: number }> {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async pair => {
      const [p, q] = await Promise.all(pair.map(async s => {
        const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode();
        const x = new OffscreenCanvas(i.width, i.height).getContext('2d')!; x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height);
      }));
      if (p!.width !== q!.width || p!.height !== q!.height) return { mean: 255, most: 255 };
      let sum = 0, most = 0;
      for (let i = 0; i < p!.data.length; i++) { const d = Math.abs(p!.data[i]! - q!.data[i]!); sum += d; if (d > most) most = d; }
      return { mean: sum / (p!.width * p!.height * 3), most };
    }, [a.toString('base64'), b.toString('base64')]);
  } finally { await page.close(); }
}
