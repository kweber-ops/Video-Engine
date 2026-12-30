// The film in the invisible browser, for the product page: stills for every window, and what is where in a picture.
import type { Page as Tab } from 'playwright-core';
import type { Seen } from '../engine/seen.ts';
import type { Film, Format } from '../engine/types.ts';
import { sceneUrls } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { sceneIssues } from '../project/scene-code.ts';
import { openBrowser } from '../render/browser.ts';
import { OWN_FILES, startVite, type Handler } from '../server/vite.ts';
import type { Answer, Drawing, Metrics, Shot } from './draw-page.ts';
import type { Edge } from './geometry.ts';

export interface Draw {
  shot(s: Shot): Promise<Buffer>; png(s: Shot): Promise<Buffer>; piece(s: Shot, ground: string): Promise<Buffer>;
  still(o: { format: Format; t: number; width: number; film?: boolean }): Promise<Buffer>;
  see(format: Format, t: number, film?: boolean): Promise<Seen>;                  // boxes in picture pixels. film: with the words that stand there as normal text on the page
  ground(format: Format, t: number): Promise<string>;
  top(format: Format, t: number): Promise<number>; hard(s: Shot): Promise<Edge[]>; sign(format: Format, t: number): Promise<[number, number]>;
  same(format: Format, a: number, b: number): Promise<boolean>;
  needs(scenes: string[], what?: 'words'): Promise<string[]>;
  picture(url: string): Promise<Buffer | null>;
  metrics(family: string, weight: number, texts: string): Promise<Metrics>;
  widest(text: string, font: { family: string; track: number }): Promise<number>;  // in em
}

const HTML: Handler = (req, res) => {
  if (req.url !== '/site/draw.html') return false;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': OWN_FILES }).end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Drawing</title><canvas></canvas><script type="module" src="/site/draw-page.ts"></script></html>');
  return true;
};

/** Opens the film and closes everything again, also after an error. */
export async function withDrawing<T>(p: Project, film: Film, use: (d: Draw) => Promise<T>): Promise<T> {
  const bad = sceneIssues(p)[0]; if (bad) throw new StudioError(bad.code, bad.text);
  const web = await startVite(p.root, { first: [HTML] }); let browser: Awaited<ReturnType<typeof openBrowser>> | null = null;
  try {
    browser = await openBrowser(); const tab = await browser.newPage(); await tab.goto(`${web.url}/site/draw.html`); await tab.waitForSelector('html[data-ready]', { state: 'attached' });
    await ask(tab, 'open', { film, scenes: sceneUrls(p) });
    const bytes = async (s: Promise<string>): Promise<Buffer> => Buffer.from(await s, 'base64');
    return await use({
      shot: s => bytes(ask(tab, 'shot', s)), png: s => bytes(ask(tab, 'shot', { ...s, type: 'png' })), piece: (s, g) => bytes(ask(tab, 'piece', s, g)), still: o => bytes(ask(tab, 'still', o)), see: (f, t, film) => ask(tab, 'see', f, t, film), ground: (f, t) => ask(tab, 'ground', f, t), top: (f, t) => ask(tab, 'top', f, t), hard: s => ask(tab, 'hard', s), sign: (f, t) => ask(tab, 'sign', f, t), same: (f, a, b) => ask(tab, 'same', f, a, b),
      needs: (ids, what) => ask(tab, 'needs', ids, ...(what ? [what] as const : [])), picture: async url => { const s = await ask(tab, 'picture', url); return s === null ? null : Buffer.from(s, 'base64'); }, metrics: (f, w, t) => ask(tab, 'metrics', f, w, t), widest: (t, f) => ask(tab, 'widest', t, f),
    });
  } finally { await browser?.close(); await web.close(); }
}

type Name = keyof Drawing;
type Value<N extends Name> = Awaited<ReturnType<Drawing[N]>> extends Answer<infer T> ? T : never;
async function ask<N extends Name>(tab: Tab, name: N, ...args: Parameters<Drawing[N]>): Promise<Value<N>> {
  const r = await tab.evaluate(([n, a]) => (window as unknown as { drawing: Record<string, (...x: unknown[]) => unknown> }).drawing[n]!(...a), [name, args as unknown[]] as const) as Answer<Value<N>>;
  if ('ok' in r) return r.ok;
  const { scene, line, t, message, code } = r.issue;
  throw new StudioError(code, `${scene ? `scenes/${scene}.js` : 'The film'}${line ? `, line ${line}` : ''}${t === undefined ? '' : `, at second ${+t.toFixed(2)}`}: ${message}`);
}
