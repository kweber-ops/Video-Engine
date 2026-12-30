// The eye for the finished page: every section as a visitor sees it, in a large window and on a phone.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { StudioError } from '../project/paths.ts';
import { print } from '../project/print.ts';
import type { Project } from '../project/read.ts';
import { LIMIT, pack } from '../render/sheet.ts';
import { distDir } from './build.ts';
import { readPage, type Page } from './page.ts';
import { withVisits, type Visit } from './visit.ts';

export type Size = 'desktop' | 'phone';
export const SIZES: Record<Size, { width: number; height: number }> = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
interface Spot { id: string; share?: number; name: string }                         // share: how far through the section
export interface PageShot extends Spot { size: Size; png: Buffer }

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
/** Everything there is to see: each beat with its finished picture, where a link leads to as well, and each other section from its beginning to its end. */
async function every(page: Page, v: Visit): Promise<Spot[]> {
  const out: Spot[] = [];
  for (const s of page.sections) {
    if (s.kind === 'scenes') {
      const stops = await v.page.evaluate(id => [...document.querySelectorAll(`[data-take~="${id}"] .anchor`)].map(a => +getComputedStyle(a).getPropertyValue('--stop')), s.id);
      out.push(...stops.length ? stops.map(x => wanted(page, `${s.id}@${x.toFixed(3)}`)) : [{ id: s.id, name: s.id }]); continue;
    }
    const steps = await v.page.evaluate(id => { const h = document.getElementById(id)?.getBoundingClientRect().height; return h === undefined ? -1 : Math.max(0, Math.ceil((h - innerHeight) / (innerHeight * .85))); }, s.id);
    for (let i = 0; i <= steps; i++) out.push(s.kind === 'hero' || !steps ? { id: s.id, name: s.id } : { id: s.id, share: +(i / steps).toFixed(3), name: `${s.id}, part ${i + 1} of ${steps + 1}` });
  }
  return out;
}

export async function shootPage(p: Project, o: { size?: Size; at?: string[] }): Promise<PageShot[]> {
  const page = readPage(p), dist = needBuilt(p), asked = o.at?.map(x => wanted(page, x)), out: PageShot[] = [];
  await withVisits(dist, async open => {
    for (const size of o.size ? [o.size] : Object.keys(SIZES) as Size[]) {
      const v = await open(SIZES[size]);
      for (const spot of asked?.length ? asked : await every(page, v)) {
        if (!await v.page.evaluate(id => !!document.getElementById(id), spot.id)) throw new StudioError('no-section', `The section "${spot.id}" is not in the built page. Either page.json has changed since, or it is the film and there is none yet.`, `npx studio site ${p.film} build --ahead`);
        await v.go(spot.id, spot.share); await v.page.waitForTimeout(300);          // the words change softly
        out.push({ ...spot, size, png: await v.page.screenshot() });
      }
      await v.page.context().close();
    }
  });
  return out;
}

export async function lookPage(p: Project, o: { size?: Size; at?: string[] }): Promise<{ path: string; caption: string }[]> {
  const shots = await shootPage(p, o), dir = join(p.dir, 'out', 'look'), heavy = shots.filter(s => s.png.length >= LIMIT.bytes);
  const light = heavy.length ? await pack(heavy.map(s => ({ pictures: [s.png], sheet: { w: SIZES[s.size].width, h: SIZES[s.size].height, places: [{ at: [0, 0, SIZES[s.size].width, SIZES[s.size].height] }], texts: [] } })), p.brand) : [];
  mkdirSync(dir, { recursive: true });
  if (!o.at?.length) for (const f of readdirSync(dir)) if (/^page-(desktop|phone)-[a-z]/.test(f)) rmSync(join(dir, f), { force: true });              // nobody should look at a picture from before
  return shots.map(s => {
    const { data, ext } = light[heavy.indexOf(s)] ?? { data: s.png, ext: 'png' }, { width, height } = SIZES[s.size], path = join(dir, `page-${s.size}${namesOf([s])}.${ext}`); writeFileSync(path, data);
    return { path, caption: `${p.film}, page, ${s.name} (window ${width} x ${height})` };
  });
}
