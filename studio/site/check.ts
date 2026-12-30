// Eight checks of the finished page, opened as a visitor opens it. Every finding names the place, what was measured and the smallest change that helps.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Seen } from '../engine/seen.ts';
import { SIZE } from '../engine/types.ts';
import { pagePrint } from '../project/approve.ts';
import { replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { toText } from '../project/json.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { changedSince } from './build.ts';
import type { Frame, For, Take, Win } from './data.ts';
import { withDrawing, type Draw } from './draw.ts';
import { leftAt, onPage, secondIn, solid, type Box, type Thing } from './geometry.ts';
import { needBuilt } from './look.ts';
import { pageProblems, readPage, textsOf, type Page } from './page.ts';
import { withVisits, type Open, type Visit } from './visit.ts';

export type PageCheckId = 'facts' | 'links' | 'calm' | 'order' | 'narrow' | 'cover' | 'access' | 'weight';
export interface PageCheck { id: PageCheckId; name: string; state: 'ok' | 'bad' | 'open'; found: string; items: { where?: string; text: string; fix: string }[] }
type Item = PageCheck['items'][number];
/** open: something is still missing that nobody here can add, and items says what. */
interface Found { found: string; items: Item[]; open?: boolean }
/** What a check has found, as a picture of the window in which it was found. */
export interface Fault { name: string; png: Buffer; tall: boolean }
interface Case { p: Project; page: Page; dist: string; at(size: keyof typeof WINDOWS): Promise<Visit>; draw(use: (d: Draw) => Promise<void>): Promise<void>; show(v: Visit, name: string): Promise<void> }

const WINDOWS = { large: { width: 1920, height: 1080 }, desktop: { width: 1440, height: 900, late: 1500 }, small: { width: 1024, height: 768 }, low: { width: 1366, height: 600 }, flat: { width: 844, height: 390 }, phone: { width: 390, height: 844, late: 1500 }, narrow: { width: 360, height: 640 }, tiny: { width: 320, height: 640 } };
/** wake: the lines that wake up a part with state as soon as it is in sight. They stand in the page itself, React comes later. */
const LIMITS = { shift: .1, script: 6 * 1024, wake: 6 * 1024, pictures: 400 * 1024, over: 6, button: 44, link: 24 };
const kb = (n: number): string => `${Math.round(n / 1024 * 10) / 10} KB`, short = (s: string): string => (s.length > 60 ? `${s.slice(0, 59)}…` : s), windowOf = (v: Visit): string => { const { width, height } = v.page.viewportSize()!; return `${width} x ${height}`; };
const section = (id: string | null | undefined): { where?: string } => (id ? { where: `section "${id}"` } : {});
/** Runs in the page: the section an element belongs to. */
const NEAR = `(e) => { const s = e.closest('[data-take]'); return s ? s.dataset.take.split(' ').at(e.closest('.claim') ? 0 : -1) : e.closest('[id]:not(#inhalt)')?.id ?? null; }`;

/** The stages of the page, with the numbers that the page itself works with. */
interface Stage { ids: string[]; film: NonNullable<Take['film']> & { frame: For<Frame> }; claim: boolean; beats: { at: number; title: string; alone: boolean }[] }
const stagesOf = (v: Visit): Promise<Stage[]> => v.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-film]')].map(t => ({
  ids: t.dataset.take!.split(' '), film: JSON.parse(t.dataset.film!), claim: !!t.querySelector('.claim'), beats: [...t.querySelectorAll<HTMLElement>('.beat')].map(b => ({ at: +b.dataset.at!, title: b.querySelector('h2')!.textContent!, alone: b.matches('.alone') })),
})));

interface Word { text: string; claim: boolean; note: boolean; box: Box }
/** Words that lie on something of the film, at the moment when they do so the most. */
interface Hit { by: number; over: [number, number]; word: Word; thing: Thing; beat: number; share: number; y: number; w: number; h: number }
/** What a reader can read on this stage right now, measured from its top left corner, and how far they are. */
const readNow = (v: Visit, id: string): Promise<{ words: Word[]; w: number; h: number; y: number; share: number }> => v.page.evaluate(x => {
  const take = document.querySelector<HTMLElement>(`[data-take~="${x}"]`)!, stage = take.querySelector<HTMLElement>('.stage')!, travel = take.querySelector<HTMLElement>('.travel'), s = stage.getBoundingClientRect(), lead = parseFloat(getComputedStyle(take).getPropertyValue('--lead')) || 0;
  const words = [...take.querySelectorAll<HTMLElement>('.claim > :not(.actions), .claim .actions > *, .now .words > *, .now .note'), ...(take.querySelector('.claim') ? document.querySelectorAll<HTMLElement>('.top a') : [])].filter(e => e.checkVisibility()).flatMap(e => {
    const range = document.createRange(); range.selectNodeContents(e);
    return [...(e.matches('.button') ? [e.getBoundingClientRect()] : range.getClientRects())].filter(b => b.bottom > 0 && b.top < innerHeight).map(b => ({ text: e.textContent!.trim(), claim: !!e.closest('.claim, .top'), note: e.matches('.note'), box: [b.left - s.left, b.top - s.top, b.right - s.left, b.bottom - s.top] as Box }));
  });
  return { words, w: stage.offsetWidth, h: take.querySelector<HTMLElement>('.frame')!.offsetHeight, y: scrollY, share: travel ? Math.min(1, Math.max(0, (stage.offsetHeight - travel.getBoundingClientRect().top - lead) / (travel.offsetHeight - lead))) : 0 };
}, id);
/** How much two boxes have in common, if a person would call it lying on each other. */
const common = (a: Box, b: Box): [number, number] | null => { const x = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), y = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return x > LIMITS.over && y > LIMITS.over ? [x, y] : null; };

