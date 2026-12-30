// The first page of a new film, made of what is known already: its scenes, the lines that are spoken, the facts and the brand kit.
import { existsSync } from 'node:fs';
import { SIZE, type Fact, type Film, type Format, type Lang } from '../engine/types.ts';
import { brandFile, leftOver, sampleIn } from '../project/brand.ts';
import { replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { readJson, toText } from '../project/json.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { drafts } from '../render/export.ts';
import { withDrawing, type Draw } from './draw.ts';
import { largest, solid, type Box } from './geometry.ts';
import { pageFile, pageProblems, textsOf, type Page, type Placing, type Section, type Words } from './page.ts';
import { formatIn, isDark } from './prepare.ts';

const FORMATS = Object.keys(SIZE) as Format[], none = (text: string): Words => ({ text, fact: 'none' });
const SAYS = {
  de: { from: 'Aus dem Film', shows: 'Der Film zeigt', then: ' nacheinander', how: 'So funktioniert es', film: 'Der Film', whole: 'Der ganze Film', more: 'Gut zu wissen', ids: { how: 'ablauf', one: 'satz', more: 'mehr', end: 'kontakt' } },
  en: { from: 'From the film', shows: 'The film shows', then: ' one after the other', how: 'How it works', film: 'The film', whole: 'The whole film', more: 'Good to know', ids: { how: 'how-it-works', one: 'sentence', more: 'more', end: 'contact' } },
};

/** What is in a scene: the room that its things take, whether its ground is dark, whether its still has something in both formats that can be shown large, and which texts it shows. */
interface Inside { id: string; dark: boolean; box: Record<Format, Box | null>; large: boolean; shows: Set<string> }

async function lookInside(film: Film, d: Draw): Promise<Inside[]> {
  const out: Inside[] = [];
  for (const s of film.scenes) {
    // The scene that shows only the lines of the brand, or its button, is the sender. The page has its own foot for that, and a button that can be pressed.
    const { texts } = await d.see('wide', s.still); if (film.scenes.length > 1 && texts.length && (texts.every(t => t.id.startsWith('brand.')) || texts.some(t => t.id === 'brand.cta'))) continue;
    const box = {} as Inside['box'], shows = new Set<string>(); let large = true;
    for (const f of FORMATS) {
      if (!largest(f, await d.see(f, s.still))) large = false;
      for (const x of (await d.see(f, s.still, true)).texts) shows.add(x.id);                               // free words belong to the page, so only the film names them
      const seen: Box[] = []; for (let t = s.from + .25; t < s.to; t += .25) for (const x of solid(film, await d.see(f, t))) seen.push(x.box);
      box[f] = seen.length ? seen.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : null;
    }
    out.push({ id: s.id, dark: isDark(await d.ground('wide', (s.from + s.to) / 2)), box, large, shows });
  }
  return out;
}

/** Puts the film where it leaves room for the words: above it in a tall window, above or beside it in a wide one. The menu stands on the upper edge of the first scene: in a low window, where the film is as high as the window, its things begin below that.
 *  A film for one format only is shown in both windows: a tall one stands beside the words of a wide window, as high as that, and a wide one below the words on a phone, as wide as that. */
function placeFor(p: Project, list: Inside[], menu = false): Record<Format, Placing> {
  const around = (f: Format): Box => { const all = list.flatMap(x => x.box[f] ?? [0, 0, SIZE[f].w, SIZE[f].h]), n = (i: number): number[] => all.filter((_, k) => k % 4 === i), { w, h } = SIZE[f]; return [Math.max(0, Math.min(...n(0))), Math.max(0, Math.min(...n(1))), Math.min(w, Math.max(...n(2))), Math.min(h, Math.max(...n(3)))]; };
  const round = (n: number): number => Math.round(n), share = (n: number): number => +n.toFixed(2);
  const [left, top, right, bottom] = around('tall'), [l, t, r, b] = around('wide'), high = b - t; let tall: Placing = { at: [540, round(top)], to: [.5, .38] }, wide: Placing; const most = 1920 * .6 / (bottom - top); if (most < 1) tall.zoom = share(most);
  if (formatIn(p, 'tall') === 'wide') tall = { zoom: share(Math.min(1920 * .92 / (r - l), 1760 / high)), at: [round((l + r) / 2), round(t)], to: [.5, .4] };
  if (formatIn(p, 'wide') === 'tall') { const zoom = Math.min(1, 1920 * .84 / (bottom - top)); wide = { zoom: share(zoom), at: [round((left + right) / 2), round((top + bottom) / 2)], to: [share(.96 - (right - left) * zoom / 1920 * .75 / 2), .5] }; }          // .75: so high is a window beside its width at most, and the narrower it is, the more of it the film takes
  else if (l > 1920 * .4) wide = { ...(menu && t < 81 ? { zoom: share(.425 * 1080 / (540 - t)) } : {}), at: [960, 540], to: [.5, .5] };          // the words stand beside it
  else if (t > 1080 * .3 && (high < 1080 * .62 || b === 1080)) wide = { at: [960, round(t)], to: [.5, .42] };          // the words stand above it. What the film itself cuts off below, the window may cut off as well
  else { const zoom = Math.min(1, 1920 * .54 / (r - l), 1080 * .84 / high); wide = { zoom: share(zoom), at: [round((l + r) / 2), round((t + b) / 2)], to: [share(.96 - (r - l) * zoom / 1920 / 2), .5] }; }
  return { tall, wide };
}

/** What the sample brand says of itself is not taken for another one. Only its button stays, because a page without one is no page. */
const notOurs = (p: Project, lang: Lang): { claim?: ''; tagline?: ''; ctaDetail?: '' } => { const old = sampleIn(p.root, p.brand, lang); return Object.fromEntries(['claim', 'tagline', 'ctaDetail'].filter(x => old.has(x)).map(x => [x, ''])); };

/** Writes page.json. Everything in it can be changed by hand afterwards. */
export async function newPage(p: Project): Promise<string> {
  const file = pageFile(p), lang = p.script.lang, film = filmFor(p, lang), say = SAYS[lang === 'de' ? 'de' : 'en'], brand = film.brand, { cta, ctaDetail, claim, tagline, url } = { ...brand.texts, ...brand.textsIn[lang], ...notOurs(p, lang) };
  if (existsSync(file)) throw new StudioError('page-exists', `The film "${p.film}" already has a page: projects/${p.film}/page.json. Nothing was changed.`, `Change that file, then: npx studio site ${p.film} build --ahead`);
  const useful = (await withDrawing(p, film, d => lookInside(film, d))).filter(x => x.box.tall || x.box.wide);

  /** A fact as it stands in a page: facts.md is typed with the straight marks of a keyboard. */
  const printed = (f: Fact): Words => ({ text: f.text.replace(/"([^"]+)"/g, lang === 'de' ? '„$1“' : '“$1”'), fact: f.id });
  const used = new Set<string>(), fact = (id: string | undefined): Words | undefined => { const f = p.facts.find(x => x.id === id); return f && !used.has(f.id) ? (used.add(f.id), printed(f)) : undefined; };
  const lines = film.lines.map(l => ({ scene: l.scene, text: l.text, fact: p.script.lines.find(x => x.id === l.id)!.fact })), proven = lines.filter(l => p.facts.some(f => f.id === l.fact)), last = proven.findLast(l => !cta || !repeats(cta, l.text));          // the call to act stands on the button
  const title: Words = last ? { text: last.text, fact: last.fact } : tagline ? { text: tagline, fact: 'brand.tagline' } : none(film.title);
  const told = (id: string): Words => { const l = proven.find(x => x.scene === id) ?? lines.find(x => x.scene === id); return l ? { text: l.text, fact: l.fact } : none(film.scenes.find(s => s.id === id)!.name); };
  /** Only a note that stands in one of these scenes: "Voice made with AI" beside a picture without a voice is wrong. */
  const notes = p.script.texts.filter(t => t.role === 'note' && t.text[lang]), noteIn = (list: Inside[]) => { const t = notes.find(t => list.some(x => x.shows.has(t.id))); return t ? { note: { text: t.text[lang]!.replace(/\n/g, ' '), fact: t.fact }, noteAt: 'words' as const } : {}; };
  const more = (w: Words, id: string | undefined): { text?: Words } => { const f = fact(id); return f && !repeats(w.text, f.text) ? { text: f } : {}; };
  const kit = brandFile(p.root, p.brief.brand), contact = (leftOver(p.root, kit).includes('copy.ctaUrl') ? undefined : readJson<{ copy: { ctaUrl?: string } }>(kit).copy.ctaUrl) ?? url, step = cta && contact ? [{ label: { text: cta, fact: 'brand.cta' }, to: /^https:/.test(contact) ? contact : `https://${contact}` }] : [];

  const [hero, ...rest] = useful, sections: Section[] = [], runs: Inside[][] = [];
  for (const x of rest) if (runs.at(-1)?.[0]!.dark === x.dark) runs.at(-1)!.push(x); else runs.push([x]);
  sections.push({ id: 'start', kind: 'hero', title, ...more(title, hero && (proven.find(l => l.scene === hero.id) ?? proven[0])?.fact), actions: step, ...(hero ? { scene: hero.id, place: placeFor(p, [hero], true), ...noteIn([hero]) } : {}) });
  for (const [i, run] of runs.entries()) {
    const all = run.reduce((n, x) => n + secondsOf(film, x.id), 0); let gone = 0;
    const beats = run.map(x => { const w = told(x.id), at = +(gone / all).toFixed(3); gone += secondsOf(film, x.id); return { at, title: w, ...more(w, w.fact) }; });
    sections.push({ id: i ? `film-${i + 1}` : say.ids.how, kind: 'scenes', scenes: run.map(x => x.id), screens: +Math.min(5, Math.max(3, 1.5 + all * .4)).toFixed(1), describe: `${say.shows}${run.length > 1 ? say.then : ''}: ${run.map(x => film.scenes.find(s => s.id === x.id)!.name).join(', ')}.`, place: placeFor(p, run), beats, ...noteIn(run) });
  }
  if (drafts(p).some(x => x.lang === lang)) sections.push({ id: 'film', kind: 'film', title: none(say.whole), describe: `${film.title}: ${film.scenes.map(s => s.name).join(', ')}.` });
  // What the small line beside the film says, nobody needs to read again. The first of the others that is short enough to be read at one glance stands there as large as the headline.
  const left = p.facts.filter(f => !used.has(f.id) && ![title.fact, ...notes.map(t => t.fact)].includes(f.id) && !proven.some(l => l.fact === f.id)), large = left.find(f => f.text.length <= 90 && !/[.!?]\s/.test(f.text)), others = left.filter(f => f !== large);
  if (large) sections.push({ id: say.ids.one, kind: 'sentence', title: printed(large) });
  if (others.length) sections.push({ id: say.ids.more, kind: 'text', title: none(say.more), paragraphs: others.map(printed) });
  const end = [['claim', claim], ['tagline', tagline]].find(([, t]) => t && t !== title.text), piece = rest.findLast(x => x.large);
  if (step.length) sections.push({ id: say.ids.end, kind: 'call', title: end ? { text: end[1]!, fact: `brand.${end[0]}` } : none(film.title), ...(ctaDetail ? { text: { text: `${ctaDetail}.`, fact: 'brand.ctaDetail' } } : {}), actions: step, ...(piece ? { picture: { scene: piece.id, describe: `${say.from}: ${film.scenes.find(s => s.id === piece.id)!.name}.` } } : {}) });

  const nav = sections.flatMap(s => (s.kind === 'scenes' && s.id === say.ids.how ? [{ label: say.how, to: `#${s.id}` }] : s.kind === 'film' ? [{ label: say.film, to: '#film' }] : []));
  const page: Page = { version: 1, lang, title: none(`${film.title} | ${brand.name}`), description: p.facts[0] ? printed(p.facts[0]) : title, nav, legal: [], sections };
  await replaceFiles([[file, toText(page)]]);
  return file;
}
/** "Antwort mit Fundstelle." needs no "Jede Antwort kommt mit Fundstelle." below it. Only the beginning of a word counts, because German words change at their end. */
function repeats(title: string, text: string): boolean {
  const words = (s: string): string[] => (s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map(w => w.slice(0, 5)), said = words(title), all = words(text);
  return said.length > 0 && said.every(w => all.includes(w)) && all.filter(w => !said.includes(w)).length < 4;
}
const secondsOf = (film: Film, id: string): number => { const s = film.scenes.find(x => x.id === id)!; return s.to - s.from; };

/** What no program can know about this page. Whoever goes on with it gets this as a list. */
export function stillNeeded(p: Project, page: Page): string[] {
  const out: string[] = [], [hero] = page.sections, facts = page.sections.find(s => s.kind === 'text'), large = page.sections.find(s => s.kind === 'sentence');
  if (hero?.kind === 'hero') out.push(`The headline is "${hero.title.text}"${/[.!?]$/.test(hero.title.text) ? '' : '.'} Does it say what the product does for the reader, in words they would use themselves?`);
  for (const s of page.sections) if (s.kind === 'scenes') out.push(`"${s.id}" shows ${s.scenes.join(', ')} while the reader scrolls. Its ${s.beats.length > 1 ? `${s.beats.length} beats are only what the film says there. Look at each one` : 'one beat is only what the film says there. Look at it'}, and move "at" to the moment in which the picture shows it.`);
  if (large) out.push(`"${large.id}" is as large as the headline and says "${large.title.text}" Is that the one thing a reader should keep in mind? It is only the first short fact that no scene tells.`);
  if (!page.sections.some(s => s.kind === 'closeup' || s.kind === 'compare')) out.push('After the film the page is only words. A piece of a scene as large as the window ("kind": "closeup"), or two of them, today and with the product ("kind": "compare"), let it go on looking like the film.');
  out.push(facts ? `"${facts.id}" only lists the facts that no scene tells. Make them answers to questions that a customer really asks ("kind": "questions"), and leave out what helps nobody.` : 'Nobody asks anything yet. Three or four questions that a customer really asks, each with a straight answer, help more than another claim ("kind": "questions").');
  if (!page.sections.some(s => s.kind === 'film')) out.push(`The film itself is not on the page, because it has not been exported yet. After npx studio export ${p.film} add { "id": "film", "kind": "film", "title": { "text": "…", "fact": "none" }, "describe": "…" }.`);
  const own = p.brand.textsIn[page.lang], strange = page.lang === p.brand.lang ? [] : [...new Set(textsOf(page).flatMap(x => (x.fact?.startsWith('brand.') && !own?.[x.fact.slice(6) as keyof typeof own] ? [`"${x.text}"`] : [])))];
  if (strange.length) out.push(`The brand kit says ${strange.join(', ')} only in "${p.brand.lang}", and this page is in "${page.lang}". Add these texts to the brand kit under copyIn/${page.lang}, or write your own ones and give them the fact that proves them.`);
  if (!page.sections.some(s => s.kind === 'call')) out.push('Nobody can do anything on this page: the brand kit names no step to take ("cta") or no address for it. Add a section of the kind "call".');
  out.push(...pageProblems(p, page).filter(x => ['brand-sample', 'link-sample', 'legal-missing'].includes(x.code)).map(x => x.text), 'As soon as it is clear where the page will stand, write that address as "url". Only then a message with the link shows a picture.');
  return out;
}
