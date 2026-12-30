// The eye for the finished page: every section as a visitor sees it, in a large window, on a phone, or in a window of another size.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { StudioError } from '../project/paths.ts';
import { print } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { LIMIT, pack } from '../render/sheet.ts';
import { distDir } from './build.ts';
import { readPage, type Page } from './page.ts';
import { withVisits, type Visit } from './visit.ts';

/** size: 'desktop', 'phone', or a window such as '1024x768'. Without one, both of the usual ones. calm: as somebody sees the page who wants no movement. */
export interface Look { size?: string; at?: string[]; calm?: boolean }
interface Spot { id: string; share?: number; name: string }                         // share: how far through the section
export interface PageShot extends Spot { size: string; png: Buffer }

function windowFor(size: string): { width: number; height: number } {
  const [, w, h] = /^(\d+)x(\d+)$/.exec(size === 'desktop' ? '1440x900' : size === 'phone' ? '390x844' : size) ?? [], width = Number(w), height = Number(h);
  if (!(width >= 320 && width <= 2560 && height >= 300 && height <= 1600)) throw new StudioError('bad-size', `There is no window "${size}". It is "desktop", "phone", or a size of 320 to 2560 by 300 to 1600 pixels, for example 1024x768.`);
  return { width, height };
}

/** Places as a part of a file name: then two calls leave two pictures that can be compared. Many become short: the first, the last, how many, and a fingerprint of all. */
export function namesOf(list: { id: string; share?: number }[]): string {
  const all = list.map(s => (s.share === undefined ? s.id : `${s.id}-${s.share}`));
  return (all.length > 3 ? [all[0], all.at(-1), all.length, print(all).slice(0, 6)] : all).map(x => `-${x}`).join('');
}

export function needBuilt(p: Project): string {
  if (!existsSync(join(distDir(p), 'index.html'))) throw new StudioError('no-build', `The page of "${p.film}" has not been built yet.`, `npx studio site ${p.film} build --ahead`);
  return distDir(p);
}