// ---- the eight

const CHECKS: Record<PageCheckId, { name: string; run(c: Case): Promise<Found> }> = {
  facts: { name: 'Every text names its fact and stands in the page', async run({ p, page, at }) {
    const items = pageProblems(p, page).filter(x => x.level === 'stop' && x.code !== 'link-dead').map((x): Item => ({ ...(x.where ? { where: x.where } : {}), text: x.text, fix: `Correct it in projects/${p.film}/${/^site\//.test(x.where ?? '') ? x.where!.replace(/:.*$/, '') : 'page.json'}` })), texts = textsOf(page), free = texts.filter(x => x.fact === 'none'), long = p.script.scenes.at(-1)!.to;
    // A number is always a claim. Only the length of the film can be seen by everybody.
    for (const x of free) for (const [n] of x.text.matchAll(/\d[\d.,]*/g)) if (Math.round(long) !== Number(n)) items.push({ ...section(x.section), text: `"${short(x.text)}" holds the number ${n}, but says that it claims nothing.`, fix: `Name the fact that proves ${n}, or leave the number out` });
    // The page as it comes from the web host, before any script. A part that takes its props in another shape than page.json gives them shows an empty line there, and nothing else tells.
    const v = await at('desktop'), there = await v.page.evaluate(async () => { const main = new DOMParser().parseFromString(await (await fetch(location.href)).text(), 'text/html').querySelector('main')!; return { ids: [...main.querySelectorAll('[id]')].map(e => e.id), text: [main.textContent, ...[...main.querySelectorAll('*')].flatMap(e => ['aria-label', 'alt', 'title', 'placeholder'].map(a => e.getAttribute(a) ?? ''))].join('\n').replace(/\s+/g, ' ') }; });
    // As long as there is no finished film, its section is left out, and the links to it as well.
    const out = new Set(page.sections.flatMap(s => ('actions' in s ? s.actions ?? [] : []).filter(a => a.to.startsWith('#') && !there.ids.includes(a.to.slice(1))).map(a => a.label.text)));
    for (const x of texts) if (x.section && there.ids.includes(x.section) && !out.has(x.text) && !there.text.includes(x.text.replace(/\s+/g, ' ').trim())) {
      const s = page.sections.find(y => y.id === x.section)!; items.push({ ...section(x.section), text: `"${short(x.text)}" stands in page.json, but nobody can read it on the page.`, fix: s.kind === 'part' ? `Look into site/parts/${s.part}.tsx: a text comes in as a plain string, under the name it has in "props", and it has to be there before anybody clicks` : `Build the page again: npx studio site ${p.film} build --ahead` });
    }
    return { found: `${texts.length} texts, ${texts.length - free.length} with a fact, ${free.length} that claim nothing`, items };
  } },

  links: { name: 'Every link leads somewhere', async run({ p, page, dist, at }) {
    const v = await at('desktop'), items: Item[] = [], out = new Set<string>(); let n = 0;
    for (const file of ['', 'lizenzen/']) {
      const tab = file ? await v.page.context().newPage() : v.page; if (file) await tab.goto(v.url + file);
      const list = await tab.evaluate(near => { const of = eval(near) as (e: Element) => string | null; return [...document.querySelectorAll('a')].map(a => ({ href: a.getAttribute('href') ?? '', full: a.href, name: (a.getAttribute('aria-label') ?? a.textContent ?? '').trim(), near: of(a) })); }, NEAR); n += list.length;
      const anchors = new Set(await tab.evaluate(() => [...document.querySelectorAll('[id]')].map(e => e.id)));
      for (const a of list) {
        const where = file ? { where: 'page "Lizenzen"' } : section(a.near), name = `"${short(a.name || a.href)}"`, fix = 'Correct the address, or take the link out';
        if (!a.href) items.push({ ...where, text: `The link ${name} has no address.`, fix });
        else if (/^(https:|mailto:|tel:)/.test(a.href)) out.add(a.href);
        else if (a.full.startsWith(v.url)) {
          const [path, hash] = a.full.slice(v.url.length).split('#') as [string, string?], target = join(dist, decodeURIComponent(path));
          if (!(existsSync(path && !path.endsWith('/') ? target : join(target, 'index.html')))) items.push({ ...where, text: `${name} leads to ${a.href}, and there is no such file in the page.`, fix });
          else if (hash && path === file && !anchors.has(hash)) items.push({ ...where, text: `${name} leads to #${hash}, and there is no such section.`, fix });
        } else items.push({ ...where, text: `${name} leads to "${a.href}". From another folder this goes nowhere.`, fix: 'Begin the address with https://, or with # for a section of this page' });
      }
      if (file) await tab.close();
    }
    for (const x of pageProblems(p, page)) if (x.code === 'link-sample') items.push({ ...(x.where ? { where: x.where.replace(/^page\.json, /, '') } : {}), text: x.text, fix: `Write your own address there in projects/${p.film}/page.json, and as "ctaUrl" into the brand kit` });
    const law = pageProblems(p, page).filter(x => x.code === 'legal-missing').map((x): Item => ({ text: x.text, fix: `"legal": [${(page.lang === 'de' ? ['Impressum', 'Datenschutz'] : ['Legal notice', 'Privacy']).map(l => `{ "label": "${l}", "to": "https://…" }`).join(', ')}] in projects/${p.film}/page.json` }));
    return { found: `${n} links${out.size ? `, ${out.size} of them to other addresses that nobody has tried here: ${[...out].join(', ')}` : ''}`, items: [...items, ...law], open: !items.length && law.length > 0 };
  } },

  calm: { name: 'Nothing jumps and nothing moves by itself', async run({ at }) {
    const items: Item[] = [], found: string[] = [];
    for (const size of ['desktop', 'phone'] as const) {
      const v = await at(size), { shift, moved } = await v.vitals(); found.push(`${shift.toFixed(3)} (${windowOf(v)})`);
      if (shift >= LIMITS.shift) items.push({ text: `In a window of ${windowOf(v)} the page jumps while it loads: ${shift.toFixed(2)}, at most ${LIMITS.shift} is good. It moves ${moved.slice(0, 4).map(x => `"${x}"`).join(', ') || 'a picture'}.`, fix: 'Give every picture its width and height, and put nothing above a text that is already there' });
    }
    const v = await at('desktop'), restless = await v.page.evaluate(near => { const of = eval(near) as (e: Element) => string | null; return document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations === Infinity).flatMap(a => { const e = (a.effect as KeyframeEffect).target; return e ? [{ id: of(e), text: (e.textContent ?? '').trim().slice(0, 50) || e.tagName.toLowerCase() }] : []; }); }, NEAR);
    for (const x of restless) items.push({ ...section(x.id), text: `"${x.text}" moves all the time.`, fix: 'Take the animation out of the part: only the first scene plays by itself, and only once' });
    return { found: `shift with typefaces that come 1.5 s late: ${found.join(', ')}; at most ${LIMITS.shift}`, items };
  } },

  order: { name: 'Headlines and beats stand in order, the film runs both ways', async run({ page, at }) {
    const v = await at('desktop'), items: Item[] = [];
    const heads = await v.page.evaluate(near => { const of = eval(near) as (e: Element) => string | null; return [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(h => ({ level: +h.tagName[1]!, text: h.textContent!.trim(), id: of(h) })); }, NEAR), first = heads.filter(h => h.level === 1);
    if (first.length !== 1) items.push({ text: `The page has ${first.length} main headlines (h1)${first.length ? `: ${first.map(h => `"${short(h.text)}"`).join(', ')}` : ''}. It needs exactly one.`, fix: 'Only the hero has an h1. In a part write h2 for its headline' });
    heads.forEach((h, i) => { if (i && h.level > heads[i - 1]!.level + 1) items.push({ ...section(h.id), text: `"${short(h.text)}" is a headline of level ${h.level} right after one of level ${heads[i - 1]!.level}. Whoever hears the page looks for the one in between.`, fix: `Write h${heads[i - 1]!.level + 1} for it` }); });
    const there = await v.page.evaluate(ids => ids.map(id => document.getElementById(id)?.getBoundingClientRect().top ?? null), page.sections.map(s => s.id)); let top = -Infinity;
    page.sections.forEach((s, i) => { const y = there[i]!; if (y === null) { if (s.kind !== 'film') items.push({ ...section(s.id), text: 'The section stands in page.json but not in the page.', fix: 'Build the page again. If it is a part, it has to put the id it gets on its outer element' }); } else if (y < top) items.push({ ...section(s.id), text: 'The section stands above the one before it.', fix: 'Build the page again' }); else top = y; });

    const stages = (await stagesOf(v)).filter(t => t.beats.length), shown = (id: string): Promise<string> => v.page.evaluate(x => document.querySelector<HTMLCanvasElement>(`[data-take~="${x}"] canvas`)!.toDataURL(), id);
    for (const t of stages) {
      const id = t.ids.at(-1)!; await v.go(id, .2); await v.go(id, .43); const down = await shown(id); await v.go(id, .9); await v.go(id, .43);
      if (await shown(id) !== down) items.push({ ...section(id), text: 'At 43 % the film shows another picture when the reader comes from below than when they come from above.', fix: 'A scene remembers something between two pictures. It has to work out everything from its second' });
      for (const [i, b] of t.beats.entries()) { await v.go(id, (b.at + (t.beats[i + 1]?.at ?? 1)) / 2); const now = await v.page.evaluate(x => document.querySelector(`[data-take~="${x}"] .now h2`)?.textContent ?? '', id); if (now !== b.title) items.push({ ...section(id), text: `In the middle of beat ${i + 1} the page shows ${now ? `"${short(now)}"` : 'no words'} instead of "${short(b.title)}".`, fix: 'Give the beat more room: a larger distance to the next "at", or more "screens"' }); }
    }
    return { found: `${heads.length} headlines, ${stages.length} pinned ${stages.length === 1 ? 'stage' : 'stages'} with ${stages.reduce((n, t) => n + t.beats.length, 0)} beats`, items };
  } },

  narrow: { name: 'Fits into every window', async run({ at, show }) {
    const items: Item[] = [], found: string[] = [];
    for (const size of ['tiny', 'narrow', 'phone', 'flat', 'small', 'desktop', 'large'] as const) {
      const v = await at(size); await v.through();
      const r = await v.page.evaluate(([near, button, link]) => {
        const of = eval(near) as (e: Element) => string | null, wide = innerWidth, over: { id: string | null; text: string; by: number }[] = [], broken: { id: string | null; word: string; w: number; room: number }[] = [], small: { id: string | null; text: string; h: number; w: number; min: number }[] = [];
        const hidden = (e: Element): boolean => { for (let x: Element | null = e; x && !x.matches('.page'); x = x.parentElement) { const s = getComputedStyle(x), b = x.getBoundingClientRect(); if ((s.overflowX !== 'visible' && b.right <= wide + 1 && b.left >= -1) || (b.width <= 1 && b.height <= 1)) return true; } return false; };
        const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = texts.nextNode(); n; n = texts.nextNode()) {
          const e = n.parentElement!; if (!n.textContent!.trim() || !e.checkVisibility() || hidden(e)) continue;
          const range = document.createRange(); range.selectNodeContents(n); const by = Math.max(...[...range.getClientRects()].map(b => Math.max(b.right - wide, -b.left)), e.getBoundingClientRect().right - wide);
          if (by > 1) over.push({ id: of(e), text: n.textContent!.trim(), by: Math.round(by) });
        }
        // A word that is wider than its room gets broken somewhere, even right before its full stop. Without that emergency it sticks out, and can be measured.
        const strict = document.createElement('style'); strict.textContent = '* { overflow-wrap: normal !important; word-break: normal !important; }'; document.head.append(strict); texts.currentNode = document.body;
        for (let n = texts.nextNode(); n; n = texts.nextNode()) {
          let e = n.parentElement!; if (!n.textContent!.trim() || !e.checkVisibility() || hidden(e)) continue;
          while (getComputedStyle(e).display === 'inline') e = e.parentElement!;
          const s = getComputedStyle(e), b = e.getBoundingClientRect(), left = b.left + parseFloat(s.paddingLeft), room = b.right - parseFloat(s.paddingRight) - left, range = document.createRange();
          for (const m of n.textContent!.matchAll(/\S+/g)) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const w = Math.max(...[...range.getClientRects()].map(r => r.right)) - left; if (w > room + .05) broken.push({ id: of(e), word: m[0], w: Math.ceil(w), room: Math.floor(room) }); }
        }
        strict.remove();
        for (const e of document.querySelectorAll('a, button, summary, input, select, textarea')) {
          const b = e.getBoundingClientRect(), min = e.matches('button, .button, input, select, textarea') ? button : link; if (!b.width || !e.checkVisibility() || e.matches('.skip')) continue;
          if (Math.round(b.height) < min) small.push({ id: of(e), text: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim(), h: Math.round(b.height), w: Math.round(b.width), min });
        }
        return { over, small, broken, wide: document.documentElement.scrollWidth };
      }, [NEAR, LIMITS.button, LIMITS.link] as const);
      const { width } = v.page.viewportSize()!; found.push(`${width}`);
      for (const x of r.over) items.push({ ...section(x.id), text: `In a window of ${width} px "${short(x.text)}" sticks out by ${x.by} px.`, fix: 'Let the text wrap: no fixed width, and "min-w-0" in a grid or flex row' });
      if (!r.over.length && r.wide > width) items.push({ text: `At ${width} px the page can be moved sideways: it is ${r.wide} px wide.`, fix: 'Something without text is too wide, mostly a picture. Give it "max-w-full"' });
      for (const x of r.broken) items.push({ ...section(x.id), text: `In a window of ${windowOf(v)} the word "${x.word}" is ${x.w} px wide and has only ${x.room} px, so it is broken apart.`, fix: 'Take a shorter word. Or give it room: move the film away from the words with "place", "to", or make it smaller with "zoom"' });
      for (const x of r.small) items.push({ ...section(x.id), text: `At ${width} px "${short(x.text)}" is ${x.h} px high, a finger needs ${x.min}.`, fix: `Give it "min-h-[${x.min}px]"` });
      for (const id of new Set([...r.over, ...r.broken, ...r.small].map(x => x.id))) if (id) { await v.go(id); await show(v, `${id}, ${windowOf(v)}`); }
    }
    return { found: `windows of ${found.join(', ')} px, targets at least ${LIMITS.link} px high and buttons ${LIMITS.button} px`, items: unique(items) };
  } },

  cover: { name: 'Text and film do not cover each other, and nothing is cut off', async run({ p, page, at, draw, show }) {
    // The usual windows, a small laptop whose browser takes a quarter of the screen, and a phone that lies on its side.
    const items: Item[] = [], film = filmFor(p, page.lang), sizes = ['desktop', 'small', 'low', 'flat', 'phone'] as const; let seen = 0;
    await draw(async d => {
      for (const size of sizes) {
        const v = await at(size), win: Win = size === 'phone' ? 'tall' : 'wide', window = `In a window of ${windowOf(v)}`;
        for (const t of await stagesOf(v)) {
          const { format, place } = t.film.frame[win], id = t.ids.at(-1)!, hits = new Map<string, Hit>();
          const where = (beat: number, claim: boolean): { where?: string } => (claim || beat < 0 ? section(t.ids[0]) : { where: `section "${id}", beat ${beat + 1} "${t.beats[beat]?.title ?? ''}"` });
          /** What the film shows when the reader is this far, in pixels of the window. */
          const seenAt = (share: number): Promise<Seen> => d.see(format, secondIn(film, t.film.scenes, Math.min(leftAt(t.film, share), t.film.all - 1e-3)));
          const things = (now: Seen, w: number, h: number): Thing[] => { const to = onPage(format, place, w, h); return solid(film, now, true).map(x => ({ ...x, box: to(x.box) })); };
          /** A pinned stage never moves, so what lies outside of the window there cannot be reached. What the film itself lets run out of its picture is meant like that. */
          const outside = (beat: number, still: Thing[], w: number, h: number): void => {
            for (const { name, box } of still) {
              const [l, top, r, b] = onPage(format, place, w, h)(box); if (box[0] < 0 || box[1] < 0 || box[2] > SIZE[format].w || box[3] > SIZE[format].h) continue;
              const [by, edge, x, y] = ([[-l, 'left', 1, 0], [-top, 'upper', 0, 1], [r - w, 'right', -1, 0], [b - h, 'lower', 0, -1]] as const).reduce((a, c) => (c[0] > a[0] ? c : a)); if (by <= LIMITS.over) continue;
              const text = `${window} the ${edge} edge cuts off "${name}", by ${Math.round(by)} px.`; if (!items.some(i => i.text === text)) items.push({ ...where(beat, false), text, fix: `Move the film: "place", "${format}", "to": [${[place.to[0] + x * (by + 16) / w, place.to[1] + y * (by + 16) / h].map(n => +n.toFixed(2)).join(', ')}] instead of [${place.to.join(', ')}]. Or make it smaller: "zoom": ${+(place.zoom * .9).toFixed(2)}` });
            }
          };
          const compare = async (): Promise<void> => {
            const { words, w, h, y, share } = await readNow(v, id), now = await seenAt(share), list = things(now, w, h), still = solid(film, now), beat = t.beats.findLastIndex(b => b.at <= share + 1e-4); seen++; outside(beat, still, w, h);
            for (const word of words) {
              const low = Math.round(word.box[3] - h), cut = { ...where(beat, false), text: `${window} "${short(word.text)}" is cut off at the bottom, by ${low} px.`, fix: 'Shorten the text of this beat' };
              if (!word.claim && low > 1 && !items.some(x => x.text === cut.text)) items.push(cut);
              // The small note at the edge may be passed on the way. Headlines and sentences may not.
              for (const thing of word.note ? list.filter(x => still.some(y => y.id === x.id)) : list) { const over = common(word.box, thing.box), key = `${word.claim ? 'claim' : beat} ${thing.id}`; if (over && over[0] * over[1] > (hits.get(key)?.by ?? 0)) hits.set(key, { by: over[0] * over[1], over, word, thing, beat, share, y, w, h }); }
            }
          };
          if (t.claim) { await v.go(t.ids[0]!); for (let y = 0, end = v.page.viewportSize()!.height; y < end; y += Math.round(end / 9)) { await v.to(y); await compare(); } }
          for (const [i, b] of t.beats.entries()) for (const k of [.04, .35, .66, .97]) { await v.go(id, b.at + ((t.beats[i + 1]?.at ?? 1) - b.at) * k); await compare(); }

          for (const { word, thing, beat, share, y, over, w, h } of hits.values()) {
            // The film moves to the side that is nearer. "to" is a share of the window.
            const under = (word.box[3] - thing.box[1] + 16) / h, aside = (word.box[2] - thing.box[0] + 24) / w, to = (under < aside ? [place.to[0], place.to[1] + under] : [place.to[0] + aside, place.to[1]]).map(n => +n.toFixed(2));
            let fix = `Move the film: "place", "${format}", "to": [${to.join(', ')}] instead of [${place.to.join(', ')}]. Or shorten the text`;
            // Often it is not the place but the moment: the thing comes too early for these words, or leaves too late.
            const b = word.claim ? undefined : t.beats[beat], own = page.sections.find(s => s.id === id)!;
            if (b?.alone && own.kind === 'scenes') fix = `The film waits at its first picture until the next beat begins, so on a page this picture has to be empty. It is the beginning of scene ${own.scenes[0]}: in scenes/${own.scenes[0]}.js let "${thing.name}" come in a little later if (k.mode === 'page'). In the film with sound it can stand there from the start`;
            else if (b) {
              const next = t.beats[beat + 1]?.at, end = next ?? 1, when = (i: number): number => b.at + (end - b.at) * i / 20, free: boolean[] = []; for (let i = 0; i <= 20; i++) free.push(!things(await seenAt(when(i)), w, h).some(x => x.id === thing.id && common(word.box, x.box)));
              const from = free.lastIndexOf(false) + 1, until = free.indexOf(false) - 1;
              if (from > 0 && from <= 14) fix = `Let this beat begin at ${when(from).toFixed(2)} instead of ${b.at}`;
              else if (until >= 6 && next !== undefined) fix = `Let the next beat begin at ${when(until).toFixed(2)} instead of ${next}`;
              if (!beat && !b.at && next !== undefined && !things(await seenAt(0), w, h).length) fix = 'Write "alone": true into this beat. Then the film waits at its empty first picture until the next beat begins';
            }
            items.push({ ...where(beat, word.claim), text: `${window}${t.beats.length ? `, at ${Math.round(share * 100)} %,` : ''} "${short(word.text)}" lies on "${thing.name}", ${over.map(Math.round).join(' x ')} px.`, fix });
            await v.to(y); await v.page.waitForTimeout(250); await show(v, `${id}, ${Math.round(share * 100)} %, ${windowOf(v)}`);
          }
        }
      }
    });
    return { found: `${seen} positions compared, in windows of ${sizes.map(s => `${WINDOWS[s].width} x ${WINDOWS[s].height}`).join(', ')}`, items };
  } },

  access: { name: 'Everybody can read it', async run({ page, at }) {
    const items: Item[] = []; let least = 99, n = 0;
    for (const size of ['desktop', 'phone'] as const) {
      const v = await at(size); await v.through();
      const spots: [string, number | undefined][] = [[page.sections[0]!.id, undefined], ...(await stagesOf(v)).flatMap(t => t.beats.map((b, i): [string, number] => [t.ids.at(-1)!, b.at + ((t.beats[i + 1]?.at ?? 1) - b.at) * .9]))];
      const plain = await v.page.evaluate(([near, refused]) => {
        const of = eval(near) as (e: Element) => string | null, bad: { id: string | null; text: string; fix: string }[] = [], name = (e: Element): string => (e.getAttribute('aria-label') ?? (e.textContent!.trim() || e.querySelector('img')?.alt || '')).trim();
        for (const i of document.images) { const src = (i.currentSrc || i.src).split('/').at(-1)!; if (!i.hasAttribute('alt')) bad.push({ id: of(i), text: `The picture ${src} has no description.`, fix: 'Write what can be seen into "alt", or alt="" if the text beside it says the same' }); if (i.complete && !i.naturalWidth && !refused.includes(i.currentSrc || i.src)) bad.push({ id: of(i), text: `The picture ${src} does not appear: it is missing or broken.`, fix: 'Build the page again, or correct its address' }); }
        for (const e of document.querySelectorAll('a, button')) if (!name(e)) bad.push({ id: of(e), text: `A ${e.tagName === 'A' ? 'link' : 'button'} has no name.`, fix: 'Give it a text, or an "aria-label" from page.json' });
        for (const e of document.querySelectorAll('input, select, textarea')) if (!(e as HTMLInputElement).labels?.length && !e.getAttribute('aria-label')) bad.push({ id: of(e), text: 'An input field has no label.', fix: 'Give it a <label>' });
        const ids = [...document.querySelectorAll('[id]')].map(e => e.id); for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) < i))) bad.push({ id, text: `The id "${id}" is there twice, so links and screen readers find the wrong one.`, fix: 'Build it from the id that the part gets, for example `${id}-title`' });
        if (!document.documentElement.lang) bad.push({ id: null, text: 'The page does not say its language.', fix: 'Build the page again' });
        return bad;
      }, [NEAR, v.refused] as const);
      for (const { id, ...x } of plain) items.push({ ...section(id), ...x });
      for (const [i, [id, share]] of spots.entries()) {
        await v.go(id, share); await v.page.waitForTimeout(250);
        const texts = await v.page.evaluate(contrastIn, { near: NEAR, all: !i });
        for (const x of texts) { n++; least = Math.min(least, x.ratio); if (x.ratio < x.min) items.push({ ...section(x.id), text: `"${short(x.text)}" has a contrast of ${x.ratio.toFixed(1)}:1 (${x.color} on ${x.ground}), it needs ${x.min}:1.`, fix: page.sections.some(s => s.id === x.id && (s.kind === 'hero' || s.kind === 'scenes')) ? 'All words on one stage are either dark or light. Where the film changes from light to dark, begin a new section of the kind "scenes"' : x.min > 3 ? 'Take text-foreground or text-muted-foreground, or make the text larger' : 'Take text-foreground' }); }
      }
    }
    return { found: `${n} texts measured, the weakest contrast is ${least.toFixed(1)}:1`, items: unique(items) };
  } },

  weight: { name: 'Light at the start', async run({ p, at }) {
    const items: Item[] = [], found: string[] = [], strange = new Set<string>();
    for (const size of ['desktop', 'phone'] as const) {
      const v = await at(size), start = v.requests.filter(x => x.at <= v.loaded), of = (type: string): number => start.filter(x => x.type === type).reduce((n, x) => n + x.bytes, 0), js = of('script') + v.inline, pictures = of('image'), light = LIMITS.script + (await v.page.locator('astro-island').count() ? LIMITS.wake : 0);
      const most = (type: string): string => start.filter(x => x.type === type).sort((a, b) => b.bytes - a.bytes).slice(0, 3).map(x => `${x.url.split('/').at(-1)} ${kb(x.bytes)}`).join(', ');
      found.push(`${windowOf(v)}: ${kb(js)} of JavaScript, ${kb(pictures)} of pictures, ${kb(start.reduce((n, x) => n + x.bytes, 0))} in all`);
      if (js > light) items.push({ text: `In a window of ${windowOf(v)} ${kb(js)} of JavaScript load before anything can be read, at most ${kb(light)} is good: ${most('script')}.`, fix: 'A part that reacts to the reader brings React along. Take <details> or CSS for it, or put it further down' });
      if (pictures > LIMITS.pictures) items.push({ text: `In a window of ${windowOf(v)} ${kb(pictures)} of pictures load at once, at most ${kb(LIMITS.pictures)} is good: ${most('image')}.`, fix: 'Write loading="lazy" on the pictures of the parts' });
      const refused = await v.page.evaluate(([near, list]) => { const of = eval(near) as (e: Element) => string | null, all = [...document.querySelectorAll('body *')]; return list.map(address => { const e = all.findLast(x => [...x.attributes].some(a => a.value.includes(address))); return { address, id: e ? of(e) : null }; }); }, [NEAR, v.refused.filter(x => !strange.has(x))] as const);
      for (const { address, id } of refused) { strange.add(address); items.push({ ...section(id), text: `The page wants to load ${address}, and the browser refuses it. The page loads nothing from other servers: that keeps it fast, and nobody else learns who reads it.`, fix: `Take it out of the part. If it is a picture you may use, put the file into projects/${p.film}/assets/, enter it in assets.json there, and write "asset:<name>" into the props` }); }
    }
    return { found: `${found.join('; ')}; ${strange.size ? `${strange.size} ${strange.size === 1 ? 'address' : 'addresses'} on other servers` : 'nothing from other servers'}`, items };
  } },
};

