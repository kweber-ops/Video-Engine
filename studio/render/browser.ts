// The invisible browser that takes the pictures: for look, stills, checks and export.
import { chromium, type Browser, type Page } from 'playwright-core';
import type { View } from '../engine/player.ts';
import type { Seen } from '../engine/seen.ts';
import type { Format, Lang, Mode } from '../engine/types.ts';
import { filmFor, sceneUrls } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { sceneIssues } from '../project/scene-code.ts';
import { startVite } from '../server/vite.ts';
import type { Answer, Order, Stage } from './stage.ts';

export interface StagePage {
  duration: number;
  png(t: number): Promise<Buffer>; jpg(t: number): Promise<Buffer>;
  see(t: number): Promise<Seen>;
  order(n: number): Promise<Order>;
}
/** `wait`: ms for one picture. After that a scene counts as endless. */
export interface StageOptions { lang: Lang; format: Format; mode?: Mode; width?: number; pages?: number; place?: Pick<View, 'zoom' | 'at' | 'to'>; wait?: number }

/** Same colours and same letters on every computer. `sandbox`: for pages from outside. It keeps their programs away from this computer, but not every system allows it. */
export async function openBrowser(sandbox = false): Promise<Browser> {
  try {
    return await chromium.launch({ chromiumSandbox: sandbox, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,          // whoever opens it tidies up first, and then closes it
      args: ['--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--disable-gpu'] });
  } catch (e) {
    if (/Executable doesn't exist|playwright.* install/i.test((e as Error).message)) throw new StudioError('no-browser', 'The browser that draws the pictures is missing.', 'npx studio setup');
    throw e;
  }
}

/** Opens the film and closes everything again, also after an error. */
export async function withStage<T>(p: Project, o: StageOptions, use: (stages: StagePage[]) => Promise<T>): Promise<T> {
  const bad = sceneIssues(p)[0];
  if (bad) throw new StudioError(bad.code, bad.text);
  const film = filmFor(p, o.lang), view: View = { format: o.format, mode: o.mode ?? 'film', ...o.place }, wait = o.wait ?? 60_000;
  /** A loop without an end blocks the page for good, and nothing but closing the browser helps. */
  const inTime = async <A>(work: Promise<A>, t?: number): Promise<A> => {
    const ms = t === undefined ? wait * 3 : wait, scene = t === undefined ? null : film.scenes.findLast(s => t >= s.from) ?? film.scenes[0]!; let timer: NodeJS.Timeout;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => { no(new StudioError('scene-slow', scene
      ? `scenes/${scene.id}.js, at second ${+t!.toFixed(2)}: the picture is not finished after ${ms / 1000} seconds. Probably a loop in this scene never ends.`
      : `The film gives no answer for ${ms / 1000} seconds. Probably a loop in one of the scenes never ends.`)); }, ms); });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  };
  const web = await startVite(p.root);
  let browser: Browser | null = null;
  try {
    browser = await openBrowser();
    const open = async (): Promise<StagePage> => {
      const page = await browser!.newPage(); await page.goto(`${web.url}/render/stage.html`); await page.waitForSelector('html[data-ready]', { state: 'attached' });
      const { duration } = await inTime(ask(page, 'open', { film, scenes: sceneUrls(p), view, ...(o.width ? { width: o.width } : {}) }));
      const picture = async (t: number, type: 'png' | 'jpeg') => Buffer.from(await inTime(ask(page, 'picture', t, type), t), 'base64');
      return { duration, png: t => picture(t, 'png'), jpg: t => picture(t, 'jpeg'), see: t => inTime(ask(page, 'see', t), t), order: n => inTime(ask(page, 'order', n)) };
    };
    return await use(await Promise.all(Array.from({ length: o.pages ?? 1 }, open)));
  } finally { await browser?.close(); await web.close(); }
}

type Name = keyof Stage;
type Value<N extends Name> = Awaited<ReturnType<Stage[N]>> extends Answer<infer T> ? T : never;

/** Calls a function of the stage page. An error in a scene comes back with its file, line and second. */
async function ask<N extends Name>(page: Page, name: N, ...args: Parameters<Stage[N]>): Promise<Value<N>> {
  const r = await page.evaluate(([n, a]) => (window as unknown as { stage: Record<string, (...x: unknown[]) => unknown> }).stage[n]!(...a), [name, args as unknown[]] as const) as Answer<Value<N>>;
  if ('ok' in r) return r.ok;
  const { scene, line, t, message, code } = r.issue;
  throw new StudioError(code, `${scene ? `scenes/${scene}.js` : 'The film'}${line ? `, line ${line}` : ''}${t === undefined ? '' : `, at second ${+t.toFixed(2)}`}: ${message}`);
}
