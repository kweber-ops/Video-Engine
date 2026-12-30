// Opens the finished page like a visitor: from a folder somewhere on a web host, in a window of any size. The checks and the pictures use it.
import { existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import type { Page as Tab } from 'playwright-core';
import { openBrowser } from '../render/browser.ts';
import { inside, StudioError } from '../project/paths.ts';
import { send } from '../server/files.ts';
import { isOurName } from '../server/guard.ts';

/** script: false turns scripts off. calm: somebody who wants no movement. late: typefaces arrive so many milliseconds later. */
export interface VisitOptions { width: number; height: number; script?: boolean; calm?: boolean; late?: number }
export interface Asked { url: string; type: string; status: number; bytes: number; at: number }           // at: milliseconds after the visit began
/** refused: the addresses that the page wanted to load and may not, because it loads only its own files. */
export interface Visit {
  page: Tab; url: string; requests: Asked[]; errors: string[]; refused: string[]; loaded: number; inline: number;
  through(): Promise<void>;                                                       // scrolls down the whole page, so that everything on it loads
  go(id: string, share?: number): Promise<void>;                                  // to a section. share: how far through it, 0 to 1
  to(y: number): Promise<void>;                                                   // to a line of the page
  vitals(): Promise<Vitals>;
}
/** shift: how much has jumped, as browsers count it. moved: what it was. lines: texts of the first window that took another number of lines before their typeface came. largest: the largest thing of the first picture. */
export interface Vitals { shift: number; largest: string; moved: string[]; lines: { text: string; first: number; now: number }[] }
export type Open = (o: VisitOptions) => Promise<Visit>;

const BASE = '/kunde/seite/', MORE: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.vtt': 'text/vtt; charset=utf-8' };
/** Is a phone, and has the fine pixels of one. */
export const isPhone = (width: number): boolean => width < 700;

export async function withVisits<T>(dist: string, use: (open: Open) => Promise<T>): Promise<T> {
  const http = createServer((req, res) => {
    if (!isOurName(req, false)) { res.writeHead(403).end(); return; }
    const path = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]!), file = join(dist, path.slice(BASE.length)), index = join(file, 'index.html'), at = existsSync(file) && statSync(file).isFile() ? file : index;
    if (path === '/favicon.ico' || !path.startsWith(BASE) || !inside(dist, at) || !existsSync(at)) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
    send(req, res, at, MORE[extname(at)] ? { 'content-type': MORE[extname(at)]! } : {});
  });
  await new Promise<void>(ok => http.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}${BASE}`; let browser: Awaited<ReturnType<typeof openBrowser>> | null = null;
  try { browser = await openBrowser(); const b = browser; return await use(o => visit(b, url, o)); } finally { await browser?.close(); http.closeAllConnections(); await new Promise(ok => http.close(ok)); }
}

async function visit(browser: Awaited<ReturnType<typeof openBrowser>>, url: string, o: VisitOptions): Promise<Visit> {
  const context = await browser.newContext({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: isPhone(o.width) ? 2 : 1, reducedMotion: o.calm ? 'reduce' : 'no-preference', javaScriptEnabled: o.script !== false, locale: 'de-DE' });
  const page = await context.newPage(), requests: Asked[] = [], errors: string[] = [], refused = new Set<string>();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); }); page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (/^https?:/.test(r.url())) requests.push({ url: r.url(), type: r.request().resourceType(), status: r.status(), bytes: Number(r.headers()['content-length'] ?? 0), at: r.request().timing().startTime }); });
  if (o.late) await context.route(/\.(?:woff2?|ttf|otf)$/, async route => { await new Promise(ok => setTimeout(ok, o.late)); await route.continue().catch(() => { /* the visit is over */ }); });
  await page.exposeFunction('studioRefused', (address: string) => { if (/^\w+:/.test(address)) refused.add(address); });
  await page.addInitScript(() => {
    const w = window as unknown as { vitals: Vitals & { scrolled: boolean }; studioRefused(address: string): void }; document.addEventListener('securitypolicyviolation', e => { w.studioRefused(e.blockedURI); });
    const rows = (e: Element): number => { const s = getComputedStyle(e); return Math.round((e.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)) / parseFloat(s.lineHeight)); }, first = new Map<Element, number>();
    w.vitals = { shift: 0, largest: '', moved: [], scrolled: false, get lines() { return [...first].map(([e, n]) => ({ text: e.textContent!.trim(), first: n, now: rows(e) })).filter(x => x.first !== x.now); } };
    addEventListener('DOMContentLoaded', () => { for (const e of document.querySelectorAll('main :is(h1, h2, h3, p)')) if (e.getBoundingClientRect().top < innerHeight) first.set(e, rows(e)); });
    addEventListener('scroll', () => { w.vitals.scrolled = true; }, { once: true });
    new PerformanceObserver(l => { for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] })[]) if (!e.hadRecentInput) { w.vitals.shift += e.value; for (const { node } of e.sources) w.vitals.moved.push((node?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)); } }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries() as (PerformanceEntry & { element: Element | null })[]) if (!w.vitals.scrolled) w.vitals.largest = e.element?.tagName ?? ''; }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  await page.goto(url, { waitUntil: 'load' });
  const { start, loaded, inline } = await page.evaluate(() => { const [n] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]; return { start: performance.timeOrigin, loaded: n!.loadEventStart, inline: [...document.scripts].filter(s => !s.src).reduce((x, s) => x + s.text.length, 0) }; });
  const live = o.script !== false && !o.calm;
  /** A picture loads only when somebody comes near it. This waits for those in sight, `all`: for every one of the page. One that does not come within 30 seconds stays away, and then that is what a visitor sees as well. */
  const pictures = async (all = false): Promise<void> => {
    const here = (): Promise<boolean> => page.evaluate(async x => {
      const shown = [...document.images].filter(i => { const r = i.getBoundingClientRect(); return r.width > 0 && i.checkVisibility() && (x || (r.bottom > 0 && r.top < innerHeight)); });
      if (!shown.every(i => i.complete)) return false; await Promise.all(shown.map(i => i.decode().catch(() => { /* broken, the checks say so */ }))); return true;
    }, all);
    for (const end = Date.now() + 30_000; !await here() && Date.now() < end; await page.waitForTimeout(50));
  };
  /** Two pictures later everything is drawn, and a film that is in sight has taken over from its still. */
  const settled = async (): Promise<void> => {
    const taken = (): Promise<boolean> => page.evaluate(() => [...document.querySelectorAll('[data-film]')].every(t => { const r = t.getBoundingClientRect(); return r.bottom < 0 || r.top > innerHeight || t.querySelector('.stage.on'); }));
    for (const end = Date.now() + 30_000; live && !await taken(); await page.waitForTimeout(50)) {
      const why = errors.find(x => x.startsWith('FilmError'))?.split('\n')[0]!.replace('FilmError: ', '') ?? (Date.now() > end ? 'it did not start within 30 seconds' : '');
      if (why) throw new StudioError('film-stopped', `The film does not run on the page: ${why}`, 'Build the page again. If it happens again, look at the film itself: there the mistake is shown with its scene and line');
    }
    await pictures(); await page.evaluate(() => new Promise(ok => { requestAnimationFrame(() => requestAnimationFrame(() => { ok(0); })); }));
  };
  return {
    page, url, errors, loaded, inline, get refused() { return [...refused]; }, get requests() { return requests.map(r => ({ ...r, at: r.at - start })); },
    async through() {
      const all = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < all; y += o.height * .7) { await page.evaluate(v => { scrollTo(0, v); }, y); await page.waitForTimeout(40); }
      await page.waitForLoadState('networkidle'); await pictures(true); await page.evaluate(() => { scrollTo(0, 0); });
    },
    async go(id, share) {
      const found = await page.evaluate(([i, s]) => {
        const take = document.querySelector(`[data-take~="${i}"]`), travel = take?.querySelector('.travel'), stage = take?.querySelector('.stage') as HTMLElement | null, at = document.getElementById(i), row = [...take?.querySelectorAll<HTMLElement>('.beat') ?? []];
        if (s !== null && travel && stage && travel.getClientRects().length) { const r = travel.getBoundingClientRect(), lead = parseFloat(getComputedStyle(take!).getPropertyValue('--lead')) || 0; scrollTo(0, Math.round(r.top + scrollY - stage.offsetHeight + lead + s * (r.height - lead))); } else if (s !== null && row.length) row.findLast(b => +b.dataset.at! <= s + 1e-4)?.scrollIntoView();      // without movement the beats stand one below the other
        else if (at) { at.scrollIntoView(); scrollBy(0, Math.round((s ?? 0) * Math.max(0, at.offsetHeight - innerHeight))); } else return false;
        return true;
      }, [id, share ?? null] as const);
      if (!found) throw new Error(`The page has no section "${id}".`);
      await page.waitForTimeout(50); await settled();
      // The first scene plays for some seconds. As soon as somebody scrolls it goes to its end, so this does not have to wait.
      if (live && await page.evaluate(() => scrollY === 0)) { await page.evaluate(() => { scrollTo(0, 2); }); await page.waitForTimeout(500); await page.evaluate(() => { scrollTo(0, 0); }); await settled(); }
    },
    async to(y) { await page.evaluate(v => { scrollTo(0, v); }, y); await settled(); },
    vitals: () => page.evaluate(() => { const { shift, largest, moved, lines } = (window as unknown as { vitals: Vitals }).vitals; return { shift, largest, moved: [...new Set(moved)], lines }; }),
  };
}