/** Runs in the page: how well each visible text stands out. On the film the pixels around the text count, everywhere else the colour behind it. */
function contrastIn({ near, all }: { near: string; all: boolean }): { id: string | null; text: string; ratio: number; min: number; color: string; ground: string }[] {
  type RGB = [number, number, number];
  const of = eval(near) as (e: Element) => string | null, c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; c.canvas.width = c.canvas.height = 1;
  const rgba = (css: string): [...RGB, number] => { c.clearRect(0, 0, 1, 1); c.fillStyle = css; c.fillRect(0, 0, 1, 1); const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data; return [r!, g!, b!, a! / 255]; };
  const light = (x: RGB): number => { const [r, g, b] = x.map(v => { const s = v / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }); return .2126 * r! + .7152 * g! + .0722 * b!; }, apart = (a: RGB, b: RGB): number => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05), hex = (x: RGB): string => `#${x.map(v => v.toString(16).padStart(2, '0')).join('')}`;
  const out: ReturnType<typeof contrastIn> = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement!, text = n.textContent!.trim(), stage = e.closest('.take')?.querySelector<HTMLElement>('.stage'), s = getComputedStyle(e), b = e.getBoundingClientRect(); if (!text || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || b.width <= 1 || e.closest('.skip, noscript, script, style')) continue;
    let ground: RGB[] = []; for (let x: Element | null = e; x && !ground.length; x = x.parentElement) { if (stage && x.matches('.take')) break; const [r, g, l, a] = rgba(getComputedStyle(x).backgroundColor); if (a > .95) ground = [[r, g, l]]; }
    if (stage && !ground.length) {
      const f = stage.querySelector('canvas')!, sr = stage.getBoundingClientRect(), k = f.width / sr.width; if (!stage.matches('.on') || b.bottom < 0 || b.top > innerHeight) continue;
      const x = Math.max(0, (b.left - sr.left) * k), y = Math.max(0, (b.top - sr.top) * k), w = Math.min(f.width - x, b.width * k), h = Math.min(f.height - y, b.height * k); if (w < 1 || h < 1) continue;
      const d = f.getContext('2d')!.getImageData(x, y, w, h).data; for (let i = 0; i < d.length; i += 4 * Math.max(1, Math.floor(d.length / 1600))) ground.push([d[i]!, d[i + 1]!, d[i + 2]!]);
    } else if (!all) continue;                                                      // it was measured before
    const [r, g, l] = rgba(s.color), color: RGB = [r, g, l], sorted = (ground.length ? ground : [[255, 255, 255] as RGB]).map(x => ({ x, r: apart(color, x) })).sort((a, z) => a.r - z.r), worst = sorted[Math.floor(sorted.length * .05)]!, px = parseFloat(s.fontSize);
    out.push({ id: of(e), text, ratio: worst.r, min: px >= 24 || (px >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5, color: hex(color), ground: hex(worst.x) });
  }
  return out;
}
const unique = (items: Item[]): Item[] => [...new Map(items.map(x => [`${x.where} ${x.text}`, x])).values()];