/** 'film' or 'film@0.5' */
function wanted(page: Page, text: string): Spot {
  const [id, at] = text.replace(/^#/, '').split('@') as [string, string | undefined], s = page.sections.find(x => x.id === id), share = at === undefined ? undefined : Number(at);
  if (!s) throw new StudioError('no-section', `The page has no section "${id}". It has ${page.sections.map(x => x.id).join(', ')}.`);
  if (share === undefined) return { id, name: id };
  if (!(share >= 0 && share <= 1)) throw new StudioError('no-section', `"${text}" is not possible: behind "@" stands a share between 0 and 1. ${id}@0.5 is half way through the section.`);
  const beat = s.kind === 'scenes' ? s.beats.findLastIndex(b => b.at <= share + 1e-4) : -1;
  return { id, share, name: `${id}, ${Math.round(share * 100)} %${s.kind === 'scenes' && beat >= 0 ? `, "${s.beats[beat]!.title.text}"` : ''}` };
}
/** Everything there is to see: each beat with its finished picture, where a link leads to as well, and each other section from its beginning to its end. The last 48 px of a section are only its distance to the next one. */
async function every(page: Page, v: Visit): Promise<Spot[]> {
  const out: Spot[] = [];
  for (const s of page.sections) {
    if (s.kind === 'scenes') {
      const stops = await v.page.evaluate(id => [...document.querySelectorAll(`[data-take~="${id}"] .anchor`)].map(a => +getComputedStyle(a).getPropertyValue('--stop')), s.id);
      out.push(...stops.length ? stops.map(x => wanted(page, `${s.id}@${x.toFixed(3)}`)) : [{ id: s.id, name: s.id }]); continue;
    }
    const steps = await v.page.evaluate(id => { const h = document.getElementById(id)?.getBoundingClientRect().height; return h === undefined ? -1 : Math.max(0, Math.ceil((h - 48 - innerHeight) / (innerHeight * .85))); }, s.id);
    for (let i = 0; i <= steps; i++) out.push(s.kind === 'hero' || !steps ? { id: s.id, name: s.id } : { id: s.id, share: +(i / steps).toFixed(3), name: `${s.id}, part ${i + 1} of ${steps + 1}` });
  }
  return out;
}

/** The whole page from top to bottom, cut into so many pieces that they fill one sheet side by side. Only without movement: a pinned section shows itself in one long row there, and everywhere else it would be mostly empty. */
async function whole(page: Page, v: Visit, size: string): Promise<PageShot[]> {
  await v.through(); const { width } = windowFor(size), out: PageShot[] = [];
  const { all, tops } = await v.page.evaluate(ids => {
    const top = (id: string): number => { const take = document.querySelector<HTMLElement>(`[data-take$="${id}"]`), e = take?.querySelector('.beat') ?? document.getElementById(id); return e ? e.getBoundingClientRect().top + scrollY : -1; };
    return { all: document.documentElement.scrollHeight, tops: ids.map(id => ({ id, y: top(id) })).filter(x => x.y >= 0) };
  }, page.sections.map(s => s.id)), n = Math.ceil(Math.sqrt(all / width));
  for (let i = 0; i < n; i++) {
    const from = Math.round(all / n * i), to = Math.round(all / n * (i + 1)), there = tops.filter((x, k) => x.y < to && (tops[k + 1]?.y ?? all) > from).map(x => x.id);
    out.push({ id: there[0]!, name: there.join(' + '), size, png: await v.page.screenshot({ fullPage: true, clip: { x: 0, y: from, width, height: to - from } }) });
  }
  return out;
}

export async function shootPage(p: Project, o: Look): Promise<PageShot[]> {
  const page = readPage(p), dist = needBuilt(p), asked = o.at?.map(x => wanted(page, x)), out: PageShot[] = [];
  await withVisits(dist, async open => {
    for (const size of o.size ? [o.size] : ['desktop', 'phone']) {
      const v = await open({ ...windowFor(size), calm: !!o.calm });
      if (o.calm && !asked?.length) out.push(...await whole(page, v, size));
      else for (const spot of asked?.length ? asked : await every(page, v)) {
        if (!await v.page.evaluate(id => !!document.getElementById(id), spot.id)) throw new StudioError('no-section', `The section "${spot.id}" is not in the built page. Either page.json has changed since, or it is the film and there is none yet.`, `npx studio site ${p.film} build --ahead`);
        await v.go(spot.id, spot.share); await v.page.waitForTimeout(300);          // the words change softly
        out.push({ ...spot, size, png: await v.page.screenshot() });
      }
      await v.page.context().close();
    }
  });
  return out;
}

export async function lookPage(p: Project, o: Look): Promise<{ path: string; caption: string }[]> {
  const shots = await shootPage(p, o), dir = join(p.dir, 'out', 'look'), heavy = shots.filter(s => s.png.length >= LIMIT.bytes);
  const light = heavy.length ? await pack(heavy.map(s => { const { width: w, height: h } = windowFor(s.size), k = Math.min(1, LIMIT.edge / w); return { pictures: [s.png], sheet: { w: w * k, h: h * k, places: [{ at: [0, 0, w * k, h * k] }], texts: [] } }; }), p.brand) : [];
  mkdirSync(dir, { recursive: true });
  if (!o.at?.length) for (const f of readdirSync(dir)) if (/^page-(calm-)?(desktop|phone|\d+x\d+)-[a-z]/.test(f)) rmSync(join(dir, f), { force: true });              // nobody should look at a picture from before
  return shots.map(s => {
    const { data, ext } = light[heavy.indexOf(s)] ?? { data: s.png, ext: 'png' }, { width, height } = windowFor(s.size), path = join(dir, `page-${o.calm ? 'calm-' : ''}${s.size}${namesOf([s])}.${ext}`); writeFileSync(path, data);
    return { path, caption: `${p.film}, page${o.calm ? ' without movement' : ''}, ${s.name} (window ${width} x ${height})` };
  });
}