/** Writes out/page.checks.json, which the approval of the page asks for. `only` is for trying one of them and writes nothing.
 *  A page that is older than its page.json or its film is not checked: it may still say what somebody has taken out, and show what is no longer there. */
export async function checkPage(p: Project, o: { only?: PageCheckId[]; say?(line: string): void; fault?(x: Fault): void } = {}): Promise<PageCheck[]> {
  const dist = needBuilt(p), page = readPage(p), old = await changedSince(p); if (old) throw new StudioError('page-old', old, `npx studio site ${p.film} build`);
  const { print } = await pagePrint(p), list: PageCheck[] = [], shown = new Set<string>();
  const show = async (v: Visit, name: string): Promise<void> => { if (!o.fault || shown.size > 7 || shown.has(name)) return; shown.add(name); o.fault({ name, png: await v.page.screenshot(), tall: v.page.viewportSize()!.width < 700 }); };
  await withVisits(dist, async (open: Open) => {
    const visits = new Map<string, Promise<Visit>>(), at = (size: keyof typeof WINDOWS): Promise<Visit> => {
      // Once all typefaces are there and everything was in sight, the first visit knows how calm the page is.
      if (!visits.has(size)) visits.set(size, open(WINDOWS[size]).then(async v => { if ('late' in WINDOWS[size]) { await v.page.waitForTimeout(1800); await v.through(); } return v; }));
      return visits.get(size)!;
    };
    for (const id of o.only ?? Object.keys(CHECKS) as PageCheckId[]) {
      const { name, run } = CHECKS[id]; o.say?.(`${name}.`);
      const { found, items, open } = await run({ p, page, dist, at, show, draw: use => withDrawing(p, filmFor(p, page.lang), use) });
      list.push({ id, name, state: open ? 'open' : items.length ? 'bad' : 'ok', found, items });
    }
  });
  if (!o.only) { mkdirSync(join(p.dir, 'out'), { recursive: true }); await replaceFiles([[join(p.dir, 'out', 'page.checks.json'), toText({ print, checks: list })]]); }
  return list;
}
